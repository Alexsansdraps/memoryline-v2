/**
 * Le recadrage de l'affiche IA à l'étape 2 (06/12, Alexandra : « l'ajustement
 * doit se faire à l'étape 2 pour IA ») : la lecture du cadrage, la zone
 * découpée et les générations qu'on peut recadrer. Aucune base, aucun appel
 * au modèle ici.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lireCadrage, sourceRecadrable, zoneDuRecadrage } from "../src/ia-recadrage.js";
import { MODELE_CIEL, MODELE_MUR, MODELE_RECADRAGE, REPERE_MUR_STYLISE, REPERE_TUILE_MUR } from "../src/ia.js";

test("lireCadrage : bornes, nombres finis, arrondi à 4 décimales", () => {
  assert.deepEqual(lireCadrage({ x: 0.5, y: 0.5, zoom: 1 }), { x: 0.5, y: 0.5, zoom: 1 });
  assert.deepEqual(lireCadrage({ x: 0.123456, y: 1, zoom: 2.000049 }), { x: 0.1235, y: 1, zoom: 2 });
  assert.equal(lireCadrage({ x: 0.5, y: 0.5, zoom: 0.99 }), null);
  assert.equal(lireCadrage({ x: 0.5, y: 0.5, zoom: 4.01 }), null);
  assert.equal(lireCadrage({ x: -0.1, y: 0.5, zoom: 1 }), null);
  assert.equal(lireCadrage({ x: 0.5, y: 1.1, zoom: 1 }), null);
  assert.equal(lireCadrage({ x: Number.NaN, y: 0.5, zoom: 1 }), null);
  assert.equal(lireCadrage({ x: "0.5", y: 0.5, zoom: 1 }), null);
  assert.equal(lireCadrage(null), null);
});

test("zoom 1 au centre sur 1024 × 1536 portrait : 1024 × 1448 centrée, comme l'impression", () => {
  const z = zoneDuRecadrage(1024, 1536, "portrait", { x: 0.5, y: 0.5, zoom: 1 });
  assert.deepEqual(z, { left: 0, top: 44, width: 1024, height: 1448, sortieL: 1024, sortieH: 1448 });
});

test("zoom 2 dans les coins : la zone reste dans l'image", () => {
  const haut = zoneDuRecadrage(1024, 1536, "portrait", { x: 0, y: 0, zoom: 2 });
  assert.deepEqual(haut, { left: 0, top: 0, width: 512, height: 724, sortieL: 1024, sortieH: 1448 });
  const bas = zoneDuRecadrage(1024, 1536, "portrait", { x: 1, y: 1, zoom: 2 });
  assert.equal(bas.left + bas.width, 1024);
  assert.equal(bas.top + bas.height, 1536);
});

test("paysage sur 1536 × 1024 : 1448 × 1024 centrée", () => {
  const z = zoneDuRecadrage(1536, 1024, "paysage", { x: 0.5, y: 0.5, zoom: 1 });
  assert.deepEqual(z, { left: 44, top: 0, width: 1448, height: 1024, sortieL: 1448, sortieH: 1024 });
  const zoome = zoneDuRecadrage(1536, 1024, "paysage", { x: 0.25, y: 0.5, zoom: 4 });
  assert.equal(zoome.width, 362);
  assert.equal(zoome.height, 256);
  assert.ok(zoome.left >= 0 && zoome.left + zoome.width <= 1536);
});

test("sourceRecadrable : une affiche IA prête de ce produit et de ce panier, rien d'autre", () => {
  const ok = {
    status: "prete",
    productId: 7,
    cartId: "panier",
    model: "gpt-image-1",
    prompt: "une consigne",
    fondId: null,
    fullPath: "ia/x-pleine.png",
  };
  assert.equal(sourceRecadrable(ok, 7, "panier"), true);
  assert.equal(sourceRecadrable({ ...ok, model: MODELE_RECADRAGE, prompt: "{}" }, 7, "panier"), true);
  assert.equal(sourceRecadrable(undefined, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, status: "en_cours" }, 7, "panier"), false);
  assert.equal(sourceRecadrable(ok, 8, "panier"), false);
  assert.equal(sourceRecadrable(ok, 7, "autre"), false);
  assert.equal(sourceRecadrable({ ...ok, cartId: "" }, 7, ""), false);
  assert.equal(sourceRecadrable({ ...ok, fondId: 3 }, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, model: MODELE_CIEL }, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, model: MODELE_MUR }, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, prompt: `x ${REPERE_TUILE_MUR}` }, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, prompt: `x ${REPERE_MUR_STYLISE}` }, 7, "panier"), false);
  assert.equal(sourceRecadrable({ ...ok, fullPath: null }, 7, "panier"), false);
});
