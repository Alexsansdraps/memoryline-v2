/**
 * Les états du colis renvoyés par SendCloud, de bout en bout (01/12,
 * Alexandra : « c possible que sendcloud renvoie les états de la
 * commande ? », puis « oui » : « Oui, Expédiée puis Livrée », et les
 * courriers « Colis expédié (avec suivi) », « Disponible au point relais »
 * et « Livré »).
 *
 * Sur une base JETABLE seulement (A-FAIRE.md §0.3), par exemple :
 *
 *   docker exec memoryline-db18 createdb -U memoryline memoryline_essais_suivi
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api sh -c \
 *     'export DATABASE_URL="${DATABASE_URL%/memoryline}/memoryline_essais_suivi"; npx tsx src/db/migrate.ts && npx tsx --test tests/sendcloud-suivi-base.test.ts'
 *   docker exec memoryline-db18 dropdb -U memoryline memoryline_essais_suivi
 *
 * Par la vraie route (POST /webhooks/sendcloud) : signature fausse refusée
 * (401, rien d'écrit), colis inconnu ignoré, Envoyée puis Livrée, le même
 * avis deux fois sans effet, un avis plus ancien sans effet, jamais de retour
 * en arrière, rien pour un bordereau d'essai ni pour une commande annulée, un
 * courrier par étape, une alerte à la boutique pour un retour.
 *
 * AUCUN vrai courrier : `fetch` est remplacé ; seule la « boîte d'essai »
 * fictive (http://boite-essai.invalid) répond, tout le reste lève. Aucun
 * appel à SendCloud : la clé est une clé d'essai, posée ici.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Hono } from "hono";

// Une base jetable du conteneur local, jamais la production ni la copie de
// travail « memoryline ».
const baseJetable =
  /@(db|memoryline-db18):5432\/memoryline_essais[a-z0-9_]*$/.test(process.env.DATABASE_URL ?? "") &&
  process.env.NODE_ENV !== "production";

const CLE = "cle-secrete-essai-sendcloud-0112";
const BOITE = "http://boite-essai.invalid";

// Avant tout import des modules : ils lisent l'environnement au chargement.
process.env.SENDCLOUD_SECRET_KEY = CLE;
process.env.SENDCLOUD_PUBLIC_KEY = "cle-publique-essai";
process.env.SENDCLOUD_WEBHOOK_KEY = "";
process.env.RESEND_API_KEY = "";
process.env.MAIL_FROM = "";
process.env.MAIL_TEST_URL = BOITE;
process.env.MAIL_BOUTIQUE = "boutique@exemple.invalid";

/** Les courriers « partis » (dans la boîte d'essai fictive). */
const courriers: { to: string; sujet: string; texte: string }[] = [];
const fetchOrigine = globalThis.fetch;
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url instanceof Request ? url.url : url);
  if (u.startsWith(BOITE)) {
    const corps = JSON.parse(String(init?.body ?? "{}"));
    courriers.push({ to: corps.To?.[0]?.Email ?? "", sujet: corps.Subject ?? "", texte: corps.Text ?? "" });
    return new Response("{}", { status: 200 });
  }
  throw new Error(`appel réseau interdit pendant l'essai : ${u}`);
}) as typeof fetch;

type Modules = {
  db: typeof import("../src/db/client.js")["db"];
  schema: typeof import("../src/db/client.js")["schema"];
  eq: typeof import("drizzle-orm")["eq"];
  suivi: typeof import("../src/sendcloud-suivi.js");
  commandes: typeof import("../src/commandes.js");
  colis: typeof import("../src/sendcloud-colis.js");
};
let m: Modules;
let app: Hono;

before(async () => {
  if (!baseJetable) return;
  const client = await import("../src/db/client.js");
  const { eq } = await import("drizzle-orm");
  const suivi = await import("../src/sendcloud-suivi.js");
  const commandes = await import("../src/commandes.js");
  const colis = await import("../src/sendcloud-colis.js");
  m = { db: client.db, schema: client.schema, eq, suivi, commandes, colis };
  app = new Hono();
  commandes.mountOrderRoutes(app); // pose le passage d'étape prêté au webhook
  suivi.mountSuiviSendcloud(app);
});

after(async () => {
  globalThis.fetch = fetchOrigine;
  if (!baseJetable) return;
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

const signer = (corps: string, cle = CLE) => createHmac("sha256", cle).update(corps).digest("hex");

let horloge = Date.UTC(2026, 11, 1, 9, 0, 0);
function avis(parcel: Record<string, unknown>, id: number, message: string, quand?: number) {
  return JSON.stringify({
    action: "parcel_status_changed",
    timestamp: quand ?? (horloge += 60_000),
    parcel: { ...parcel, status: { id, message } },
  });
}

async function poster(corps: string, signature: string | null = signer(corps)) {
  const res = await app.request("/webhooks/sendcloud", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(signature !== null ? { "Sendcloud-Signature": signature } : {}),
    },
    body: corps,
  });
  return { statut: res.status, corps: (await res.json()) as Record<string, unknown> };
}

