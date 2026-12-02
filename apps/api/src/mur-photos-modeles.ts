/**
 * Mur de photos : les modèles et la géométrie (30/11).
 *
 * Alexandra, 30/11, avec la capture d'une affiche faite de sept photos de
 * famille en grille à coins arrondis sur fond blanc : « propose aussi
 * plusieurs photos pour en faire un canva comme insta les gens choisissent
 * leur modèle t'en penses quoi ? », puis « vas y mur de photos c bien fais »,
 * et « simplifie au max le dev pour faire vite stp » : quatre modèles, en
 * portrait seulement (le paysage viendra plus tard), l'espace et l'arrondi
 * fixes comme sur la capture, trois fonds, une ligne de texte facultative.
 *
 * Ce fichier ne dépend de RIEN (ni sharp, ni base, ni @memoryline/types) :
 * le serveur s'en sert pour composer le mur (mur-photos.ts) et le site le
 * reçoit tel quel par GET /ia/mur/modeles — une seule source pour les deux.
 * Il n'est PAS dans packages/types : tout fichier de packages/types/src entre
 * dans l'empreinte des fichiers d'impression (LANCEMENT,
 * fichiers-impression.ts), et en ajouter un referait toutes les impressions.
 *
 * TOUT EST EN FRACTIONS : un modèle découpe la « zone des photos » en cases
 * jointives (x, y, l, h entre 0 et 1) ; l'espace, la marge, le texte et
 * l'arrondi s'appliquent ensuite (geometrieDuMur), pour n'importe quelle
 * taille de page : l'aperçu et le fichier de 300 ppp tombent au même endroit.
 */

/** Une case, en fractions de la zone des photos (avant l'espace entre photos). */
export interface CaseMur {
  x: number;
  y: number;
  l: number;
  h: number;
}

export interface ModeleMur {
  /** Identifiant envoyé par le site (jamais traduit). */
  id: string;
  /** Nombre de photos : celui des cases. */
  nombre: number;
  /** En portrait (30/11). */
  cases: CaseMur[];
  /**
   * Les mêmes photos sur la page couchée (02/12, Alexandra : « penser qu'on
   * peut avoir envie d'un mur de photos en paysage ») : les cases du portrait
   * transposées (les rangées deviennent des colonnes), puis remises dans
   * l'ordre de lecture. Voir casesEnPaysage.
   */
  paysage: CaseMur[];
}

/**
 * Le sens de la page du montage (02/12) : « portrait », la page de toujours,
 * ou « paysage », la même feuille couchée (PAGE_MUR_PAYSAGE).
 */
export const SENS_MUR = ["portrait", "paysage"] as const;
export type SensMur = (typeof SENS_MUR)[number];

/**
 * Des rangées, chacune découpée en cases selon des poids :
 * [{ poids: 1, cases: [2, 1] }] = une rangée, une photo deux fois plus large
 * que l'autre.
 */
function enRangees(rangees: { poids: number; cases: number[] }[]): CaseMur[] {
  const total = rangees.reduce((s, r) => s + r.poids, 0);
  const sortie: CaseMur[] = [];
  let y = 0;
  for (const r of rangees) {
    const h = r.poids / total;
    const totalCases = r.cases.reduce((s, c) => s + c, 0);
    let x = 0;
    for (const c of r.cases) {
      sortie.push({ x, y, l: c / totalCases, h });
      x += c / totalCases;
    }
    y += h;
  }
  return sortie;
}

/**
 * Les modèles (30/11 ; « trois » et « cinq » le 01/12). L'ordre de la liste
 * est celui des vignettes ; l'ordre des cases est celui des photos envoyées
 * (de gauche à droite, de haut en bas).
 *
 * 01/12 : le mur devient le MONTAGE de l'affiche « à partir de votre photo »
 * (Alexandra : « si la personne ajoute plusieurs photos ça fait un montage
 * […] max 7 ») : un modèle pour chaque nombre de 2 à 7, que le site choisit
 * d'après les photos ajoutées, sans case vide. 02/12 (« max 9 photos ») :
 * huit et neuf, ajoutés au bout — les modèles d'avant ne changent pas.
 */
/**
 * Les cases d'un modèle pour la page couchée (02/12) : x ↔ y et l ↔ h — une
 * rangée large en haut devient une colonne haute à gauche, chaque case garde
 * sa part de la zone. Puis l'ordre de lecture (de haut en bas, de gauche à
 * droite), celui dans lequel le client voit ses photos se poser.
 */
export function casesEnPaysage(cases: readonly CaseMur[]): CaseMur[] {
  const arrondi = (v: number) => Math.round(v * 1e6) / 1e6;
  return cases
    .map((c) => ({ x: c.y, y: c.x, l: c.h, h: c.l }))
    .sort((a, b) => arrondi(a.y) - arrondi(b.y) || arrondi(a.x) - arrondi(b.x));
}

