/**
 * Ce que plusieurs morceaux du site doivent dire PAREIL aux moteurs de
 * recherche : la seule adresse d'un rayon, les langues où un contenu existe
 * vraiment, et la liste de ce qui mérite d'être indexé.
 *
 * Le plan du site, la fiche, le rayon et le middleware des anciennes adresses
 * en ont tous besoin. Écrit une fois ici, aucun ne peut contredire l'autre —
 * un plan du site qui listerait une adresse que la page elle-même renvoie
 * ailleurs serait pire que pas de plan du tout.
 */
import { api, type PlanDuSite } from "./api.ts";
import { LANGUES, type Langue } from "../i18n/utils.ts";

/** Les deux genres d'affiche. Toute autre valeur de `?genre=` est ignorée. */
export const GENRES = ["personnalisable", "prete_a_imprimer"] as const;
export type Genre = (typeof GENRES)[number];

export function estGenre(v: unknown): v is Genre {
  return typeof v === "string" && (GENRES as readonly string[]).includes(v);
}

/**
 * L'adresse d'un rayon, sans préfixe de langue.
 *
 * TOUJOURS dans cet ordre — genre, puis collection : c'est la forme que le
 * menu emploie (/affiches?genre=personnalisable&collection=villes), et pour
 * un moteur « ?collection=villes&genre=… » serait une autre adresse.
 */
export function adresseDuRayon(genre: string | null | undefined, collection?: string): string {
  const p = new URLSearchParams();
  if (genre) p.set("genre", genre);
  if (collection) p.set("collection", collection);
  const requete = p.toString();
  return "/affiches" + (requete ? `?${requete}` : "");
}

/*
 * LES PAGES PAR LIEU (01/12, Alexandra : « j'aimerais que tu améliores le
 * SEO, je le trouve encore faible quand on cherche affiche personnalisée, je
 * vois pas memory line dans google »).
 *
 * « affiche personnalisée » seul est pris par Canva, Etsy, Gelato… ; ce
 * qu'une petite boutique peut gagner vite, ce sont les recherches d'un lieu :
 * « affiche personnalisée Strasbourg », « affiche Colmar ». Le filtre par
 * lieu des affiches personnalisables (/affiches?genre=personnalisable&ville=
 * STRASBOURG) devient une vraie page d'entrée, indexée et au plan du site,
 * pour un lieu qui a au moins LIEU_MIN affiches : en dessous, la page
 * resterait trop maigre (une ou deux vignettes) et reste en noindex.
 */
export const LIEU_MIN = 3;

/**
 * Le lieu d'une affiche, lu dans son nom : les mots en capitales du début
 * (« AMIENS Cathédrale » → « AMIENS »). LA MÊME règle que l'API
 * (apps/api/src/ville-du-nom.ts), recopiée ici parce que le site n'importe
 * pas l'API : si l'une change, l'autre doit suivre.
 */
export function lieuDuNom(nom: string): string {
  const pris: string[] = [];
  for (const brut of String(nom ?? "").split(/\s+/)) {
    const mot = brut.replace(/[–—-]+$/, "");
    if (!/^[A-ZÀ-ÖØ-Þ0-9'’-]{2,}$/u.test(mot)) break;
    pris.push(mot);
  }
  return pris.join(" ");
}

/** Un lieu sans accents ni capitales, comme l'API compare les lieux. */
export function lieuAplati(lieu: string): string {
  return lieu.normalize("NFD").replace(/[̀-ͯ]/gu, "").toLowerCase().trim();
}

/** Les petits mots qui restent en minuscules au milieu d'un nom de lieu. */
const PETITS_MOTS = new Set(["de", "du", "des", "la", "le", "les", "sur", "sous", "en", "et", "aux", "au"]);

/**
 * Un lieu écrit comme dans une phrase : « STRASBOURG » → « Strasbourg »,
 * « CÔTE D'OPALE » → « Côte d'Opale », « MERS-LES-BAINS » → « Mers-les-Bains ».
 * Pour le titre et le texte de la page du lieu : un titre Google en
 * capitales se lit comme un cri, et Google le réécrit souvent.
 */
export function lieuLisible(lieu: string): string {
  let premier = true;
  return lieu
    .toLocaleLowerCase("fr")
    .split(/([\s-]+)/)
    .map((morceau) => {
      if (/^[\s-]*$/.test(morceau)) return morceau;
      const majuscule = (m: string) => m.charAt(0).toLocaleUpperCase("fr") + m.slice(1);
      let mot: string;
      // « d'opale » → « d'Opale » ; « l'isle » → « L'Isle » en tête.
      const elision = /^([dl])['’](.+)$/u.exec(morceau);
      if (elision) mot = `${premier ? majuscule(elision[1]!) : elision[1]}'${majuscule(elision[2]!)}`;
      else mot = !premier && PETITS_MOTS.has(morceau) ? morceau : majuscule(morceau);
      premier = false;
      return mot;
    })
    .join("");
}

/** L'adresse de la page d'un lieu, sans préfixe de langue (forme du rayon : genre, puis lieu). */
export function adresseDuLieu(lieu: string): string {
  const p = new URLSearchParams();
  p.set("genre", "personnalisable");
  p.set("ville", lieu);
  return `/affiches?${p.toString()}`;
}

/**
 * Les langues où un contenu est vraiment écrit, telles que l'API les donne.
 *
 * Absentes (une API d'avant ce champ, une page qui n'a que des libellés
 * d'interface) : toutes les langues du site, ce qui était le comportement
 * d'avant. Le français y est toujours : c'est la langue de référence.
 */
export function languesDuContenu(liste?: readonly string[] | null): Langue[] {
  if (!liste) return [...LANGUES];
  return LANGUES.filter((l) => l === "fr" || liste.includes(l));
}

/**
 * Le plan du site, gardé cinq minutes.
 *
 * Le plan du site le lit à chaque visite d'un robot, et le middleware des
 * anciennes adresses à chaque vieux lien Shopify : sans ce cache, chacun
 * paierait une lecture complète du catalogue. Cinq minutes suffisent à voir
 * arriver une affiche qu'on vient de publier.
 *
 * API muette : on garde le plan qu'on avait, même vieux, plutôt que de faire
 * tomber le plan du site ou les redirections. Sans plan du tout, l'erreur
 * remonte et c'est à l'appelant de décider (503 pour le plan du site, règle
 * fixe pour une redirection).
 */
const CACHE_MS = 5 * 60 * 1000;
let cache: { a: number; plan: PlanDuSite } | null = null;
let enCours: Promise<PlanDuSite> | null = null;

export async function planDuSite(): Promise<PlanDuSite> {
  if (cache && Date.now() - cache.a < CACHE_MS) return cache.plan;
  // Une seule lecture à la fois : vingt robots qui arrivent ensemble ne
  // déclenchent pas vingt lectures du catalogue.
  enCours ??= api
    .planDuSite()
    .then((plan) => {
      cache = { a: Date.now(), plan };
      return plan;
    })
    .finally(() => {
      enCours = null;
    });
  try {
    return await enCours;
  } catch (e) {
    if (cache) return cache.plan;
    throw e;
  }
}
