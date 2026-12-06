/**
 * Le mur de photos (30/11) : modèles, lecture de la demande et composition,
 * sans base ni disque.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/mur-photos.test.ts
 *
 * Alexandra, 30/11 : « propose aussi plusieurs photos pour en faire un canva
 * comme insta les gens choisissent leur modèle », « vas y mur de photos c
 * bien fais », puis « simplifie au max le dev pour faire vite stp ».
 * Ce que ces essais gardent :
 *   - chaque modèle couvre sa zone sans trou ni chevauchement, et ses cases
 *     tombent dans la page, marges et espaces respectés ;
 *   - les refus : modèle inconnu, mauvais nombre de photos, nom de photo qui
 *     n'est pas celui d'un dépôt (chemin, photo relayée, pleine définition
 *     d'une autre affiche), cadrage hors de la photo, fond inconnu, texte
 *     trop long ;
 *   - la composition : A3 à 300 ppp, le fond, une photo par case, les coins
 *     arrondis, la ligne de texte dans sa bande, l'avertissement « floue » ;
 *   - la bande des lignes de l'affiche (02/12) : lue et bornée, ignorée avec
 *     la ligne d'avant, laissée vide sous les photos (l'impression y pose
 *     les lignes), sans rien changer à un mur qui n'en a pas ;
 *   - le bloc de photos placé par le client (02/12) : lu strictement, les
 *     photos posées dedans, rien de changé sans lui.
 *
 * Si MUR_SORTIE est donné (dossier), le mur de sept photos d'essai y est
 * écrit en JPEG réduit, pour le regarder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import {
  MURS_EN_MEME_TEMPS,
  aTourDeRole,
  composerMur,
  decoupeAuCentre,
  lireDemandeMur,
  tailleDeLaTuile,
  tuileUtilisable,
} from "../src/mur-photos.js";
import { REPERE_TUILE_MUR } from "../src/ia.js";
import {
  FONDS_MUR,
  MESURES_MUR,
  MODELES_MUR,
  MODELES_MUR_PAR_ID,
  PAGE_MUR,
  PAGE_MUR_PAYSAGE,
  geometrieDuMur,
  modeleDansLeSens,
  pageDuMur,
  pppDansLaCase,
} from "../src/mur-photos-modeles.js";
import { MAX_PHOTOS_SEANCE } from "../src/ia-relais-seance.js";

const uuid = (i: number) => `0000000${i}-1111-4222-8333-444444444444`.slice(-36);
const nomPhoto = (i: number) => `ia/${uuid(i)}.jpg`;

/** Une photo d'essai d'une seule couleur, à la taille voulue. */
const unie = (couleur: string, l = 1600, h = 1200) =>
  sharp({ create: { width: l, height: h, channels: 3, background: couleur } }).jpeg({ quality: 95 }).toBuffer();

/** La couleur d'un pixel de la page composée. */
async function pixel(png: Buffer, x: number, y: number): Promise<[number, number, number]> {
  const { data } = await sharp(png).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return [data[0]!, data[1]!, data[2]!];
}
const hex = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
const proche = (a: number[], b: number[], tol = 12) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);

test("chaque modèle pave sa zone, sans trou ni chevauchement", () => {
  for (const m of MODELES_MUR) {
    assert.equal(m.cases.length, m.nombre, m.id);
    const aire = m.cases.reduce((s, c) => s + c.l * c.h, 0);
    assert.ok(Math.abs(aire - 1) < 1e-9, `${m.id} : aire ${aire}`);
    for (const c of m.cases) {
      assert.ok(c.x >= -1e-9 && c.y >= -1e-9 && c.x + c.l <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, m.id);
    }
    for (let i = 0; i < m.cases.length; i++)
      for (let j = i + 1; j < m.cases.length; j++) {
        const a = m.cases[i]!;
        const b = m.cases[j]!;
        const l = Math.min(a.x + a.l, b.x + b.l) - Math.max(a.x, b.x);
        const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(l <= 1e-9 || h <= 1e-9, `${m.id} : cases ${i} et ${j} se chevauchent`);
      }
  }
});

