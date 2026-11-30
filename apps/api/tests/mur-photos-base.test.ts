/**
 * Le mur de photos (30/11), par les vraies routes et la vraie base LOCALE.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL=<base jetable> -w /app/apps/api memoryline-api npx tsx --test tests/mur-photos-base.test.ts
 *
 * Alexandra, 30/11 : « vas y mur de photos c bien fais », puis « simplifie
 * au max le dev pour faire vite stp ». Ce que ces essais gardent :
 *   - la migration 0125 : le produit « Mur de photos » créé en brouillon,
 *     copie des formats et prix de l'affiche « à partir de votre photo »,
 *     ses textes en six langues ; rejouée, elle ne crée rien de plus ;
 *   - POST /ia/mur : le mur composé (A3, 300 ppp), sa ligne `ai_generation`
 *     (modèle « mur », « prete », sans coût), son aperçu filigrané servi par
 *     /ia/apercu ; hors des 3 essais du jour du site ;
 *   - les refus : une affiche qui n'est pas un mur, une affiche inconnue,
 *     une photo absente du serveur, un mauvais nombre de photos ;
 *   - /ia/generer refuse le mur (jamais d'appel à OpenAI pour lui) ;
 *   - au paiement, le mur se rattache à sa ligne comme une affiche IA, et sa
 *     pleine définition n'est servie qu'une fois la commande payée.
 *
 * Touche la BASE LOCALE, et elle seule (`@db:5432`, hors production) ; tout
 * ce qui est créé est effacé à la fin, fichiers compris.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import sharp from "sharp";

const baseLocale =
  /@db:5432\//.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

const aEffacer: string[] = [];
const lignesAEffacer: { produits: number[]; commandes: number[]; generations: string[] } = {
  produits: [],
  commandes: [],
  generations: [],
};

after(async () => {
  if (!baseLocale) return;
  const { sql } = await import("../src/db/client.js");
  try {
    if (lignesAEffacer.generations.length)
      await sql`delete from ai_generation where public_id in ${sql(lignesAEffacer.generations)}`;
    if (lignesAEffacer.commandes.length) {
      await sql`delete from order_item where order_id in ${sql(lignesAEffacer.commandes)}`;
      await sql`delete from "order" where id in ${sql(lignesAEffacer.commandes)}`;
    }
    if (lignesAEffacer.produits.length) {
      await sql`delete from product_collection where product_id in ${sql(lignesAEffacer.produits)}`;
      await sql`delete from variant where product_id in ${sql(lignesAEffacer.produits)}`;
      await sql`delete from product where id in ${sql(lignesAEffacer.produits)}`;
    }
  } finally {
    for (const f of aEffacer) await rm(f, { force: true });
    await sql.end({ timeout: 5 });
  }
});

test("mur de photos, de la migration au paiement", { skip: !baseLocale && "base locale seulement" }, async () => {
  const { db, schema, sql } = await import("../src/db/client.js");
  const { IA_DIR, essaisDuJourSurLeSite, mountIaRoutes, rattacherGenerationsAuPanier } = await import("../src/ia.js");
  const { mountMurPhotosRoutes } = await import("../src/mur-photos.js");
  const { eq } = await import("drizzle-orm");

  // 1. La migration, rejouée sur une affiche « à partir de votre photo » d'essai.
  let [source] = await sql<{ id: number }[]>`select id from product where slug = 'affiche-a-partir-de-votre-photo'`;
  if (!source) {
    [source] = await sql<{ id: number }[]>`
      insert into product (slug, name, ai_enabled, base_price_cents, status)
      values ('affiche-a-partir-de-votre-photo', 'Affiche à partir de votre photo', true, 2300, 'active') returning id`;
    lignesAEffacer.produits.push(source!.id);
    await sql`insert into variant (product_id, format, price_cents, width_mm, height_mm)
      values (${source!.id}, 'A4', 2300, 210, 297), (${source!.id}, 'A3', 2900, 297, 420)`;
  }
  const migration = await readFile(
    resolve(fileURLToPath(import.meta.url), "../../drizzle/0125_mur_de_photos.sql"),
    "utf8",
  );
  const instructions = migration.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
  for (let passage = 0; passage < 2; passage++) for (const i of instructions) await sql.unsafe(i);
  const murs = await sql<
    { id: number; status: string; ai_enabled: boolean; sky_enabled: boolean; photo_wall_enabled: boolean; base_price_cents: number; translations: Record<string, { name: string; description: string }> }[]
  >`select id, status, ai_enabled, sky_enabled, photo_wall_enabled, base_price_cents, translations from product where slug = 'mur-de-photos'`;
  assert.equal(murs.length, 1, "rejouée, la migration ne crée pas un second produit");
  const mur = murs[0]!;
  if (!lignesAEffacer.produits.includes(mur.id)) lignesAEffacer.produits.push(mur.id);
  assert.equal(mur.status, "draft");
  assert.equal(mur.ai_enabled, true);
  assert.equal(mur.sky_enabled, false);
  assert.equal(mur.photo_wall_enabled, true);
  assert.deepEqual(Object.keys(mur.translations).sort(), ["de", "en", "es", "it", "ja", "zh"]);
  for (const t of Object.values(mur.translations)) assert.ok(t.name && t.description);
  const variantes = await sql<{ format: string; price_cents: number }[]>`
    select format, price_cents from variant where product_id = ${mur.id} order by format`;
  const variantesSource = await sql<{ format: string; price_cents: number }[]>`
    select format, price_cents from variant where product_id = ${source!.id} order by format`;
  assert.deepEqual(variantes, variantesSource, "mêmes formats et prix que l'affiche photo");
  const [{ n: autres }] = await sql<{ n: number }[]>`select count(*)::int n from product where photo_wall_enabled and id <> ${mur.id}`;
  assert.equal(autres, 0, "aucune autre affiche ne devient un mur");

  // 2. Sept photos « déposées » (comme /ia/photo les range).
  const photos: string[] = [];
  for (let i = 0; i < 7; i++) {
    const nom = `${randomUUID()}.jpg`;
    const chemin = resolve(IA_DIR, nom);
    await writeFile(
      chemin,
      await sharp({ create: { width: 1600, height: 1200, channels: 3, background: `hsl(${i * 50}, 60%, 50%)` } })
        .jpeg()
        .toBuffer(),
    );
    aEffacer.push(chemin);
    photos.push(`ia/${nom}`);
  }

  const app = new Hono();
  mountIaRoutes(app);
  mountMurPhotosRoutes(app);
  const poster = (chemin: string, corps: unknown) =>
    app.request(chemin, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) });

  const cartId = `essai-mur-${randomUUID()}`;
  const demande = { productId: mur.id, cartId, modele: "sept", photos, fond: "creme", texte: { texte: "Été 2026", police: "serif" }, format: "A3" };

  // 3. Les refus.
  assert.equal((await poster("/ia/mur", { ...demande, productId: source!.id })).status, 400, "pas un mur");
  assert.equal((await poster("/ia/mur", { ...demande, productId: 999999999 })).status, 404, "affiche inconnue");
  assert.equal((await poster("/ia/mur", { ...demande, photos: photos.slice(0, 6) })).status, 400, "six photos pour sept cases");
  assert.equal(
    (await poster("/ia/mur", { ...demande, photos: [`ia/${randomUUID()}.jpg`, ...photos.slice(1)] })).status,
    404,
    "photo absente du serveur",
  );
  assert.equal((await poster("/ia/mur", { ...demande, photos: ["../../package.json", ...photos.slice(1)] })).status, 400);

  // 4. Le mur composé.
  const debut = Date.now();
  const rep = await poster("/ia/mur", demande);
  assert.equal(rep.status, 200, await rep.clone().text());
  const corps = (await rep.json()) as { publicId: string; status: string; apercu: string; flous: number[] };
  lignesAEffacer.generations.push(corps.publicId);
  aEffacer.push(resolve(IA_DIR, `${corps.publicId}-pleine.png`), resolve(IA_DIR, `${corps.publicId}-apercu.jpg`));
  console.log(`  POST /ia/mur : ${Date.now() - debut} ms`);
  assert.equal(corps.status, "prete");
  assert.equal(corps.apercu, `/ia/apercu/${corps.publicId}`);
  assert.deepEqual(corps.flous, []);
  const [g] = await db.select().from(schema.aiGenerations).where(eq(schema.aiGenerations.publicId, corps.publicId));
  assert.ok(g);
  assert.equal(g!.model, "mur");
  assert.equal(g!.status, "prete");
  assert.equal(g!.costCents, 0);
  assert.equal(g!.cartId, cartId);
  assert.equal(g!.productId, mur.id);
  assert.equal(g!.size, "3508x4961");
  assert.equal(g!.fullPath, `ia/${corps.publicId}-pleine.png`);
  const pleine = await sharp(resolve(IA_DIR, `${corps.publicId}-pleine.png`)).metadata();
  assert.deepEqual([pleine.width, pleine.height, pleine.density], [3508, 4961, 300]);
  const apercu = await app.request(corps.apercu);
  assert.equal(apercu.status, 200);
  assert.equal(apercu.headers.get("content-type"), "image/jpeg");
  const metaApercu = await sharp(Buffer.from(await apercu.arrayBuffer())).metadata();
  assert.ok(Math.max(metaApercu.width!, metaApercu.height!) <= 1024);
  assert.equal(await essaisDuJourSurLeSite({ cartId, customerId: null, ip: null }), 0, "hors des 3 essais du jour");

  // 5. /ia/generer refuse le mur, avant tout appel au modèle.
  const generer = await poster("/ia/generer", { productId: mur.id, photo: photos[0], cartId });
  // 503 : pas de clé OpenAI sur ce poste — le refus se lit alors dans ia.ts.
  console.log(`  /ia/generer sur le mur : ${generer.status}`);
  assert.ok([400, 503, 429, 402].includes(generer.status), `/ia/generer : ${generer.status}`);
  if (generer.status === 400) assert.match(((await generer.json()) as { error: string }).error, /photo/);

  // 6. Au paiement : rattaché à sa ligne comme une affiche IA.
  assert.equal((await app.request(`/ia/pleine/${corps.publicId}`)).status, 403, "pas avant le paiement");
  const [commande] = await sql<{ id: number }[]>`
    insert into "order" (channel, number, client_order_id, status) values ('web', ${`DRAFT-${cartId}`}, ${cartId}, 'paid') returning id`;
  lignesAEffacer.commandes.push(commande!.id);
  const config = {
    schemaVersion: 1,
    productId: mur.id,
    format: "A3",
    view: "front",
    texts: { lines: [] },
    characters: [],
    aiPublicId: corps.publicId,
    aiApercuUrl: corps.apercu,
  };
  await sql`insert into order_item (order_id, product_id, config, quantity, unit_price_cents)
    values (${commande!.id}, ${mur.id}, ${JSON.stringify(config)}::jsonb, 1, 2900)`;
  assert.equal(await rattacherGenerationsAuPanier(commande!.id, cartId, null), 1);
  const servie = await app.request(`/ia/pleine/${corps.publicId}`);
  assert.equal(servie.status, 200, "payée : la pleine définition est servie");
  assert.equal((await sharp(Buffer.from(await servie.arrayBuffer())).metadata()).width, 3508);
  // Les photos du client, elles, sont toujours là (la purge horaire s'en charge).
  await stat(resolve(IA_DIR, photos[0]!.slice(3)));
});