let n = 0;
/** Une cliente, une commande payée d'une affiche, et son bordereau. */
async function commandeAvecBordereau(o: {
  essai?: boolean;
  status?: string;
  langue?: string;
  relais?: boolean;
}) {
  const { db, schema } = m;
  n += 1;
  const suffixe = `${Date.now()}-${n}`;
  const [client] = await db
    .insert(schema.customers)
    .values({ email: `suivi-${suffixe}@exemple.invalid`, firstName: "Camille", name: "Camille Essai", langue: o.langue ?? "fr" } as never)
    .returning();
  const [order] = await db
    .insert(schema.orders)
    .values({
      channel: "web",
      number: `TEST-SUIVI-${suffixe}`,
      status: o.status ?? "paid",
      totalCents: 4900,
      customerId: client!.id,
      langue: o.langue ?? "fr",
      shippingName: "Camille Essai",
      shippingLine1: "1 rue des Essais",
      shippingPostalCode: "75001",
      shippingCity: "Paris",
      shippingCountry: "FR",
      ...(o.relais
        ? { relayPointId: "sendcloud:4242", relayPointLabel: "Tabac du Coin, 3 place de l'Essai, 75002 Paris (n° 4242)" }
        : {}),
    } as never)
    .returning();
  await db.insert(schema.orderItems).values({ orderId: order!.id, title: "Affiche d'essai", quantity: 1, unitPriceCents: 4900 } as never);
  const parcelId = 900000 + n;
  const [b] = await db
    .insert(schema.bordereaux)
    .values({
      orderId: order!.id,
      cleDemande: `cle-${suffixe}`,
      statut: "achete",
      essai: o.essai ?? false,
      methodeCode: "mondial_relay:service_point",
      methodeNom: "Mondial Relay Point Relais",
      transporteur: "mondial_relay",
      poidsGrammes: 500,
      shipmentId: `envoi-${suffixe}`,
      parcelId,
      trackingNumber: `SUIVI${parcelId}`,
      trackingUrl: `https://suivi.exemple.invalid/${parcelId}`,
      acheteAt: new Date(),
    })
    .returning();
  return { order: order!, b: b!, parcel: { id: parcelId, tracking_number: `SUIVI${parcelId}` }, email: client!.email! };
}

async function etapeDe(orderId: number) {
  const { db, schema, eq, commandes } = m;
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  const [resumes, reels] = await Promise.all([
    commandes.resumeCommandes([orderId]),
    commandes.avecBordereauReel([orderId]),
  ]);
  return commandes.etapeDeLaCommande(o!, resumes.get(orderId)!, reels.has(orderId)).etape;
}

async function relire(id: number) {
  const { db, schema, eq } = m;
  const [b] = await db.select().from(schema.bordereaux).where(eq(schema.bordereaux.id, id));
  return b!;
}

async function evenements(orderId: number) {
  const { db, schema, eq } = m;
  return db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, orderId));
}

const pour = (email: string) => courriers.filter((c) => c.to === email);
const skip = !baseJetable && "hors d'une base jetable du conteneur local";

test("signature : bonne clé seulement, temps constant, en hexadécimal", { skip: false }, async () => {
  const { signatureValide } = await import("../src/sendcloud-suivi.js");
  const corps = '{"action":"parcel_status_changed"}';
  assert.equal(signatureValide(corps, signer(corps), [CLE]), true);
  assert.equal(signatureValide(corps, signer(corps).toUpperCase(), [CLE]), true);
  assert.equal(signatureValide(corps, signer(corps, "autre-cle"), [CLE]), false);
  assert.equal(signatureValide(corps + " ", signer(corps), [CLE]), false, "corps modifié");
  assert.equal(signatureValide(corps, undefined, [CLE]), false);
  assert.equal(signatureValide(corps, "", [CLE]), false);
  assert.equal(signatureValide(corps, "abc", [CLE]), false);
  assert.equal(signatureValide(corps, signer(corps), []), false, "sans clé, rien ne passe");
});