test("la géométrie : marge, espace entre photos, bande du texte", () => {
  const { largeur, hauteur } = PAGE_MUR;
  const S = Math.min(largeur, hauteur);
  for (const m of MODELES_MUR)
    for (const avecTexte of [false, true]) {
      const g = geometrieDuMur(m, avecTexte, largeur, hauteur);
      const marge = Math.round(MESURES_MUR.marge * S);
      const minX = Math.min(...g.cases.map((c) => c.x));
      const minY = Math.min(...g.cases.map((c) => c.y));
      const maxX = Math.max(...g.cases.map((c) => c.x + c.l));
      const maxY = Math.max(...g.cases.map((c) => c.y + c.h));
      assert.ok(Math.abs(minX - marge) <= 1 && Math.abs(minY - marge) <= 1, `${m.id} : marge haut/gauche`);
      assert.ok(Math.abs(largeur - maxX - marge) <= 1, `${m.id} : marge droite`);
      const bas = hauteur - maxY;
      const attendu = marge + (avecTexte ? Math.round(MESURES_MUR.bandeTexte * S) : 0);
      assert.ok(Math.abs(bas - attendu) <= 2, `${m.id} : marge du bas ${bas} au lieu de ${attendu}`);
      if (avecTexte) {
        assert.ok(g.texte && g.texte.base > maxY && g.texte.base < hauteur - marge / 2, `${m.id} : texte sous les photos`);
      } else assert.equal(g.texte, null);
      // Deux cases voisines de la première rangée : un espace entier entre elles.
      const rangee = g.cases.filter((c) => Math.abs(c.y - minY) <= 1).sort((a, b) => a.x - b.x);
      for (let i = 1; i < rangee.length; i++) {
        const ecart = rangee[i]!.x - (rangee[i - 1]!.x + rangee[i - 1]!.l);
        assert.ok(Math.abs(ecart - MESURES_MUR.espace * S) <= 2, `${m.id} : espace ${ecart}`);
      }
    }
});

test("ppp : une photo de 2048 px sur toute la largeur d'un A3", () => {
  // 2048 px sur 297 mm (11,69 pouces) : 175 ppp.
  assert.equal(pppDansLaCase(2048, PAGE_MUR.largeur, "A3"), 175);
  assert.equal(pppDansLaCase(2048, PAGE_MUR.largeur, "A4"), 248);
});

test("lireDemandeMur : ce qui passe et ce qui est refusé", () => {
  const sept = (photos: unknown[] = [1, 2, 3, 4, 5, 6, 7].map(nomPhoto)) => ({ modele: "sept", photos });
  const ok = lireDemandeMur({ ...sept(), fond: "creme", texte: { texte: "  La famille\u0007 ", police: "caveat" }, format: "A4" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.demande.photos[0], `${uuid(1)}.jpg`);
    assert.equal(ok.demande.fond, "creme");
    assert.deepEqual(ok.demande.texte, { texte: "La famille", police: "caveat" });
    assert.equal(ok.demande.format, "A4");
    assert.equal(ok.demande.cadrages.length, 7);
  }

  assert.equal(lireDemandeMur({ modele: "huit", photos: [] }).ok, false);
  assert.equal(lireDemandeMur(sept([1, 2, 3].map(nomPhoto))).ok, false);
  for (const mauvaise of [
    "../../etc/passwd",
    "ia/../secret.jpg",
    `ia/relais-${uuid(1)}.jpg`,
    `ia/${uuid(1)}-pleine.png`,
    `ia/${uuid(1)}-apercu.jpg`,
    "ia/ABCDEF01-1111-4222-8333-444444444444.jpg",
    42,
  ])
    assert.equal(lireDemandeMur(sept([mauvaise, ...[2, 3, 4, 5, 6, 7].map(nomPhoto)])).ok, false, String(mauvaise));
  for (const cadrage of [
    { x: -0.2, y: 0, l: 0.5, h: 0.5 },
    { x: 0.6, y: 0, l: 0.5, h: 0.5 },
    { x: 0, y: 0, l: 0, h: 0.5 },
    { x: 0, y: 0, l: 0.5, h: "0.5x" },
    { x: 0, y: 0, l: 0.5, h: 0.5, tour: 5 },
  ])
    assert.equal(lireDemandeMur({ ...sept(), cadrages: [cadrage] }).ok, false, JSON.stringify(cadrage));
  assert.equal(lireDemandeMur({ ...sept(), cadrages: new Array(8).fill(null) }).ok, false);
  assert.equal(lireDemandeMur({ ...sept(), fond: "fuchsia" }).ok, false);
  assert.equal(lireDemandeMur({ ...sept(), texte: { texte: "x".repeat(MESURES_MUR.caracteresMax + 1) } }).ok, false);
  // Relecture du 30/11 : ce que les polices d'impression ne dessinent pas
  // (emoji, japonais, chinois) est refusé ; accents, ©, € et « » passent.
  for (const texte of ["Famille 🎄", "Famille ❤️", "家族、2026年夏", "一家人"])
    assert.equal(lireDemandeMur({ ...sept(), texte: { texte } }).ok, false, texte);
  assert.ok(lireDemandeMur({ ...sept(), texte: { texte: "Été « 2026 » — Zoë & Łukasz © 20 €" } }).ok);
  // Un cadrage valide, tourné d'un quart de tour, passe.
  const tourne = lireDemandeMur({ ...sept(), cadrages: [{ x: 0.1, y: 0.1, l: 0.5, h: 0.6, tour: 1 }] });
  assert.ok(tourne.ok && tourne.demande.cadrages[0]?.tour === 1);
});

