/**
 * Une vente du stand SANS code (30/11), par les vraies routes.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/vente-stand-sans-code-base.test.ts
 *
 * Alexandra : « enlever le système de code de stand, c'est chiant et
 * inutile ! », puis « non laisse l'url comme elle est en fait ». L'adresse de
 * la tablette reste « /?stand=<numéro> » ; la tablette envoie ce numéro en
 * en-tête X-Stand, et le serveur prend ce stand s'il existe et n'est pas
 * archivé. Les refus restent : stand fermé, numéro qui ne désigne aucun
 * stand, stand archivé, ancien en-tête X-Salon-Code seul.
 *
 * Touche la BASE LOCALE, et elle seule (`@db:5432`, hors production) : il
 * crée ses stands (« TEST-SANS-CODE-… », jamais proposés au retrait sur le
 * site), sa cliente et ses paniers fictifs, puis les efface. Aucune ligne n'a
 * de configuration : rien ne part au rendu des fichiers d'impression. Aucun
 * courriel (le stand n'en envoie pas).
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { mountSalonRoutes } from "../src/salon.js";

const baseLocale =
  /@db:5432\//.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

after(async () => {
  if (!baseLocale) return;
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

test(
  "vente au stand ouvert avec X-Stand=<numéro>, sans code : enregistrée ; fermé, archivé, inconnu ou sans numéro : refusée",
  { skip: !baseLocale && "hors de la base locale du conteneur" },
  async () => {
    const { db, schema } = await import("../src/db/client.js");
    const { eq, inArray, sql: raw } = await import("drizzle-orm");
    const suffixe = `${Date.now()}-${randomBytes(3).toString("hex")}`;
    // La colonne `code` ne sert plus, mais reste unique et obligatoire.
    const interne = () => `TEST-${randomBytes(12).toString("hex")}`;
    const nouveauStand = async (nom: string, champs: { ouvert: boolean; archivedAt?: Date }) => {
      const [s] = await db
        .insert(schema.stands)
        .values({ code: interne(), nom: `TEST-SANS-CODE-${nom}-${suffixe}`, actif: false, ...champs })
        .returning();
      return s!;
    };
    const ouvert = await nouveauStand("ouvert", { ouvert: true });
    const ferme = await nouveauStand("ferme", { ouvert: false });
    const archive = await nouveauStand("archive", { ouvert: true, archivedAt: new Date() });
    const stands = [ouvert.id, ferme.id, archive.id];
    const [plus] = await db.select({ n: raw<number>`coalesce(max(id), 0)::int` }).from(schema.stands);
    const inconnu = String((plus?.n ?? 0) + 1000);

    const email = `test-sans-code-${suffixe}@example.invalid`;
    const commandes: number[] = [];
    let n = 0;
    /** Un panier de la tablette : une affiche à 29 €, sans configuration. */
    const panier = async () => {
      const cartId = `test-sans-code-${suffixe}-${n++}`;
      const [o] = await db
        .insert(schema.orders)
        .values({ channel: "salon", number: `DRAFT-${cartId}`, clientOrderId: cartId, status: "draft", totalCents: 0 })
        .returning();
      commandes.push(o!.id);
      await db
        .insert(schema.orderItems)
        .values({ orderId: o!.id, title: "VIEUX MOULIN", unitPriceCents: 2900, quantity: 1, config: null });
      return { id: o!.id, cartId };
    };
    const app = new Hono();
    mountSalonRoutes(app);
    const valider = (cartId: string, entetes: Record<string, string>) =>
      app.request("/salon/commandes", {
        method: "POST",
        headers: { "content-type": "application/json", ...entetes },
        body: JSON.stringify({ cartId, name: "Essai sans code", email }),
      });
    const etat = async (entetes: Record<string, string>) =>
      (await (await app.request("/salon/etat", { headers: entetes })).json()) as {
        autorise: boolean;
        standFerme: boolean;
        standId: number | null;
        evenement: string | null;
      };
    const statut = async (id: number) =>
      (await db.select({ s: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, id)))[0]?.s;

    try {
      // L'état que lit la tablette : son stand, par le seul numéro.
      const e1 = await etat({ "X-Stand": String(ouvert.id) });
      assert.equal(e1.autorise, true);
      assert.equal(e1.standId, ouvert.id);
      assert.equal(e1.evenement, ouvert.nom);
      const e2 = await etat({ "X-Stand": String(ferme.id) });
      assert.equal(e2.autorise, false);
      assert.equal(e2.standFerme, true);
      assert.equal((await etat({})).autorise, false);

      // 1. Les refus d'abord, chacun sur un panier qui reste en brouillon.
      const refuses: [string, Record<string, string>][] = [
        ["sans numéro", {}],
        ["numéro vide", { "X-Stand": "" }],
        ["aperçu du BO", { "X-Stand": "apercu" }],
        ["ancien code court", { "X-Stand": "K7M2QX" }],
        ["ancien en-tête seul", { "X-Salon-Code": "K7M2QX" }],
        ["numéro inconnu", { "X-Stand": inconnu }],
        ["stand archivé", { "X-Stand": String(archive.id) }],
        ["stand fermé", { "X-Stand": String(ferme.id) }],
      ];
      for (const [cas, entetes] of refuses) {
        const p = await panier();
        const r = await valider(p.cartId, entetes);
        assert.equal(r.status, 403, `${cas} : ${await r.clone().text()}`);
        assert.equal(await statut(p.id), "draft", `${cas} : le panier reste en brouillon`);
      }
      const rFerme = await valider((await panier()).cartId, { "X-Stand": String(ferme.id) });
      assert.match(((await rFerme.json()) as { error: string }).error, /fermé/);

      // 2. Le stand ouvert, son numéro en en-tête, aucun code : la vente passe,
      //    rangée à CE stand.
      const p = await panier();
      const r = await valider(p.cartId, { "X-Stand": String(ouvert.id) });
      assert.equal(r.status, 200, await r.clone().text());
      const [vente] = await db.select().from(schema.orders).where(eq(schema.orders.id, p.id));
      assert.notEqual(vente!.status, "draft");
      assert.equal(vente!.standId, ouvert.id);
      assert.match(vente!.number, /^SAL-/);
    } finally {
      await db.delete(schema.orders).where(inArray(schema.orders.id, commandes));
      await db.delete(schema.pickupPoints).where(inArray(schema.pickupPoints.standId, stands));
      await db.delete(schema.stands).where(inArray(schema.stands.id, stands));
      await db.delete(schema.customers).where(eq(schema.customers.email, email));
    }
  },
);
