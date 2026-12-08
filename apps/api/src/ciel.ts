/**
 * Le ciel étoilé d'un soir (26/11, Alexandra : « fais le 5 aussi », puis
 * « le nouveau produit étoilé il faudrait le mettre en non visible sur le
 * site, je montrerais à margaux »).
 *
 * La cliente donne une date, une heure et une ville ; on calcule le ciel tel
 * qu'il était au-dessus d'elle à cet instant, et on en fait le FOND d'une
 * affiche : une carte du ciel ronde, des collines en bas où se tiendront ses
 * personnages (vus de dos, ils regardent le ciel), de la place en haut pour
 * ses textes.
 *
 * Ce fond est rangé exactement comme une affiche tirée d'une photo (table
 * ai_generation, aperçu filigrané, pleine définition) : tout ce qui suit —
 * textes, personnages, format, panier, paiement, fichier d'impression — est
 * celui des affiches IA, sans une ligne de plus. Coût : zéro, rien ne part
 * chez OpenAI ; modèle « ciel ».
 *
 * Calcul : temps sidéral de Greenwich (formule de l'IAU, Meeus ch. 12), angle
 * horaire, hauteur et azimut de chaque étoile, puis projection stéréographique
 * centrée sur le zénith — l'horizon fait le bord du cercle, le nord en haut,
 * l'est à GAUCHE (on regarde le ciel au-dessus de soi, pas une carte posée
 * par terre). La précession entre l'époque du catalogue (J2000) et la date est
 * négligée : moins d'un tiers de degré sur cinquante ans, invisible ici.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "./db/client.js";
import { CONSTELLATIONS, ETOILES } from "./ciel-donnees.js";
import {
  LANGUES_CIEL,
  dateEcrite,
  defsDuSigne,
  dessinDuSigne,
  estUnSigne,
  petiteEtoile,
  signeDeLaDate,
  type IdSigne,
  type LangueCiel,
} from "./ciel-signes.js";
import { placerSilhouettes, type BoiteSilhouette } from "./ciel-silhouettes.js";
import { SILHOUETTES_ASSISES, SILHOUETTES_ASSISES_PAR_ID } from "./ciel-silhouettes-assises.js";
import { GROUPES_OMBRES, OMBRES_2 } from "./ciel-ombres-2.js";

/**
 * La vignette d'une silhouette assise seule, par id (27/11, pour les boutons du
 * site) : un <svg> complet, cadré sur elle, de la couleur demandée. null si
 * l'id est inconnu.
 */
export function svgDeLaSilhouette(id: string, couleur = "#2b2b2b"): string | null {
  const s = SILHOUETTES_ASSISES_PAR_ID.get(id);
  if (!s) return null;
  const l = s.droite - s.gauche;
  const h = -s.haut + 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${s.gauche - 2} ${s.haut - 2} ${l + 4} ${h}"><path fill="${couleur}" d="${s.d}"/></svg>`;
}
import { IA_DIR, MODELE_CIEL, fabriquerApercu, ipDeLaRequete, origineDeLaDemande } from "./ia.js";
import { clientDeLaRequete } from "./comptes.js";

/** Hauteur du centre de la carte, en fraction de l'image (le filigrane s'y cale). */
export const CENTRE_Y_CIEL = 0.55;

/** Taille du fond : un A4 à 300 points par pouce, le rapport des A (√2). */
export const LARGEUR_CIEL = 2480;
export const HAUTEUR_CIEL = 3508;

/**
 * Le couple se dessine EN PAYSAGE (27/11, Alexandra : « pour les couples il
 * faut impérativement avoir le format paysage sinon c'est laid », « les
 * signes en couple c'est en paysage pas portrait ») : la même feuille,
 * couchée. Les autres styles restent en portrait.
 */
export const estEnPaysage = (style: StyleCiel): boolean => style === "couple";
export function dimensionsDuCiel(style: StyleCiel): { W: number; H: number } {
  return estEnPaysage(style) ? { W: HAUTEUR_CIEL, H: LARGEUR_CIEL } : { W: LARGEUR_CIEL, H: HAUTEUR_CIEL };
}

const RAD = Math.PI / 180;

/** Jour julien d'un instant. */
export function jourJulien(date: Date): number {
  return date.getTime() / 86_400_000 + 2_440_587.5;
}

/** Temps sidéral moyen de Greenwich, en degrés (0–360). */
export function tempsSideralGreenwich(date: Date): number {
  const jd = jourJulien(date);
  const t = (jd - 2_451_545) / 36_525;
  const deg =
    280.46061837 +
    360.98564736629 * (jd - 2_451_545) +
    0.000387933 * t * t -
    (t * t * t) / 38_710_000;
  return ((deg % 360) + 360) % 360;
}

/**
 * Hauteur et azimut (degrés ; azimut compté du nord vers l'est) d'un astre
 * d'ascension droite `ra` et de déclinaison `dec`, vu de `lat`/`lon` à `date`.
 */
export function horizontales(
  ra: number,
  dec: number,
  lat: number,
  lon: number,
  date: Date,
): { hauteur: number; azimut: number } {
  const h = (tempsSideralGreenwich(date) + lon - ra) * RAD;
  const d = dec * RAD;
  const p = lat * RAD;
  const sinAlt = Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(
    -Math.sin(h) * Math.cos(d),
    Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(h),
  );
  return { hauteur: alt / RAD, azimut: ((az / RAD) % 360 + 360) % 360 };
}

/**
 * Position sur la carte ronde (rayon 1 = l'horizon), ou null sous l'horizon.
 * Nord en haut, est à gauche.
 */
export function surLaCarte(hauteur: number, azimut: number): { x: number; y: number } | null {
  if (hauteur < 0) return null;
  const r = Math.tan(((90 - hauteur) / 2) * RAD); // stéréographique, 1 à l'horizon
  return { x: -r * Math.sin(azimut * RAD), y: -r * Math.cos(azimut * RAD) };
}

/**
 * Décalage (minutes) d'un fuseau IANA à un instant donné : ce qu'il faut
 * ajouter au temps universel pour lire l'heure locale.
 */
function decalageMinutes(fuseau: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: fuseau,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const local = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((local - instant.getTime()) / 60_000);
}

/**
 * L'instant universel d'une date et d'une heure LOCALES dans un fuseau
 * (« 2019-06-12 », « 22:30 », « Europe/Paris »). Null si quelque chose ne se
 * lit pas.
 */
export function instantLocal(date: string, heure: string, fuseau: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const h = /^(\d{2}):(\d{2})$/.exec(heure);
  if (!d || !h) return null;
  const [an, mois, jour, hh, mm] = [d[1], d[2], d[3], h[1], h[2]].map(Number) as [
    number, number, number, number, number,
  ];
  if (mois < 1 || mois > 12 || jour < 1 || jour > 31 || hh > 23 || mm > 59) return null;
  const naif = Date.UTC(an, mois - 1, jour, hh, mm);
  try {
    // Deux passes : le décalage peut changer autour de l'heure d'été.
    let t = naif - decalageMinutes(fuseau, new Date(naif)) * 60_000;
    t = naif - decalageMinutes(fuseau, new Date(t)) * 60_000;
    const instant = new Date(t);
    return Number.isNaN(instant.getTime()) ? null : instant;
  } catch {
    return null; // fuseau inconnu
  }
}

