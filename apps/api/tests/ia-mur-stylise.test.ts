/**
 * Le montage passé en style Memory Line (02/12, Alexandra : « Montage, puis
 * IA sur le tout », « juste la plaque entière ») : la consigne propre au
 * montage, qui suit celle de la boutique. Aucun appel au modèle ici.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUALITES_PHOTO_MUR,
  REPERE_MUR_STYLISE,
  REPERE_TUILE_MUR,
  consigneDUnePhotoDuMur,
  consigneDuMur,
  coutAttenduDuModele,
  tuilesDeLAffiche,
} from "../src/ia.js";

test("la consigne du montage : le repère, la mise en page gardée, le sens de la page", () => {
  const portrait = consigneDuMur(false);
  const paysage = consigneDuMur(true);
  for (const c of [portrait, paysage]) {
    // Le repère que relit GET /ia/generations (`mur`) pour rouvrir le montage.
    assert.ok(c.includes(REPERE_MUR_STYLISE));
    // La mise en page, les cases, les marges et le contenu de chaque photo.
    assert.match(c, /same number of tiles/);
    assert.match(c, /gaps between tiles, the rounded corners, and the plain margins/);
    assert.match(c, /Each tile is a separate photo/);
    // Ce qui, plus haut, vaut pour une photo seule est explicitement levé.
    assert.match(c, /IGNORE every instruction above about borders, frames, decorative margins/);
    // Pas de texte dessiné : celui du client est posé par-dessus.
    assert.match(c, /Do not add any text/);
  }
  assert.match(portrait, /A3 VERTICAL \(portrait\)/);
  assert.doesNotMatch(portrait, /HORIZONTAL/);
  assert.match(paysage, /A3 HORIZONTAL \(landscape\)/);
  assert.match(paysage, /IGNORE every instruction above about a vertical/);
});

/*
 * 06/12, Alexandra : « on convertisse chaque photo, mais du coup dans un plus
 * petit, une plus petite résolution pour que ce soit moins cher. Et du coup,
 * on pourra bouger le canevas ». Chaque photo du mur part seule au modèle.
 */
test("la consigne d'une photo du mur (06/12) : son repère, jamais celui du montage", () => {
  assert.ok(!REPERE_TUILE_MUR.includes(REPERE_MUR_STYLISE));
  for (const forme of ["portrait", "paysage", "carre"] as const) {
    const c = consigneDUnePhotoDuMur(forme);
    assert.ok(c.includes(REPERE_TUILE_MUR), forme);
    // GET /ia/generations ne la prend pas pour un montage à rouvrir.
    assert.ok(!c.includes(REPERE_MUR_STYLISE), forme);
    assert.match(c, /Keep every person of the photo/);
    assert.match(c, /faces that stay recognisable/);
    assert.match(c, /Fill the WHOLE frame, edge to edge/);
    assert.match(c, /No border, no frame, no margin/);
    assert.match(c, /No text, no letters/);
    // Ce n'est pas une affiche A3 entière : la règle de la boutique est levée.
    assert.match(c, /This is NOT a full A3 poster/);
    assert.match(c, /A3\s+VERTICAL — MANDATORY/);
  }
  assert.match(consigneDUnePhotoDuMur("portrait"), /VERTICAL \(portrait\) image, width:height ratio 2:3/);
  assert.match(consigneDUnePhotoDuMur("paysage"), /HORIZONTAL \(landscape\) image, width:height ratio 3:2/);
  assert.match(consigneDUnePhotoDuMur("carre"), /SQUARE image, width:height ratio 1:1/);
});

test("la consigne du montage entier reste celle du 02/12 (06/12)", () => {
  const c = consigneDuMur(false);
  assert.ok(c.startsWith(`==================================================\n${REPERE_MUR_STYLISE}\n`));
  assert.ok(!c.includes(REPERE_TUILE_MUR));
});

test("le coût d'une photo du mur (06/12) : environ 2,5 c en basse, 6 à 7 c en moyenne, moins qu'une affiche", () => {
  const cout = (q: string) => coutAttenduDuModele("gpt-image-2.5-sunburst", "1024x1536", q)!.cents;
  assert.deepEqual([...QUALITES_PHOTO_MUR], ["low", "medium", "high"]);
  assert.ok(cout("low") >= 2 && cout("low") <= 3, `basse : ${cout("low")} c`);
  assert.ok(cout("medium") >= 6 && cout("medium") <= 7, `moyenne : ${cout("medium")} c`);
  assert.ok(cout("medium") < cout("high"));
  // L'affiche entière du 02/12, en 1584 × 2240 haute : bien plus chère.
  assert.ok(coutAttenduDuModele("gpt-image-2.5-sunburst", "1584x2240", "high")!.cents > cout("high"));
  // La tuile couchée coûte comme la debout ; la carrée, à peine plus (la
  // règle des jetons lui donne une grille plus fine) : le BO annonce
  // 1024 × 1536, « environ ».
  assert.equal(coutAttenduDuModele("gpt-image-2.5-sunburst", "1536x1024", "medium")!.cents, cout("medium"));
  assert.ok(coutAttenduDuModele("gpt-image-2.5-sunburst", "1024x1024", "medium")!.cents <= cout("medium") + 1);
});

test("les tuiles d'une affiche assemblée se relisent dans sa composition (06/12)", () => {
  assert.deepEqual(tuilesDeLAffiche(JSON.stringify({ mur: true, tuiles: ["a", "b", 3] })), ["a", "b"]);
  assert.deepEqual(tuilesDeLAffiche(JSON.stringify({ mur: true, photos: ["x.jpg"] })), []);
  assert.deepEqual(tuilesDeLAffiche("une consigne en texte"), []);
  assert.deepEqual(tuilesDeLAffiche(null), []);
});
