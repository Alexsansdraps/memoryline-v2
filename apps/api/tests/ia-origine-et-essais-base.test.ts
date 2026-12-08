/**
 * BO › Affiches IA et les essais du site (27/11, Alexandra) :
 *  1. « on ne garde pas les affiches étoile », « pas dans affiche IA » : les
 *     ciels étoilés ne sont ni dans la galerie ni dans ses chiffres ;
 *  2. « faut qu'on puisse identifier si la photo vient du stand ou site et si
 *     possible quel stand » : d'où vient une demande (origineDeLaDemande), et
 *     ce que la migration 0118 dit des affiches d'avant ;
 *  3. (jusqu'au 03/12) « bloquer à 3 essais par jour uniquement en mode site pas en mode
 *     stand » : la 4e demande du jour d'un visiteur du site est refusée (429,
 *     `limiteDuJour`), sans rien écrire ni appeler OpenAI. Depuis le 03/12
 *     (« il faut pas de garde fou là dessus ») : plus de limite, la 4e passe.
 *     Depuis le 08/12 (« bloquer à 3 essais par heure en mode site (pas
 *     stand) ») : la 4e demande de l'HEURE est refusée (429, `limiteDeLHeure`),
 *     sans rien écrire ; la tablette d'un stand ouvert passe.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/ia-origine-et-essais-base.test.ts
 *
 * Touche la BASE LOCALE, et elle seule (`@db:5432`, hors production) : ses
 * lignes portent une marque à part et sont effacées à la fin ; ses stands
 * d'essai (dont un ouvert, jamais proposé au retrait sur le site) sont
 * effacés ensuite ; la migration est
 * essayée dans une transaction annulée. Aucun appel à OpenAI : un faux, sur
 * cette machine, refuse chaque image (clé factice) ; aucun courriel.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";

const baseLocale =
  /@db:5432\//.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

/**
 * Un faux OpenAI, sur cette machine : il refuse chaque image au bout d'une
 * seconde. Une création reste donc « en cours » le temps que des demandes
 * lancées ensemble se croisent, comme avec le vrai (une à trois minutes) ;
 * refusée, elle ne coûte rien. Rien ne quitte la machine.
 */