/** Le modèle tel qu'il se pose dans ce sens : ses cases de portrait, ou de paysage. */
export function modeleDansLeSens(modele: ModeleMur, sens: SensMur): ModeleMur {
  return sens === "paysage" ? { ...modele, cases: modele.paysage } : modele;
}

const avecPaysage = (m: Omit<ModeleMur, "paysage">): ModeleMur => ({ ...m, paysage: casesEnPaysage(m.cases) });

export const MODELES_MUR: readonly ModeleMur[] = ([
  { id: "deux", nombre: 2, cases: enRangees([{ poids: 1, cases: [1] }, { poids: 1, cases: [1] }]) },
  {
    // Une large en haut, deux en dessous.
    id: "trois",
    nombre: 3,
    cases: enRangees([
      { poids: 1.2, cases: [1] },
      { poids: 1, cases: [1, 1] },
    ]),
  },
  {
    id: "quatre",
    nombre: 4,
    cases: enRangees([
      { poids: 1, cases: [1, 1] },
      { poids: 1, cases: [1, 1] },
    ]),
  },
  {
    // Deux en haut, une large au milieu, deux en bas.
    id: "cinq",
    nombre: 5,
    cases: enRangees([
      { poids: 1, cases: [1, 1] },
      { poids: 1.2, cases: [1] },
      { poids: 1, cases: [1, 1] },
    ]),
  },
  {
    id: "six",
    nombre: 6,
    cases: enRangees([
      { poids: 1, cases: [1, 1] },
      { poids: 1, cases: [1, 1] },
      { poids: 1, cases: [1, 1] },
    ]),
  },
  {
    // Celui de la capture d'Alexandra : une large et une en haut, trois au
    // milieu, une et une large en bas.
    id: "sept",
    nombre: 7,
    cases: enRangees([
      { poids: 1.15, cases: [2, 1] },
      { poids: 0.85, cases: [1, 1, 1] },
      { poids: 1.15, cases: [1, 2] },
    ]),
  },
  {
    // 02/12 (Alexandra : « max 9 photos ») : trois en haut, deux plus
    // grandes au milieu, trois en bas.
    id: "huit",
    nombre: 8,
    cases: enRangees([
      { poids: 1, cases: [1, 1, 1] },
      { poids: 1.2, cases: [1, 1] },
      { poids: 1, cases: [1, 1, 1] },
    ]),
  },
  {
    // 02/12 : trois rangées de trois.
    id: "neuf",
    nombre: 9,
    cases: enRangees([
      { poids: 1, cases: [1, 1, 1] },
      { poids: 1, cases: [1, 1, 1] },
      { poids: 1, cases: [1, 1, 1] },
    ]),
  },
] as Omit<ModeleMur, "paysage">[]).map(avecPaysage);

export const MODELES_MUR_PAR_ID: ReadonlyMap<string, ModeleMur> = new Map(MODELES_MUR.map((m) => [m.id, m]));

/** Les fonds proposés (30/11) ; `sombre` : le texte s'y écrit en blanc. */
export const FONDS_MUR = [
  { id: "blanc", couleur: "#ffffff", sombre: false },
  { id: "creme", couleur: "#f5efe3", sombre: false },
  { id: "noir", couleur: "#121212", sombre: true },
] as const;
export type FondMur = (typeof FONDS_MUR)[number]["id"];

/**
 * Le mur est TOUJOURS composé sur une feuille A3 à 300 ppp : l'A4 a les
 * mêmes proportions, le fichier d'impression le réduit (comme la pleine
 * définition d'une affiche IA). Le format choisi ne sert qu'à l'avertissement
 * « risque d'être floue ».
 */
export const PAGE_MUR = { largeur: 3508, hauteur: 4961 } as const;
/**
 * La même feuille couchée (02/12) : un montage en paysage s'enregistre en
 * « 4961x3508 », et sa ligne de panier part avec `orientation: "paysage"`
 * (MurDePhotos.tsx), comme le ciel du couple : le panier montre une vignette
 * couchée et le fichier d'impression une page couchée (pdf.ts, dansLeSens).
 */
export const PAGE_MUR_PAYSAGE = { largeur: PAGE_MUR.hauteur, hauteur: PAGE_MUR.largeur } as const;
export const pageDuMur = (sens: SensMur) => (sens === "paysage" ? PAGE_MUR_PAYSAGE : PAGE_MUR);
export const LARGEUR_MM_MUR = { A4: 210, A3: 297 } as const;
export type FormatMur = keyof typeof LARGEUR_MM_MUR;

/** Les réglages FIXES (30/11, comme la capture), en fractions du petit côté. */
export const MESURES_MUR = {
  espace: 0.022,
  arrondi: 0.025,
  /** Une photo collée au bord se ferait rogner à la coupe. */
  marge: 0.045,
  /** Corps de la ligne de texte, et la bande qu'elle occupe sous les photos. */
  corps: 0.055,
  bandeTexte: 0.1,
  caracteresMax: 60,
  /**
   * 02/12 : la plus haute bande laissée sous les photos aux lignes de texte
   * de l'affiche (`bandeLignes`, mur-photos.ts). Trois grandes lignes coupées
   * à la main ne tiennent plus dedans : elles montent alors sur les photos
   * plutôt que de les écraser.
   */
  bandeLignesMax: 0.6,
  /**
   * 02/12 : le plus petit côté du bloc de photos réglé par le client
   * (`ZoneMur`), en fraction de la largeur ou de la hauteur de la page.
   */
  zoneMin: 0.2,
} as const;