const COULEURS = ["#c0392b", "#2980b9", "#27ae60", "#8e44ad", "#f39c12", "#16a085", "#d35400", "#f1c40f", "#7f8c8d"];

test("composerMur : A3 à 300 ppp, le fond, une photo par case, les coins arrondis", async () => {
  for (const id of ["deux", "quatre", "six", "sept", "huit", "neuf"]) {
    const m = MODELES_MUR_PAR_ID.get(id)!;
    const lu = lireDemandeMur({ modele: id, photos: COULEURS.slice(0, m.nombre).map((_, i) => nomPhoto(i + 1)), fond: "noir" });
    assert.ok(lu.ok);
    if (!lu.ok) continue;
    const photos = await Promise.all(COULEURS.slice(0, m.nombre).map((c) => unie(c)));
    const r = await composerMur(lu.demande, photos);
    const meta = await sharp(r.png).metadata();
    assert.equal(meta.width, PAGE_MUR.largeur, id);
    assert.equal(meta.height, PAGE_MUR.hauteur, id);
    assert.equal(meta.density, 300, id);
    assert.equal(meta.format, "png", id);
    assert.ok(proche(await pixel(r.png, 5, 5), hex(FONDS_MUR.find((f) => f.id === "noir")!.couleur)), `${id} : fond`);
    const g = geometrieDuMur(m, false, PAGE_MUR.largeur, PAGE_MUR.hauteur);
    for (let i = 0; i < g.cases.length; i++) {
      const c = g.cases[i]!;
      const centre = await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + Math.floor(c.h / 2));
      assert.ok(proche(centre, hex(COULEURS[i]!)), `${id} case ${i} : ${centre} au lieu de ${COULEURS[i]}`);
      // Le coin de la case est arrondi : on y voit le fond.
      assert.ok(proche(await pixel(r.png, c.x + 2, c.y + 2), hex("#121212")), `${id} case ${i} : coin`);
      // Un peu à l'intérieur sur le bord, la photo.
      assert.ok(proche(await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + 2), hex(COULEURS[i]!)), `${id} case ${i} : bord`);
    }
    assert.deepEqual(r.flous, [], id);
  }
});

test("composerMur : la ligne de texte, dans sa bande et entre les marges", async () => {
  const m = MODELES_MUR_PAR_ID.get("quatre")!;
  const photos = await Promise.all(COULEURS.slice(0, 4).map((c) => unie(c)));
  for (const texte of ["Été 2026", "M".repeat(MESURES_MUR.caracteresMax)]) {
    const lu = lireDemandeMur({
      modele: "quatre",
      photos: [1, 2, 3, 4].map(nomPhoto),
      fond: "blanc",
      texte: { texte, police: "serif" },
    });
    assert.ok(lu.ok);
    if (!lu.ok) return;
    const r = await composerMur(lu.demande, photos);
    const g = geometrieDuMur(m, true, PAGE_MUR.largeur, PAGE_MUR.hauteur);
    const basPhotos = Math.max(...g.cases.map((c) => c.y + c.h));
    // La bande du texte, sous les photos.
    const bande = await sharp(r.png)
      .extract({ left: 0, top: basPhotos + 4, width: PAGE_MUR.largeur, height: PAGE_MUR.hauteur - basPhotos - 4 })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = bande.info;
    let encre = 0;
    let gauche = width;
    let droite = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (bande.data[y * width + x]! < 128) {
          encre++;
          gauche = Math.min(gauche, x);
          droite = Math.max(droite, x);
        }
    assert.ok(encre > 1000, `« ${texte.slice(0, 12)} » : du texte dans la bande (${encre} px)`);
    const marge = MESURES_MUR.marge * PAGE_MUR.largeur;
    assert.ok(gauche >= marge * 0.5 && droite <= PAGE_MUR.largeur - marge * 0.5, `« ${texte.slice(0, 12)} » : de ${gauche} à ${droite}, hors des marges`);
  }
});

