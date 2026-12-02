/// <reference lib="dom" />
import { PUBLIC_API_URL } from "./api.ts";
import { ErreurIA, reduirePhoto, verifierPhoto, type EchecIA } from "./ia.ts";

/**
 * Le mur de photos (30/11), appels et calculs DU NAVIGATEUR.
 *
 * Alexandra, 30/11 : « propose aussi plusieurs photos pour en faire un canva
 * comme insta les gens choisissent leur modèle t'en penses quoi ? », puis
 * « vas y mur de photos c bien fais ». Le serveur compose le mur en pleine
 * définition (apps/api/src/mur-photos.ts) ; ici, de quoi en montrer un
 * aperçu en direct au même endroit au pixel près, et les deux appels.
 *
 * Les modèles, les fonds et les mesures viennent du serveur
 * (GET /ia/mur/modeles) : une seule source. `geometrieDuMur` est la copie
 * fidèle de celle du serveur (apps/api/src/mur-photos-modeles.ts), qui ne
 * dépend de rien ; elle reçoit les mesures lues au lieu de les connaître.
 */

export interface CaseMur {
  x: number;
  y: number;
  l: number;
  h: number;
}

export interface ModeleMur {
  id: string;
  nombre: number;
  cases: CaseMur[];
  /** 02/12 : les cases sur la page couchée ; absentes d'un catalogue lu avant (gardé une heure en cache). */
  paysage?: CaseMur[];
}

/**
 * Le sens de la page du montage (02/12, Alexandra : « penser qu'on peut avoir
 * envie d'un mur de photos en paysage ») : la feuille de toujours, ou la même
 * couchée, avec les cases de paysage du modèle (SensMur du serveur).
 */
export type SensMur = "portrait" | "paysage";

/** Le modèle tel qu'il se pose dans ce sens (modeleDansLeSens du serveur). */
export function modeleDansLeSens(modele: ModeleMur, sens: SensMur): ModeleMur {
  return sens === "paysage" && modele.paysage ? { ...modele, cases: modele.paysage } : modele;
}

/** La page dans ce sens, en pixels de 300 ppp : la page du catalogue, couchée en paysage. */
export function pageDansLeSens(c: CatalogueMur, sens: SensMur): { largeur: number; hauteur: number } {
  return sens === "paysage" ? (c.pagePaysage ?? { largeur: c.page.hauteur, hauteur: c.page.largeur }) : c.page;
}

/** Le paysage est proposé quand le catalogue lu a les cases de paysage de chaque modèle. */
export function paysagePossible(c: CatalogueMur | null): boolean {
  return !!c && c.modeles.every((m) => Array.isArray(m.paysage) && m.paysage.length === m.nombre);
}

export interface FondMur {
  id: string;
  couleur: string;
  sombre: boolean;
}

export interface CatalogueMur {
  modeles: ModeleMur[];
  fonds: FondMur[];
  mesures: {
    espace: number;
    arrondi: number;
    marge: number;
    corps: number;
    bandeTexte: number;
    caracteresMax: number;
    /** 02/12 ; absente d'un catalogue lu avant (gardé une heure en cache). */
    bandeLignesMax?: number;
    /** 02/12 : le plus petit côté du bloc de photos réglé par le client ; absente d'un catalogue lu avant. */
    zoneMin?: number;
  };
  page: { largeur: number; hauteur: number };
  /** 02/12 : la page couchée ; absente d'un catalogue lu avant. */
  pagePaysage?: { largeur: number; hauteur: number };
  largeurMm: Record<string, number>;
  seuilPppFlou: number;
  /**
   * 02/12 : le plus grand mur de photos permis, réglé au BO (« ia.murPhotosMax ») ;
   * `modeles` ne va pas au-delà. Absent d'un catalogue lu avant : 9.
   */
  max?: number;
}

/** Le cadrage d'une case, en fractions de la photo tournée de `tour` quarts de tour. */
export interface CadrageMur {
  x: number;
  y: number;
  l: number;
  h: number;
  tour: 0 | 1 | 2 | 3;
}

let catalogue: Promise<CatalogueMur> | null = null;

/** Lu une fois par page ; un échec se redemande au prochain appel. */
export function lireCatalogueMur(): Promise<CatalogueMur> {
  if (!catalogue)
    // ?v= : un catalogue d'avant le paysage (02/12), puis d'avant le maximum
    // réglé au BO (02/12, `max`), gardé 1 h par le navigateur, ne doit pas
    // servir ; le catalogue n'est plus gardé qu'une minute (mur-photos.ts).
    catalogue = fetch(`${PUBLIC_API_URL}/ia/mur/modeles?v=max-1`)
      .then(async (r) => {
        if (!r.ok) throw new ErreurIA("indisponible");
        const c = (await r.json()) as CatalogueMur;
        if (!Array.isArray(c?.modeles) || !c.modeles.length) throw new ErreurIA("indisponible");
        return c;
      })
      .catch((e) => {
        catalogue = null;
        throw e instanceof ErreurIA ? e : new ErreurIA("indisponible");
      });
  return catalogue;
}