/** Échappe un texte pour le SVG. */
function enSvg(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Sous le cercle : les coordonnées, et, si la cliente l'a coché, le nom de
 * la ville au-dessus d'elles (27/11, Alexandra : « afficher la ville case à
 * cocher, faut l'afficher à un endroit sympa joliment »). La ville en
 * capitales espacées, dans la serif des titres, couleur des dorures ; les
 * coordonnées passent dessous, plus discrètes. Sans ville : comme avant.
 */
function legendeDuLieu(
  ville: string | null,
  cx: number,
  basCercle: number,
  dorures: string,
  coords: string,
): string {
  const nom = (ville ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 40);
  if (!nom)
    return `<text x="${cx}" y="${basCercle + 180}" text-anchor="middle" font-family="League Spartan, DejaVu Sans, sans-serif" font-size="44" fill="${dorures}" fill-opacity="0.85" letter-spacing="3">${coords}</text>`;
  return (
    `<text x="${cx}" y="${basCercle + 175}" text-anchor="middle" font-family="DM Serif Display, serif" font-size="76" fill="${dorures}" letter-spacing="14">${enSvg(nom.toLocaleUpperCase("fr-FR"))}</text>` +
    `<text x="${cx}" y="${basCercle + 245}" text-anchor="middle" font-family="League Spartan, DejaVu Sans, sans-serif" font-size="38" fill="${dorures}" fill-opacity="0.7" letter-spacing="3">${coords}</text>`
  );
}

/** Une coordonnée lisible : « 47,75° N · 7,34° E ». */
function coordonnees(lat: number, lon: number): string {
  const f = (v: number) => Math.abs(v).toFixed(2).replace(".", ",");
  return `${f(lat)}° ${lat >= 0 ? "N" : "S"}   ·   ${f(lon)}° ${lon >= 0 ? "E" : "O"}`;
}

/* ------------------------------------------------------------------------ *
 * Les thèmes de couleur (27/11, Alexandra : « pouvoir modifier les couleurs
 * du fond !!! créer des thèmes et margaux pourra en créer aussi (ça modifie
 * chaque couleur avec le dégradé comme il faut) »).
 *
 * Un thème, c'est TROIS couleurs choisies : le fond, les étoiles, les
 * dorures (anneau, points cardinaux, coordonnées). Tout le reste en découle,
 * toujours dans les mêmes proportions que le thème « Nuit » d'origine : le
 * dégradé du ciel (plus sombre en haut, un peu plus clair à l'horizon), le
 * dôme de la carte, les deux collines, le trait des constellations. Changer
 * le fond change donc chaque teinte « comme il faut », sans dix couleurs à
 * accorder à la main.
 *
 * Rangés dans le réglage `ciel.themes` (BO › Ciel étoilé). Absent ou vide :
 * les thèmes de base ci-dessous.
 * ------------------------------------------------------------------------ */
export interface ThemeCiel {
  id: string;
  nom: string;
  fond: string;
  etoiles: string;
  dorures: string;
  /** Proposé aux clientes ; un thème décoché reste au BO. */
  actif?: boolean;
  /**
   * La couleur des ombres chinoises (27/11, Alexandra : « dans le réglage
   * thème on doit pouvoir régler la couleur des persos »). Absente : celle
   * de la colline du premier plan, comme avant.
   */
  personnages?: string;
}

/** Les couleurs d'un thème dont le dessin a besoin. */
export type CouleursTheme = Pick<ThemeCiel, "fond" | "etoiles" | "dorures" | "personnages">;

export const REGLAGE_THEMES_CIEL = "ciel.themes";

export const THEMES_CIEL_DE_BASE: ThemeCiel[] = [
  { id: "nuit", nom: "Nuit", fond: "#16243d", etoiles: "#fbf7ec", dorures: "#d9c38f", actif: true },
  { id: "encre", nom: "Encre", fond: "#101114", etoiles: "#f5f2ea", dorures: "#c9b48a", actif: true },
  { id: "sapin", nom: "Sapin", fond: "#1d3a33", etoiles: "#f6f1e4", dorures: "#d6b97c", actif: true },
  { id: "bordeaux", nom: "Bordeaux", fond: "#4a1f2a", etoiles: "#fbefe6", dorures: "#e0b98a", actif: true },
  // Le thème de la nuit de Noël (27/11, Alexandra : « On y ajoute un thème rouge et or. ») :
  // rouge profond, anneau or — essayé sur le ciel du 24/12 à Mulhouse.
  { id: "noel", nom: "Noël", fond: "#7c1420", etoiles: "#fff6e5", dorures: "#e9c56b", actif: true },
  { id: "rose", nom: "Rose poudré", fond: "#9e6871", etoiles: "#fffaf5", dorures: "#fff1dc", actif: true },
  { id: "creme", nom: "Crème", fond: "#efe6d6", etoiles: "#22304a", dorures: "#a8834a", actif: true },
];

const HEX = /^#[0-9a-f]{6}$/i;

/** Une couleur #rrggbb, ou le repli. */
function couleurSure(v: unknown, repli: string): string {
  const t = String(v ?? "").trim();
  return HEX.test(t) ? t.toLowerCase() : repli;
}

/** Un thème lu au réglage, rendu sûr (couleurs valides, nom borné). */
export function themeSur(brut: unknown, rang = 0): ThemeCiel | null {
  if (!brut || typeof brut !== "object") return null;
  const b = brut as Record<string, unknown>;
  const nom = String(b.nom ?? "").trim().slice(0, 40);
  if (!nom) return null;
  const id =
    String(b.id ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "")
      .slice(0, 40) || `theme-${rang + 1}`;
  const base = THEMES_CIEL_DE_BASE[0]!;
  return {
    id,
    nom,
    fond: couleurSure(b.fond, base.fond),
    etoiles: couleurSure(b.etoiles, base.etoiles),
    dorures: couleurSure(b.dorures, base.dorures),
    actif: b.actif !== false,
    ...(HEX.test(String(b.personnages ?? "").trim()) ? { personnages: String(b.personnages).trim().toLowerCase() } : {}),
  };
}

/** Les thèmes tels que réglés (tous), ou ceux de base. */
export function themesDuReglage(valeur: unknown): ThemeCiel[] {
  if (!Array.isArray(valeur)) return THEMES_CIEL_DE_BASE;
  const vus = new Set<string>();
  const liste: ThemeCiel[] = [];
  valeur.forEach((t, i) => {
    const th = themeSur(t, i);
    if (th && !vus.has(th.id)) {
      vus.add(th.id);
      liste.push(th);
    }
  });
  return liste.length ? liste : THEMES_CIEL_DE_BASE;
}

/** Mélange deux couleurs #rrggbb : `part` de `vers` dans `de`. */
export function melange(de: string, vers: string, part: number): string {
  const a = [1, 3, 5].map((i) => parseInt(de.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(vers.slice(i, i + 2), 16));
  return (
    "#" +
    a
      .map((x, i) => Math.round(x + (b[i]! - x) * part))
      .map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Clarté perçue (0 noir, 1 blanc). */
function clarte(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Toutes les teintes d'un thème, tirées de ses trois couleurs. Les parts de
 * noir et de blanc reproduisent le thème « Nuit » d'origine (#0b1424 en haut,
 * #16243d, #1f3050 à l'horizon…). Sur un fond clair (« Crème »), le haut
 * fonce à peine : un ciel crème qui vire au gris en haut serait sale.
 */
export function teintesDuTheme(t: CouleursTheme) {
  const clair = clarte(t.fond) > 0.55;
  const noir = "#000000";
  const blanc = "#ffffff";
  return {
    haut: melange(t.fond, noir, clair ? 0.06 : 0.45),
    milieu: t.fond,
    horizon: melange(t.fond, blanc, clair ? 0.25 : 0.1),
    domeCentre: melange(t.fond, blanc, clair ? 0.2 : 0.07),
    domeBord: melange(t.fond, noir, clair ? 0.04 : 0.18),
    collineLoin: melange(t.fond, noir, clair ? 0.12 : 0.3),
    collinePres: melange(t.fond, noir, clair ? 0.22 : 0.55),
    /** Les ombres chinoises : la couleur du thème, sinon la colline. */
    personnages: t.personnages && HEX.test(t.personnages) ? t.personnages : melange(t.fond, noir, clair ? 0.22 : 0.55),
    constellations: melange(t.etoiles, t.fond, 0.2),
    /** Le halo des plus brillantes : discret sur fond clair, sinon des taches. */
    halo: clair ? 0.1 : 0.35,
    etoiles: t.etoiles,
    dorures: t.dorures,
  };
}

/* ------------------------------------------------------------------------ *
 * Les styles et la mise en page (27/11, Alexandra : « peut-être choisir un
 * style de constellation (double donc couple, simple, etc) », « pas de drag
 * and drop par les clients surtout, ils vont faire n'imp ça doit être
 * simple », « pouvoir mettre le texte en haut ou en bas (donc décaler le
 * cercle) »).
 *
 * Quatre styles : le ciel de cette nuit (l'actuel), un signe dans un cercle,
 * un couple (deux cercles qui se touchent), un signe sans cercle. Et deux
 * places du texte : en haut (le dessin descend), en bas (il monte). Le style
 * et la place décident de tout : où est le dessin, où vont les trois lignes
 * (posées par la fenêtre du ciel, apps/web/src/islands/AfficheIA.tsx, qui
 * reprend les fractions `haut` et `bas` ci-dessous — si elles changent ici,
 * les changer là-bas).
 * ------------------------------------------------------------------------ */
export const STYLES_CIEL = ["nuit", "signe", "couple", "libre"] as const;
export type StyleCiel = (typeof STYLES_CIEL)[number];
export type PlaceTexte = "haut" | "bas";

/** Le texte va en haut pour le ciel de cette nuit (comme avant), en bas pour un signe. */
export const placeParDefaut = (style: StyleCiel): PlaceTexte => (style === "nuit" ? "haut" : "bas");

/**
 * Où se dessine le cercle (centre `cy` et rayon `R`, en pixels du fichier),
 * et la bande qu'occupe le dessin (`haut`, `bas`, en fraction de la hauteur) :
 * les lignes de texte se posent au-dessus de `haut` ou sous `bas`. Pour un
 * couple, `R` est le rayon de chacun des deux cercles.
 */
/*
 * La mise en page CENTRÉE (27/11 au soir, Alexandra : « quand on crée la
 * constellation, elle doit être au milieu au début, puis poussée si on ajoute
 * du texte (en fonction d'en bas ou d'en haut) et le texte entier (les 3
 * lignes) on doit pouvoir le centrer au milieu de la place dispo, en haut ou
 * en bas, par rapport à la constellation »).
 *
 * La place : de 3,5 % sous le haut de la feuille jusqu'à 85 % de sa hauteur
 * (les collines), ou 70 % quand des personnages sont posés (leur bande à eux,
 * dessous). Sans texte, le dessin se centre dans cette place. Avec un texte de
 * hauteur h (envoyé par la fiche, en fraction de la hauteur), le dessin se
 * pousse de ce qu'il faut pour garder au texte sa place plus l'écart
 * (ECART_TEXTE_CIEL) ; le texte se pose ensuite, côté fiche, à cet écart du
 * dessin, en haut comme en bas. Trop long, le dessin rapetisse (jusqu'à la
 * moitié de son rayon).
 *
 * La fenêtre du ciel (apps/web/src/islands/CielEtoile.tsx, zoneDuDessin) fait
 * le MÊME calcul : si l'un change, changer l'autre.
 */
export const MARGE_HAUT_CIEL = 0.035;
/**
 * L'écart entre le bloc de texte et le dessin, LE MÊME en haut et en bas
 * (27/11 vers 23 h 55, Alexandra, captures du signe « Gémeaux » : « problème
 * d'espacement entre texte en haut et texte en bas » — centré dans sa place,
 * le texte du haut flottait loin du cercle, celui du bas le touchait presque).
 * Le texte se pose maintenant à cet écart du dessin, des deux côtés ; le
 * dessin lui garde cette place en se poussant (dispositionCentree).
 */
export const ECART_TEXTE_CIEL = 0.05;
/**
 * Le bas de la place du dessin et du texte : FIXE, avec ou sans personnages
 * (27/11 au soir, Alexandra : « quand j'ajoute un perso ça décale la
 * constellation ça devrait pas »). La bande des personnages, dessous, est
 * toujours gardée ; seul le texte pousse le dessin. 0,76 depuis que le cercle
 * est au milieu de la page : il y tient plus grand.
 */
export const basDeLaPlace = (_personnages?: boolean): number => 0.76;

/** Hauteur du dessin pour un rayon R (en px) : D = a R + b, et du haut au centre : c R + e. */
function empriseDuDessin(style: StyleCiel, ville: boolean): { a: number; b: number; c: number; e: number } {
  if (style === "nuit") return { a: 2, b: 93 + (ville ? 257 : 192), c: 1, e: 93 };
  if (style === "couple") return { a: 2.14, b: 12, c: 1.14, e: 0 };
  if (style === "libre") return { a: 1.76, b: 0, c: 0.78, e: 0 };
  return { a: 2, b: 48, c: 1, e: 24 };
}

export function dispositionCentree(
  style: StyleCiel,
  texte: PlaceTexte,
  ville: boolean,
  personnages: boolean,
  hauteurTexte: number,
): { cy: number; R: number; haut: number; bas: number } {
  const { W, H } = dimensionsDuCiel(style);
  const { a, b, c, e } = empriseDuDessin(style, ville);
  const Rdefaut = style === "couple" ? W * 0.17 : W * 0.34;
  const A = MARGE_HAUT_CIEL * H;
  const B = basDeLaPlace(personnages && style === "nuit") * H;
  const h = Math.max(0, hauteurTexte) * H;
  const g = h > 0 ? ECART_TEXTE_CIEL * H : 0;
  // Le centre du cercle au MILIEU DE LA PAGE, quel que soit le style, avec ou
  // sans personnages (27/11 au soir, Alexandra : « il faut vraiment que la
  // constellation, peu importe le style d'affichage, soit au milieu de la
  // page […] si on ajoute un texte, ça pousse un petit peu, soit vers le
  // haut, soit vers le bas, la constellation »). Un texte la pousse du
  // strict nécessaire pour ne pas le toucher (« un petit peu »).
  // Sa taille : la plus grande qui tient CENTRÉE au milieu de la page, sans
  // texte (entre la marge du haut et la bande des personnages). Elle ne
  // change plus ensuite : un texte ne fait que pousser le cercle de ce qu'il
  // faut pour ne pas le toucher ; s'il n'y a vraiment plus la place, alors
  // seulement le rayon se réduit.
  const hautMin = A + (texte === "haut" ? h + g : 0);
  const basMax = B - (texte === "bas" ? h + g : 0);
  let R = Math.min(Rdefaut, (H / 2 - e - A) / c, (B - H / 2 - (b - e)) / (a - c));
  let cy = H / 2;
  if (cy - c * R - e < hautMin) cy = hautMin + c * R + e;
  if (cy + (a - c) * R + (b - e) > basMax) cy = basMax - (a - c) * R - (b - e);
  if (cy - c * R - e < hautMin - 0.5) {
    R = Math.max(Rdefaut * 0.5, (basMax - hautMin - b) / a);
    cy = hautMin + c * R + e;
  }
  const haut = cy - c * R - e;
  const D = a * R + b;
  return { cy, R, haut: haut / H, bas: (haut + D) / H };
}

export function dispositionDuCiel(
  style: StyleCiel,
  texte: PlaceTexte,
  ville = false,
  personnages = false,
  /** Envoyée par la fiche depuis le 27/11 au soir : la mise en page centrée. */
  hauteurTexte?: number,
): { cy: number; R: number; haut: number; bas: number } {
  if (typeof hauteurTexte === "number") return dispositionCentree(style, texte, ville, personnages, hauteurTexte);
  const W = LARGEUR_CIEL;
  const H = HAUTEUR_CIEL;
  /*
   * Texte en haut, le dessin remonte et rapetisse un peu (27/11, Alexandra :
   * « trop bas la constellation quand c'est en mode texte en haut ») : sous
   * lui, la place des personnages, sans que les coordonnées touchent une
   * tête. Le ciel de cette nuit SANS personnage garde le cercle d'avant au
   * pixel près (les ciels déjà vendus se redessinent pareil).
   */
  if (style === "nuit") {
    const remonte = texte === "haut" && personnages;
    const cy = texte === "haut" ? (remonte ? H * 0.49 : H * CENTRE_Y_CIEL) : H * 0.31;
    const R = texte === "haut" && !remonte ? W * 0.34 : W * 0.31;
    // Haut : la lettre N ; bas : les coordonnées, ou la ville et les coordonnées.
    return { cy, R, haut: (cy - R - 93) / H, bas: (cy + R + (ville ? 257 : 192)) / H };
  }
  if (style === "couple") {
    // En paysage (27/11) : la feuille couchée, 3508 × 2480. Deux cercles côte
    // à côte de 0,17 de la largeur chacun ; le texte au-dessus (cercles à
    // 0,60 de la hauteur) ou dessous (à 0,36). La date du cercle de gauche
    // monte en arc au-dessus de lui.
    const { W: Wp, H: Hp } = dimensionsDuCiel("couple");
    const cy = Hp * (texte === "haut" ? 0.6 : 0.36);
    const R = Wp * 0.17;
    return { cy, R, haut: (cy - R * 1.14) / Hp, bas: (cy + R + 12) / Hp };
  }
  const cy = H * (texte === "haut" ? 0.48 : 0.33);
  const R = W * (texte === "haut" ? 0.32 : 0.34);
  if (style === "libre") return { cy, R, haut: (cy - R * 0.78) / H, bas: (cy + R * 0.98) / H };
  return { cy, R, haut: (cy - R - 24) / H, bas: (cy + R + 24) / H };
}

/** Ce que la cliente a réglé, une fois lu et vérifié (POST /ia/ciel). */
export interface ReglagesCiel {
  style: StyleCiel;
  texte: PlaceTexte;
  /** Un signe (signe, sans cercle), deux (couple), aucun (ciel de cette nuit). */
  signes: IdSigne[];
  /** Les dates de naissance écrites sur l'affiche, une par signe (null : pas de date). */
  dates: (string | null)[];
  /** Les ombres chinoises, de gauche à droite (ciel-silhouettes.ts). */
  silhouettes: string[];
  /**
   * La taille de TOUTES les ombres de l'affiche, petite / moyenne / grande
   * (27/11 au soir, Alexandra : « 3 tailles différentes […] pour tous les
   * personnages la même taille, sinon on va se retrouver avec des deltas
   * bizarres »). Absente : moyenne, la taille d'avant.
   */
  tailleSilhouettes?: "s" | "m" | "l";
  langue: LangueCiel;
  /** Hauteur du bloc de texte, en fraction de la hauteur (mise en page centrée, 27/11 au soir). */
  hauteurTexte?: number;
  /**
   * Où le client a posé le dessin (01/12, Alexandra : « pour ciel étoilé
   * uniquement, pouvoir bouger la constellation comme on veut ») : le CENTRE
   * du dessin (le cercle ; pour un couple, le point où les deux cercles se
   * touchent), en fractions de la feuille (0..1). Absent : la place calculée
   * (dispositionDuCiel), au pixel près comme avant.
   */
  positionDessin?: { x: number; y: number };
  /**
   * La taille de toutes les ombres, en continu (01/12, Alexandra : « pour la
   * taille des persos il faut mettre le même système que sur les autres
   * affiches normales ») : le facteur du curseur et du pincement, borné comme
   * le groupe des affiches normales (TAILLE_GROUPE_MIN/MAX,
   * packages/configurator/src/store.ts). Présent, il remplace
   * tailleSilhouettes, qui reste lu pour les ciels d'avant.
   */
  echelleSilhouettes?: number;
  /**
   * La place de chaque scène, posée au doigt ou à la souris (01/12, Alexandra :
   * « on peut déplacer les personnages […] à la souris et au doigt SUR LA MÊME
   * LIGNE seulement, pas de haut et bas », « On peut déplacer comme on veut,
   * même si ça se chevauche ») : alignée sur `silhouettes`, le MILIEU de la
   * scène en fraction de la largeur (0..1), ou null pour sa place automatique
   * dans le groupe. La hauteur ne se choisit pas : les pieds restent sur la
   * colline. Absente : le groupe d'avant, au pixel près.
   */
  placesSilhouettes?: (number | null)[];
  /**
   * La taille de chaque scène (01/12, Alexandra : « un curseur de taille sous
   * chaque ombre de la liste ») : alignée sur `silhouettes`, un facteur
   * (ECHELLE_SILHOUETTES_MIN–MAX) qui s'ajoute à celui de toutes les ombres
   * (echelleSilhouettes), ou null pour 1. Absente : comme avant.
   */
  echellesSilhouettes?: (number | null)[];
}

/** Les bornes du facteur des ombres : celles du groupe des affiches normales (TAILLE_GROUPE_MIN/MAX). */
export const ECHELLE_SILHOUETTES_MIN = 0.7;
export const ECHELLE_SILHOUETTES_MAX = 1.3;

/**
 * Le facteur appliqué aux ombres : le continu s'il est là, sinon l'une des
 * trois tailles d'avant (petite 0,8, grande 1,25), sinon 1.
 */
export function facteurSilhouettes(r: { echelleSilhouettes?: number; tailleSilhouettes?: "s" | "m" | "l" }): number {
  if (typeof r.echelleSilhouettes === "number") return r.echelleSilhouettes;
  return r.tailleSilhouettes === "s" ? 0.8 : r.tailleSilhouettes === "l" ? 1.25 : 1;
}

/**
 * Le centre du dessin, en pixels : celui posé par le client (01/12), sinon
 * le milieu de la largeur et la hauteur calculée (`cy` de dispositionDuCiel).
 * Le rayon ne change pas : on déplace le dessin, on ne le redimensionne pas.
 * La fenêtre du ciel (apps/web/src/islands/CielEtoile.tsx, geometrieDuDessin)
 * fait le même calcul pour son fantôme : si l'un change, changer l'autre.
 */
export function centreDuDessin(
  style: StyleCiel,
  cyCalcule: number,
  positionDessin?: { x: number; y: number },
): { cx: number; cy: number } {
  const { W, H } = dimensionsDuCiel(style);
  if (!positionDessin) return { cx: W / 2, cy: cyCalcule };
  return { cx: positionDessin.x * W, cy: positionDessin.y * H };
}

/**
 * La place du dessin gardée AU-DESSUS de la bande des personnages (01/12,
 * relecture : « glissé tout en bas, le cercle peut passer sous les collines,
 * ce qui cache la ville et les coordonnées, et sous les têtes des
 * personnages ») : le bas du dessin, légende comprise (empriseDuDessin), ne
 * descend jamais sous basDeLaPlace. Celle demandée si elle y tient (le même
 * objet : rien ne change au dessin), sinon remontée juste ce qu'il faut. La
 * fenêtre du ciel borne déjà son glisser au même endroit (CielEtoile.tsx,
 * geometrieDuDessin ; AfficheIA.tsx, bornerDessin) : ici, le garde-fou, pour
 * une tablette restée sur une page d'avant par exemple. Si l'un change,
 * changer l'autre. `R` : le rayon calculé (dispositionDuCiel).
 */
export function positionDessinBornee(
  style: StyleCiel,
  R: number,
  ville: boolean,
  positionDessin?: { x: number; y: number },
): { x: number; y: number } | undefined {
  if (!positionDessin) return undefined;
  const { H } = dimensionsDuCiel(style);
  const { a, b, c, e } = empriseDuDessin(style, ville);
  const yMax = (basDeLaPlace(true) * H - ((a - c) * R + (b - e))) / H;
  if (positionDessin.y <= yMax) return positionDessin;
  return { x: positionDessin.x, y: Math.max(0, Math.floor(yMax * 10000) / 10000) };
}

/** Au plus quatre personnages sur un ciel (27/11). */
export const SILHOUETTES_MAX = 8;

/**
 * Lit les nouveaux champs de POST /ia/ciel. Rien d'envoyé : le ciel de cette
 * nuit, texte en haut, sans personnage — exactement comme avant. Un champ
 * envoyé mais faux est refusé, jamais corrigé en silence.
 */
export function lireReglagesCiel(
  b: Record<string, unknown>,
): { ok: true; reglages: ReglagesCiel } | { ok: false; error: string } {
  const style = b.style ?? "nuit";
  if (typeof style !== "string" || !(STYLES_CIEL as readonly string[]).includes(style))
    return { ok: false, error: "Style inconnu" };
  const s = style as StyleCiel;
  const texte = b.texte ?? placeParDefaut(s);
  if (texte !== "haut" && texte !== "bas") return { ok: false, error: "Place du texte inconnue" };
  const silhouettes = b.silhouettes ?? [];
  if (
    !Array.isArray(silhouettes) ||
    silhouettes.length > SILHOUETTES_MAX ||
    !silhouettes.every((id) => typeof id === "string" && /^[a-z-]+(:m)?$/.test(id))
  )
    return { ok: false, error: "Personnages invalides" };
  // Un id bien formé mais inconnu (« montre-le-ciel », retiré le 27/11 quand
  // les ombres de l'image d'Alexandra ont remplacé les dessins : « supprime
  // celles que tu as fait tu prends ça ») est ignoré, pas refusé : un ancien
  // réglage enregistré se redessine sans lui.
  const connues = (silhouettes as string[]).filter((id) => SILHOUETTES_ASSISES_PAR_ID.has(id.split(":")[0]!));
  const langue = (LANGUES_CIEL as readonly string[]).includes(String(b.langue)) ? (b.langue as LangueCiel) : "fr";
  const signes: IdSigne[] = [];
  const dates: (string | null)[] = [];
  if (s !== "nuit") {
    const nb = s === "couple" ? 2 : 1;
    const sb = b.signes === undefined ? [] : b.signes;
    const db_ = b.dates === undefined ? [] : b.dates;
    if (!Array.isArray(sb) || !Array.isArray(db_) || sb.length > nb || db_.length > nb)
      return { ok: false, error: "Signe invalide" };
    for (let i = 0; i < nb; i++) {
      const brute = db_[i];
      let date: string | null = null;
      if (brute !== undefined && brute !== null && brute !== "") {
        const m = typeof brute === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(brute) : null;
        const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
        if (!m || !d || d.getUTCDate() !== Number(m[3]) || d.getUTCMonth() !== Number(m[2]) - 1)
          return { ok: false, error: "Date invalide" };
        if (Number(m[1]) < 1900 || Number(m[1]) > 2100) return { ok: false, error: "Date hors limites (1900–2100)" };
        date = brute as string;
      }
      const choisi = sb[i];
      if (choisi !== undefined && choisi !== null && choisi !== "" && !estUnSigne(choisi))
        return { ok: false, error: "Signe inconnu" };
      const signe = estUnSigne(choisi) ? choisi : date ? signeDeLaDate(date) : null;
      if (!signe) return { ok: false, error: "Choisissez une date ou un signe" };
      signes.push(signe);
      dates.push(date);
    }
  }
  // La hauteur du texte (27/11 au soir) : absente, la mise en page d'avant.
  const ht = b.hauteurTexte;
  if (ht !== undefined && (typeof ht !== "number" || !Number.isFinite(ht) || ht < 0 || ht > 0.6))
    return { ok: false, error: "Hauteur du texte invalide" };
  // La place du dessin (01/12) : un objet { x, y } dans la feuille (0..1), sinon refusé.
  const pd = b.positionDessin;
  let positionDessin: { x: number; y: number } | undefined;
  if (pd !== undefined && pd !== null) {
    const p = pd as Record<string, unknown>;
    const dedans = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
    if (typeof pd !== "object" || Array.isArray(pd) || !dedans(p.x) || !dedans(p.y))
      return { ok: false, error: "Place du dessin invalide" };
    positionDessin = { x: p.x as number, y: p.y as number };
  }
  // La taille des ombres en continu (01/12) : bornée comme le groupe des affiches normales.
  const es = b.echelleSilhouettes;
  if (
    es !== undefined &&
    es !== null &&
    (typeof es !== "number" || !Number.isFinite(es) || es < ECHELLE_SILHOUETTES_MIN || es > ECHELLE_SILHOUETTES_MAX)
  )
    return { ok: false, error: "Taille des personnages invalide" };
  // La place et la taille de chaque scène (01/12) : sinon refusées.
  const placesSilhouettes = lireParScene(b.placesSilhouettes, silhouettes as string[], 0, 1);
  if (placesSilhouettes === "refus") return { ok: false, error: "Place des personnages invalide" };
  const echellesSilhouettes = lireParScene(
    b.echellesSilhouettes,
    silhouettes as string[],
    ECHELLE_SILHOUETTES_MIN,
    ECHELLE_SILHOUETTES_MAX,
    1,
  );
  if (echellesSilhouettes === "refus") return { ok: false, error: "Taille des personnages invalide" };
  return {
    ok: true,
    reglages: {
      style: s,
      texte,
      signes,
      dates,
      silhouettes: connues,
      ...(b.tailleSilhouettes === "s" || b.tailleSilhouettes === "l" ? { tailleSilhouettes: b.tailleSilhouettes } : {}),
      langue,
      ...(typeof ht === "number" ? { hauteurTexte: ht } : {}),
      ...(positionDessin ? { positionDessin } : {}),
      ...(typeof es === "number" ? { echelleSilhouettes: es } : {}),
      ...(placesSilhouettes ? { placesSilhouettes } : {}),
      ...(echellesSilhouettes ? { echellesSilhouettes } : {}),
    },
  };
}

/**
 * Un réglage par scène (01/12 : la place, la taille) : un tableau aligné sur
 * les personnages ENVOYÉS, pas plus long qu'eux, chaque case null ou un
 * nombre fini entre `min` et `max` ; sinon "refus", jamais corrigé en
 * silence. Rendu aligné sur les personnages GARDÉS (un id inconnu, ignoré par
 * lireReglagesCiel, emporte sa case ; une case manquante vaut null ; la
 * valeur `neutre` aussi, elle ne change rien au dessin). Aucune case fixée :
 * null, rien à retenir, comme avant.
 */
function lireParScene(
  v: unknown,
  envoyes: readonly string[],
  min: number,
  max: number,
  neutre?: number,
): (number | null)[] | null | "refus" {
  if (v === undefined || v === null) return null;
  if (
    !Array.isArray(v) ||
    v.length > envoyes.length ||
    !v.every((x) => x === null || (typeof x === "number" && Number.isFinite(x) && x >= min && x <= max))
  )
    return "refus";
  const alignees = envoyes.flatMap((id, i) => {
    if (!SILHOUETTES_ASSISES_PAR_ID.has(id.split(":")[0]!)) return [];
    const x = v[i] as number | null | undefined;
    return [typeof x === "number" && x !== neutre ? x : null];
  });
  return alignees.some((x) => x !== null) ? alignees : null;
}

/**
 * Les ombres chinoises posées sur la colline du premier plan, de sa couleur
 * (27/11, Alexandra : « les personnages tu mets uniquement les ombres
 * chinoises hein ! »). Un peu plus petites quand le texte est en bas : il
 * descend vers elles. Le groupe se tient à droite du milieu, d'autant plus
 * près du centre qu'il est nombreux.
 *
 * Et jamais sur un texte (27/11, relecture : « les têtes du couple passent
 * sur 2 NOVEMBRE 1990 », « les silhouettes coupent Passion • Détermination •
 * Magnétisme ») — elles rapetissent plutôt (poserSilhouettes, `plafond`) :
 * - texte en bas : leurs têtes restent sous la place gardée aux trois lignes
 *   (plafondDesSilhouettes ; la fenêtre du ciel y arrête le bloc de lignes) ;
 * - texte en haut, un signe ou un signe sans cercle : celles qui se tiennent
 *   sous la date (à défaut, sous le nom du signe) restent sous elle.
 * - texte en haut, le ciel de cette nuit ou le couple : sous les coordonnées
 *   ou les cercles, remontés pour leur laisser la place (27/11).
 *
 * Rend le <g> des ombres ET la boîte de chaque scène posée (01/12), d'un même
 * calcul : la fiche pose ses poignées sur ces boîtes (boitesDesSilhouettes).
 */
function silhouettesDuCiel(
  ids: readonly string[],
  couleur: string,
  m: {
    style: StyleCiel;
    texte: PlaceTexte;
    ville?: boolean;
    date?: boolean;
    hauteurTexte?: number;
    tailleSilhouettes?: "s" | "m" | "l";
    echelleSilhouettes?: number;
    /** Le milieu de chaque scène posée à la main (01/12), aligné sur `ids`. */
    placesSilhouettes?: readonly (number | null)[];
    /** La taille de chaque scène (01/12), alignée sur `ids`. */
    echellesSilhouettes?: readonly (number | null)[];
  },
): { svg: string; boites: BoiteSilhouette[] } {
  if (!ids.length) return { svg: "", boites: [] };
  // 27/11, Alexandra : « supp ça » — pas de teinte automatique : la couleur
  // du thème (`personnages`), sinon celle de la colline (teintesDuTheme).
  // La feuille du style : couchée pour le couple (27/11).
  const { W, H } = dimensionsDuCiel(m.style);
  let plafond: { y: number; x0?: number; x1?: number } | undefined;
  // Mise en page centrée : les personnages ont leur bande, sous la place.
  if (typeof m.hauteurTexte === "number") plafond = { y: (basDeLaPlace(true) + 0.005) * H };
  else if (m.texte === "bas") plafond = { y: plafondDesSilhouettes(m.style, m.ville) * H };
  else if (m.style === "nuit" || m.style === "couple")
    // Texte en haut (27/11, Alexandra : « trop bas la constellation quand
    // c'est en mode texte en haut ») : jamais une tête sur les coordonnées ou
    // sous les cercles ; le dessin remonté laisse la place, ce n'est qu'un garde-fou.
    plafond = { y: (dispositionDuCiel(m.style, "haut", m.ville, true).bas + 0.015) * H };
  else if (m.style === "signe" || m.style === "libre") {
    // Mêmes mesures que dessinDuSigne (ciel-signes.ts) : la date sous le nom.
    const { cy, R } = dispositionDuCiel(m.style, m.texte);
    const sans = m.style === "libre";
    const bas = m.date ? cy + (sans ? 0.94 : 0.8) * R + 0.05 * R : cy + (sans ? 0.76 : 0.6) * R + 0.09 * R;
    plafond = { y: bas, x0: W / 2 - 0.6 * R, x1: W / 2 + 0.6 * R };
  }
  return placerSilhouettes(ids, {
    couleur,
    largeur: W,
    hauteur: H,
    // Plus grandes (27/11 au soir, Alexandra : « les personnages ombres sont
    // trop petits ») : 0,22 de la hauteur pour 175 cm au lieu de 0,145 — un
    // adulte assis fait 11 % de l'affiche au lieu de 7,5 %. Le plafond
    // (jamais sur un texte) les rapetisse encore s'il le faut.
    // × la taille choisie pour toutes (27/11 au soir) : petite 0,8, grande 1,25 ;
    // en continu depuis le 01/12 (curseur et pincement, facteurSilhouettes).
    taillePx: H * 0.22 * facteurSilhouettes(m),
    // Assises (27/11, Alexandra : « je les veux assis les personnages !!! qui
    // regardent bien », « et ils sont debout mdr »), nettement espacées et sans
    // accessoires autour (27/11, Alexandra : « c'est quoi ce bordel au niveau du
    // rendu ? ») : le groupe seul se lit mieux. Même taille texte en haut et en
    // bas (« les persos doivent pas changer de taille »).
    catalogue: SILHOUETTES_ASSISES_PAR_ID,
    // Les scènes plus proches les unes des autres (28/11 vers 1 h 40, Alexandra :
    // « les compositions doivent être plus proches les unes des autres, il faut
    // réduire l'espace ») : 6 cm au lieu de 22, elles restent distinctes.
    ecart: 6,
    // Centrés au milieu (27/11, Alexandra : « les personnages doivent être
    // centrés au milieu »).
    centre: 0.5,
    ...(plafond ? { plafond } : {}),
    // Déplacées à la main (01/12) : chacune à son milieu, sur la même ligne ;
    // et chacune à sa taille. Absentes, le groupe d'avant.
    ...(m.placesSilhouettes ? { milieux: m.placesSilhouettes } : {}),
    ...(m.echellesSilhouettes ? { echelles: m.echellesSilhouettes } : {}),
  });
}

/**
 * Les boîtes des scènes posées sur un ciel (01/12), en fractions de sa
 * feuille, dans l'ordre de `silhouettes` : le MÊME calcul que l'image
 * (svgDuCiel, svgDuSigne), qui passent à silhouettesDuCiel les mêmes
 * mesures — si l'un change, changer l'autre (tests/ciel-ombres.test.ts les
 * compare). `ville` : le nom de la ville est écrit sous le cercle (ciel de
 * cette nuit).
 */
export function boitesDesSilhouettes(
  r: Pick<ReglagesCiel, "style" | "texte" | "dates" | "silhouettes"> &
    Partial<
      Pick<ReglagesCiel, "hauteurTexte" | "tailleSilhouettes" | "echelleSilhouettes" | "placesSilhouettes" | "echellesSilhouettes">
    >,
  ville = false,
): BoiteSilhouette[] {
  return silhouettesDuCiel(r.silhouettes, "#000000", {
    style: r.style,
    texte: r.texte,
    ...(r.style === "nuit" ? { ville } : { date: !!r.dates[0] }),
    hauteurTexte: r.hauteurTexte,
    tailleSilhouettes: r.tailleSilhouettes,
    echelleSilhouettes: r.echelleSilhouettes,
    placesSilhouettes: r.placesSilhouettes,
    echellesSilhouettes: r.echellesSilhouettes,
  }).boites;
}

/**
 * Texte en bas : la place gardée aux lignes sous le dessin (3 % d'écart, puis
 * 18 % de la hauteur, de quoi poser un titre et deux lignes), et sous elle, à
 * 1,5 % près, le plus haut où monte une tête (27/11). La fenêtre du ciel
 * (apps/web/src/islands/CielEtoile.tsx, `basDuTexte`) arrête le bloc de
 * lignes à `bas + 0,03 + 0,18` quand des personnages sont posés : si l'un
 * change, changer l'autre.
 */
export function plafondDesSilhouettes(style: StyleCiel, ville = false): number {
  return dispositionDuCiel(style, "bas", ville).bas + 0.03 + 0.18 + 0.015;
}

/** Les deux collines du bas, communes à tous les styles. */
function collines(W: number, H: number) {
  return {
    loin: `M0 ${H * 0.895} C ${W * 0.18} ${H * 0.865}, ${W * 0.36} ${H * 0.885}, ${W * 0.55} ${H * 0.878} S ${W * 0.85} ${H * 0.86}, ${W} ${H * 0.875} L ${W} ${H} L 0 ${H} Z`,
    pres: `M0 ${H * 0.925} C ${W * 0.22} ${H * 0.9}, ${W * 0.45} ${H * 0.917}, ${W * 0.62} ${H * 0.912} S ${W * 0.88} ${H * 0.895}, ${W} ${H * 0.908} L ${W} ${H} L 0 ${H} Z`,
  };
}

/**
 * L'affiche d'un signe, d'un couple, ou d'un signe sans cercle (27/11) : le
 * même fond, le même dôme et le même anneau doré que le ciel de cette nuit,
 * au même thème ; dedans, la constellation du signe (ciel-signes.ts). Pas de
 * points cardinaux ni de coordonnées : ce n'est pas le ciel d'un lieu.
 */
export function svgDuSigne(
  reglages: Pick<ReglagesCiel, "style" | "texte" | "signes" | "dates" | "silhouettes" | "langue" | "hauteurTexte" | "tailleSilhouettes"> &
    Partial<Pick<ReglagesCiel, "positionDessin" | "echelleSilhouettes" | "placesSilhouettes" | "echellesSilhouettes">>,
  theme: CouleursTheme = THEMES_CIEL_DE_BASE[0]!,
): string {
  const c = teintesDuTheme(theme);
  // Couchée pour le couple (27/11).
  const { W, H } = dimensionsDuCiel(reglages.style);
  const place = dispositionDuCiel(reglages.style, reglages.texte, false, false, reglages.hauteurTexte);
  const R = place.R;
  // Le centre : posé par le client (01/12), jamais sous la bande des
  // personnages, sinon le calculé, comme avant.
  const { cx, cy } = centreDuDessin(
    reglages.style,
    place.cy,
    positionDessinBornee(reglages.style, R, false, reglages.positionDessin),
  );
  const date = (i: number) => dateEcrite(reglages.dates[i], reglages.langue);
  const couleurs = { etoiles: c.etoiles, dorures: c.dorures };
  const dome = (x: number, r: number) => `<circle cx="${x}" cy="${cy}" r="${r}" fill="url(#dome)"/>`;
  let dessin = "";
  if (reglages.style === "couple") {
    const [a, b] = [cx - R, cx + R];
    dessin =
      dome(a, R) +
      dome(b, R) +
      dessinDuSigne({ id: reglages.signes[0]!, cx: a, cy, R, couleurs, langue: reglages.langue, date: date(0), placeDate: "arc-gauche" }) +
      dessinDuSigne({ id: reglages.signes[1]!, cx: b, cy, R, couleurs, langue: reglages.langue, date: date(1), placeDate: "arc-droite" }) +
      `<circle cx="${a}" cy="${cy}" r="${R}" fill="none" stroke="${c.dorures}" stroke-width="5"/>` +
      `<circle cx="${b}" cy="${cy}" r="${R}" fill="none" stroke="${c.dorures}" stroke-width="5"/>` +
      // Là où les deux cercles se touchent, une petite étoile : le lien.
      petiteEtoile(cx, cy, R * 0.075, c.dorures);
  } else if (reglages.style === "libre") {
    dessin = dessinDuSigne({ id: reglages.signes[0]!, cx, cy, R, couleurs, langue: reglages.langue, date: date(0), placeDate: "dedans", sansCercle: true });
  } else {
    dessin =
      dome(cx, R) +
      dessinDuSigne({ id: reglages.signes[0]!, cx, cy, R, couleurs, langue: reglages.langue, date: date(0), placeDate: "dedans" }) +
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c.dorures}" stroke-width="5"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${R + 22}" fill="none" stroke="${c.dorures}" stroke-opacity="0.45" stroke-width="2"/>`;
  }
  const { loin, pres } = collines(W, H);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="nuit" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c.haut}"/>
      <stop offset="0.75" stop-color="${c.milieu}"/>
      <stop offset="1" stop-color="${c.horizon}"/>
    </linearGradient>
    <radialGradient id="dome" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c.domeCentre}"/>
      <stop offset="1" stop-color="${c.domeBord}"/>
    </radialGradient>
    ${defsDuSigne(c.etoiles, c.halo)}
  </defs>
  <rect width="${W}" height="${H}" fill="url(#nuit)"/>
  ${dessin}
  <path d="${loin}" fill="${c.collineLoin}"/>
  <path d="${pres}" fill="${c.collinePres}"/>${silhouettesDuCiel(reglages.silhouettes, c.personnages, { style: reglages.style, texte: reglages.texte, date: !!reglages.dates[0], hauteurTexte: reglages.hauteurTexte, tailleSilhouettes: reglages.tailleSilhouettes, echelleSilhouettes: reglages.echelleSilhouettes, placesSilhouettes: reglages.placesSilhouettes, echellesSilhouettes: reglages.echellesSilhouettes }).svg}
</svg>`;
}

/** Le SVG du fond, à la taille du fichier. */
export function svgDuCiel(
  lat: number,
  lon: number,
  instant: Date,
  theme: CouleursTheme = THEMES_CIEL_DE_BASE[0]!,
  options: {
    ville?: string | null;
    texte?: PlaceTexte;
    silhouettes?: readonly string[];
    hauteurTexte?: number;
    tailleSilhouettes?: "s" | "m" | "l";
    positionDessin?: { x: number; y: number };
    echelleSilhouettes?: number;
    /** Le milieu de chaque scène déplacée (01/12), aligné sur `silhouettes`. */
    placesSilhouettes?: readonly (number | null)[];
    /** La taille de chaque scène (01/12), alignée sur `silhouettes`. */
    echellesSilhouettes?: readonly (number | null)[];
  } = {},
): string {
  const c = teintesDuTheme(theme);
  const W = LARGEUR_CIEL;
  const H = HAUTEUR_CIEL;
  // Le cercle laisse le haut libre (26/11, « descends un peu le cercle on
  // doit pouvoir avoir la place pour le texte ») : les lignes de texte de
  // l'affiche s'empilent en haut, sur le premier petit tiers. Texte en bas
  // (27/11) : le cercle monte, un peu plus petit (dispositionDuCiel).
  const texte = options.texte ?? "haut";
  // Avec des personnages, texte en haut, le cercle remonte (27/11).
  const personnages = (options.silhouettes ?? []).some((id) => SILHOUETTES_ASSISES_PAR_ID.has(id.split(":")[0]!));
  const avecVille = !!(options.ville ?? "").trim();
  const place = dispositionDuCiel("nuit", texte, avecVille, personnages, options.hauteurTexte);
  const R = place.R;
  // Le centre du cercle : posé par le client (01/12), jamais sous la bande
  // des personnages, sinon le calculé ; tout le suit (lettres N S E O, ville
  // et coordonnées, anneaux).
  const { cx, cy } = centreDuDessin("nuit", place.cy, positionDessinBornee("nuit", R, avecVille, options.positionDessin));
  const px = (p: { x: number; y: number }) => `${(cx + p.x * R).toFixed(1)},${(cy + p.y * R).toFixed(1)}`;

  // Tracés des constellations : un segment n'est gardé que si ses deux
  // bouts sont au-dessus de l'horizon.
  const traits: string[] = [];
  for (const trace of CONSTELLATIONS) {
    let prec: { x: number; y: number } | null = null;
    for (let i = 0; i + 1 < trace.length; i += 2) {
      const { hauteur, azimut } = horizontales(trace[i]!, trace[i + 1]!, lat, lon, instant);
      const p = surLaCarte(hauteur, azimut);
      if (p && prec) traits.push(`M${px(prec)}L${px(p)}`);
      prec = p;
    }
  }

  const etoiles: string[] = [];
  const brillantes: string[] = [];
  for (let i = 0; i + 2 < ETOILES.length; i += 3) {
    const mag = ETOILES[i + 2]!;
    const { hauteur, azimut } = horizontales(ETOILES[i]!, ETOILES[i + 1]!, lat, lon, instant);
    const p = surLaCarte(hauteur, azimut);
    if (!p) continue;
    const r = Math.max(1.8, (6.2 - mag) * 2.5);
    const [x, y] = px(p).split(",");
    etoiles.push(`<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}"/>`);
    if (mag < 1.6) brillantes.push(`<circle cx="${x}" cy="${y}" r="${(r * 3.2).toFixed(1)}"/>`);
  }

  // Collines : deux plans, le plus proche le plus sombre. Courbes fixes —
  // la même scène pour tout le monde, seul le ciel change.
  const { loin: collineLoin, pres: collinePres } = collines(W, H);

  const etiquette = (txt: string, x: number, y: number) =>
    `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" text-anchor="middle" dominant-baseline="middle">${txt}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="nuit" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c.haut}"/>
      <stop offset="0.75" stop-color="${c.milieu}"/>
      <stop offset="1" stop-color="${c.horizon}"/>
    </linearGradient>
    <radialGradient id="dome" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${c.domeCentre}"/>
      <stop offset="1" stop-color="${c.domeBord}"/>
    </radialGradient>
    <radialGradient id="halo">
      <stop offset="0" stop-color="${c.etoiles}" stop-opacity="${c.halo}"/>
      <stop offset="1" stop-color="${c.etoiles}" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="cercle"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#nuit)"/>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#dome)"/>
  <g clip-path="url(#cercle)">
    <path d="${traits.join("")}" stroke="${c.constellations}" stroke-opacity="0.35" stroke-width="3" fill="none" stroke-linecap="round"/>
    <g fill="url(#halo)">${brillantes.join("")}</g>
    <g fill="${c.etoiles}">${etoiles.join("")}</g>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${c.dorures}" stroke-width="5"/>
  <circle cx="${cx}" cy="${cy}" r="${R + 22}" fill="none" stroke="${c.dorures}" stroke-opacity="0.45" stroke-width="2"/>
  <g font-family="League Spartan, DejaVu Sans, sans-serif" font-size="46" fill="${c.dorures}" letter-spacing="4">
    ${etiquette("N", cx, cy - R - 70)}
    ${etiquette("S", cx, cy + R + 70)}
    ${etiquette("E", cx - R - 70, cy)}
    ${etiquette("O", cx + R + 70, cy)}
  </g>
  ${legendeDuLieu(options.ville ?? null, cx, cy + R, c.dorures, coordonnees(lat, lon))}
  <path d="${collineLoin}" fill="${c.collineLoin}"/>
  <path d="${collinePres}" fill="${c.collinePres}"/>${silhouettesDuCiel(options.silhouettes ?? [], c.personnages, { style: "nuit", texte, ville: avecVille, hauteurTexte: options.hauteurTexte, tailleSilhouettes: options.tailleSilhouettes, echelleSilhouettes: options.echelleSilhouettes, placesSilhouettes: options.placesSilhouettes, echellesSilhouettes: options.echellesSilhouettes }).svg}
</svg>`;
}

/** Le fond en PNG. */
export async function rendreCiel(
  lat: number,
  lon: number,
  instant: Date,
  theme?: CouleursTheme,
  options: {
    ville?: string | null;
    texte?: PlaceTexte;
    silhouettes?: readonly string[];
    hauteurTexte?: number;
    tailleSilhouettes?: "s" | "m" | "l";
    positionDessin?: { x: number; y: number };
    echelleSilhouettes?: number;
    placesSilhouettes?: readonly (number | null)[];
    echellesSilhouettes?: readonly (number | null)[];
  } = {},
): Promise<Buffer> {
  return sharp(Buffer.from(svgDuCiel(lat, lon, instant, theme, options))).png().toBuffer();
}

/** Les thèmes réglés au BO (tous, actifs ou non). */
export async function lireThemesCiel(): Promise<ThemeCiel[]> {
  const [ligne] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(eq(schema.settings.key, REGLAGE_THEMES_CIEL));
  return themesDuReglage(ligne?.value);
}

/**
 * Les villes du monde (26/11, Alexandra : « j'aimerais qu'on puisse taper la
 * ville qu'on veut », puis « faut toutes les villes de google maps ») :
 * GeoNames, CC BY 4.0 — toutes les localités de France, de Suisse, de
 * Belgique et du Luxembourg (villages et lieux-dits compris), l'Allemagne,
 * l'Italie et l'Espagne dès 1 000 habitants, le reste du monde dès 5 000 ;
 * 197 000 lieux avec leur fuseau horaire. Lu au premier appel,
 * gardé en mémoire ensuite. Aucune recherche ne part chez un tiers : ce que
 * la cliente tape reste chez nous.
 */
export interface Ville {
  nom: string;
  pays: string;
  region: string;
  lat: number;
  lon: number;
  fuseau: string;
  habitants: number;
  /** Nom et autres noms, sans accents ni tirets, pour la recherche. */
  cles: string[];
}

/** « Saint-Louis », « saint louis », « SAINT LOUIS » → « saint louis ». */
export function normaliserNom(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\s'’\-.]+/g, " ")
    .trim();
}

let villes: Ville[] | null = null;
function lesVilles(): Ville[] {
  if (villes) return villes;
  const brut = gunzipSync(readFileSync(new URL("./ciel-villes.tsv.gz", import.meta.url))).toString("utf8");
  villes = [];
  for (const ligne of brut.split("\n")) {
    if (!ligne || ligne.startsWith("#")) continue;
    const [nom, autres, pays, region, lat, lon, fuseau, habitants] = ligne.split("\t");
    if (!nom || !fuseau) continue;
    villes.push({
      nom,
      pays: pays ?? "",
      region: region ?? "",
      lat: Number(lat),
      lon: Number(lon),
      fuseau,
      habitants: Number(habitants) || 0,
      cles: [normaliserNom(nom), ...(autres ? autres.split("|") : [])],
    });
  }
  return villes;
}

/**
 * Les villes dont un nom commence par ce qui est tapé : le nom exact d'abord,
 * puis les plus peuplées — la France passe devant à taille comparable (une
 * boutique française : « Colmar » avant un homonyme lointain).
 */
export function chercherVilles(q: string, max = 8): Omit<Ville, "cles">[] {
  const n = normaliserNom(q);
  if (n.length < 2) return [];
  const trouvees: { v: Ville; exacte: boolean }[] = [];
  for (const v of lesVilles()) {
    let ok = false;
    let exacte = false;
    for (const c of v.cles) {
      if (c.startsWith(n)) {
        ok = true;
        if (c === n) exacte = true;
      }
    }
    if (ok) trouvees.push({ v, exacte });
  }
  const poids = (t: { v: Ville; exacte: boolean }) =>
    (t.exacte ? 1e12 : 0) + t.v.habitants * (t.v.pays === "FR" ? 20 : 1);
  return trouvees
    .sort((a, b) => poids(b) - poids(a))
    .slice(0, max)
    .map(({ v: { cles: _c, ...reste } }) => reste);
}

/**
 * Un compteur par minute et par adresse, à part pour chaque route (27/11).
 *
 * Alexandra, en essayant la fiche (thème « encre ») : « Trop de demandes
 * d'affilée » — « Pour ÇA il faut pas de limite ! parce que ça consomme pas
 * de token. » Il y avait 10 appels par minute, et ce compteur était PARTAGÉ
 * entre la création d'un ciel et les aperçus de thèmes du BO : ouvrir BO ›
 * Ciel étoilé : couleurs en usait déjà six. Désormais aucune limite qu'une
 * personne puisse atteindre : seulement un garde-fou contre les robots, à
 * 120 par minute, chaque route le sien. Un ciel ne coûte aucun jeton, mais
 * environ 0,3 s de processeur et près de 1 Mo de disque gardé 30 jours s'il
 * n'est pas acheté : sans rien, un script remplirait le disque.
 *
 * Rend une fonction qui compte l'appel de cette adresse et dit s'il dépasse.
 * Exportée pour les essais (tests/ciel.test.ts).
 */
export function compteurParMinute(max: number): (ip: string) => boolean {
  const appels = new Map<string, number[]>();
  return (ip: string) => {
    const maintenant = Date.now();
    const recents = (appels.get(ip) ?? []).filter((t) => maintenant - t < 60_000);
    recents.push(maintenant);
    appels.set(ip, recents);
    if (appels.size > 5000)
      for (const [k, v] of appels) if (!v.some((t) => maintenant - t < 60_000)) appels.delete(k);
    return recents.length > max;
  };
}

/** Le garde-fou de chaque route : 120 par minute et par adresse. */
export const CIELS_PAR_MINUTE = 120;
const tropDeCiels = compteurParMinute(CIELS_PAR_MINUTE);
const tropDApercusDeThemes = compteurParMinute(CIELS_PAR_MINUTE);

export function mountCielRoutes(app: Hono): void {
  /** GET /ia/ciel/villes?q=mulh → les villes proposées sous le champ. */
  app.get("/ia/ciel/villes", (c: Context) => {
    const q = String(c.req.query("q") ?? "").slice(0, 60);
    return c.json(
      { villes: chercherVilles(q) },
      200,
      { "Cache-Control": "public, max-age=86400" },
    );
  });

  /**
   * GET /ia/ciel/silhouettes → les tracés des ombres chinoises (27/11), pour
   * les vignettes de l'étape Personnages : les mêmes que ceux posés sur le ciel.
   */
  app.get("/ia/ciel/silhouettes", (c: Context) =>
    c.json(
      {
        silhouettes: SILHOUETTES_ASSISES.map(({ id, d, gauche, droite, haut }) => ({ id, d, gauche, droite, haut })),
        // Les scènes, par groupe (27/11 au soir : « trop de possibilités ») :
        // seul·e, en couple, maman, papa ou parents et enfants (28/11), avec un
        // animal ; la fiche a sa propre liste (GROUPES_SILHOUETTES).
        groupes: GROUPES_OMBRES.map((g) => ({ id: g, scenes: OMBRES_2.filter((o) => o.groupe === g).map((o) => o.id) })),
      },
      200,
      { "Cache-Control": "public, max-age=3600" },
    ),
  );

  /**
   * GET /ia/ciel/reglages/:publicId → les réglages d'un ciel déjà dessiné
   * (27/11 au soir, Alexandra : « quand on est dans le panier, on puisse
   * modifier une affiche […] et la remettre modifiée ») : la fiche rouvre son
   * formulaire tel qu'il était. Lecture seule ; rien d'autre que ce que la
   * cliente a elle-même saisi (pas d'adresse IP, pas de panier). Le publicId
   * est un identifiant tiré au hasard, celui de la ligne de son panier.
   */
  app.get("/ia/ciel/reglages/:publicId", async (c: Context) => {
    const [g] = await db
      .select({ prompt: schema.aiGenerations.prompt, model: schema.aiGenerations.model, size: schema.aiGenerations.size })
      .from(schema.aiGenerations)
      .where(eq(schema.aiGenerations.publicId, c.req.param("publicId") ?? ""));
    if (!g || g.model !== MODELE_CIEL) return c.notFound();
    let lu: Record<string, unknown> = {};
    try {
      lu = JSON.parse(g.prompt ?? "{}") as Record<string, unknown>;
    } catch {
      lu = {};
    }
    const garde = [
      "style", "signes", "dates", "date", "heure", "fuseau", "lieu", "lat", "lon", "afficherVille",
      "texte", "silhouettes", "hauteurTexte", "tailleSilhouettes",
      // 01/12 : la place du dessin et la taille des ombres en continu.
      "positionDessin", "echelleSilhouettes",
      // 01/12 : la place et la taille de chaque scène sur la colline.
      "placesSilhouettes", "echellesSilhouettes",
    ];
    const reglages: Record<string, unknown> = Object.fromEntries(garde.filter((k) => k in lu).map((k) => [k, lu[k]]));
    const t = lu.theme as { id?: unknown } | undefined;
    if (t && typeof t.id === "string") reglages.theme = t.id;
    // Les boîtes des scènes (01/12), recalculées depuis ces réglages : rouvert
    // du panier, le ciel garde ses poignées pour déplacer les personnages. Un
    // réglage illisible : pas de boîtes, la fiche s'en passe.
    let boitesSilhouettes: BoiteSilhouette[] = [];
    try {
      const lus = lireReglagesCiel(lu);
      if (lus.ok) boitesSilhouettes = boitesDesSilhouettes(lus.reglages, lu.afficherVille === true);
    } catch {
      boitesSilhouettes = [];
    }
    return c.json(
      { reglages, size: g.size, ...(boitesSilhouettes.length ? { boitesSilhouettes } : {}) },
      200,
      { "Cache-Control": "no-store" },
    );
  });

  /**
   * GET /ia/ciel/themes → les thèmes proposés aux clientes (actifs), avec
   * les teintes de leur dégradé pour dessiner la pastille de chacun.
   */
  app.get("/ia/ciel/themes", async (c: Context) => {
    const themes = (await lireThemesCiel()).filter((t) => t.actif !== false);
    return c.json({
      themes: themes.map((t) => {
        const tt = teintesDuTheme(t);
        return { id: t.id, nom: t.nom, fond: t.fond, etoiles: t.etoiles, dorures: t.dorures, haut: tt.haut, horizon: tt.horizon };
      }),
    });
  });

  /**
   * GET /ia/ciel/apercu-theme?fond=%23…&etoiles=%23…&dorures=%23… → une
   * petite affiche (600 px) sur un ciel fixe : l'aperçu d'un thème au BO,
   * pendant qu'on choisit ses couleurs. Gardée en mémoire par couleurs.
   */
  const apercusThemes = new Map<string, Buffer>();
  app.get("/ia/ciel/apercu-theme", async (c: Context) => {
    const base = THEMES_CIEL_DE_BASE[0]!;
    const theme = themeSur(
      {
        nom: "apercu",
        fond: c.req.query("fond"),
        etoiles: c.req.query("etoiles"),
        dorures: c.req.query("dorures"),
        personnages: c.req.query("personnages"),
      },
      0,
    ) ?? base;
    const cle = `${theme.fond}${theme.etoiles}${theme.dorures}${theme.personnages ?? ""}`;
    let png = apercusThemes.get(cle);
    if (!png) {
      if (tropDApercusDeThemes(ipDeLaRequete(c))) return c.json({ error: "Trop de demandes" }, 429);
      // Une famille assise, pour voir la couleur des personnages (27/11).
      const svg = svgDuCiel(47.75, 7.34, new Date(Date.UTC(2025, 5, 14, 21, 10)), theme, {
        silhouettes: ["famille-quatre"],
        hauteurTexte: 0.1,
      }).replace(
        `width="${LARGEUR_CIEL}" height="${HAUTEUR_CIEL}"`,
        `width="600" height="${Math.round((600 * HAUTEUR_CIEL) / LARGEUR_CIEL)}"`,
      );
      png = await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
      if (apercusThemes.size > 300) apercusThemes.clear();
      apercusThemes.set(cle, png);
    }
    return c.body(new Uint8Array(png), 200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=86400",
    });
  });

  /**
   * POST /ia/ciel { productId, cartId, date: "AAAA-MM-JJ", heure: "HH:MM",
   *                 fuseau: "Europe/Paris", lat, lon, lieu, theme,
   *                 style?, texte?, signes?, dates?, silhouettes?, langue?,
   *                 placesSilhouettes?, echellesSilhouettes? }
   * (les champs du 27/11 et du 01/12 : voir lireReglagesCiel ; un signe ou un
   * couple se passe de date, d'heure et de lieu)
   * → { publicId, status: "prete", apercu, boitesSilhouettes } — la réponse
   * de /ia/generer, plus la boîte de chaque scène posée (01/12).
   */
  app.post("/ia/ciel", async (c: Context) => {
    const ip = ipDeLaRequete(c);
    if (tropDeCiels(ip))
      return c.json({ error: "Trop de demandes d'affilée, réessayez dans une minute" }, 429);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const productId = Number(b.productId);
    // Le style, la place du texte, les signes, les personnages (27/11).
    const lus = lireReglagesCiel(b);
    if (!lus.ok) return c.json({ error: lus.error }, 400);
    const reglages = lus.reglages;
    const nuit = reglages.style === "nuit";
    // Date, heure et lieu ne servent qu'au ciel de cette nuit.
    const lat = nuit ? Number(b.lat) : 0;
    const lon = nuit ? Number(b.lon) : 0;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      return c.json({ error: "Lieu invalide" }, 400);
    const fuseau = String(b.fuseau ?? "Europe/Paris").slice(0, 64);
    const instant = nuit ? instantLocal(String(b.date ?? ""), String(b.heure ?? ""), fuseau) : new Date();
    if (!instant) return c.json({ error: "Date ou heure invalide" }, 400);
    const an = instant.getUTCFullYear();
    if (an < 1900 || an > 2100) return c.json({ error: "Date hors limites (1900–2100)" }, 400);

    const [produit] = Number.isFinite(productId)
      ? await db.select().from(schema.products).where(eq(schema.products.id, productId))
      : [];
    if (!produit) return c.json({ error: "Affiche introuvable" }, 404);
    if (!produit.skyEnabled) return c.json({ error: "Cette affiche n'accepte pas de ciel" }, 400);

    const publicId = randomUUID();
    const lieu = String(b.lieu ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 80);
    const client = await clientDeLaRequete(c);
    // D'où vient le ciel (08/12) : la tablette d'un stand ouvert (en-tête
    // X-Stand) ou le site, comme une affiche IA. Le ciel ne le notait pas, et
    // « En ce moment » comptait au site un ciel fait sur la tablette. Rien
    // d'autre n'en dépend : le ciel reste hors de la limite d'essais
    // (filtreDuPerimetre, ia.ts).
    const provenance = await origineDeLaDemande(c);
    // Le thème choisi parmi ceux proposés ; à défaut, le premier.
    const proposes = (await lireThemesCiel()).filter((t) => t.actif !== false);
    const theme =
      proposes.find((t) => t.id === String(b.theme ?? "")) ?? proposes[0] ?? THEMES_CIEL_DE_BASE[0]!;
    try {
      // La ville sous le cercle, si la cliente l'a demandée (27/11).
      const ville = nuit && b.afficherVille === true ? String(b.ville ?? "").slice(0, 80) : null;
      const avecVille = !!(ville ?? "").trim();
      // Le filigrane se cale sur le centre du dessin, où qu'il soit.
      // Remonté avec des personnages, texte en haut (27/11) : le même calcul que le dessin.
      const { cy, R } = dispositionDuCiel(
        reglages.style,
        reglages.texte,
        avecVille,
        reglages.silhouettes.length > 0,
        reglages.hauteurTexte,
      );
      // Le dessin déplacé par le client (01/12), jamais sous la bande des
      // personnages : le même bornage que l'image (svgDuCiel, svgDuSigne).
      // C'est cette place, celle qu'on voit, qui est retenue.
      const positionDessin = positionDessinBornee(reglages.style, R, avecVille, reglages.positionDessin);
      const pleine = nuit
        ? await rendreCiel(lat, lon, instant, theme, {
            ville,
            texte: reglages.texte,
            silhouettes: reglages.silhouettes,
            hauteurTexte: reglages.hauteurTexte,
            tailleSilhouettes: reglages.tailleSilhouettes,
            positionDessin,
            echelleSilhouettes: reglages.echelleSilhouettes,
            placesSilhouettes: reglages.placesSilhouettes,
            echellesSilhouettes: reglages.echellesSilhouettes,
          })
        : await sharp(Buffer.from(svgDuSigne({ ...reglages, positionDessin }, theme))).png().toBuffer();
      const nomPleine = `${publicId}-pleine.png`;
      await writeFile(resolve(IA_DIR, nomPleine), pleine);
      const feuille = dimensionsDuCiel(reglages.style);
      // Le dessin déplacé par le client (01/12) : le filigrane le suit.
      const centre = centreDuDessin(reglages.style, cy, positionDessin);
      // Sans anneau pour un couple ou un signe sans cercle (27/11) : il ne
      // suivrait pas le dessin.
      const anneau = reglages.style === "nuit" || reglages.style === "signe";
      const apercu = await fabriquerApercu(
        pleine,
        `${publicId}-apercu.jpg`,
        { x: centre.cx / feuille.W, y: centre.cy / feuille.H },
        anneau,
      );
      await db.insert(schema.aiGenerations).values({
        publicId,
        productId: produit.id,
        cartId: b.cartId ? String(b.cartId).slice(0, 100) : null,
        customerId: client?.id ?? null,
        sourcePath: null,
        // Ce qui a servi au calcul, lisible au back-office à la place d'une consigne.
        prompt: JSON.stringify({
          ciel: true,
          ...(nuit
            ? {
                date: b.date,
                heure: b.heure,
                fuseau,
                lieu,
                lat,
                lon,
                utc: instant.toISOString(),
                // La ville écrite sous le cercle (27/11 au soir) : relue pour
                // rouvrir le ciel depuis le panier.
                ...(ville ? { afficherVille: true } : {}),
              }
            : { style: reglages.style, signes: reglages.signes, dates: reglages.dates }),
          // Seulement s'ils changent quelque chose (27/11) : la ligne d'un
          // ciel de cette nuit sans rien reste celle d'avant.
          ...(reglages.texte !== placeParDefaut(reglages.style) ? { texte: reglages.texte } : {}),
          ...(reglages.silhouettes.length ? { silhouettes: reglages.silhouettes } : {}),
          ...(typeof reglages.hauteurTexte === "number" ? { hauteurTexte: reglages.hauteurTexte } : {}), ...(reglages.tailleSilhouettes ? { tailleSilhouettes: reglages.tailleSilhouettes } : {}),
          // 01/12 : relus par GET /ia/ciel/reglages pour rouvrir depuis le panier.
          ...(positionDessin ? { positionDessin } : {}),
          ...(typeof reglages.echelleSilhouettes === "number" ? { echelleSilhouettes: reglages.echelleSilhouettes } : {}),
          // 01/12 : la place et la taille de chaque scène, relues de même.
          ...(reglages.placesSilhouettes ? { placesSilhouettes: reglages.placesSilhouettes } : {}),
          ...(reglages.echellesSilhouettes ? { echellesSilhouettes: reglages.echellesSilhouettes } : {}),
          theme: { id: theme.id, nom: theme.nom, fond: theme.fond, etoiles: theme.etoiles, dorures: theme.dorures },
        }),
        // Hors de BO › Affiches IA et du plafond (filtreDuPerimetre, ia.ts, 27/11).
        model: MODELE_CIEL,
        // « 3508x2480 » pour un couple (27/11) : c'est cette taille qui dit
        // « paysage » au fichier d'impression et à ia-composition.ts.
        size: `${feuille.W}x${feuille.H}`,
        status: "prete",
        previewPath: apercu,
        fullPath: `ia/${nomPleine}`,
        costCents: 0,
        ip,
        origine: provenance.origine,
        standId: provenance.standId,
      });
      console.log(
        nuit
          ? `[ciel] ${publicId} : ${lieu || `${lat},${lon}`} le ${instant.toISOString()}`
          : `[ciel] ${publicId} : ${reglages.style} ${reglages.signes.join(" + ")}`,
      );
      return c.json({
        publicId,
        status: "prete",
        apercu: `/ia/apercu/${publicId}`,
        // Où se tient chaque scène posée (01/12), dans l'ordre des personnages :
        // la fiche y pose les poignées qui les déplacent. Le même calcul que
        // l'image (boitesDesSilhouettes), sans la redessiner.
        boitesSilhouettes: boitesDesSilhouettes(reglages, avecVille),
      });
    } catch (e) {
      console.error("Ciel étoilé : rendu impossible :", e instanceof Error ? e.message : e);
      return c.json({ error: "Le ciel n'a pas pu être dessiné, réessayez." }, 500);
    }
  });
}