test("composerMur : la ligne glissée en haut à gauche y est dessinée (30/11)", async () => {
  // 30/11, Alexandra : « faut que le texte soit bougeable aussi en desktop … tout le temps ».
  const quatre = { modele: "quatre", photos: [1, 2, 3, 4].map(nomPhoto) };
  assert.equal(lireDemandeMur({ ...quatre, texte: { texte: "A", x: 1.2 } }).ok, false);
  assert.equal(lireDemandeMur({ ...quatre, texte: { texte: "A", y: "rien" } }).ok, false);
  const photos = await Promise.all(COULEURS.slice(0, 4).map((c) => unie(c)));
  const lu = lireDemandeMur({
    modele: "quatre",
    photos: [1, 2, 3, 4].map(nomPhoto),
    fond: "blanc",
    texte: { texte: "Été", police: "serif", x: 0.25, y: 0.02 },
  });
  assert.ok(lu.ok && lu.demande.texte?.x === 0.25 && lu.demande.texte?.y === 0.02);
  if (!lu.ok) return;
  const r = await composerMur(lu.demande, photos);
  // Dans la marge du haut, à gauche : de l'encre ; à droite : rien.
  const bandeau = (left: number) =>
    sharp(r.png)
      .extract({ left, top: 0, width: Math.round(PAGE_MUR.largeur / 2), height: 150 })
      .greyscale()
      .raw()
      .toBuffer();
  const encre = (b: Buffer) => b.reduce((n, v) => n + (v < 128 ? 1 : 0), 0);
  assert.ok(encre(await bandeau(0)) > 500, "le texte en haut à gauche");
  assert.equal(encre(await bandeau(Math.round(PAGE_MUR.largeur / 2))), 0, "rien en haut à droite");
});

test("la bande des lignes de l'affiche (02/12) : lue, bornée, laissée vide sous les photos", async () => {
  // 02/12, Alexandra : « il faut garder même en mur de photo, la possibilité
  // de mettre plusieurs lignes de texte ». Les lignes partent avec la ligne de
  // panier (texts.lines) ; le mur ne leur garde qu'une bande, sans encre.
  const quatre = { modele: "quatre", photos: [1, 2, 3, 4].map(nomPhoto) };
  const lu = lireDemandeMur({ ...quatre, fond: "blanc", bandeLignes: 0.25 });
  assert.ok(lu.ok && lu.demande.bandeLignes === 0.25 && lu.demande.texte === null);
  // Sans bande, ou une bande nulle : la demande d'avant, au champ près.
  for (const sans of [lireDemandeMur(quatre), lireDemandeMur({ ...quatre, bandeLignes: 0 })])
    assert.ok(sans.ok && !("bandeLignes" in sans.demande));
  for (const mauvaise of [-0.1, MESURES_MUR.bandeLignesMax + 0.01, "large", Infinity])
    assert.equal(lireDemandeMur({ ...quatre, bandeLignes: mauvaise }).ok, false, String(mauvaise));
  // Avec la ligne d'avant, c'est sa bande à elle qui compte.
  const avecLigne = lireDemandeMur({ ...quatre, texte: { texte: "Été" }, bandeLignes: 0.3 });
  assert.ok(avecLigne.ok && avecLigne.demande.texte && !("bandeLignes" in avecLigne.demande));

  // La géométrie : la marge du bas grandit de la bande, et rien sans bande.
  const { largeur, hauteur } = PAGE_MUR;
  const S = Math.min(largeur, hauteur);
  for (const m of MODELES_MUR) {
    assert.deepEqual(geometrieDuMur(m, false, largeur, hauteur, 0), geometrieDuMur(m, false, largeur, hauteur), m.id);
    assert.deepEqual(geometrieDuMur(m, true, largeur, hauteur, 0.3), geometrieDuMur(m, true, largeur, hauteur), m.id);
    const g = geometrieDuMur(m, false, largeur, hauteur, 0.25);
    const bas = hauteur - Math.max(...g.cases.map((c) => c.y + c.h));
    const attendu = Math.round(MESURES_MUR.marge * S) + Math.round(0.25 * S);
    assert.ok(Math.abs(bas - attendu) <= 2, `${m.id} : marge du bas ${bas} au lieu de ${attendu}`);
    assert.equal(g.texte, null, m.id);
  }

  // La composition : les photos dans leurs cases raccourcies, la bande du fond, sans encre.
  if (!lu.ok) return;
  const photos = await Promise.all(COULEURS.slice(0, 4).map((c) => unie(c)));
  const r = await composerMur(lu.demande, photos);
  const g = geometrieDuMur(MODELES_MUR_PAR_ID.get("quatre")!, false, largeur, hauteur, 0.25);
  for (let i = 0; i < g.cases.length; i++) {
    const c = g.cases[i]!;
    assert.ok(proche(await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + Math.floor(c.h / 2)), hex(COULEURS[i]!)), `case ${i}`);
  }
  const basPhotos = Math.max(...g.cases.map((c) => c.y + c.h));
  const bande = await sharp(r.png)
    .extract({ left: 0, top: basPhotos + 4, width: largeur, height: hauteur - basPhotos - 4 })
    .greyscale()
    .raw()
    .toBuffer();
  assert.ok(bande.every((v) => v > 250), "la bande reste du fond, sans encre");
});

