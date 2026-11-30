/**
 * Le courrier des nouveautés après chaque mise en ligne, sans base ni envoi réel.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/nouveautes.test.ts
 *
 * 30/11, Alexandra : « fais un petit fix qui envoie un mail à margaux à chaque
 * mise en ligne avec les nouveautés expliquées pour une personne pas dans le
 * dev ». La base et l'envoi sont simulés : `envoyerLesNouveautes` reçoit tout.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Courrier } from "../src/mail.js";
import {
  adresseDeLaBoutique,
  courrierNouveautes,
  dateDuFichier,
  envoyerLesNouveautes,
  estMarqueEnvoye,
  fichiersEnAttente,
  lireDejaEnvoyes,
  type OutilsNouveautes,
} from "../src/nouveautes.js";

const MD = `# Les nouveautés du 30 novembre

Bonjour Margaux,

## Des vidéos sur la tablette

Pour les mettre : back-office › Ventes stand › **Vidéos de la tablette**.
- « Votre ciel étoilé en 3 gestes »
- « Votre photo en affiche » <b>
`;

/** Base et envoi simulés : `envoyes` reçoit chaque courrier, `notes` la liste en base. */
function outils(o: {
  fichiers: Record<string, string>;
  deja?: string[];
  reussit?: (c: Courrier) => boolean;
  essai?: boolean;
  destinataire?: string;
}) {
  const etat = { notes: [...(o.deja ?? [])], envoyes: [] as Courrier[], journal: [] as string[] };
  const x: OutilsNouveautes = {
    noms: Object.keys(o.fichiers),
    lire: async (n) => o.fichiers[n]!,
    dejaEnvoyes: async () => [...etat.notes],
    noterEnvoyes: async (l) => {
      etat.notes = [...l];
    },
    envoyer: async (c) => {
      etat.envoyes.push(c);
      return o.reussit ? o.reussit(c) : true;
    },
    destinataire: o.destinataire ?? "boutique@exemple.invalid",
    essai: o.essai ?? false,
    journal: (m) => etat.journal.push(m),
  };
  return { x, etat };
}

test("sélection : seuls les fichiers datés pas encore envoyés, du plus ancien au plus récent", () => {
  assert.deepEqual(
    fichiersEnAttente(
      ["2026-12-02-0900.md", "LISEZMOI.md", "2026-11-30-1430.md", "2026-12-01-2100.md", "brouillon.md", "2026-12-01-2100.txt"],
      ["2026-11-30-1430.md"],
    ),
    ["2026-12-01-2100.md", "2026-12-02-0900.md"],
  );
  assert.deepEqual(lireDejaEnvoyes(["a.md", 3, null, "b.md"]), ["a.md", "b.md"]);
  assert.deepEqual(lireDejaEnvoyes("abîmé"), []);
});

test("date du sujet", () => {
  assert.equal(dateDuFichier("2026-11-30-1430.md"), "30 novembre");
  assert.equal(dateDuFichier("2026-12-01-0800.md"), "1er décembre");
});

test("mise en forme : sujet, titre, intertitres, liste, gras, texte échappé, partie texte", () => {
  const c = courrierNouveautes("2026-11-30-1430.md", MD, "boutique@exemple.invalid");
  assert.equal(c.subject, "Memory Line : les nouveautés du 30 novembre");
  assert.equal(c.to, "boutique@exemple.invalid");
  assert.match(c.html, /<h1[^>]*>Les nouveautés du 30 novembre<\/h1>/);
  assert.match(c.html, /<h2[^>]*>Des vidéos sur la tablette<\/h2>/);
  assert.match(c.html, /<strong>Vidéos de la tablette<\/strong>/);
  assert.equal((c.html.match(/<li/g) ?? []).length, 2);
  assert.ok(c.html.includes("&lt;b&gt;"), "le texte du fichier est échappé");
  assert.ok(!c.html.includes("# "), "pas de dièse de Markdown qui traîne");
  // L'habillage des autres courriers de la boutique (mail.ts, gabarit).
  assert.ok(c.html.startsWith("<!doctype html>"));
  assert.ok(c.text?.startsWith("LES NOUVEAUTÉS DU 30 NOVEMBRE"));
  assert.ok(c.text?.includes("• « Votre ciel étoilé en 3 gestes »"));
  assert.ok(!c.text?.includes("**"));
});