test("lecture des états SendCloud", async () => {
  const { lireEtat, pointDuLibelle } = await import("../src/sendcloud-suivi.js");
  assert.deepEqual(lireEtat(11, "Delivered"), { etape: "livre", libelle: "Livré" });
  assert.equal(lireEtat(12, "Awaiting customer pickup").etape, "point_relais");
  assert.equal(lireEtat(93, "Shipment collected by customer").etape, "livre");
  assert.equal(lireEtat(1000, "Ready to send").etape, "annonce");
  assert.equal(lireEtat(null, "Returned to sender").etape, "retour");
  assert.equal(lireEtat(null, "Address invalid").etape, "adresse");
  assert.equal(lireEtat(3, "").etape, "en_transit", "repli sur le numéro");
  assert.equal(lireEtat(424242, "Something new").etape, "inconnu");
  assert.deepEqual(pointDuLibelle("Tabac du Coin, 3 place de l'Essai, 75002 Paris (n° 4242)"), {
    nom: "Tabac du Coin",
    adresse: ["3 place de l'Essai", "75002 Paris (n° 4242)"],
    description: [],
  });
});

test("signature fausse ou absente : 401, rien d'écrit", { skip }, async () => {
  const { b, parcel } = await commandeAvecBordereau({});
  const corps = avis(parcel, 11, "Delivered");
  assert.equal((await poster(corps, signer(corps, "pas-la-bonne"))).statut, 401);
  assert.equal((await poster(corps, null)).statut, 401);
  assert.equal((await poster(corps, "0".repeat(64))).statut, 401);
  const relu = await relire(b.id);
  assert.equal(relu.suiviEtape, null);
  assert.equal(await etapeDe(b.orderId), "en_preparation");
});

test("avis d'un colis inconnu, ou d'une autre action : 200 sans effet", { skip }, async () => {
  const r = await poster(avis({ id: 123456789, tracking_number: "INCONNU" }, 11, "Delivered"));
  assert.equal(r.statut, 200);
  assert.equal(r.corps.ignore, "colis inconnu");
  const test = JSON.stringify({ action: "integration_connected", timestamp: Date.now() });
  assert.equal((await poster(test)).corps.ignore, "action");
  const illisible = "pas du json";
  assert.equal((await poster(illisible)).statut, 400);
});

test("Envoyée puis point relais puis Livrée : une fois chacun, jamais en arrière", { skip }, async () => {
  const { b, parcel, email, order } = await commandeAvecBordereau({ relais: true });

  // Étiquette prête : rien ne bouge, l'état est gardé.
  await poster(avis(parcel, 1000, "Ready to send"));
  assert.equal((await relire(b.id)).suiviLibelle, "Étiquette prête, colis pas encore remis");
  assert.equal(await etapeDe(order.id), "en_preparation");
  assert.equal(pour(email).length, 0);

  // Pris en charge : Envoyée, l'expédition porte le transporteur et le suivi du bordereau.
  const enRoute = avis(parcel, 91, "Parcel en route");
  const r1 = await poster(enRoute);
  assert.equal(r1.statut, 200);
  assert.equal(await etapeDe(order.id), "envoyee");
  const { db, schema, eq } = m;
  const expeditions = await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, order.id));
  assert.equal(expeditions.length, 1);
  assert.equal(expeditions[0]!.carrier, "Mondial Relay");
  assert.equal(expeditions[0]!.trackingNumber, parcel.tracking_number);
  assert.equal(pour(email).length, 1, "l'avis d'expédition, une fois");
  assert.match(pour(email)[0]!.sujet, /est en route/);
  assert.match(pour(email)[0]!.texte, /suivi\.exemple\.invalid/);

  // Le même avis rejoué : rien de neuf.
  const avantEv = (await evenements(order.id)).length;
  const avantHist = (await relire(b.id)).suiviHistorique.length;
  await poster(enRoute);
  assert.equal((await evenements(order.id)).length, avantEv);
  assert.equal((await relire(b.id)).suiviHistorique.length, avantHist);
  assert.equal(pour(email).length, 1);
  assert.equal((await db.select().from(schema.fulfillments).where(eq(schema.fulfillments.orderId, order.id))).length, 1);

  // Au point relais : un courrier, avec le nom du point.
  await poster(avis(parcel, 12, "Awaiting customer pickup"));
  await poster(avis(parcel, 12, "Awaiting customer pickup"));
  assert.equal(pour(email).length, 2);
  assert.match(pour(email)[1]!.sujet, /point relais/);
  assert.match(pour(email)[1]!.texte, /Tabac du Coin/);
  assert.equal(await etapeDe(order.id), "envoyee");

  // Retiré : Livrée, un mot de merci, une fois.
  const livre = avis(parcel, 93, "Shipment collected by customer");
  await poster(livre);
  await poster(livre);
  assert.equal(await etapeDe(order.id), "livree");
  assert.equal(pour(email).length, 3);
  assert.match(pour(email)[2]!.sujet, /est arrivée/);
  assert.deepEqual((await relire(b.id)).suiviCourriers.sort(), ["livre", "point_relais"]);

  // Un avis plus ancien arrivé en retard : ignoré.
  const r2 = await poster(avis(parcel, 91, "Parcel en route", Date.UTC(2026, 10, 1)));
  assert.equal(r2.corps.ignore, "ancien");
  assert.equal((await relire(b.id)).suiviEtape, "livre");

  // Un état « en transit » plus récent (le transporteur se reprend) : gardé
  // pour la fiche, mais la commande ne recule pas, et personne n'est écrit.
  await poster(avis(parcel, 91, "Parcel en route"));
  assert.equal((await relire(b.id)).suiviEtape, "en_transit");
  assert.equal(await etapeDe(order.id), "livree");
  // Ni le point relais après « Livré ».
  await poster(avis(parcel, 12, "Awaiting customer pickup"));
  assert.equal(pour(email).length, 3);
  assert.equal(await etapeDe(order.id), "livree");

  // Le journal de la commande dit qui a fait quoi.
  const journal = await evenements(order.id);
  assert.ok(journal.some((e) => e.author === "SendCloud" && /Envoyée/.test(e.message)));
  assert.ok(journal.some((e) => e.author === "SendCloud" && /Livrée/.test(e.message)));
});