test("le bloc de photos placé par le client (02/12) : lu strictement, posé là, rien sans lui", async () => {
  // 02/12, Alexandra : « pouvoir moduler soi-même le "mur" par rapport au blanc, au doigt/souris ».
  const quatre = { modele: "quatre", photos: [1, 2, 3, 4].map(nomPhoto) };
  const zone = { x: 0.2, y: 0.1, l: 0.6, h: 0.5 };
  const lu = lireDemandeMur({ ...quatre, fond: "blanc", zone });
  assert.ok(lu.ok);
  if (!lu.ok) return;
  assert.deepEqual(lu.demande.zone, zone);
  // Sans zone : la demande d'avant, au champ près.
  const sans = lireDemandeMur(quatre);
  assert.ok(sans.ok && !("zone" in sans.demande));
  for (const mauvaise of [
    "large",
    [0.1, 0.1, 0.5, 0.5],
    { x: 0.1, y: 0.1, l: 0.5 },
    { x: "0.1", y: 0.1, l: 0.5, h: 0.5 },
    { x: -0.1, y: 0.1, l: 0.5, h: 0.5 },
    { x: 0.6, y: 0.1, l: 0.5, h: 0.5 },
    { x: 0.1, y: 0.7, l: 0.5, h: 0.5 },
    { x: 0.1, y: 0.1, l: MESURES_MUR.zoneMin / 2, h: 0.5 },
    { x: 0.1, y: 0.1, l: 0.5, h: Number.NaN },
  ])
    assert.equal(lireDemandeMur({ ...quatre, zone: mauvaise }).ok, false, JSON.stringify(mauvaise));

  // La géométrie : les photos couvrent exactement le bloc, à l'arrondi près ;
  // sans bloc, rien ne change.
  const { largeur, hauteur } = PAGE_MUR;
  for (const m of MODELES_MUR) {
    assert.deepEqual(geometrieDuMur(m, false, largeur, hauteur, 0.2, null), geometrieDuMur(m, false, largeur, hauteur, 0.2), m.id);
    const g = geometrieDuMur(m, false, largeur, hauteur, 0.2, zone);
    const minX = Math.min(...g.cases.map((c) => c.x));
    const minY = Math.min(...g.cases.map((c) => c.y));
    const maxX = Math.max(...g.cases.map((c) => c.x + c.l));
    const maxY = Math.max(...g.cases.map((c) => c.y + c.h));
    assert.ok(Math.abs(minX - zone.x * largeur) <= 1 && Math.abs(minY - zone.y * hauteur) <= 1, `${m.id} : haut/gauche`);
    assert.ok(Math.abs(maxX - (zone.x + zone.l) * largeur) <= 1, `${m.id} : droite`);
    assert.ok(Math.abs(maxY - (zone.y + zone.h) * hauteur) <= 1, `${m.id} : bas`);
  }

  // La composition : les photos dans le bloc, le fond tout autour.
  const photos = await Promise.all(COULEURS.slice(0, 4).map((c) => unie(c)));
  const r = await composerMur(lu.demande, photos);
  const g = geometrieDuMur(MODELES_MUR_PAR_ID.get("quatre")!, false, largeur, hauteur, 0, zone);
  for (let i = 0; i < g.cases.length; i++) {
    const c = g.cases[i]!;
    assert.ok(proche(await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + Math.floor(c.h / 2)), hex(COULEURS[i]!)), `case ${i}`);
  }
  const blanc = hex("#ffffff");
  assert.ok(proche(await pixel(r.png, Math.round(0.1 * largeur), Math.round(0.3 * hauteur)), blanc), "à gauche du bloc");
  assert.ok(proche(await pixel(r.png, Math.round(0.5 * largeur), Math.round(0.8 * hauteur)), blanc), "sous le bloc");
});