let fauxOpenAI: Server | null = null;
// Avant le premier import d'ia.ts, qui lit la clé et l'adresse à son chargement.
if (baseLocale) {
  fauxOpenAI = createServer((req, res) => {
    req.resume();
    setTimeout(() => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "essai : image refusée" } }));
    }, 1000);
  });
  await new Promise<void>((ok) => fauxOpenAI!.listen(0, "127.0.0.1", ok));
  process.env.OPENAI_API_KEY = "sk-TEST-ORIGINE-factice";
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(fauxOpenAI.address() as AddressInfo).port}/v1`;
}

after(async () => {
  if (!baseLocale) return;
  fauxOpenAI?.close();
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

const MIGRATION_0118 = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../drizzle/0118_ia_origine_stand_ou_site.sql"),
  "utf8",
);

/** Ce qui annule la transaction une fois les vérifications faites. */
class Annuler extends Error {}

const sauf = !baseLocale && "hors de la base locale du conteneur";

test("les ciels étoilés ne sont ni dans la galerie de BO › Affiches IA, ni dans ses chiffres", { skip: sauf }, async () => {
  const { db, schema } = await import("../src/db/client.js");
  const { like } = await import("drizzle-orm");
  const { mountIaRoutes, MODELE_CIEL } = await import("../src/ia.js");
  const g = schema.aiGenerations;
  const marque = `essai-ciel-bo-${Date.now()}`;
  const app = new Hono();
  mountIaRoutes(app);
  const essaisDuMois = async () => {
    const r = await app.request("/admin/ia/stats");
    assert.equal(r.status, 200);
    return ((await r.json()) as { mois: { essais: number } }).mois.essais;
  };
  try {
    const le = new Date("2020-01-01T10:00:00Z");
    await db.insert(g).values([
      { publicId: `${marque}-affiche`, model: "gpt-image-2", size: "1584x2240", status: "prete", createdAt: le },
      { publicId: `${marque}-ciel`, model: MODELE_CIEL, size: "2480x3508", status: "prete", createdAt: le },
    ]);
    const r = await app.request("/admin/ia/generations?depuis=2019-12-31T00:00:00Z&jusqua=2020-01-02T00:00:00Z&limite=200");
    assert.equal(r.status, 200);
    const ids = ((await r.json()) as { lignes: { publicId: string }[] }).lignes.map((l) => l.publicId);
    assert.ok(ids.includes(`${marque}-affiche`), "l'affiche IA est dans la galerie");
    assert.ok(!ids.includes(`${marque}-ciel`), "le ciel n'y est pas");

    // Un ciel de CE mois ne change pas les essais du mois ; une affiche, si.
    const avant = await essaisDuMois();
    await db.insert(g).values({ publicId: `${marque}-ciel-du-mois`, model: MODELE_CIEL, status: "prete" });
    assert.equal(await essaisDuMois(), avant);
    await db.insert(g).values({ publicId: `${marque}-affiche-du-mois`, model: "gpt-image-2", status: "prete" });
    assert.equal(await essaisDuMois(), avant + 1);
  } finally {
    await db.delete(g).where(like(g.publicId, `${marque}-%`));
  }
});

// 30/11 (Alexandra : « enlever le système de code de stand, c'est chiant et
// inutile ! », puis « non laisse l'url comme elle est en fait ») : plus de
// code ; le numéro du stand de l'adresse de la tablette (en-tête X-Stand) fait
// foi, s'il désigne un stand OUVERT et non archivé.
test("stand ou site : le numéro d'un stand ouvert fait foi ; fermé, archivé, inconnu ou ancien code : un visiteur du site", { skip: sauf }, async () => {
  const { db, schema } = await import("../src/db/client.js");
  const { inArray, sql: raw } = await import("drizzle-orm");
  const { origineDeLaDemande } = await import("../src/ia.js");
  const { randomBytes } = await import("node:crypto");
  // La colonne `code` ne sert plus, mais reste unique et obligatoire.
  const interne = () => `TEST-${randomBytes(12).toString("hex")}`;
  const nom = "Essai origine IA (à effacer)";
  // Un stand ouvert, NON archivé (actif: false : jamais proposé au retrait
  // sur le site) ; un fermé ; un archivé.
  const [ouvert] = await db
    .insert(schema.stands)
    .values({ code: interne(), nom, ouvert: true, actif: false })
    .returning({ id: schema.stands.id });
  const [ferme] = await db
    .insert(schema.stands)
    .values({ code: interne(), nom, ouvert: false, actif: false })
    .returning({ id: schema.stands.id });
  const [archive] = await db
    .insert(schema.stands)
    .values({ code: interne(), nom, ouvert: true, actif: false, archivedAt: new Date() })
    .returning({ id: schema.stands.id });
  const ids = [ouvert!.id, ferme!.id, archive!.id];
  const [plus] = await db.select({ n: raw<number>`coalesce(max(id), 0)::int` }).from(schema.stands);
  const inconnu = String((plus?.n ?? 0) + 1000);
  const app = new Hono();
  app.post("/essai-origine", async (c) => c.json(await origineDeLaDemande(c)));
  const demander = async (entetes: Record<string, string>) => {
    const r = await app.request("/essai-origine", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...entetes },
      body: "{}",
    });
    return (await r.json()) as { origine: string; standId: number | null };
  };
  const site = { origine: "site", standId: null };
  try {
    assert.deepEqual(await demander({}), site);
    // Le numéro d'un stand ouvert : la tablette est reconnue, et son stand.
    assert.deepEqual(await demander({ "X-Stand": String(ouvert!.id) }), {
      origine: "stand",
      standId: ouvert!.id,
    });
    // Fermé, archivé, inconnu, aperçu du BO, ancien code court, ancien
    // en-tête : un visiteur du site (la limite des 3 essais s'applique).
    assert.deepEqual(await demander({ "X-Stand": String(ferme!.id) }), site);
    assert.deepEqual(await demander({ "X-Stand": String(archive!.id) }), site);
    assert.deepEqual(await demander({ "X-Stand": inconnu }), site);
    assert.deepEqual(await demander({ "X-Stand": "apercu" }), site);
    assert.deepEqual(await demander({ "X-Stand": "ZZZZZZ" }), site);
    assert.deepEqual(await demander({ "X-Salon-Code": "ZZZZZZ" }), site);
  } finally {
    await db.delete(schema.stands).where(inArray(schema.stands.id, ids));
  }
});

test("3 essais par heure sur le site (08/12) : la 4e demande de l'heure est refusée sans rien écrire ; le stand passe ; les comptes restent justes", { skip: sauf }, async () => {
  const { db, schema } = await import("../src/db/client.js");
  const { and, eq, like, or, sql: raw } = await import("drizzle-orm");
  const { randomBytes } = await import("node:crypto");
  const {
    IA_DIR,
    MODELE_CIEL,
    REPERE_TUILE_MUR,
    ESSAIS_PAR_HEURE_SITE,
    essaisDuJourSurLeSite,
    essaisDeLHeureSurLeSite,
    mountIaRoutes,
  } = await import("../src/ia.js");
  const g = schema.aiGenerations;
  const marque = `essai-quota-${Date.now()}`;
  const panier = `${marque}-panier`;
  const autrePanier = `${marque}-autre-panier`;
  // Une adresse de documentation (RFC 5737) : personne ne l'a.
  const ip = "203.0.113.77";
  const photo = `${marque}.jpg`;
  const [affichePhoto] = await db
    .select({ id: schema.products.id })
    .from(schema.products)
    // Pas l'ancien « Mur de photos », archivé, que /ia/generer ne connaît plus.
    .where(
      and(
        eq(schema.products.aiEnabled, true),
        eq(schema.products.skyEnabled, false),
        raw`${schema.products.status} <> 'archived'`,
      ),
    )
    .orderBy(schema.products.id)
    .limit(1);
  assert.ok(affichePhoto, "une affiche « à partir de votre photo » dans la base locale");
  // La tablette d'un stand OUVERT, non archivé (actif: false : jamais
  // proposé au retrait sur le site).
  const [stand] = await db
    .insert(schema.stands)
    .values({ code: `TEST-${randomBytes(12).toString("hex")}`, nom: "Essai essais de l'heure (à effacer)", ouvert: true, actif: false })
    .returning({ id: schema.stands.id });
  const app = new Hono();
  mountIaRoutes(app);
  try {
    const hier = new Date(Date.now() - 2 * 86_400_000);
    await db.insert(g).values([
      { publicId: `${marque}-1`, cartId: panier, ip, model: "gpt-image-2", status: "prete", origine: "site" },
      { publicId: `${marque}-2`, cartId: panier, ip, model: "gpt-image-2", status: "en_cours", origine: "site" },
      // Ne comptent pas : un échec, une affiche du stand, un ciel, une affiche d'avant-hier.
      { publicId: `${marque}-echec`, cartId: panier, ip, model: "gpt-image-2", status: "echec", origine: "site" },
      { publicId: `${marque}-stand`, cartId: panier, ip, model: "gpt-image-2", status: "prete", origine: "stand" },
      { publicId: `${marque}-ciel`, cartId: panier, ip, model: MODELE_CIEL, status: "prete" },
      { publicId: `${marque}-veille`, cartId: panier, ip, model: "gpt-image-2", status: "prete", origine: "site", createdAt: hier },
    ]);
    assert.equal(await essaisDuJourSurLeSite({ cartId: panier, customerId: null, ip: null }), 2);
    await db.insert(g).values({ publicId: `${marque}-3`, cartId: autrePanier, ip, model: "gpt-image-2", status: "prete", origine: "site" });
    assert.equal(await essaisDuJourSurLeSite({ cartId: `${marque}-neuf`, customerId: null, ip }), 3);

    // L'heure (08/12) : ni une affiche d'il y a 70 minutes, ni la photo d'un
    // mur redessinée seule (une tuile), ni le reste écarté plus haut.
    await db.insert(g).values([
      {
        publicId: `${marque}-avant`, cartId: panier, ip, model: "gpt-image-2", status: "prete", origine: "site",
        createdAt: new Date(Date.now() - 70 * 60_000),
      },
      { publicId: `${marque}-tuile`, cartId: panier, ip, model: "gpt-image-2", status: "prete", origine: "site", prompt: `… ${REPERE_TUILE_MUR} …` },
    ]);
    assert.equal(await essaisDeLHeureSurLeSite({ cartId: panier, customerId: null, ip: null }), 2);
    assert.equal(await essaisDeLHeureSurLeSite({ cartId: `${marque}-neuf`, customerId: null, ip }), 3);
    assert.equal(ESSAIS_PAR_HEURE_SITE, 3);

    // La 4e demande de l'heure, depuis le site (même adresse, autre panier :
    // une fenêtre privée ne remet pas le compteur à zéro) : refusée, sans
    // rien écrire. La photo d'essai n'est pas une image : si la demande
    // passait, la création échouerait ensuite, sans rien appeler.
    await writeFile(resolve(IA_DIR, photo), Buffer.from("photo d'essai"));
    const lignesDe = async (cle: string) =>
      Number((await db.select({ n: raw<number>`count(*)::int` }).from(g).where(eq(g.cartId, cle)))[0]?.n ?? 0);
    const nouveau = `${marque}-fenetre-privee`;
    const r = await app.request("/ia/generer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
      body: JSON.stringify({ productId: affichePhoto!.id, photo, cartId: nouveau }),
    });
    assert.equal(r.status, 429);
    const corps = (await r.json().catch(() => ({}))) as { limiteDeLHeure?: boolean; limite?: number };
    assert.equal(corps.limiteDeLHeure, true);
    assert.equal(corps.limite, 3);
    assert.equal(await lignesDe(nouveau), 0, "un refus n'écrit rien");

    // La tablette d'un stand ouvert, même adresse, même panier : pas de limite.
    const s = await app.request("/ia/generer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, "X-Stand": String(stand!.id) },
      body: JSON.stringify({ productId: affichePhoto!.id, photo, cartId: nouveau }),
    });
    assert.notEqual(s.status, 429);
    const [duStand] = await db.select({ origine: g.origine }).from(g).where(eq(g.cartId, nouveau));
    assert.equal(duStand?.origine, "stand");
  } finally {
    await db.delete(g).where(or(like(g.publicId, `${marque}-%`), like(g.cartId, `${marque}-%`)));
    await db.delete(schema.stands).where(eq(schema.stands.id, stand!.id));
    await rm(resolve(IA_DIR, photo), { force: true });
  }
});

test("0118 : les affiches d'avant prennent l'origine de leur panier ou de leur commande ; sans eux, aucune ; rejouable", { skip: sauf }, async () => {
  const { sql } = await import("../src/db/client.js");
  const s = `${Date.now()}`.slice(-7);
  try {
    await sql.begin(async (tx) => {
      const [stand] = await tx`
        insert into stand (code, nom, ouvert, archived_at)
        values (${`Q${s.slice(-5)}`}, 'Essai 0118 (transaction annulée)', false, now())
        returning id`;
      /** Un panier ou une commande fictive. */
      const commande = async (v: { cle: string; channel: string; status: string; auStand: boolean; standId?: number | null }) => {
        const [o] = await tx`
          insert into "order" (channel, number, status, total_cents, tags, client_order_id, panier_du_stand, stand_id)
          values (${v.channel}::order_channel, ${`ESSAI-${s}-${v.cle}`}, ${v.status}, 2900, '[]'::jsonb,
                  ${`${s}-${v.cle}`}, ${v.auStand}, ${v.standId ?? null})
          returning id`;
        return o!.id as number;
      };
      const affiche = async (cle: string, v: { cartId?: string | null; orderItemId?: number | null }) => {
        await tx`
          insert into ai_generation (public_id, cart_id, order_item_id, model, status)
          values (${`essai-0118-${s}-${cle}`}, ${v.cartId ?? null}, ${v.orderItemId ?? null}, 'gpt-image-2', 'prete')`;
      };
      await commande({ cle: "vente-stand", channel: "salon", status: "paid", auStand: false, standId: stand!.id });
      await commande({ cle: "panier-tablette", channel: "web", status: "draft", auStand: true });
      await commande({ cle: "panier-site", channel: "web", status: "draft", auStand: false });
      const venteParLigne = await commande({ cle: "par-ligne", channel: "salon", status: "paid", auStand: false, standId: stand!.id });
      const [ligne] = await tx`
        insert into order_item (order_id, title, unit_price_cents, quantity)
        values (${venteParLigne}, 'VIEUX MOULIN', 2900, 1) returning id`;
      await affiche("vente-stand", { cartId: `${s}-vente-stand` });
      await affiche("panier-tablette", { cartId: `${s}-panier-tablette` });
      await affiche("panier-site", { cartId: `${s}-panier-site` });
      await affiche("par-ligne", { orderItemId: ligne!.id as number });
      await affiche("sans-panier", { cartId: `${s}-jamais-cree` });

      await tx.unsafe(MIGRATION_0118);
      const lire = async () =>
        Object.fromEntries(
          (
            await tx`
              select public_id, origine, stand_id from ai_generation
              where public_id like ${`essai-0118-${s}-%`}`
          ).map((r) => [String(r.public_id).slice(`essai-0118-${s}-`.length), [r.origine, r.stand_id]]),
        );
      const attendu = {
        "vente-stand": ["stand", stand!.id],
        "panier-tablette": ["stand", null],
        "panier-site": ["site", null],
        "par-ligne": ["stand", stand!.id],
        "sans-panier": [null, null],
      };
      assert.deepEqual(await lire(), attendu);
      // Rejouée, elle ne change rien.
      await tx.unsafe(MIGRATION_0118);
      assert.deepEqual(await lire(), attendu);
      throw new Annuler();
    });
  } catch (e) {
    if (!(e instanceof Annuler)) throw e;
  }
});