test("envoi : chaque fichier en attente part, puis il est noté ; une seconde fois, rien", async () => {
  const { x, etat } = outils({
    fichiers: { "2026-11-30-1430.md": MD, "2026-12-01-2100.md": "# Autre\n\nTexte." },
  });
  const b = await envoyerLesNouveautes(x);
  assert.deepEqual(b.envoyes, ["2026-11-30-1430.md", "2026-12-01-2100.md"]);
  assert.equal(etat.envoyes.length, 2);
  assert.deepEqual(etat.notes, ["2026-11-30-1430.md", "2026-12-01-2100.md"]);
  const encore = await envoyerLesNouveautes(x);
  assert.deepEqual(encore.envoyes, []);
  assert.equal(etat.envoyes.length, 2);
  assert.ok(etat.journal.includes("Nouveautés : rien à envoyer."));
});

test("un envoi raté n'est PAS noté : il repartira la fois suivante", async () => {
  const { x, etat } = outils({
    fichiers: { "2026-11-30-1430.md": MD, "2026-12-01-2100.md": "# Autre" },
    deja: ["2026-11-01-1000.md"],
    reussit: (c) => !c.subject.includes("30 novembre"),
  });
  const b = await envoyerLesNouveautes(x);
  assert.deepEqual(b.rates, ["2026-11-30-1430.md"]);
  assert.deepEqual(b.envoyes, ["2026-12-01-2100.md"]);
  assert.deepEqual(etat.notes, ["2026-11-01-1000.md", "2026-12-01-2100.md"]);
});

test("--essai : rien n'est envoyé ni noté, le courrier est montré", async () => {
  const { x, etat } = outils({ fichiers: { "2026-11-30-1430.md": MD }, essai: true });
  const b = await envoyerLesNouveautes(x);
  assert.equal(etat.envoyes.length, 0);
  assert.deepEqual(etat.notes, []);
  assert.equal(b.apercus.length, 1);
  assert.equal(b.apercus[0]!.subject, "Memory Line : les nouveautés du 30 novembre");
});

test("un fichier marqué « envoyé » en tête est sauté, sans envoi ni note", async () => {
  const marque = `<!-- envoyé : 2026-11-30 -->\n${MD}`;
  assert.ok(estMarqueEnvoye(marque));
  assert.ok(estMarqueEnvoye("﻿<!--envoye: 2026-11-30-->\n# T"));
  assert.ok(!estMarqueEnvoye(MD));
  assert.ok(!estMarqueEnvoye(`# T\n\n<!-- envoyé : 2026-11-30 -->`), "la marque compte en tête seulement");
  const { x, etat } = outils({ fichiers: { "2026-11-30-1430.md": marque, "2026-12-01-2100.md": "# Autre" } });
  const b = await envoyerLesNouveautes(x);
  assert.deepEqual(b.envoyes, ["2026-12-01-2100.md"]);
  assert.equal(etat.envoyes.length, 1);
  assert.deepEqual(etat.notes, ["2026-12-01-2100.md"]);
  // Et le commentaire ne s'affiche jamais s'il était envoyé quand même.
  assert.ok(!courrierNouveautes("2026-11-30-1430.md", marque, "a@b.c").html.includes("envoyé : 2026"));
});

test("sans adresse de la boutique : rien ne part, rien n'est noté", async () => {
  const { x, etat } = outils({ fichiers: { "2026-11-30-1430.md": MD }, destinataire: "" });
  const b = await envoyerLesNouveautes(x);
  assert.equal(etat.envoyes.length, 0);
  assert.deepEqual(etat.notes, []);
  assert.deepEqual(b.rates, ["2026-11-30-1430.md"]);
});

test("l'adresse de la boutique : MAIL_BOUTIQUE d'abord, comme les autres alertes", () => {
  assert.equal(
    adresseDeLaBoutique({ MAIL_BOUTIQUE: "Boutique <b@exemple.invalid>", CONTACT_TO: "c@exemple.invalid" }),
    "b@exemple.invalid",
  );
  assert.equal(adresseDeLaBoutique({ CONTACT_TO: "c@exemple.invalid" }), "c@exemple.invalid");
  assert.equal(adresseDeLaBoutique({}), "");
});

// 30/11, relecture : un fichier déjà envoyé à la main (marque « envoyé ») ne
// compte pas comme raté quand aucune adresse n'est réglée.
test("sans adresse : un fichier marqué « envoyé » n'est pas un raté", async () => {
  const { x, etat } = outils({
    fichiers: { "2026-11-30-1430.md": `<!-- envoyé : 2026-11-30 -->\n${MD}` },
    destinataire: "",
  });
  const b = await envoyerLesNouveautes(x);
  assert.equal(etat.envoyes.length, 0);
  assert.deepEqual(b.rates, []);
});
