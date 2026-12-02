/**
 * Le montage passé en style Memory Line (02/12, Alexandra : « Montage, puis
 * IA sur le tout », « juste la plaque entière ») : la consigne propre au
 * montage, qui suit celle de la boutique. Aucun appel au modèle ici.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { REPERE_MUR_STYLISE, consigneDuMur } from "../src/ia.js";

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
