/**
 * Les essais de la règle qui décide si une commande archivée peut être
 * supprimée pour toujours, sans base de données.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/suppression-commande.test.ts
 *
 * La règle (commandes.ts, `motifCommandeAGarder`) : un panier ou une commande
 * jamais payée peut partir ; tout ce qui a été payé, remboursé, facturé,
 * encaissé, expédié ou réglé en carte cadeau reste, jamais supprimé — les
 * pièces comptables se gardent dix ans. Le module ouvre un client de base à
 * son chargement, mais la règle ne s'en sert pas : rien n'est lu ni écrit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { motifCommandeAGarder, type EtatCommandeASupprimer } from "../src/commandes.js";

/** Un panier abandonné, sans rien autour : la seule chose qui puisse partir. */
const panier: EtatCommandeASupprimer = {
  status: "draft",
  invoiceNumber: null,
  remboursements: 0,
  mouvements: 0,
  paiementsAboutis: 0,
  expeditions: 0,
  bordereaux: 0,
  depensesCarteCadeau: 0,
  giftCardCents: 0,
  dernierDeSaSerie: false,
};

test("un panier ou une commande jamais payée peut partir", () => {
  assert.equal(motifCommandeAGarder(panier), null);
  assert.equal(motifCommandeAGarder({ ...panier, status: "pending" }), null);
  assert.equal(motifCommandeAGarder({ ...panier, status: "cancelled" }), null);
  assert.equal(motifCommandeAGarder({ ...panier, status: "voided" }), null);
});

test("une commande payée ne se supprime jamais, vente du stand comprise", () => {
  const motif = motifCommandeAGarder({ ...panier, status: "paid", mouvements: 1 });
  assert.match(motif ?? "", /payée/);
  assert.match(motif ?? "", /dix ans/);
  assert.ok(motifCommandeAGarder({ ...panier, status: "authorized" }));
});

// 08/12 (Alexandra : « autoriser de pouvoir supp une facture, on précise
// juste la loi en confirmation et c'est tout, on bloque pas ») : la facture
// seule ne retient plus rien ; la confirmation du BO rappelle la loi.
test("une facture seule ne retient plus la commande (08/12)", () => {
  assert.equal(motifCommandeAGarder({ ...panier, status: "cancelled", invoiceNumber: "2026-0042" }), null);
  // Payée, elle reste gardée — pour son paiement, pas pour sa facture.
  assert.match(
    motifCommandeAGarder({ ...panier, status: "paid", mouvements: 1, invoiceNumber: "2026-0042" }) ?? "",
    /payée/,
  );
});

test("une commande remboursée reste, même annulée depuis", () => {
  const motif = motifCommandeAGarder({ ...panier, status: "cancelled", remboursements: 1 });
  assert.match(motif ?? "", /remboursée/);
});

test("le moindre mouvement d'argent retient la commande", () => {
  assert.ok(motifCommandeAGarder({ ...panier, status: "cancelled", mouvements: 1 }));
  assert.ok(motifCommandeAGarder({ ...panier, status: "pending", paiementsAboutis: 1 }));
});

test("une carte cadeau dépensée retient la commande", () => {
  assert.match(motifCommandeAGarder({ ...panier, depensesCarteCadeau: 1 }) ?? "", /carte cadeau/);
  assert.match(motifCommandeAGarder({ ...panier, giftCardCents: 500 }) ?? "", /carte cadeau/);
});

test("un colis ou une étiquette retient la commande", () => {
  assert.ok(motifCommandeAGarder({ ...panier, status: "pending", expeditions: 1 }));
  assert.ok(motifCommandeAGarder({ ...panier, status: "pending", bordereaux: 1 }));
});

test("la dernière de sa série attend : son numéro resservirait", () => {
  const motif = motifCommandeAGarder({ ...panier, status: "pending", dernierDeSaSerie: true });
  assert.match(motif ?? "", /dernière commande numérotée/);
});

/*
 * 19/11 : une vente du STAND se supprime, même payée (Alexandra : « on va
 * faire plein de tests, donc faut qu'on puisse supprimer malgré la loi les
 * commandes, et ceux qui paient pas »). Seule une étiquette SendCloud la
 * retient encore (plus la facture depuis le 08/12).
 */
const venteDuStand: EtatCommandeASupprimer = {
  ...panier,
  channel: "salon",
  status: "paid",
  mouvements: 1,
  expeditions: 1,
  dernierDeSaSerie: true,
};

test("une vente du stand part, payée, remise, annulée ou la dernière de sa série", () => {
  assert.equal(motifCommandeAGarder(venteDuStand), null);
  assert.equal(motifCommandeAGarder({ ...venteDuStand, status: "cancelled", mouvements: 2 }), null);
  assert.equal(motifCommandeAGarder({ ...venteDuStand, status: "pending", mouvements: 0 }), null);
});

test("une vente du stand facturée part (08/12), même de test ; étiquetée chez SendCloud, elle est gardée", () => {
  assert.equal(motifCommandeAGarder({ ...venteDuStand, invoiceNumber: "F2026-0003" }), null);
  assert.equal(motifCommandeAGarder({ ...venteDuStand, status: "cancelled", invoiceNumber: "F2026-0003" }), null);
  assert.match(motifCommandeAGarder({ ...venteDuStand, bordereaux: 1 }) ?? "", /SendCloud/);
});

test("une commande du site payée reste gardée (la règle de la loi ne change pas)", () => {
  assert.ok(motifCommandeAGarder({ ...venteDuStand, channel: "web" }));
  assert.ok(motifCommandeAGarder({ ...panier, status: "paid", mouvements: 1 }));
});

test("une vente de stand reprise de Shopify (SHOP-…) n'est jamais supprimable comme une vente de la tablette", () => {
  assert.ok(motifCommandeAGarder({ ...venteDuStand, reprise: true }));
});

test("seule une étiquette SendCloud vivante et réelle retient une vente du stand", () => {
  // Annulée, en échec ou d'essai : une ligne existe, mais elle ne coûte rien.
  assert.equal(motifCommandeAGarder({ ...venteDuStand, bordereaux: 2, bordereauxVivants: 0 }), null);
  assert.match(motifCommandeAGarder({ ...venteDuStand, bordereaux: 1, bordereauxVivants: 1 }) ?? "", /SendCloud/);
});

test("une commande du site avec un paiement en ligne ouvert depuis moins de 48 h est gardée", () => {
  const ouverte = { ...panier, status: "pending", paiementsEnCours: 1 };
  assert.match(motifCommandeAGarder(ouverte) ?? "", /en train de payer/);
  assert.equal(motifCommandeAGarder({ ...ouverte, paiementsEnCours: 0 }), null);
});