/**
 * La place du bloc de photos sur la page (02/12, Alexandra : « pouvoir
 * moduler soi-même le "mur" par rapport au blanc, au doigt/souris ») : le
 * rectangle que couvrent les photos, de leurs bords extérieurs, en fractions
 * de la page (x, l de la largeur ; y, h de la hauteur). Les cases du modèle
 * s'y découpent comme dans la zone de départ. Absente : la place de départ
 * (marges fixes et bande des lignes), à l'identique d'avant le 02/12.
 */
export interface ZoneMur {
  x: number;
  y: number;
  l: number;
  h: number;
}

/** Sous 150 ppp au format imprimé, une photo « risque d'être floue ». */
export const SEUIL_PPP_FLOU = 150;

/** Un rectangle en pixels, bords entiers. */
export interface RectPx {
  x: number;
  y: number;
  l: number;
  h: number;
}

export interface GeometrieMur {
  largeur: number;
  hauteur: number;
  /** Les cases, dans l'ordre des photos. */
  cases: RectPx[];
  /** Rayon des coins, en pixels. */
  rayon: number;
  /** La ligne de texte, s'il y en a une : corps et ligne de base, centrée. */
  texte: { corps: number; base: number } | null;
}

/**
 * Où tombe chaque photo et la ligne de texte, pour une page de `largeur` × `hauteur`.
 *
 * `bandeLignes` (02/12) : la bande laissée sous les photos aux lignes de
 * texte de l'affiche, que le serveur ne dessine pas (mur-photos.ts), en
 * fraction du petit côté comme `bandeTexte` ; 0 : aucune. Sans effet avec
 * `avecTexte`, la ligne d'avant, qui a sa bande à elle.
 *
 * `zone` (02/12) : le bloc de photos placé par le client (ZoneMur) ; il
 * remplace alors les marges et la bande pour les photos (la ligne d'avant
 * garde sa place). Absente : rendu identique à avant.
 */
export function geometrieDuMur(
  modele: ModeleMur,
  avecTexte: boolean,
  largeur: number,
  hauteur: number,
  bandeLignes = 0,
  zone: ZoneMur | null = null,
): GeometrieMur {
  const S = Math.min(largeur, hauteur);
  const e = MESURES_MUR.espace * S;
  const m = MESURES_MUR.marge * S;
  const bande = (avecTexte ? MESURES_MUR.bandeTexte : Math.max(0, bandeLignes)) * S;
  // La zone des photos élargie d'un demi-espace de chaque côté : chaque case
  // en reprend un demi sur ses bords — un espace entier entre deux photos,
  // la marge exacte autour du mur.
  // Le bloc placé par le client (02/12) : ses bords sont ceux des photos.
  const zx = (zone ? zone.x * largeur : m) - e / 2;
  const zy = (zone ? zone.y * hauteur : m) - e / 2;
  const zl = (zone ? zone.l * largeur : largeur - 2 * m) + e;
  const zh = (zone ? zone.h * hauteur : hauteur - 2 * m - bande) + e;
  const cases = modele.cases.map((c) => {
    const x0 = Math.round(zx + c.x * zl + e / 2);
    const y0 = Math.round(zy + c.y * zh + e / 2);
    const x1 = Math.round(zx + (c.x + c.l) * zl - e / 2);
    const y1 = Math.round(zy + (c.y + c.h) * zh - e / 2);
    return { x: x0, y: y0, l: x1 - x0, h: y1 - y0 };
  });
  const corps = MESURES_MUR.corps * S;
  return {
    largeur,
    hauteur,
    cases,
    rayon: Math.round(MESURES_MUR.arrondi * S),
    // La ligne de base au milieu de la bande, un peu sous le centre optique.
    texte: avecTexte ? { corps: Math.round(corps), base: Math.round(hauteur - m - bande / 2 + corps * 0.35) } : null,
  };
}

/**
 * Les points par pouce d'une photo dans sa case, au format imprimé :
 * `largeurGardeePx`, la largeur de la partie gardée de la photo reçue ;
 * `largeurCasePx`, celle de la case sur la page de PAGE_MUR.largeur pixels.
 * Vaut aussi en paysage (02/12) : la feuille couchée garde ses pixels par
 * millimètre (4961 px pour 420 mm comme 3508 px pour 297 mm).
 */
export function pppDansLaCase(largeurGardeePx: number, largeurCasePx: number, format: FormatMur): number {
  const pouces = ((largeurCasePx / PAGE_MUR.largeur) * LARGEUR_MM_MUR[format]) / 25.4;
  return pouces > 0 ? Math.round(largeurGardeePx / pouces) : 0;
}