test("le montage en paysage (02/12) : sens lu strictement, page couchée, cases transposées", async () => {
  // Les modèles de paysage pavent leur zone, comme ceux du portrait.
  for (const m of MODELES_MUR) {
    assert.equal(m.paysage.length, m.nombre, m.id);
    const aire = m.paysage.reduce((s, c) => s + c.l * c.h, 0);
    assert.ok(Math.abs(aire - 1) < 1e-9, `${m.id} : aire ${aire}`);
    // L'ordre de lecture : de haut en bas, puis de gauche à droite.
    for (let i = 1; i < m.paysage.length; i++) {
      const a = m.paysage[i - 1]!;
      const b = m.paysage[i]!;
      assert.ok(a.y < b.y - 1e-9 || (Math.abs(a.y - b.y) < 1e-9 && a.x < b.x), `${m.id} : ordre ${i}`);
    }
  }
  assert.deepEqual(pageDuMur("paysage"), { largeur: PAGE_MUR.hauteur, hauteur: PAGE_MUR.largeur });
  const deux = { modele: "deux", photos: [nomPhoto(1), nomPhoto(2)] };
  // Absent : portrait, comme avant ; une valeur inconnue est refusée.
  const sans = lireDemandeMur(deux);
  assert.ok(sans.ok && sans.demande.sens === "portrait");
  const couche = lireDemandeMur({ ...deux, sens: "paysage" });
  assert.ok(couche.ok && couche.demande.sens === "paysage");
  for (const mauvais of ["Paysage", "landscape", "", 1, true, {}])
    assert.equal(lireDemandeMur({ ...deux, sens: mauvais }).ok, false, JSON.stringify(mauvais));
  if (!couche.ok) return;
  const photos = await Promise.all(COULEURS.slice(0, 2).map((c) => unie(c)));
  const r = await composerMur(couche.demande, photos);
  const { largeur, hauteur } = PAGE_MUR_PAYSAGE;
  assert.equal(r.largeur, largeur);
  assert.equal(r.hauteur, hauteur);
  const meta = await sharp(r.png).metadata();
  assert.equal(meta.width, largeur);
  assert.equal(meta.height, hauteur);
  // Deux photos côte à côte sur la page couchée.
  const g = geometrieDuMur(modeleDansLeSens(MODELES_MUR_PAR_ID.get("deux")!, "paysage"), false, largeur, hauteur);
  assert.ok(g.cases[0]!.x < g.cases[1]!.x && Math.abs(g.cases[0]!.y - g.cases[1]!.y) <= 1);
  for (let i = 0; i < 2; i++) {
    const c = g.cases[i]!;
    assert.ok(proche(await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + Math.floor(c.h / 2)), hex(COULEURS[i]!)), `case ${i}`);
  }
});

test("composerMur : une photo trop petite est signalée « floue »", async () => {
  const lu = lireDemandeMur({ modele: "deux", photos: [nomPhoto(1), nomPhoto(2)], format: "A3" });
  assert.ok(lu.ok);
  if (!lu.ok) return;
  const r = await composerMur(lu.demande, [await unie("#cccccc", 400, 300), await unie("#999999", 2048, 1536)]);
  assert.deepEqual(r.flous, [0]);
});

test("le mur de sept photos d'essai, rendu en JPEG à regarder", async () => {
  // Sept « photos » qui se voient : un dégradé, une forme, un numéro, des
  // tailles et des sens différents (portrait, paysage, carré).
  const tailles: [number, number][] = [[2048, 1365], [1536, 2048], [2048, 2048], [1600, 1200], [1200, 1600], [2048, 1152], [1800, 1350]];
  const photos = await Promise.all(
    tailles.map(([l, h], i) =>
      sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}">` +
            `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${COULEURS[i]}"/><stop offset="1" stop-color="#f6e7c8"/></linearGradient></defs>` +
            `<rect width="${l}" height="${h}" fill="url(#g)"/>` +
            `<circle cx="${l / 2}" cy="${h / 2}" r="${Math.min(l, h) / 4}" fill="#ffffff" fill-opacity="0.55"/>` +
            `<text x="${l / 2}" y="${h / 2 + Math.min(l, h) / 10}" text-anchor="middle" font-family="DM Serif Display" font-size="${Math.min(l, h) / 3.5}" fill="#121212">${i + 1}</text>` +
            `</svg>`,
        ),
      )
        .jpeg({ quality: 90 })
        .toBuffer(),
    ),
  );
  const lu = lireDemandeMur({
    modele: "sept",
    photos: [1, 2, 3, 4, 5, 6, 7].map(nomPhoto),
    // La 2e photo recadrée sur son haut, la 4e tournée d'un quart de tour.
    cadrages: [null, { x: 0, y: 0, l: 1, h: 0.5, tour: 0 }, null, { x: 0, y: 0, l: 1, h: 1, tour: 1 }],
    fond: "blanc",
    texte: { texte: "La famille, été 2026", police: "serif" },
    format: "A3",
  });
  assert.ok(lu.ok);
  if (!lu.ok) return;
  const debut = Date.now();
  const r = await composerMur(lu.demande, photos);
  const duree = Date.now() - debut;
  console.log(`  mur de 7 photos : ${r.largeur} x ${r.hauteur}, ${(r.png.byteLength / 1e6).toFixed(1)} Mo, ${duree} ms, flous : [${r.flous}]`);
  assert.ok(duree < 20_000, `composition en ${duree} ms`);
  if (process.env.MUR_SORTIE) {
    await writeFile(
      join(process.env.MUR_SORTIE, "mur-7-photos.jpg"),
      await sharp(r.png).resize({ height: 1400 }).jpeg({ quality: 80 }).toBuffer(),
    );
  }
});

