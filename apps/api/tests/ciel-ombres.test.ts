/**
 * Les ombres du ciel étoilé comme les autres personnages (01/12, Alexandra :
 * « on peut déplacer les personnages […] à la souris et au doigt SUR LA MÊME
 * LIGNE seulement, pas de haut et bas », « même si ça se chevauche », un
 * curseur de taille sous chaque ombre, une ombre ajoutée jamais posée sur une
 * autre) et le dessin jamais glissé sous la bande des personnages. Sans base.
 *
 *   npx tsx --test tests/ciel-ombres.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

process.env.DATABASE_URL ??= "postgres://essai:essai@127.0.0.1:1/essai";
const ciel = await import("../src/ciel.ts");
const {
  svgDuCiel,
  svgDuSigne,
  lireReglagesCiel,
  boitesDesSilhouettes,
  dispositionDuCiel,
  positionDessinBornee,
  basDeLaPlace,
  LARGEUR_CIEL,
  HAUTEUR_CIEL,
} = ciel;

const T = new Date(Date.UTC(2025, 5, 14, 21, 10));
const regl = (b: Record<string, unknown>) => {
  const r = lireReglagesCiel(b);
  assert.ok(r.ok, JSON.stringify(r));
  return r.reglages;
};
const refus = (b: Record<string, unknown>) => assert.equal(lireReglagesCiel(b).ok, false, JSON.stringify(b));
/** Les ombres posées dans le SVG : translate(x y) et l'échelle (sans le signe du miroir). */
const poses = (svg: string) =>
  [
    ...(svg.match(/<g fill="[^"]*" data-silhouettes="1">(.*?)<\/g>/)?.[1] ?? "").matchAll(
      /<path transform="translate\((-?[\d.]+) (-?[\d.]+)\) scale\((-?[\d.]+)(?: [\d.]+)?\)"/g,
    ),
  ].map((m) => ({ tx: Number(m[1]), ty: Number(m[2]), s: Math.abs(Number(m[3])) }));
const milieu = (b: { x0: number; x1: number }) => (b.x0 + b.x1) / 2;
const chevauchent = (a: { x0: number; x1: number }, b: { x0: number; x1: number }) => a.x0 < b.x1 - 1e-4 && a.x1 > b.x0 + 1e-4;

