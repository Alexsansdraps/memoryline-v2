/**
 * « Activer le suivi des colis » et l'étape après l'achat d'un bordereau
 * (01/12, Alexandra : « faut que margaux n'aie pas grand chose voire rien à
 * faire avec les états des commandes sites », puis « oui les deux »).
 *
 * AUCUN vrai appel à SendCloud : `fetch` est remplacé par un faux SendCloud
 * (http://sendcloud-essai.invalid) ; tout autre appel lève.
 *
 * Les essais d'activation n'écrivent rien en base. Ceux de l'étape, sur une
 * base JETABLE seulement, comme sendcloud-suivi-base.test.ts :
 *
 *   docker exec memoryline-db18 createdb -U memoryline memoryline_essais_activation
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api sh -c \
 *     'export DATABASE_URL="${DATABASE_URL%/memoryline}/memoryline_essais_activation"; npx tsx src/db/migrate.ts && npx tsx --test tests/sendcloud-suivi-activation.test.ts'
 *   docker exec memoryline-db18 dropdb -U memoryline memoryline_essais_activation
 */
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

const baseJetable =
  /@(db|memoryline-db18):5432\/memoryline_essais[a-z0-9_]*$/.test(process.env.DATABASE_URL ?? "") &&
  process.env.NODE_ENV !== "production";

const SENDCLOUD = "http://sendcloud-essai.invalid";
const ORIGINE = "https://boutique.exemple.invalid";
const ADRESSE = `${ORIGINE}/api/webhooks/sendcloud`;

process.env.SENDCLOUD_PUBLIC_KEY = "cle-publique-essai";
process.env.SENDCLOUD_SECRET_KEY = "cle-secrete-essai";
process.env.SENDCLOUD_PANEL_URL = SENDCLOUD;
process.env.PUBLIC_ORIGIN = ORIGINE;

/** Le faux SendCloud : ses intégrations, et ce qu'il a reçu. */
type Integ = { id: number; shop_name: string; type: string; webhook_active: boolean; webhook_url: string | null; feedback_type?: string };
let integrations: Integ[] = [];
let refusPatch: { statut: number; corps: unknown } | null = null;
const recus: { methode: string; chemin: string; corps: unknown }[] = [];

