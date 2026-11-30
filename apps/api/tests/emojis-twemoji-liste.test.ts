/**
 * La liste des emojis imprimables que l'ÉCRAN connaît est-elle celle du
 * PAPIER ? (30/11, chantier « petits défauts du configurateur », A-FAIRE
 * § 0.1 quinquies.) Sans base de données.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/emojis-twemoji-liste.test.ts
 *
 * Le configurateur prévient qu'un emoji tapé ne sera pas imprimé d'après une
 * liste GÉNÉRÉE (packages/configurator/src/components/emojis-twemoji.ts :
 * CODES_TWEMOJI, VERSION_TWEMOJI), tirée du jeu @twemoji/svg de l'API, que
 * pdf.ts lit au moment d'imprimer (fichiersEmojis). Si l'API change de
 * version du jeu sans que la liste soit régénérée, l'écran préviendrait pour
 * des emojis que le papier sait poser, ou se tairait pour d'autres. Cet essai
 * relit le jeu installé EXACTEMENT comme pdf.ts et compare.
 *
 * En cas d'échec : `node travaux/finir-a-faire/configurateur/generer-emojis-twemoji.mjs`
 * (Git Bash, racine du dépôt, avec les node_modules de l'API), puis relancer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import {
  CODES_TWEMOJI,
  VERSION_TWEMOJI,
} from "../../../packages/configurator/src/components/emojis-twemoji.ts";

const paquet = createRequire(import.meta.url).resolve("@twemoji/svg/package.json");
const dossier = dirname(paquet);

/** Le jeu installé, lu comme pdf.ts le lit : sans « .svg », sans les « fe0f ». */
const duPaquet = new Set(
  readdirSync(dossier)
    .filter((nom) => nom.endsWith(".svg"))
    .map((nom) => nom.slice(0, -4).split("-").filter((c) => c !== "fe0f").join("-")),
);
const deLaListe = new Set(CODES_TWEMOJI.split(/\s+/).filter(Boolean));

test("la liste de l'écran vient de la version du jeu installée pour l'impression", () => {
  const version = JSON.parse(readFileSync(paquet, "utf8")).version;
  assert.equal(VERSION_TWEMOJI, version);
});

test("la liste de l'écran a exactement les emojis que l'impression sait poser", () => {
  const manquants = [...duPaquet].filter((c) => !deLaListe.has(c));
  const enTrop = [...deLaListe].filter((c) => !duPaquet.has(c));
  assert.deepEqual(manquants, [], "imprimables, mais signalés à l'écran comme perdus");
  assert.deepEqual(enTrop, [], "signalés imprimables à l'écran, mais absents du jeu");
  assert.equal(deLaListe.size, duPaquet.size);
  // Un garde-fou contre une liste vide ou tronquée : le jeu 15.0 en a 3720.
  assert.ok(deLaListe.size > 3000, `${deLaListe.size} noms seulement`);
});

test("pas de doublon ni de « fe0f » dans la liste générée", () => {
  const brute = CODES_TWEMOJI.split(/\s+/).filter(Boolean);
  assert.equal(brute.length, deLaListe.size, "doublons");
  assert.ok(!brute.some((c) => c.split("-").includes("fe0f")), "un « fe0f » est resté");
});