/**
 * Le bloc de photos placé par le client (02/12, Alexandra : « pouvoir moduler
 * soi-même le "mur" par rapport au blanc, au doigt/souris ») : le rectangle
 * des photos, de leurs bords extérieurs, en fractions de la page. Comme
 * ZoneMur du serveur (apps/api/src/mur-photos-modeles.ts).
 */
export interface ZoneMur {
  x: number;
  y: number;
  l: number;
  h: number;
}

/** Repli de MESURES_MUR.zoneMin (02/12) pour un catalogue lu avant lui. */
export const ZONE_MIN_MUR = 0.2;

/**
 * La place de départ du bloc de photos (02/12), en fractions de la page :
 * celle que donne geometrieDuMur sans zone (marges fixes, bande des lignes).
 */
export function zoneDeDepart(mesures: CatalogueMur["mesures"], largeur: number, hauteur: number, bandeLignes = 0): ZoneMur {
  const S = Math.min(largeur, hauteur);
  const m = mesures.marge * S;
  const bande = Math.max(0, bandeLignes) * S;
  return { x: m / largeur, y: m / hauteur, l: (largeur - 2 * m) / largeur, h: (hauteur - 2 * m - bande) / hauteur };
}

export interface RectPx {
  x: number;
  y: number;
  l: number;
  h: number;
}

export interface GeometrieMur {
  largeur: number;
  hauteur: number;
  cases: RectPx[];
  rayon: number;
  texte: { corps: number; base: number } | null;
}

/**
 * Copie de geometrieDuMur (apps/api/src/mur-photos-modeles.ts) : mêmes arrondis.
 * `bandeLignes` (02/12) : la bande des lignes de l'affiche sous les photos,
 * en fraction du petit côté ; sans effet avec `avecTexte`.
 * `zone` (02/12) : le bloc de photos placé par le client, à la place des
 * marges et de la bande ; absente, rien ne change.
 */
export function geometrieDuMur(
  mesures: CatalogueMur["mesures"],
  modele: ModeleMur,
  avecTexte: boolean,
  largeur: number,
  hauteur: number,
  bandeLignes = 0,
  zone: ZoneMur | null = null,
): GeometrieMur {
  const S = Math.min(largeur, hauteur);
  const e = mesures.espace * S;
  const m = mesures.marge * S;
  const bande = (avecTexte ? mesures.bandeTexte : Math.max(0, bandeLignes)) * S;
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
  const corps = mesures.corps * S;
  return {
    largeur,
    hauteur,
    cases,
    rayon: Math.round(mesures.arrondi * S),
    texte: avecTexte ? { corps: Math.round(corps), base: Math.round(hauteur - m - bande / 2 + corps * 0.35) } : null,
  };
}

/**
 * Le cadrage réellement utilisé pour une case de proportion `rapport`
 * (largeur / hauteur), sur une photo de `l` × `h` (debout, avant le tour) :
 *  - sans cadrage choisi : la plus grande partie centrée, comme le serveur ;
 *  - avec un cadrage fait pour une autre proportion (la photo a changé de
 *    case, ou une ligne de texte a raccourci les cases) : le même centre et
 *    le même quart de tour, ramenés à la nouvelle proportion sans sortir de
 *    la photo. Le cadrage choisi n'est jamais perdu pour autant.
 */
export function cadrageDansLaCase(
  cadrage: CadrageMur | null | undefined,
  l: number,
  h: number,
  rapport: number,
): CadrageMur {
  const tour = cadrage?.tour ?? 0;
  const W = tour % 2 ? h : l;
  const H = tour % 2 ? l : h;
  // En pixels de la photo tournée.
  const cx = cadrage ? (cadrage.x + cadrage.l / 2) * W : W / 2;
  const cy = cadrage ? (cadrage.y + cadrage.h / 2) * H : H / 2;
  // La surface gardée d'abord (la hauteur gardée, à proportion corrigée).
  let hc = cadrage ? Math.sqrt(cadrage.l * W * cadrage.h * H / rapport) : Math.min(H, W / rapport);
  let lc = hc * rapport;
  if (lc > W) {
    lc = W;
    hc = lc / rapport;
  }
  if (hc > H) {
    hc = H;
    lc = hc * rapport;
  }
  const x0 = Math.min(W - lc, Math.max(0, cx - lc / 2));
  const y0 = Math.min(H - hc, Math.max(0, cy - hc / 2));
  return { x: x0 / W, y: y0 / H, l: lc / W, h: hc / H, tour };
}

/**
 * Points par pouce d'une photo dans sa case, au format imprimé (comme le serveur).
 * Vaut aussi en paysage : la page couchée garde ses pixels par millimètre.
 */