const fetchOrigine = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url instanceof Request ? url.url : url);
  if (!u.startsWith(SENDCLOUD)) throw new Error(`appel réseau interdit pendant l'essai : ${u}`);
  const chemin = u.slice(SENDCLOUD.length);
  const methode = init?.method ?? "GET";
  const corps = init?.body ? JSON.parse(String(init.body)) : null;
  recus.push({ methode, chemin, corps });
  if (methode === "GET" && chemin === "/api/v3/integrations")
    return new Response(JSON.stringify({ data: integrations }), { status: 200 });
  const m = chemin.match(/^\/api\/v3\/integrations\/(\d+)$/);
  if (methode === "PATCH" && m) {
    if (refusPatch) return new Response(JSON.stringify(refusPatch.corps), { status: refusPatch.statut });
    const i = integrations.find((x) => x.id === Number(m[1]));
    if (!i) return new Response(JSON.stringify({ errors: [{ code: "not_found", detail: "Integration not found" }] }), { status: 404 });
    Object.assign(i, corps);
    return new Response(null, { status: 204 });
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

beforeEach(() => {
  integrations = [];
  refusPatch = null;
  recus.length = 0;
  process.env.PUBLIC_ORIGIN = ORIGINE;
});

after(async () => {
  globalThis.fetch = fetchOrigine;
  if (!baseJetable) return;
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

/* ----------------------------- (A) activation ----------------------------- */

test("activation : coche le webhook et met l'adresse, rien d'autre", async () => {
  const { activerSuiviSendcloud, etatSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  integrations = [
    { id: 7, shop_name: "Boutique Shopify", type: "shopify", webhook_active: false, webhook_url: null },
    { id: 12, shop_name: "Memory Line API", type: "api", webhook_active: false, webhook_url: null, feedback_type: "eager" },
  ];
  assert.equal((await etatSuiviSendcloud()).suiviActif, false);
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, true, r.message);
  assert.equal(r.etat.suiviActif, true);
  assert.equal(r.etat.integration?.id, 12);
  const patchs = recus.filter((x) => x.methode === "PATCH");
  assert.equal(patchs.length, 1);
  assert.equal(patchs[0]!.chemin, "/api/v3/integrations/12");
  assert.deepEqual(patchs[0]!.corps, { webhook_active: true, webhook_url: ADRESSE }, "seuls les deux champs du webhook");
  assert.equal(integrations[1]!.feedback_type, "eager");
  assert.equal(integrations[0]!.webhook_active, false, "l'autre intégration n'est pas touchée");
});

test("activation : déjà actif, aucune écriture", async () => {
  const { activerSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  integrations = [{ id: 3, shop_name: "API", type: "api", webhook_active: true, webhook_url: `${ADRESSE}/` }];
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, true);
  assert.match(r.message, /déjà actif/);
  assert.equal(recus.filter((x) => x.methode === "PATCH").length, 0);
});

test("activation : une autre adresse est remplacée, et c'est dit", async () => {
  const { activerSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  integrations = [{ id: 3, shop_name: "API", type: "api", webhook_active: true, webhook_url: "https://ancienne.exemple.invalid/hook" }];
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, true);
  assert.match(r.message, /ancienne\.exemple\.invalid/);
  assert.equal(integrations[0]!.webhook_url, ADRESSE);
});

test("activation : plusieurs intégrations API sans la nôtre, on ne devine pas", async () => {
  const { activerSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  integrations = [
    { id: 1, shop_name: "API A", type: "api", webhook_active: false, webhook_url: null },
    { id: 2, shop_name: "API B", type: "api", webhook_active: false, webhook_url: null },
  ];
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, false);
  assert.match(r.message, /2 intégrations « API »/);
  assert.equal(recus.filter((x) => x.methode === "PATCH").length, 0);
});

test("activation : refus de SendCloud rendu en clair, sans clé", async () => {
  const { activerSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  integrations = [{ id: 5, shop_name: "API", type: "api", webhook_active: false, webhook_url: null }];
  refusPatch = { statut: 400, corps: { errors: [{ code: "invalid", detail: "Enter a valid URL.", source: { pointer: "/webhook_url" } }] } };
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, false);
  assert.match(r.message, /Enter a valid URL/);
  assert.match(r.message, /à la main/);
});

test("activation : adresse locale, rien n'est envoyé à SendCloud", async () => {
  const { activerSuiviSendcloud } = await import("../src/sendcloud-integration.js");
  process.env.PUBLIC_ORIGIN = "http://localhost:8080";
  integrations = [{ id: 5, shop_name: "API", type: "api", webhook_active: false, webhook_url: null }];
  const r = await activerSuiviSendcloud();
  assert.equal(r.ok, false);
  assert.match(r.message, /locale/);
  assert.equal(recus.filter((x) => x.methode === "PATCH").length, 0);
});

/* ------------------- (B) l'étape après l'achat du bordereau ------------------- */

const skip = !baseJetable && "hors d'une base jetable du conteneur local";
let n = 0;

/** Une commande payée d'une affiche, et éventuellement son bordereau. */
async function commande(o: { bordereau?: "reel" | "essai"; expediee?: boolean }) {
  const { db, schema } = await import("../src/db/client.js");
  n += 1;
  const suffixe = `${Date.now()}-${n}`;
  const [order] = await db
    .insert(schema.orders)
    .values({
      channel: "web",
      number: `TEST-ACTIV-${suffixe}`,
      status: "paid",
      totalCents: 4900,
      shippingName: "Camille Essai",
      shippingLine1: "1 rue des Essais",
      shippingPostalCode: "75001",
      shippingCity: "Paris",
      shippingCountry: "FR",
    } as never)
    .returning();
  const [item] = await db
    .insert(schema.orderItems)
    .values({ orderId: order!.id, title: "Affiche d'essai", quantity: 1, unitPriceCents: 4900 } as never)
    .returning();
  if (o.expediee) {
    const [f] = await db.insert(schema.fulfillments).values({ orderId: order!.id } as never).returning();
    await db.insert(schema.fulfillmentItems).values({ fulfillmentId: f!.id, orderItemId: item!.id, quantity: 1 } as never);
  }
  if (o.bordereau)
    await db.insert(schema.bordereaux).values({
      orderId: order!.id,
      cleDemande: `cle-${suffixe}`,
      statut: "achete",
      essai: o.bordereau === "essai",
      methodeCode: "colissimo:home",
      methodeNom: "Colissimo Domicile",
      transporteur: "colissimo",
      poidsGrammes: 500,
      acheteAt: new Date(),
    } as never);
  return order!;
}

async function etape(orderId: number) {
  const { db, schema } = await import("../src/db/client.js");
  const { eq } = await import("drizzle-orm");
  const c = await import("../src/commandes.js");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  const [resumes, reels] = await Promise.all([c.resumeCommandes([orderId]), c.avecBordereauReel([orderId])]);
  return c.etapeDeLaCommande(o!, resumes.get(orderId)!, reels.has(orderId)).etape;
}

test("payée, sans bordereau : déjà « En préparation » (aucune étape avant)", { skip }, async () => {
  assert.equal(await etape((await commande({})).id), "en_preparation");
});

test("bordereau réel acheté : « En préparation »", { skip }, async () => {
  assert.equal(await etape((await commande({ bordereau: "reel" })).id), "en_preparation");
});

test("bordereau d'essai : rien ne change", { skip }, async () => {
  assert.equal(await etape((await commande({ bordereau: "essai" })).id), "en_preparation");
});

test("déjà plus loin (envoyée) puis bordereau réel : rien ne recule", { skip }, async () => {
  assert.equal(await etape((await commande({ bordereau: "reel", expediee: true })).id), "envoyee");
});