test("au plus deux murs composés à la fois, les suivants attendent, la file pleine refuse (relecture du 30/11)", async () => {
  let enCours = 0;
  let auPlus = 0;
  const lacher: (() => void)[] = [];
  const travail = () =>
    new Promise<number>((fin) => {
      enCours++;
      auPlus = Math.max(auPlus, enCours);
      lacher.push(() => {
        enCours--;
        fin(1);
      });
    });
  const lances = Array.from({ length: 12 }, () => aTourDeRole(travail));
  const refus = await aTourDeRole(travail); // 2 en cours + 10 en attente : la 13e est refusée
  assert.equal(refus, null);
  let finis = 0;
  lances.forEach((p) => void p.then(() => finis++));
  for (let i = 0; i < 200 && finis < lances.length; i++) {
    await new Promise((r) => setTimeout(r, 5));
    lacher.splice(0).forEach((f) => f());
  }
  const resultats = await Promise.all(lances);
  assert.equal(auPlus, MURS_EN_MEME_TEMPS);
  assert.ok(resultats.every((r) => r?.ok && r.valeur === 1));
  // Tout est rendu : une nouvelle demande passe tout de suite.
  assert.deepEqual(await aTourDeRole(async () => 2), { ok: true, valeur: 2 });
});

test("jusqu'à 9 photos (02/12) : un modèle par nombre de 2 à 9, les anciens inchangés", () => {
  // Alexandra, 02/12 : « max 9 photos ». Un modèle pour chaque nombre, sans
  // case vide ; le téléphone relié en prend autant (ia-relais-seance.ts).
  assert.deepEqual(
    MODELES_MUR.map((m) => m.nombre).sort((a, b) => a - b),
    [2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.equal(MAX_PHOTOS_SEANCE, Math.max(...MODELES_MUR.map((m) => m.nombre)));
  // Les montages existants ne changent pas : les ids d'avant, à leur place.
  assert.deepEqual(
    MODELES_MUR.slice(0, 6).map((m) => m.id),
    ["deux", "trois", "quatre", "cinq", "six", "sept"],
  );
  // Neuf : trois rangées de trois cases égales.
  const neuf = MODELES_MUR_PAR_ID.get("neuf")!;
  for (const c of neuf.cases) {
    assert.ok(Math.abs(c.l - 1 / 3) < 1e-9 && Math.abs(c.h - 1 / 3) < 1e-9);
  }
  const lu = lireDemandeMur({ modele: "neuf", photos: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(nomPhoto) });
  assert.ok(lu.ok);
  assert.equal(lireDemandeMur({ modele: "huit", photos: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(nomPhoto) }).ok, false);
});

/* ------------------------------------------------------------------------ */
/*  06/12 : le mur redessiné photo par photo (Alexandra : « on convertisse   */
/*  chaque photo… dans une plus petite résolution pour que ce soit moins    */
/*  cher. Et du coup, on pourra bouger le canevas »).                       */
/* ------------------------------------------------------------------------ */

test("tailleDeLaTuile (06/12) : portrait, paysage, presque carré (0,85 à 1,18 compris)", () => {
  assert.deepEqual(tailleDeLaTuile(3000, 4000), { taille: "1024x1536", forme: "portrait", largeur: 1024, hauteur: 1536 });
  assert.deepEqual(tailleDeLaTuile(4000, 3000), { taille: "1536x1024", forme: "paysage", largeur: 1536, hauteur: 1024 });
  assert.equal(tailleDeLaTuile(1000, 1100).taille, "1024x1024");
  assert.equal(tailleDeLaTuile(1180, 1000).taille, "1024x1024", "1,18 : borne comprise");
  assert.equal(tailleDeLaTuile(850, 1000).taille, "1024x1024", "0,85 : borne comprise");
  assert.equal(tailleDeLaTuile(1000, 1190).forme, "portrait");
  assert.equal(tailleDeLaTuile(1190, 1000).forme, "paysage");
});

test("decoupeAuCentre (06/12) : la plus grande zone centrée au rapport voulu, en fractions", () => {
  const presque = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  // Photo 4:3 vers une tuile 2:3 : toute la hauteur, la moitié de la largeur.
  const a = decoupeAuCentre(4000, 3000, 2 / 3);
  assert.ok(presque(a.h, 1) && presque(a.y, 0));
  assert.ok(presque(a.l, 0.5) && presque(a.x, 0.25));
  // Photo 3:4 vers une tuile 3:2 : toute la largeur, centrée en hauteur.
  const b = decoupeAuCentre(3000, 4000, 3 / 2);
  assert.ok(presque(b.l, 1) && presque(b.x, 0));
  assert.ok(presque(b.h, 0.5) && presque(b.y, 0.25));
  // Déjà au bon rapport : la photo entière.
  assert.deepEqual(decoupeAuCentre(1024, 1536, 1024 / 1536), { x: 0, y: 0, l: 1, h: 1 });
  // Le rapport en pixels est bien celui de la tuile.
  const c = decoupeAuCentre(2048, 1365, 1);
  assert.ok(Math.abs((c.l * 2048) / (c.h * 1365) - 1) < 1e-9);
});

test("lireDemandeMur avec { tuiles } (06/12) : des publicIds nus, au nombre des cases", () => {
  const lu = lireDemandeMur({ modele: "deux", tuiles: [uuid(1), uuid(2)] }, { tuiles: true });
  assert.ok(lu.ok);
  if (lu.ok) assert.deepEqual(lu.demande.photos, [uuid(1), uuid(2)]);
  // Un nom de photo n'est pas une tuile, ni un chemin.
  assert.equal(lireDemandeMur({ modele: "deux", tuiles: ["x.jpg", uuid(2)] }, { tuiles: true }).ok, false);
  assert.equal(lireDemandeMur({ modele: "deux", tuiles: [nomPhoto(1), uuid(2)] }, { tuiles: true }).ok, false);
  // Mauvais nombre.
  assert.equal(lireDemandeMur({ modele: "deux", tuiles: [uuid(1)] }, { tuiles: true }).ok, false);
  // Sans l'option, `tuiles` ne remplace pas `photos` (POST /ia/mur inchangé).
  assert.equal(lireDemandeMur({ modele: "deux", tuiles: [uuid(1), uuid(2)] }).ok, false);
  assert.ok(lireDemandeMur({ modele: "deux", photos: [nomPhoto(1), nomPhoto(2)] }).ok);
});

test("tuileUtilisable (06/12) : seule une tuile prête de CE produit et de CE panier s'assemble", () => {
  const bonne = {
    status: "prete",
    prompt: `consigne…\n${REPERE_TUILE_MUR}\n…`,
    model: "gpt-image-2",
    productId: 7,
    cartId: "panier-1",
    fullPath: "ia/x-pleine.png",
  };
  assert.equal(tuileUtilisable(bonne, 7, "panier-1"), true);
  assert.equal(tuileUtilisable(undefined, 7, "panier-1"), false);
  assert.equal(tuileUtilisable({ ...bonne, cartId: "autre" }, 7, "panier-1"), false, "autre panier");
  assert.equal(tuileUtilisable({ ...bonne, productId: 8 }, 7, "panier-1"), false, "autre affiche");
  assert.equal(tuileUtilisable({ ...bonne, status: "echec" }, 7, "panier-1"), false, "échouée");
  assert.equal(tuileUtilisable({ ...bonne, prompt: "une affiche entière" }, 7, "panier-1"), false, "pas une tuile");
  assert.equal(tuileUtilisable({ ...bonne, model: "mur" }, 7, "panier-1"), false, "un mur assemblé");
  assert.equal(tuileUtilisable({ ...bonne, model: "ciel" }, 7, "panier-1"), false, "un ciel");
  assert.equal(tuileUtilisable({ ...bonne, fullPath: null }, 7, "panier-1"), false, "purgée");
});

test("composerMur à partir de tuiles 1024 × 1536 (06/12) : la page entière, une tuile par case, recadrage respecté", async () => {
  const m = MODELES_MUR_PAR_ID.get("quatre")!;
  const lu = lireDemandeMur(
    {
      modele: "quatre",
      tuiles: [1, 2, 3, 4].map(uuid),
      // La première case recadrée dans le haut de sa tuile (fractions de la tuile).
      cadrages: [{ x: 0, y: 0, l: 1, h: 0.5, tour: 0 }, null, null, null],
      fond: "blanc",
    },
    { tuiles: true },
  );
  assert.ok(lu.ok);
  if (!lu.ok) return;
  // Tuile 1 : rouge en haut, bleue en bas ; les autres unies.
  const haut = await sharp({ create: { width: 1024, height: 768, channels: 3, background: "#d02020" } }).png().toBuffer();
  const tuile1 = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: "#2040d0" } })
    .composite([{ input: haut, left: 0, top: 0 }])
    .png()
    .toBuffer();
  const tuiles = [tuile1, ...(await Promise.all(COULEURS.slice(1, 4).map((c) => unie(c, 1024, 1536))))];
  const r = await composerMur(lu.demande, tuiles);
  const meta = await sharp(r.png).metadata();
  assert.equal(meta.width, PAGE_MUR.largeur);
  assert.equal(meta.height, PAGE_MUR.hauteur);
  const g = geometrieDuMur(m, false, PAGE_MUR.largeur, PAGE_MUR.hauteur);
  const c0 = g.cases[0]!;
  // Seul le haut (rouge) de la tuile 1 est gardé : le bas de la case est rouge aussi.
  assert.ok(proche(await pixel(r.png, c0.x + Math.floor(c0.l / 2), c0.y + c0.h - 20), hex("#d02020")));
  for (let i = 1; i < 4; i++) {
    const c = g.cases[i]!;
    assert.ok(proche(await pixel(r.png, c.x + Math.floor(c.l / 2), c.y + Math.floor(c.h / 2)), hex(COULEURS[i]!)), `case ${i}`);
  }
});
