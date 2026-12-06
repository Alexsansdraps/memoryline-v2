/**
 * Les comptes OpenAI du BO (06/12), par les vraies routes — sans jamais
 * appeler OpenAI (l'adresse d'essai ne répond pas).
 *
 * Sur une base JETABLE, avec une APP_SECRET d'essai (recette des tests) :
 *
 *   MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL="$URL" -e APP_SECRET=essai-essai-essai-essai-essai-essai-0123 \
 *     -e OPENAI_BASE_URL=http://127.0.0.1:9 -w /app/apps/api memoryline-api npx tsx --test tests/openai-comptes-base.test.ts
 *
 * Alexandra : « prévoir un compte de sauvetage », « y'a pas 3 comptes hein, c 2
 * et tu peux en ajouter d'autres », « qu'elle mette la clé dedans », « avec un
 * btn "tester la connexion" […] sur chaque compte ». Ce que ces essais gardent :
 *   - les deux comptes de départ, leurs adresses ;
 *   - une clé collée est gardée CHIFFRÉE et ne ressort jamais : seulement ses
 *     4 derniers caractères ; une case vide la garde, « retirer » l'efface ;
 *   - les refus en clair (pas une clé, pas une adresse, compte inconnu) ;
 *   - ajouter un compte, le choisir, ne pas pouvoir supprimer celui qui sert,
 *     supprimer un compte de départ puis le compte ajouté ;
 *   - l'ordre du sauvetage et ce qui compte comme un refus du compte ;
 *   - « Tester la connexion » sans clé, et quand OpenAI ne répond pas.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { Hono } from "hono";
import { eq, gt } from "drizzle-orm";
import { db, schema, sql } from "../src/db/client.js";
import {
  CLE_COMPTE_CHOISI,
  comptesAEssayer,
  mountComptesOpenAI,
  noterRefusDuCompte,
  ordreDesComptes,
  oublierLesComptesLus,
  refusDuCompte,
  type EtatDesComptes,
} from "../src/openai-comptes.js";

// Une base JETABLE, locale : « memoryline_essais » sur db (base vide migrée)
// ou sur db18 (copie de la copie de prod), jamais une autre.
const baseLocale =
  /@db(18)?:5432\/memoryline_essais$/.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

const app = new Hono();
mountComptesOpenAI(app, async () => "gpt-image-essai");
const CLE = "sk-essai-" + "a".repeat(30) + "WXYZ";

async function appel(methode: string, chemin: string, corps?: unknown) {
  const r = await app.request(chemin, {
    method: methode,
    headers: corps ? { "Content-Type": "application/json" } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
  });
  return { status: r.status, json: (await r.json()) as EtatDesComptes & { error?: string; ok?: boolean; message?: string } };
}

after(async () => {
  if (baseLocale) {
    await db.delete(schema.openaiComptes).where(gt(schema.openaiComptes.id, 2));
    await db
      .update(schema.openaiComptes)
      .set({ cleChiffree: null, testeLe: null, testOk: null, testMessage: null, supprime: false });
    await db.delete(schema.settings).where(eq(schema.settings.key, CLE_COMPTE_CHOISI));
  }
  await sql.end();
});

test("ce qui compte comme un refus du compte, et l'ordre du sauvetage", () => {
  assert.equal(refusDuCompte(401, ""), true);
  assert.equal(refusDuCompte(429, '{"error":{"code":"insufficient_quota"}}'), true);
  assert.equal(refusDuCompte(429, '{"error":{"code":"rate_limit_exceeded"}}'), false);
  assert.equal(refusDuCompte(400, '{"error":{"code":"invalid_size"}}'), false);
  assert.equal(refusDuCompte(500, "insufficient_quota"), false);
  const t = 1_000_000;
  assert.deepEqual(ordreDesComptes(2, [1, 2, 3], t), [2, 1, 3]);
  assert.deepEqual(ordreDesComptes(1, [2, 3], t), [2, 3], "le compte choisi sans clé ne sert pas");
  noterRefusDuCompte(2, t);
  assert.deepEqual(ordreDesComptes(2, [1, 2, 3], t + 1), [1, 3, 2], "le refusé passe après les autres");
  assert.deepEqual(ordreDesComptes(2, [1, 2, 3], t + 11 * 60_000), [2, 1, 3], "dix minutes plus tard, il revient");
});

test("les deux comptes de départ, une clé collée, les refus, un compte ajouté puis supprimé", { skip: !baseLocale }, async () => {
  let r = await appel("GET", "/admin/ia/comptes-openai");
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.json.comptes.map((c) => [c.id, c.email]),
    [
      [1, "agence.glowup@gmail.com"],
      [2, "margaux.rd@hotmail.fr"],
    ],
  );
  assert.equal(r.json.chiffrement, true, "APP_SECRET d'essai");
  assert.equal(r.json.ajoutPossible, true);

  // Les refus, en clair.
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 2, cle: "pas une clé" }] });
  assert.equal(r.status, 400);
  assert.match(r.json.error ?? "", /clé OpenAI/);
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 2, email: "pas-une-adresse" }] });
  assert.equal(r.status, 400);
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 99, email: "a@b.fr" }] });
  assert.equal(r.status, 400);

  // Une clé collée : chiffrée en base, jamais rendue.
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 2, email: "margaux.rd@hotmail.fr", cle: CLE }] });
  assert.equal(r.status, 200);
  const deux = r.json.comptes.find((c) => c.id === 2)!;
  assert.equal(deux.source, "bo");
  assert.equal(deux.fin, "WXYZ");
  assert.ok(!JSON.stringify(r.json).includes(CLE), "la clé ne ressort jamais");
  const [ligne] = await db.select().from(schema.openaiComptes).where(eq(schema.openaiComptes.id, 2));
  assert.ok(ligne?.cleChiffree?.startsWith("o1."), "chiffrée en base");
  assert.ok(!ligne!.cleChiffree!.includes(CLE));
  oublierLesComptesLus();
  assert.equal((await comptesAEssayer()).find((c) => c.id === 2)?.cle, CLE, "déchiffrée pour l'appel");

  // Une case vide garde la clé ; l'adresse change.
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 2, email: "autre@exemple.fr", cle: "" }] });
  assert.equal(r.json.comptes.find((c) => c.id === 2)!.fin, "WXYZ");
  assert.equal(r.json.comptes.find((c) => c.id === 2)!.email, "autre@exemple.fr");

  // « Tester la connexion » : OpenAI ne répond pas ici, et c'est dit ; le résultat est gardé.
  const t = await appel("POST", "/admin/ia/comptes-openai/2/tester");
  assert.equal(t.status, 200);
  assert.equal(t.json.ok, false);
  assert.match(t.json.message ?? "", /ne répond pas/);
  r = await appel("GET", "/admin/ia/comptes-openai");
  assert.equal(r.json.comptes.find((c) => c.id === 2)!.test?.ok, false);

  // Un compte de plus, choisi : il ne se supprime pas tant qu'il sert.
  r = await appel("POST", "/admin/ia/comptes-openai");
  assert.deepEqual(
    r.json.comptes.map((c) => c.id),
    [1, 2, 3],
  );
  r = await appel("PUT", "/admin/ia/comptes-openai", { choisi: 3, comptes: [{ id: 3, email: "trois@exemple.fr", cle: CLE }] });
  assert.equal(r.json.choisi, 3);
  let s = await appel("DELETE", "/admin/ia/comptes-openai/3");
  assert.equal(s.status, 400, "celui qui sert reste");
  s = await appel("DELETE", "/admin/ia/comptes-openai/1");
  assert.equal(s.status, 200, "un compte de départ se supprime aussi");
  assert.deepEqual(
    s.json.comptes.map((c) => c.id),
    [2, 3],
  );
  r = await appel("PUT", "/admin/ia/comptes-openai", { choisi: 1 });
  assert.equal(r.status, 400, "un compte supprimé ne se choisit plus");
  r = await appel("PUT", "/admin/ia/comptes-openai", { choisi: 2 });
  s = await appel("DELETE", "/admin/ia/comptes-openai/3");
  assert.equal(s.status, 200);
  assert.deepEqual(
    s.json.comptes.map((c) => c.id),
    [2],
  );
  r = await appel("POST", "/admin/ia/comptes-openai");
  assert.deepEqual(
    r.json.comptes.map((c) => c.id),
    [2, 4],
    "un numéro neuf, jamais celui d'un compte supprimé",
  );

  // « Retirer cette clé », puis un test sans clé.
  r = await appel("PUT", "/admin/ia/comptes-openai", { comptes: [{ id: 2, retirer: true }] });
  assert.equal(r.json.comptes.find((c) => c.id === 2)!.source, null);
  const vide = await appel("POST", "/admin/ia/comptes-openai/2/tester");
  assert.match(vide.json.message ?? "", /Aucune clé/);
});