test("Livré d'emblée : Livrée directement, un seul courrier (« Livré »), dans la langue de la commande", { skip }, async () => {
  const { parcel, email, order } = await commandeAvecBordereau({ langue: "en" });
  await poster(avis(parcel, 11, "Delivered"));
  assert.equal(await etapeDe(order.id), "livree");
  assert.equal(pour(email).length, 1);
  assert.match(pour(email)[0]!.sujet, /has arrived/);
});

test("retrouvé par la référence externe ou le numéro de suivi", { skip }, async () => {
  const { b, order } = await commandeAvecBordereau({});
  await poster(avis({ id: 1, external_reference: m.colis.referenceExterne(b) }, 91, "Parcel en route"));
  assert.equal(await etapeDe(order.id), "envoyee");
  // Une référence au bon numéro mais à la mauvaise empreinte : ignorée.
  const autre = await commandeAvecBordereau({});
  const r = await poster(avis({ id: 2, external_reference: `memoryline-bordereau-${autre.b.id}-0000000000` }, 91, "Parcel en route"));
  assert.equal(r.corps.ignore, "colis inconnu");
  await poster(avis({ id: 3, tracking_number: autre.parcel.tracking_number }, 91, "Parcel en route"));
  assert.equal(await etapeDe(autre.order.id), "envoyee");
});

test("bordereau d'essai : l'état se garde, la commande ne bouge pas, aucun courrier", { skip }, async () => {
  const { b, parcel, email, order } = await commandeAvecBordereau({ essai: true });
  await poster(avis(parcel, 91, "Parcel en route"));
  await poster(avis(parcel, 11, "Delivered"));
  assert.equal((await relire(b.id)).suiviEtape, "livre");
  assert.equal(await etapeDe(order.id), "en_preparation");
  assert.equal(pour(email).length, 0);
});

test("commande annulée : ni étape, ni courrier", { skip }, async () => {
  const { parcel, email, order } = await commandeAvecBordereau({ status: "cancelled" });
  await poster(avis(parcel, 91, "Parcel en route"));
  await poster(avis(parcel, 11, "Delivered"));
  assert.equal(await etapeDe(order.id), "annulee");
  assert.equal(pour(email).length, 0);
});

test("retour à l'expéditeur : une alerte à la boutique, une seule, rien à la cliente", { skip }, async () => {
  const { parcel, email, order } = await commandeAvecBordereau({});
  const avant = pour("boutique@exemple.invalid").length;
  await poster(avis(parcel, 91, "Parcel en route"));
  await poster(avis(parcel, 62992, "Returned to sender"));
  await poster(avis(parcel, 62992, "Returned to sender"));
  const alertes = pour("boutique@exemple.invalid").slice(avant);
  assert.equal(alertes.length, 1);
  assert.match(alertes[0]!.sujet, new RegExp(order.number));
  assert.match(alertes[0]!.sujet, /Retourné à l'expéditeur/);
  assert.equal(pour(email).length, 1, "seulement l'avis d'expédition");
  assert.equal(await etapeDe(order.id), "envoyee");
});

test("commande remboursée en entier : ni étape, ni courrier", { skip }, async () => {
  const { parcel, email, order } = await commandeAvecBordereau({});
  await m.db.insert(m.schema.refunds).values({ orderId: order.id, amountCents: 4900, reason: "essai" } as never);
  await poster(avis(parcel, 91, "Parcel en route"));
  await poster(avis(parcel, 11, "Delivered"));
  assert.equal(await etapeDe(order.id), "en_preparation");
  assert.equal(pour(email).length, 0);
});