/*
 * Les cas de l'empreinte : leurs SHA-256 ont été relevés sur le code d'AVANT
 * les ombres déplaçables (main à 7573556, 01/12). Un ciel déjà créé, qui n'a
 * ni place ni taille par scène, doit se redessiner au caractère près.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function cas(m: any): [string, string][] {
  const t = new Date(Date.UTC(2025, 5, 14, 21, 10));
  const noel = new Date("2024-12-24T22:59:00Z");
  const quatre = ["couple", "enfant-sur-epaules", "chien", "femme-cheveux-longs"];
  const huit = [
    "femme-ondulee", "homme-court", "couple-homme-femme", "famille-quatre",
    "femme-chien", "homme-cheval", "parents-trois-enfants", "fillette-couettes",
  ];
  const signe = (r: Record<string, unknown>) => ({ style: "signe", texte: "bas", signes: [], dates: [], silhouettes: [], langue: "fr", ...r });
  return [
    ["nuit, deux scènes, mise en page centrée", m.svgDuCiel(47.75, 7.34, t, undefined, { silhouettes: ["femme-ondulee", "couple-homme-femme"], hauteurTexte: 0.12 })],
    ["nuit, texte en bas, ville, mise en page d'avant", m.svgDuCiel(47.75, 7.34, t, m.THEMES_CIEL_DE_BASE[2], { ville: "Mulhouse", texte: "bas", silhouettes: quatre })],
    ["nuit, texte en haut, mise en page d'avant", m.svgDuCiel(48.85, 2.35, noel, m.THEMES_CIEL_DE_BASE[4], { ville: "Paris", silhouettes: ["famille-quatre", "femme-chien:m"] })],
    ["nuit, huit scènes, grande taille, dessin déplacé", m.svgDuCiel(48.85, 2.35, noel, undefined, { silhouettes: huit, hauteurTexte: 0.1, echelleSilhouettes: 1.3, positionDessin: { x: 0.42, y: 0.38 } })],
    ["nuit, petite taille d'avant", m.svgDuCiel(47.75, 7.34, t, undefined, { silhouettes: ["homme-cheval", "femme-cheval-couche:m"], hauteurTexte: 0.05, tailleSilhouettes: "s" })],
    ["signe, texte en haut, sous la date", m.svgDuSigne(signe({ texte: "haut", signes: ["Sco"], dates: ["1990-11-02"], silhouettes: quatre }))],
    ["signe, mise en page centrée", m.svgDuSigne(signe({ signes: ["Vir"], dates: ["2019-09-05"], silhouettes: ["maman-deux-filles", "femme-lapin"], hauteurTexte: 0.14, echelleSilhouettes: 0.85 }))],
    ["couple, paysage", m.svgDuSigne(signe({ style: "couple", signes: ["Psc", "Vir"], dates: ["1995-02-26", "1998-09-11"], silhouettes: ["couple-frises", "chien"], hauteurTexte: 0.1 }))],
    ["libre, texte en bas, grande taille d'avant", m.svgDuSigne(signe({ style: "libre", signes: ["Leo"], silhouettes: quatre, tailleSilhouettes: "l" }))],
  ];
}
const EMPREINTES_D_AVANT: Record<string, string> = {
  "nuit, deux scènes, mise en page centrée": "a3a7e7fc514b2bae9a0f4cf1e08c0eecc49b780c39d9fd5ca121dcdd1f78a498",
  "nuit, texte en bas, ville, mise en page d'avant": "c2f496650615f72f8317172d226749438153b28a78495780c9098358fbf44c55",
  "nuit, texte en haut, mise en page d'avant": "effa3abe6491dbc08902415562de09c352cd073a28042fac979e4b0e56ad8f45",
  "nuit, huit scènes, grande taille, dessin déplacé": "fdc60981409aaed5c046d6d3a56f082b067e6e5daf51ca9d13728d4d3a258d55",
  "nuit, petite taille d'avant": "30ce4e3d4e668e0f6704446551b1804b0d0f27d87f1ea98acd708870c2222d23",
  "signe, texte en haut, sous la date": "069346e04476a0978f5e35c8ee839f410422f3928b468928e2f25aaccbeeebaa",
  "signe, mise en page centrée": "044c74bc05c64b4fd3e757277f9037f1bb828a0d6baafdd98326fc5a2da1b81c",
  "couple, paysage": "a85ffd7be079ee3d93c1dcec16898636c7e788f40f63a73d32b8e7cb32790ff9",
  "libre, texte en bas, grande taille d'avant": "d683f0530c52561fd4600eb55983740b1735a057f0e1ae8e05ba48ba8c84797d",
};

test("absent = rendu identique : un ciel sans place ni taille par scène se redessine au caractère près (01/12)", () => {
  for (const [nom, svg] of cas(ciel)) {
    assert.equal(createHash("sha256").update(svg).digest("hex"), EMPREINTES_D_AVANT[nom], nom);
  }
  // Des cases vides, ou à la taille 1, ne changent rien non plus.
  const base = { silhouettes: ["femme-ondulee", "couple-homme-femme:m", "chien"], hauteurTexte: 0.12 };
  const ref = svgDuCiel(47.75, 7.34, T, undefined, base);
  assert.equal(svgDuCiel(47.75, 7.34, T, undefined, { ...base, placesSilhouettes: [null, null, null] }), ref);
  assert.equal(svgDuCiel(47.75, 7.34, T, undefined, { ...base, echellesSilhouettes: [1, null, 1] }), ref);
  assert.equal(svgDuCiel(47.75, 7.34, T, undefined, { ...base, placesSilhouettes: undefined, echellesSilhouettes: undefined }), ref);
  // Lus par lireReglagesCiel, ils ne laissent rien dans les réglages.
  const r = regl({ silhouettes: base.silhouettes, placesSilhouettes: [null, null], echellesSilhouettes: [1, 1, 1] });
  assert.equal("placesSilhouettes" in r, false);
  assert.equal("echellesSilhouettes" in r, false);
});

test("place et taille par scène : lues, alignées sur les personnages gardés ; un champ faux est refusé (01/12)", () => {
  const deux = ["chien", "chat"];
  assert.deepEqual(regl({ silhouettes: deux, placesSilhouettes: [0.2, null] }).placesSilhouettes, [0.2, null]);
  assert.deepEqual(regl({ silhouettes: deux, placesSilhouettes: [0, 1] }).placesSilhouettes, [0, 1]);
  // Plus court : les cases manquantes sont automatiques.
  assert.deepEqual(regl({ silhouettes: deux, placesSilhouettes: [0.3] }).placesSilhouettes, [0.3, null]);
  // Un id inconnu (ignoré) emporte sa case : les autres restent à leur scène.
  const r = regl({ silhouettes: ["montre-le-ciel", "chien", "chat"], placesSilhouettes: [0.1, 0.2, null], echellesSilhouettes: [0.8, null, 1.25] });
  assert.deepEqual(r.silhouettes, deux);
  assert.deepEqual(r.placesSilhouettes, [0.2, null]);
  assert.deepEqual(r.echellesSilhouettes, [null, 1.25]);
  assert.deepEqual(regl({ silhouettes: deux, echellesSilhouettes: [0.7, 1.3] }).echellesSilhouettes, [0.7, 1.3]);
  assert.equal("placesSilhouettes" in regl({ silhouettes: deux, placesSilhouettes: null }), false);
  assert.equal("placesSilhouettes" in regl({ placesSilhouettes: [] }), false);
  // Faux : refusés, jamais corrigés en silence.
  for (const ps of [[1.2], [-0.1], ["0.5"], [Number.NaN], [Number.POSITIVE_INFINITY], [true], [{}], "0.5", { 0: 0.5 }, 0.5, [0.1, 0.2, 0.3]])
    refus({ silhouettes: deux, placesSilhouettes: ps });
  refus({ placesSilhouettes: [0.5] }); // plus de places que de personnages
  for (const es of [[0.69], [1.31], ["1"], [0], [Number.POSITIVE_INFINITY], "1", [1, 1, 1]])
    refus({ silhouettes: deux, echellesSilhouettes: es });
});

test("une scène glissée : son milieu où on l'a lâchée, sur la même ligne ; les autres restent à leur place (01/12)", () => {
  const ids = ["femme-ondulee", "couple-homme-femme", "homme-court"];
  const avant = boitesDesSilhouettes(regl({ silhouettes: ids, hauteurTexte: 0.1 }));
  assert.equal(avant.length, 3);
  const r = regl({ silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: [null, null, 0.9] });
  const apres = boitesDesSilhouettes(r);
  // Les deux autres n'ont pas bougé d'un pixel.
  assert.deepEqual(apres.slice(0, 2), avant.slice(0, 2));
  // La glissée : son milieu à 0,9, la même taille, les pieds toujours au sol.
  assert.ok(Math.abs(milieu(apres[2]!) - 0.9) < 0.0002, JSON.stringify(apres[2]));
  assert.ok(Math.abs(apres[2]!.x1 - apres[2]!.x0 - (avant[2]!.x1 - avant[2]!.x0)) < 0.0002);
  assert.ok(apres[2]!.y1 > 0.89 && apres[2]!.y1 < 0.94, JSON.stringify(apres[2]));
  // L'image et les boîtes : le même calcul.
  const svg = svgDuCiel(47.75, 7.34, T, undefined, { silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: r.placesSilhouettes });
  const p = poses(svg);
  assert.equal(p.length, 3);
  assert.ok(Math.abs(p[2]!.ty / HAUTEUR_CIEL - apres[2]!.y1) < 0.0002);
  // Tout à gauche ou tout à droite : gardée dans la feuille.
  for (const bord of [0, 1]) {
    const b = boitesDesSilhouettes(regl({ silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: [bord, null, null] }))[0]!;
    assert.ok(b.x0 >= -0.0001 && b.x1 <= 1.0001, JSON.stringify(b));
  }
});

test("une ombre ajoutée ne se pose jamais sur une ombre placée : la place libre la plus proche (01/12)", () => {
  const ids = ["femme-ondulee", "homme-court"];
  const auto = boitesDesSilhouettes(regl({ silhouettes: ids, hauteurTexte: 0.1 }));
  // La seconde posée à la main pile là où le groupe met la première : la
  // première, automatique, s'écarte à côté d'elle, sans la toucher.
  const b = boitesDesSilhouettes(regl({ silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: [null, milieu(auto[0]!)] }));
  assert.ok(!chevauchent(b[0]!, b[1]!), JSON.stringify(b));
  assert.ok(Math.abs(milieu(b[1]!) - milieu(auto[0]!)) < 0.0002);
  // Collée au plus près, à l'écart du groupe (6 cm) : à gauche ou à droite.
  const ecart = Math.min(Math.abs(b[1]!.x0 - b[0]!.x1), Math.abs(b[0]!.x0 - b[1]!.x1));
  assert.ok(ecart < 0.02, `écart ${ecart}`);
  // Toutes posées à la main (après un premier glisser), puis une de plus :
  // la nouvelle ne recouvre personne.
  const trois = [...ids, "couple-homme-femme"];
  const c = boitesDesSilhouettes(regl({ silhouettes: trois, hauteurTexte: 0.1, placesSilhouettes: [0.5, 0.62, null] }));
  assert.ok(!chevauchent(c[2]!, c[0]!) && !chevauchent(c[2]!, c[1]!), JSON.stringify(c));
  assert.ok(c[2]!.x0 >= -0.0001 && c[2]!.x1 <= 1.0001);
  // Glissées l'une sur l'autre à la main : le chevauchement est permis.
  const d = boitesDesSilhouettes(regl({ silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: [0.5, 0.52] }));
  assert.ok(chevauchent(d[0]!, d[1]!));
});

test("la taille de chaque scène : son échelle à elle, les pieds au sol ; les autres ne changent pas (01/12)", () => {
  const ids = ["femme-ondulee", "homme-court"];
  const base = { silhouettes: ids, hauteurTexte: 0.1, placesSilhouettes: [0.3, 0.7] };
  const un = poses(svgDuCiel(47.75, 7.34, T, undefined, base));
  const plus = poses(svgDuCiel(47.75, 7.34, T, undefined, { ...base, echellesSilhouettes: [1.2, null] }));
  // Les échelles du SVG sont au dix-millième : à un arrondi près.
  assert.ok(Math.abs(plus[0]!.s - un[0]!.s * 1.2) < 0.0002, `${plus[0]!.s} ${un[0]!.s}`);
  assert.equal(plus[1]!.s, un[1]!.s);
  const bUn = boitesDesSilhouettes(regl(base));
  const bPlus = boitesDesSilhouettes(regl({ ...base, echellesSilhouettes: [1.2, null] }));
  // Plus grande autour de son milieu, la base au même sol.
  assert.ok(Math.abs((bPlus[0]!.x1 - bPlus[0]!.x0) / (bUn[0]!.x1 - bUn[0]!.x0) - 1.2) < 0.01);
  assert.ok(Math.abs(milieu(bPlus[0]!) - 0.3) < 0.0002);
  assert.ok(bPlus[0]!.y0 < bUn[0]!.y0);
  assert.deepEqual(bPlus[1], bUn[1]);
  // Un signe : pareil.
  const signe = regl({ style: "signe", dates: ["1990-11-02"], hauteurTexte: 0.1, silhouettes: ids, echellesSilhouettes: [null, 0.8] });
  const ps = poses(svgDuSigne(signe));
  const ps1 = poses(svgDuSigne({ ...signe, echellesSilhouettes: undefined }));
  assert.ok(Math.abs(ps[1]!.s - ps1[1]!.s * 0.8) < 0.0002, `${ps[1]!.s} ${ps1[1]!.s}`);
  assert.equal(ps[0]!.s, ps1[0]!.s);
});

test("le dessin glissé tout en bas reste au-dessus de la bande des personnages, légende comprise (01/12)", () => {
  const B = basDeLaPlace(true);
  // Le ciel de cette nuit, avec et sans ville : le bas des coordonnées au-dessus de la bande.
  for (const ville of ["", "Mulhouse"]) {
    const { R } = dispositionDuCiel("nuit", "haut", !!ville, true, 0.1);
    const svg = svgDuCiel(47.75, 7.34, T, undefined, { ville, silhouettes: ["chien"], hauteurTexte: 0.1, positionDessin: { x: 0.5, y: 0.98 } });
    const cy = Number(svg.match(/<circle cx="[\d.]+" cy="([\d.]+)" r="[\d.]+" fill="url\(#dome\)"\/>/)?.[1]);
    assert.ok(cy + R + (ville ? 257 : 192) <= B * HAUTEUR_CIEL + 1, `${ville} : ${cy}`);
  }
  // Un signe, un couple (en paysage), un signe sans cercle.
  const bas = (style: "signe" | "couple" | "libre", R: number) => (style === "libre" ? 0.98 * R : R + (style === "couple" ? 12 : 24));
  for (const b of [
    { style: "signe", dates: ["1990-11-02"] },
    { style: "couple", dates: ["1995-02-26", "1998-09-11"] },
    { style: "libre", signes: ["Sco"] },
  ] as const) {
    const r = regl({ ...b, hauteurTexte: 0.1, positionDessin: { x: 0.5, y: 1 } });
    const { R } = dispositionDuCiel(r.style, r.texte, false, false, 0.1);
    const H = r.style === "couple" ? LARGEUR_CIEL : HAUTEUR_CIEL;
    const p = positionDessinBornee(r.style, R, false, r.positionDessin)!;
    assert.ok(p.y * H + bas(r.style, R) <= B * H + 1, `${r.style} : ${p.y}`);
    // L'image prend bien cette place : le même SVG que le dessin posé là.
    assert.equal(svgDuSigne(r), svgDuSigne({ ...r, positionDessin: p }), r.style);
  }
  // Une place qui tient : la même, rien ne change (le même objet).
  const { R } = dispositionDuCiel("nuit", "haut", false, true, 0.1);
  const ici = { x: 0.3, y: 0.4 };
  assert.equal(positionDessinBornee("nuit", R, false, ici), ici);
  assert.equal(positionDessinBornee("nuit", R, false, undefined), undefined);
});