export function pppDansLaCase(c: CatalogueMur, largeurGardeePx: number, largeurCasePx: number, format: string): number {
  const mm = c.largeurMm[format] ?? c.largeurMm.A3 ?? 297;
  const pouces = ((largeurCasePx / c.page.largeur) * mm) / 25.4;
  return pouces > 0 ? Math.round(largeurGardeePx / pouces) : 0;
}

/** Une photo envoyée : son nom côté serveur et ses dimensions une fois réduite. */
export interface PhotoEnvoyee {
  chemin: string;
  largeur: number;
  hauteur: number;
}

/**
 * Envoie une photo par POST /ia/photo, le chemin de l'affiche photo IA tel
 * quel (réduction à 2048 px dans le navigateur, mêmes contrôles), en
 * gardant cette fois les dimensions que le serveur renvoie : elles disent
 * si la photo risque d'être floue dans sa case.
 */
export async function envoyerPhotoMur(fichier: File): Promise<PhotoEnvoyee> {
  const reduite = await reduirePhoto(fichier);
  const aEnvoyer = reduite ?? fichier;
  const cause = verifierPhoto(aEnvoyer);
  if (cause) throw new ErreurIA(cause);
  const corps = new FormData();
  corps.append("photo", aEnvoyer, aEnvoyer.name || "photo.jpg");
  let r: Response;
  try {
    r = await fetch(`${PUBLIC_API_URL}/ia/photo`, { method: "POST", body: corps });
  } catch {
    throw new ErreurIA("indisponible");
  }
  if (!r.ok) throw new ErreurIA(causeDuStatut(r.status));
  const d = (await r.json().catch(() => null)) as { photo?: string; chemin?: string; largeur?: number; hauteur?: number } | null;
  const chemin = d?.photo ?? d?.chemin;
  if (!chemin || !d?.largeur || !d?.hauteur) throw new ErreurIA("inconnu");
  return { chemin, largeur: d.largeur, hauteur: d.hauteur };
}

function causeDuStatut(statut: number): EchecIA {
  if (statut === 413) return "trop_lourde";
  if (statut === 415 || statut === 422) return "format";
  if (statut === 429) return "rafale";
  if (statut === 404 || statut === 502 || statut === 503 || statut === 504) return "indisponible";
  if (statut >= 500) return "generation";
  return "inconnu";
}

/** Les refus de POST /ia/mur, réduits à ce que le client peut faire. */
export type EchecMur = "photo_perdue" | "rafale" | "indisponible" | "composition" | "inconnu";

export class ErreurMur extends Error {
  readonly code: EchecMur;
  constructor(code: EchecMur) {
    super(code);
    this.name = "ErreurMur";
    this.code = code;
  }
}

export interface DemandeMur {
  productId: number;
  cartId: string;
  modele: string;
  photos: string[];
  cadrages: (CadrageMur | null)[];
  fond: string;
  /** x, y : le centre de la ligne glissée, en fractions de la page (30/11) ; absents : la bande sous les photos. */
  texte: { texte: string; police: string; x?: number; y?: number } | null;
  /**
   * 02/12 : la bande laissée sous les photos aux lignes de l'affiche, en
   * fraction du petit côté. Le serveur ne les dessine pas : elles partent avec
   * la ligne de panier (`texts.lines`), comme sur l'affiche photo.
   */
  bandeLignes?: number;
  /** 02/12 : le bloc de photos placé par le client (fractions de la page) ; absent : la place de départ. */
  zone?: ZoneMur;
  /** 02/12 : « paysage » couche la page ; absent : portrait, comme avant. */
  sens?: SensMur;
  format: string;
}

export interface MurCompose {
  publicId: string;
  /** Adresse brute de l'aperçu filigrané (« /ia/apercu/<id> »), celle du panier. */
  apercu: string;
  flous: number[];
}

/** POST /ia/mur : compose le mur, rend l'aperçu filigrané. */
export async function composerMur(d: DemandeMur): Promise<MurCompose> {
  let r: Response;
  try {
    r = await fetch(`${PUBLIC_API_URL}/ia/mur`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...d, texte: d.texte ?? undefined }),
    });
  } catch {
    throw new ErreurMur("indisponible");
  }
  if (!r.ok) {
    // 404 : une photo n'est plus sur le serveur (purge au bout de 6 h), ou
    // l'affiche elle-même — dans les deux cas, renvoyer les photos y répond.
    if (r.status === 404) throw new ErreurMur("photo_perdue");
    if (r.status === 429) throw new ErreurMur("rafale");
    if (r.status === 502 || r.status === 503 || r.status === 504) throw new ErreurMur("indisponible");
    if (r.status >= 500) throw new ErreurMur("composition");
    throw new ErreurMur("inconnu");
  }
  const j = (await r.json().catch(() => null)) as { publicId?: string; apercu?: string; flous?: number[] } | null;
  if (!j?.publicId || !j.apercu) throw new ErreurMur("inconnu");
  return { publicId: j.publicId, apercu: j.apercu, flous: Array.isArray(j.flous) ? j.flous : [] };
}
