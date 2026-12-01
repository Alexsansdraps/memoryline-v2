/// <reference lib="dom" />
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { POLICES_AFFICHE, familleCss, type PosterConfig } from "@memoryline/types";
import { t, lien, LANGUE_DEFAUT, LOCALE_COMPLETE, type CleUi, type Langue } from "../i18n/utils.ts";
import { browserApi, formatPrice, getCartId, versLePanier } from "../lib/api.ts";
import { lirePanier } from "../lib/api-navigateur.ts";
import { apercuAbsolu, ErreurIA, verifierFormatPhoto, TYPES_PHOTO, type EchecIA } from "../lib/ia.ts";
import {
  cadrageDansLaCase,
  composerMur,
  envoyerPhotoMur,
  ErreurMur,
  geometrieDuMur,
  lireCatalogueMur,
  pppDansLaCase,
  type CadrageMur,
  type CatalogueMur,
  type DemandeMur,
  type EchecMur,
  type ModeleMur,
} from "../lib/mur-photos.ts";
import {
  calerSurLesReperes,
  creerReperes,
  xAligne,
  type Calage,
  CLASSE_LIGNE_GLISSABLE,
  createIndiceGlisser,
} from "@memoryline/configurator";
import RecadragePhoto from "./RecadragePhoto.tsx";
import RelaisPhoto from "./RelaisPhoto.tsx";

/**
 * La fenêtre du MUR DE PHOTOS (30/11).
 *
 * Alexandra, 30/11, avec la capture d'une affiche de sept photos de famille
 * en grille à coins arrondis sur fond blanc : « propose aussi plusieurs
 * photos pour en faire un canva comme insta les gens choisissent leur modèle
 * t'en penses quoi ? », puis « vas y mur de photos c bien fais », et « la
 * couleur du fond est blanc pas crème » (le blanc est choisi d'emblée).
 *
 * Quatre étapes, dans la coquille de la fenêtre des affiches IA
 * (AfficheIA.tsx : `ml-modal-plein-ecran`, pastilles, barre du bas) :
 *   1. Modèle — les vignettes des modèles du serveur, et le fond ;
 *   2. Photos — plusieurs d'un coup (bouton, glisser-déposer, téléphone par
 *      le relais au stand et sur un grand écran), échangées en les faisant
 *      glisser l'une sur l'autre, recadrées case par case (RecadragePhoto.tsx,
 *      à la proportion de la case) ;
 *   3. Texte — une ligne facultative, dans une police du site ;
 *   4. Format — A4 ou A3, « Voir le rendu final », « Ajouter au panier ».
 *
 * L'aperçu est dessiné EN DIRECT dans le navigateur (SVG aux dimensions de
 * la feuille, géométrie copiée du serveur) ; le rendu final, lui, est
 * composé par le serveur en pleine définition (POST /ia/mur) et montré
 * filigrané. La ligne de panier est celle d'une affiche IA sans personnage
 * (aiPublicId), sans rien toucher au panier ni à la caisse. Pas d'IA.
 */

export interface MurDePhotosProps {
  langue?: Langue;
  product: { id: number; name: string; basePriceCents: number };
  formats?: { format: string; priceCents: number }[];
  /** Au stand : aucun montant. */
  sansPrix?: boolean;
  /** La tablette du stand : le relais du téléphone est toujours là. */
  stand?: boolean;
  /**
   * Montage de l'affiche « à partir de votre photo » (01/12, AffichePhoto.tsx) :
   * les photos choisies là-bas, qui arrivent dans le montage dès l'ouverture.
   */
  photosDeDepart?: File[];
  /** Ouvrir la fenêtre dès l'arrivée (01/12 : on vient de l'affiche photo). */
  ouvrirDEmblee?: boolean;
  /** Le lien « Une seule photo ? », qui ramène à l'affiche photo (01/12). */
  onUnePhoto?: () => void;
}

type Onglet = "modele" | "photos" | "texte" | "format";
const ONGLETS: readonly Onglet[] = ["modele", "photos", "texte", "format"];

/** Une photo du mur : l'original (pour le recadrage), sa vignette, son envoi. */
interface PhotoMur {
  id: number;
  fichier: File;
  /** Vignette debout (orientation EXIF appliquée), pour l'aperçu en direct. */
  vignette: string;
  l: number;
  h: number;
  etat: "envoi" | "ok" | "echec";
  echec?: EchecIA;
  /** Rendu par /ia/photo : le nom, et les dimensions de la photo réduite. */
  chemin?: string;
  largeur?: number;
  hauteur?: number;
  /** Le cadrage choisi par le client ; absent : centré. */
  cadrage?: CadrageMur;
}

/** Côté de la vignette : assez pour un grand aperçu, léger à dessiner. */
const COTE_VIGNETTE = 1000;

async function fabriquerVignette(f: File): Promise<{ url: string; l: number; h: number } | null> {
  let source: CanvasImageSource;
  let l: number;
  let h: number;
  let fermer = () => {};
  try {
    const b = await createImageBitmap(f, { imageOrientation: "from-image" });
    source = b;
    l = b.width;
    h = b.height;
    fermer = () => b.close?.();
  } catch {
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (!img.naturalWidth) return null;
      source = img;
      l = img.naturalWidth;
      h = img.naturalHeight;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  try {
    const k = Math.min(1, COTE_VIGNETTE / Math.max(l, h));
    const toile = document.createElement("canvas");
    toile.width = Math.max(1, Math.round(l * k));
    toile.height = Math.max(1, Math.round(h * k));
    const ctx = toile.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, toile.width, toile.height);
    ctx.drawImage(source, 0, 0, toile.width, toile.height);
    const blob = await new Promise<Blob | null>((fin) => toile.toBlob(fin, "image/jpeg", 0.85));
    if (!blob) return null;
    return { url: URL.createObjectURL(blob), l, h };
  } finally {
    fermer();
  }
}

/** Le tour d'une image de `l` × `h` dessinée en 0,0 (comme dessinerTournee de RecadragePhoto). */
function transformeeDuTour(tour: number, l: number, h: number): string {
  if (tour === 1) return `translate(${h} 0) rotate(90)`;
  if (tour === 2) return `translate(${l} ${h}) rotate(180)`;
  if (tour === 3) return `translate(0 ${l}) rotate(270)`;
  return "";
}

/**
 * Ce que les polices d'impression du serveur savent dessiner (relecture du
 * 30/11) : rien au-delà de U+24FF. Un emoji ou un caractère japonais ou
 * chinois sortait en petites cases sur le mur imprimé, alors que l'aperçu en
 * direct (polices du téléphone) le montrait bien. Même borne que le serveur
 * (lireDemandeMur, apps/api/src/mur-photos.ts).
 */
const NON_IMPRIMABLE = /[^\u0000-⓿]/gu;

/** Combien d'envois de photo à la fois : le wifi d'un marché ne suit pas plus. */
const ENVOIS_SIMULTANES = 2;

/**
 * Au plus 7 photos (01/12, Alexandra : « max 7 jcrois comme dans mur ») : le
 * plus grand modèle en prend 7 (12 déposées au plus avant le 01/12).
 */
const PHOTOS_MAX = 7;

/** 30/11 : Alexandra ne veut plus d’avertissement « risque d’être floue ». */
const AVERTIR_FLOU: boolean = false;

export default function MurDePhotos(props: MurDePhotosProps): JSX.Element {
  const langue = props.langue ?? LANGUE_DEFAUT;
  const tr = t(langue);
  const locale = LOCALE_COMPLETE[langue];
  const uid = `mur-${props.product.id}`;

  const [catalogue, setCatalogue] = createSignal<CatalogueMur | null>(null);
  const [catalogueEchec, setCatalogueEchec] = createSignal(false);
  function chargerCatalogue() {
    setCatalogueEchec(false);
    lireCatalogueMur()
      .then((c) => setCatalogue(c))
      .catch(() => setCatalogueEchec(true));
  }

  const [ouverte, setOuverte] = createSignal(false);
  const [volet, setVolet] = createSignal<Onglet>("modele");
  const [modeleId, setModeleId] = createSignal("sept");
  // « la couleur du fond est blanc pas crème » (Alexandra, 30/11).
  const [fondId, setFondId] = createSignal("blanc");
  const [texte, setTexte] = createSignal("");
  /** Des caractères non imprimables viennent d'être retirés de la ligne (relecture du 30/11). */
  const [texteNettoye, setTexteNettoye] = createSignal(false);
  const [police, setPolice] = createSignal(POLICES_AFFICHE[0]!.id);
  const formats = () =>
    props.formats?.length ? props.formats : [{ format: "A4", priceCents: props.product.basePriceCents }];
  const [format, setFormat] = createSignal(props.formats?.[0]?.format ?? "A4");
  const prixCourant = () => formats().find((f) => f.format === format())?.priceCents ?? props.product.basePriceCents;
  const [quantite, setQuantite] = createSignal(1);
  const bornerQuantite = (n: number) => Math.min(20, Math.max(1, Math.trunc(n) || 1));

  const [photos, setPhotos] = createSignal<PhotoMur[]>([]);
  let prochainId = 1;
  /** La photo dont on montre les gestes (recadrer, déplacer, retirer). */
  const [choisie, setChoisie] = createSignal<number | null>(null);
  /** La photo en cours de recadrage, par son identifiant. */
  const [recadree, setRecadree] = createSignal<number | null>(null);
  const [message, setMessage] = createSignal<string | null>(null);
  const [survolDepot, setSurvolDepot] = createSignal(false);

  const modele = createMemo<ModeleMur | null>(() => {
    const c = catalogue();
    if (!c) return null;
    return c.modeles.find((m) => m.id === modeleId()) ?? c.modeles[0] ?? null;
  });
  const fond = createMemo(() => catalogue()?.fonds.find((f) => f.id === fondId()) ?? { id: "blanc", couleur: "#ffffff", sombre: false });
  const nombre = () => modele()?.nombre ?? 0;
  /** Des photos en trop se gardent, hors du modèle, pour les échanger (mur.photos.surplus). */
  const maxPhotos = () => PHOTOS_MAX;

  /**
   * Le modèle suit le nombre de photos (01/12, montage de l'affiche photo :
   * « si la personne ajoute plusieurs photos ça fait un montage ») : un modèle
   * par nombre, de 2 à 7, donc aucune case vide, tant que le client n'a pas
   * choisi un modèle lui-même. Sans photo, celui de départ reste (sept).
   */
  let modeleALaMain = false;
  createEffect(() => {
    const n = photos().length;
    const c = catalogue();
    if (!c || n === 0 || modeleALaMain) return;
    const voulu = Math.min(Math.max(n, 2), PHOTOS_MAX);
    const m = c.modeles.find((x) => x.nombre === voulu);
    if (m && m.id !== untrack(modeleId)) setModeleId(m.id);
  });
  const texteNet = () => texte().replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

  /** La feuille entière, en pixels de 300 ppp : l'aperçu et le serveur tombent au même endroit. */
  const geo = createMemo(() => {
    const c = catalogue();
    const m = modele();
    if (!c || !m) return null;
    return geometrieDuMur(c.mesures, m, texteNet() !== "", c.page.largeur, c.page.hauteur);
  });

  /** Le cadrage utilisé pour la photo de la case `i`. */
  const cadrageCase = (i: number): CadrageMur | null => {
    const p = photos()[i];
    const g = geo();
    const r = g?.cases[i];
    if (!p || !r) return null;
    return cadrageDansLaCase(p.cadrage, p.l, p.h, r.l / r.h);
  };

  /** Les cases dont la photo risque d'être floue au format choisi (avertissement coupé, voir AVERTIR_FLOU). */
  const flous = createMemo(() => {
    // Avertissement retiré (30/11, Alexandra : « Photo 1 : risque d'être
    // floue en A4. Enlève ça ») : plus de message ni de « ! » sur les cases.
    if (AVERTIR_FLOU === false) return [] as number[];
    const c = catalogue();
    const g = geo();
    if (!c || !g) return [] as number[];
    const sortie: number[] = [];
    g.cases.forEach((r, i) => {
      const p = photos()[i];
      const cad = cadrageCase(i);
      if (!p || !cad || !p.largeur || !p.hauteur) return;
      const W = cad.tour % 2 ? p.hauteur : p.largeur;
      if (pppDansLaCase(c, cad.l * W, r.l, format()) < c.seuilPppFlou) sortie.push(i);
    });
    return sortie;
  });

  const manquantes = () => Math.max(0, nombre() - photos().length);
  const enEnvoi = () => photos().slice(0, nombre()).some((p) => p.etat === "envoi");
  const enEchec = () => photos().slice(0, nombre()).some((p) => p.etat === "echec");
  const pret = () => !!modele() && manquantes() === 0 && !enEnvoi() && !enEchec();

  /* ---------------------------------------------------------------- Envois */

  const attente: number[] = [];
  let envoisEnCours = 0;
  function majPhoto(id: number, f: (p: PhotoMur) => PhotoMur) {
    setPhotos((l) => l.map((p) => (p.id === id ? f(p) : p)));
  }
  function lancerEnvois() {
    while (envoisEnCours < ENVOIS_SIMULTANES && attente.length) {
      const id = attente.shift()!;
      const p = photos().find((x) => x.id === id);
      if (!p) continue;
      envoisEnCours++;
      majPhoto(id, (x) => ({ ...x, etat: "envoi", echec: undefined }));
      envoyerPhotoMur(p.fichier)
        .then((e) => majPhoto(id, (x) => ({ ...x, etat: "ok", chemin: e.chemin, largeur: e.largeur, hauteur: e.hauteur })))
        .catch((e) =>
          majPhoto(id, (x) => ({ ...x, etat: "echec", echec: e instanceof ErreurIA ? e.code : "inconnu" })),
        )
        .finally(() => {
          envoisEnCours--;
          lancerEnvois();
        });
    }
  }
  function renvoyer(id: number) {
    attente.push(id);
    lancerEnvois();
  }

  /** Remplacer la photo d'une case (`remplacer`), sinon remplir les cases vides dans l'ordre. */
  let remplacer: number | null = null;
  async function ajouterFichiers(liste: File[]) {
    setMessage(null);
    const cible = remplacer;
    remplacer = null;
    let refusees = 0;
    let enTrop = 0;
    for (const f of liste) {
      if (verifierFormatPhoto(f)) {
        refusees++;
        continue;
      }
      if (cible == null && photos().length >= maxPhotos()) {
        enTrop++;
        continue;
      }
      const v = await fabriquerVignette(f);
      if (!v) {
        refusees++;
        continue;
      }
      const nouvelle: PhotoMur = { id: prochainId++, fichier: f, vignette: v.url, l: v.l, h: v.h, etat: "envoi" };
      if (cible != null && photos()[cible]) {
        const ancienne = photos()[cible]!;
        URL.revokeObjectURL(ancienne.vignette);
        setPhotos((l) => l.map((p, k) => (k === cible ? nouvelle : p)));
      } else setPhotos((l) => [...l, nouvelle]);
      attente.push(nouvelle.id);
      lancerEnvois();
      if (cible != null) break;
    }
    if (refusees) setMessage(tr("ia.err.format"));
    else if (enTrop) setMessage(tr("mur.photos.surplus"));
  }

  function retirer(i: number) {
    const p = photos()[i];
    if (!p) return;
    URL.revokeObjectURL(p.vignette);
    setPhotos((l) => l.filter((_, k) => k !== i));
    setChoisie(null);
  }

  function echanger(a: number, b: number) {
    const l = [...photos()];
    if (!l[a] || b < 0 || b >= Math.max(nombre(), l.length)) return;
    if (!l[b]) {
      // Glissée sur une case vide : elle y va, au bout de la liste.
      const [p] = l.splice(a, 1);
      l.push(p!);
    } else [l[a], l[b]] = [l[b]!, l[a]!];
    setPhotos(l);
    setChoisie(null);
  }

  let champFichier: HTMLInputElement | undefined;
  function choisirFichiers(rempl: number | null = null) {
    remplacer = rempl;
    champFichier?.click();
  }

  onCleanup(() => photos().forEach((p) => URL.revokeObjectURL(p.vignette)));

  /* ----------------------------------------------- Glisser pour échanger */

  const [glisse, setGlisse] = createSignal<{ de: number; x: number; y: number; vers: number | null } | null>(null);
  let appui: { de: number; x0: number; y0: number; id: number; bouge: boolean } | null = null;

  function indiceSous(x: number, y: number): number | null {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement | SVGElement>("[data-mur-indice]");
    const v = el?.getAttribute("data-mur-indice");
    return v == null ? null : Number(v);
  }
  function auMouvement(e: PointerEvent) {
    if (!appui || e.pointerId !== appui.id) return;
    if (!appui.bouge && Math.hypot(e.clientX - appui.x0, e.clientY - appui.y0) > 8) appui.bouge = true;
    if (!appui.bouge) return;
    e.preventDefault();
    setGlisse({ de: appui.de, x: e.clientX, y: e.clientY, vers: indiceSous(e.clientX, e.clientY) });
  }
  function aLaFin(e: PointerEvent) {
    if (!appui || e.pointerId !== appui.id) return;
    const a = appui;
    appui = null;
    window.removeEventListener("pointermove", auMouvement);
    window.removeEventListener("pointerup", aLaFin);
    window.removeEventListener("pointercancel", aLaFin);
    const g = glisse();
    setGlisse(null);
    if (e.type === "pointercancel") return;
    if (a.bouge) {
      if (g?.vers != null && g.vers !== a.de) echanger(a.de, g.vers);
    } else setChoisie(choisie() === a.de ? null : a.de);
  }
  function auContact(e: PointerEvent, i: number) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!photos()[i] || appui || recadree() != null) return;
    appui = { de: i, x0: e.clientX, y0: e.clientY, id: e.pointerId, bouge: false };
    window.addEventListener("pointermove", auMouvement, { passive: false });
    window.addEventListener("pointerup", aLaFin);
    window.addEventListener("pointercancel", aLaFin);
  }
  onCleanup(() => {
    window.removeEventListener("pointermove", auMouvement);
    window.removeEventListener("pointerup", aLaFin);
    window.removeEventListener("pointercancel", aLaFin);
  });

  /* --------------------------- La photo de la case choisie, à la main */

  /*
   * 30/11, Alexandra : « sur l'ordi je peux pas la saisir, il faudrait que
   * quand on le focus (cadre noir) on puisse bouger ou redimensionner sur
   * tous les types de terminaux », et « derrière ça doit afficher la photo en
   * grand en opacité quand on a le focus pour montrer qu'on peut déplacer ».
   * La case choisie se manipule DANS l'aperçu : glisser (souris, doigt),
   * molette ou pincement, boutons + − ⟳, flèches et +/− au clavier. Le
   * résultat est le cadrage de la case (même format qu'avant, envoyé à
   * POST /ia/mur) : aperçu = impression. La photo couvre toujours la case,
   * zoom de ×1 à ×4. Les autres cases s'échangent toujours en les glissant.
   */
  let boiteApercu: HTMLDivElement | undefined;
  const ZOOM_MAX = 4;
  /** La case dont la photo se manipule (cadre noir), quand l'aperçu en direct est montré. */
  const caseActive = (): number | null => {
    const i = choisie();
    if (i == null || i >= nombre() || !photos()[i] || renduValable() || recadree() != null || !geo()) return null;
    return i;
  };
  /** La transformée SVG de la photo de la case `i` (coordonnées de la page). */
  const placementDe = (i: number): string | null => {
    const ph = photos()[i];
    const r = geo()?.cases[i];
    const cad = cadrageCase(i);
    if (!ph || !r || !cad) return null;
    const W = cad.tour % 2 ? ph.h : ph.l;
    const H = cad.tour % 2 ? ph.l : ph.h;
    const s = Math.max(r.l / (cad.l * W), r.h / (cad.h * H));
    const tx = r.x + r.l / 2 - (cad.x + cad.l / 2) * W * s;
    const ty = r.y + r.h / 2 - (cad.y + cad.h / 2) * H * s;
    return `translate(${tx} ${ty}) scale(${s}) ${transformeeDuTour(cad.tour, ph.l, ph.h)}`;
  };
  /** Déplace la photo de la case `i` de dx, dy (unités de la page) et la zoome de `zoom`, sans jamais découvrir la case. */
  function modifierCadrage(i: number, dx: number, dy: number, zoom: number) {
    const p = photos()[i];
    const r = geo()?.cases[i];
    const cad = cadrageCase(i);
    if (!p || !r || !cad) return;
    const W = cad.tour % 2 ? p.h : p.l;
    const H = cad.tour % 2 ? p.l : p.h;
    const rapport = r.l / r.h;
    const s = r.l / (cad.l * W);
    const lcMax = Math.min(W, H * rapport);
    const lc = Math.min(lcMax, Math.max(lcMax / ZOOM_MAX, (cad.l * W) / zoom));
    const hc = lc / rapport;
    const cx = (cad.x + cad.l / 2) * W - dx / s;
    const cy = (cad.y + cad.h / 2) * H - dy / s;
    const x0 = Math.min(W - lc, Math.max(0, cx - lc / 2));
    const y0 = Math.min(H - hc, Math.max(0, cy - hc / 2));
    majPhoto(p.id, (x) => ({ ...x, cadrage: { x: x0 / W, y: y0 / H, l: lc / W, h: hc / H, tour: cad.tour } }));
  }
  /** Un quart de tour, la photo recentrée en entier dans la case. */
  function tournerCase(i: number) {
    const p = photos()[i];
    const cad = cadrageCase(i);
    if (!p || !cad) return;
    const tour = ((cad.tour + 1) % 4) as CadrageMur["tour"];
    majPhoto(p.id, (x) => ({ ...x, cadrage: { x: 0, y: 0, l: 1, h: 1, tour } }));
  }
  /** Pixels d'écran → unités de la page. */
  const echelleEcran = () => {
    const g = geo();
    const l = boiteApercu?.getBoundingClientRect().width ?? 0;
    return g && l > 0 ? g.largeur / l : 1;
  };

  /** Les gestes sur la case choisie (souris, doigt, deux doigts). */
  const pointeurs = new Map<number, { x: number; y: number }>();
  let gesteBouge = false;
  let gesteDepart = { x: 0, y: 0 };
  function caseAppui(e: PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointeurs.size === 1) {
      gesteBouge = false;
      gesteDepart = { x: e.clientX, y: e.clientY };
    }
  }
  function caseMouvement(e: PointerEvent) {
    const i = caseActive();
    const avant = pointeurs.get(e.pointerId);
    if (i == null || !avant) return;
    const anciens = [...pointeurs.values()];
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const k = echelleEcran();
    if (pointeurs.size === 1) {
      if (!gesteBouge && Math.hypot(e.clientX - gesteDepart.x, e.clientY - gesteDepart.y) < 4) return;
      gesteBouge = true;
      modifierCadrage(i, (e.clientX - avant.x) * k, (e.clientY - avant.y) * k, 1);
      return;
    }
    // Deux doigts : l'écart zoome, le milieu déplace.
    const nouveaux = [...pointeurs.values()];
    const [a0, b0] = anciens as [{ x: number; y: number }, { x: number; y: number }];
    const [a1, b1] = nouveaux as [{ x: number; y: number }, { x: number; y: number }];
    const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
    const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
    gesteBouge = true;
    modifierCadrage(i, ((a1.x + b1.x - a0.x - b0.x) / 2) * k, ((a1.y + b1.y - a0.y - b0.y) / 2) * k, d0 > 0 ? d1 / d0 : 1);
  }
  function caseLacher(e: PointerEvent) {
    if (!pointeurs.delete(e.pointerId)) return;
    // Un simple appui sur la case choisie la libère, comme avant.
    if (pointeurs.size === 0 && !gesteBouge && e.type === "pointerup") setChoisie(null);
  }
  function caseTouche(e: KeyboardEvent) {
    const i = caseActive();
    const r = i == null ? null : geo()?.cases[i];
    if (i == null || !r) return;
    const pas = Math.min(r.l, r.h) * 0.03;
    const t: Record<string, [number, number, number]> = {
      ArrowLeft: [-pas, 0, 1],
      ArrowRight: [pas, 0, 1],
      ArrowUp: [0, -pas, 1],
      ArrowDown: [0, pas, 1],
      "+": [0, 0, 1.1],
      "=": [0, 0, 1.1],
      "-": [0, 0, 1 / 1.1],
      _: [0, 0, 1 / 1.1],
    };
    const v = t[e.key];
    if (!v) return;
    e.preventDefault();
    modifierCadrage(i, v[0], v[1], v[2]);
  }

  /* ------------------------------------------------- Texte : sa taille */

  let ligneSvg: SVGTextElement | undefined;
  const [corpsTexte, setCorpsTexte] = createSignal(0);
  /** La largeur dessinée de la ligne (unités de la page), pour la poignée et les repères. */
  const [largeurTexte, setLargeurTexte] = createSignal(0);
  /*
   * 30/11, Alexandra : « faut que le texte soit bougeable aussi en desktop …
   * tout le temps, pas de restriction », « que le texte se comporte pareil et
   * avec le truc canva aussi ». Le centre de la ligne, en fractions de la
   * page ; null : à sa place d'avant (bande sous les photos).
   */
  const [texteX, setTexteX] = createSignal<number | null>(null);
  const [texteY, setTexteY] = createSignal<number | null>(null);
  // Une ligne trop longue est réduite, jamais coupée — comme le serveur.
  createEffect(() => {
    const g = geo();
    const c = catalogue();
    const valeur = texteNet();
    police();
    if (!g?.texte || !c || !valeur) return;
    setCorpsTexte(g.texte.corps);
    const largeurMax = g.largeur - 2 * c.mesures.marge * Math.min(g.largeur, g.hauteur);
    const mesurer = () => {
      if (!ligneSvg) return;
      const l = ligneSvg.getComputedTextLength();
      const corps = l > largeurMax ? Math.max(8, Math.floor((g.texte!.corps * largeurMax) / l)) : g.texte!.corps;
      setCorpsTexte(corps);
      // Mesurée au corps du moment : ramenée au corps retenu.
      const actuel = Number(ligneSvg.getAttribute("font-size")) || corps;
      setLargeurTexte(Math.min(largeurMax, (l * corps) / actuel));
    };
    const p = POLICES_AFFICHE.find((x) => x.id === police()) ?? POLICES_AFFICHE[0]!;
    requestAnimationFrame(mesurer);
    void document.fonts?.load(`40px '${p.famille}'`).then(() => requestAnimationFrame(mesurer), () => {});
  });

  /** La demi-largeur de la ligne et la marge, en fractions de la largeur de la page. */
  const bordsTexte = () => {
    const g = geo();
    const c = catalogue();
    if (!g || !c) return { demiLargeur: 0, marge: 0 };
    return { demiLargeur: largeurTexte() / g.largeur / 2, marge: (c.mesures.marge * Math.min(g.largeur, g.hauteur)) / g.largeur };
  };
  /** Le corps et la ligne de base dessinés, et le centre de la ligne en fractions. */
  const placeTexte = () => {
    const g = geo();
    if (!g?.texte) return null;
    const corps = corpsTexte() || g.texte.corps;
    const y = texteY();
    const base = y != null ? Math.round(y * g.hauteur + corps * 0.35) : g.texte.base;
    return { corps, base, cx: (texteX() ?? 0.5) * g.largeur, fy: (base - corps * 0.35) / g.hauteur };
  };
  function alignerTexte(cote: "gauche" | "centre" | "droite") {
    const b = bordsTexte();
    setTexteX(xAligne(cote, b.demiLargeur, b.marge));
  }
  /** Glisser la ligne (souris, doigt), avec les repères « Canva » (comme AfficheIA.tsx, attraperLigne). */
  function attraperTexte(e: PointerEvent) {
    if ((e.pointerType === "mouse" && e.button !== 0) || !boiteApercu) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const cadre = boiteApercu.getBoundingClientRect();
    const boite = el.getBoundingClientRect();
    const ecartX = e.clientX - (boite.left + boite.width / 2);
    const ecartY = e.clientY - (boite.top + boite.height / 2);
    const bords = bordsTexte();
    const reperes = creerReperes(boiteApercu);
    let calage: Calage = { x: null, y: null };
    let bouge = false;
    const bouger = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!bouge && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      bouge = true;
      const cale = calerSurLesReperes(
        {
          x: (ev.clientX - ecartX - cadre.left) / cadre.width,
          y: Math.min(0.97, Math.max(0.03, (ev.clientY - ecartY - cadre.top) / cadre.height)),
        },
        [],
        cadre.width,
        cadre.height,
        calage,
        bords,
      );
      calage = cale.calage;
      reperes.montrer(calage);
      const d = Math.min(0.5, bords.demiLargeur);
      setTexteX(Math.min(1 - d, Math.max(d, cale.position.x)));
      setTexteY(cale.position.y);
    };
    const lacher = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      el.removeEventListener("pointermove", bouger);
      el.removeEventListener("pointerup", lacher);
      el.removeEventListener("pointercancel", lacher);
      reperes.effacer();
    };
    el.addEventListener("pointermove", bouger);
    el.addEventListener("pointerup", lacher);
    el.addEventListener("pointercancel", lacher);
  }

  /* ----------------------------------------------- Rendu final, panier */

  const demande = createMemo<DemandeMur | null>(() => {
    const m = modele();
    if (!m || !pret()) return null;
    const liste = photos().slice(0, m.nombre);
    return {
      productId: Number(props.product.id),
      cartId: "",
      modele: m.id,
      photos: liste.map((p) => p.chemin!),
      cadrages: liste.map((p, i) => (p.cadrage ? cadrageCase(i) : null)),
      fond: fondId(),
      // La place de la ligne glissée (30/11), arrondie : la signature ne bouge pas pour un rien.
      texte: texteNet()
        ? {
            texte: texteNet(),
            police: police(),
            ...(texteX() != null ? { x: Math.round(texteX()! * 1e4) / 1e4 } : {}),
            ...(texteY() != null ? { y: Math.round(texteY()! * 1e4) / 1e4 } : {}),
          }
        : null,
      format: format() === "A3" ? "A3" : "A4",
    };
  });
  // Le format n'entre pas dans la signature (relecture du 30/11) : le mur
  // est toujours composé en A3 et l'impression A4 le réduit ; passer de A4
  // à A3 recomposait pour rien un PNG de plusieurs dizaines de Mo gardé
  // 30 jours sur le disque. L'avertissement « floue » se calcule ici.
  const signature = () => {
    const d = demande();
    return d ? JSON.stringify({ ...d, format: "" }) : "";
  };
  const [rendu, setRendu] = createSignal<{ publicId: string; apercu: string; signature: string } | null>(null);
  /** Le rendu final montré, tant que rien n'a changé depuis. */
  const renduValable = () => {
    const r = rendu();
    return r && r.signature === signature() ? r : null;
  };
  const [compose, setCompose] = createSignal(false);
  const [ajout, setAjout] = createSignal(false);
  const [echecFinal, setEchecFinal] = createSignal<string | null>(null);

  function messageMur(code: EchecMur): string {
    if (code === "photo_perdue") return tr("mur.err.photos");
    if (code === "rafale") return tr("ia.err.rafale");
    if (code === "indisponible") return tr("ia.err.indisponible");
    return tr("mur.err.composition");
  }

  async function composer(): Promise<{ publicId: string; apercu: string } | null> {
    const d = demande();
    if (!d) return null;
    const deja = renduValable();
    if (deja) return deja;
    setCompose(true);
    setEchecFinal(null);
    const sig = signature();
    try {
      const r = await composerMur({ ...d, cartId: getCartId() });
      setRendu({ publicId: r.publicId, apercu: r.apercu, signature: sig });
      return r;
    } catch (e) {
      setEchecFinal(messageMur(e instanceof ErreurMur ? e.code : "inconnu"));
      return null;
    } finally {
      setCompose(false);
    }
  }

  /*
   * Le rendu final se compose de lui-même à l'étape « Format », une fois
   * toutes les photos envoyées, et de nouveau après tout changement
   * (un instant après, pour ne pas composer à chaque lettre tapée).
   */
  createEffect(() => {
    const sig = signature();
    if (!ouverte() || volet() !== "format" || !demande() || renduValable() || compose() || echecFinal()) return;
    const minuterie = setTimeout(() => {
      if (untrack(signature) === sig) void composer();
    }, 400);
    onCleanup(() => clearTimeout(minuterie));
  });
  // Une demande changée efface le refus d'avant : la nouvelle peut passer.
  createEffect(() => {
    signature();
    untrack(() => echecFinal() && !ajout() && setEchecFinal(null));
  });

  /*
   * « Modifier » depuis le panier (relecture du 30/11) : la fiche reçoit
   * `?edit=ID_DE_LIGNE` (CartIsland, editHref). Sans rien pour le lire, le
   * nouveau mur s'AJOUTAIT à côté de l'ancien, et la cliente payait deux
   * affiches. Le mur ne se recompose pas depuis la ligne (ses photos ne sont
   * plus sur le serveur au bout de 6 h) : la fenêtre s'ouvre sur le format et
   * le nombre de la ligne, et le bouton final REMPLACE la ligne, comme pour
   * une affiche IA (AfficheIA.tsx).
   */
  const [ligneModifiee, setLigneModifiee] = createSignal<number | null>(null);
  onMount(async () => {
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (!editId) return;
    try {
      type LignePanier = { id: number; productId?: number | null; quantity?: number; config?: PosterConfig | null };
      const panier = await lirePanier<{ status?: string | null; items: LignePanier[] }>(getCartId());
      const item = panier?.items.find((i) => String(i.id) === editId);
      if (!item?.config?.aiPublicId || (item.productId != null && item.productId !== props.product.id)) return;
      if (item.config.format) setFormat(item.config.format);
      if (item.quantity) setQuantite(bornerQuantite(item.quantity));
      setLigneModifiee(item.id);
      ouvrir();
    } catch {
      // Panier illisible : la fiche reste celle d'un nouveau mur.
    }
  });

  async function ajouterAuPanier() {
    if (ajout() || compose() || !pret()) return;
    const r = await composer();
    if (!r) return;
    setAjout(true);
    setEchecFinal(null);
    // La ligne d'une affiche IA sans personnage (contrat du serveur, 30/11) :
    // le texte est DANS le visuel, il ne se répète pas dans `texts`.
    const config: PosterConfig = {
      schemaVersion: 1,
      productId: props.product.id,
      format: format() === "A3" ? "A3" : "A4",
      view: "front",
      texts: { lines: [] },
      characters: [],
      aiPublicId: r.publicId,
      aiApercuUrl: `/ia/apercu/${r.publicId}`,
    };
    try {
      const ligne = ligneModifiee();
      if (ligne != null)
        await browserApi.updateCartItem(getCartId(), ligne, {
          config,
          unitPriceCents: prixCourant(),
          quantity: quantite(),
          langue,
        });
      else
        await browserApi.addCartItem(getCartId(), {
          productId: props.product.id,
          unitPriceCents: prixCourant(),
          quantity: quantite(),
          title: props.product.name,
          config,
          langue,
        });
      window.location.href = versLePanier(lien(langue, "/commande"), lien(langue, "/panier"));
    } catch {
      setEchecFinal(tr("panier.err.ajout"));
      setAjout(false);
    }
  }

  /* ------------------------------------------------------- La fenêtre */

  function ouvrir() {
    setOuverte(true);
    document.body.style.overflow = "hidden";
    if (!catalogue()) chargerCatalogue();
  }
  function fermer() {
    setOuverte(false);
    document.body.style.overflow = "";
  }
  /*
   * Venu de l'affiche photo (01/12, AffichePhoto.tsx) : la fenêtre s'ouvre
   * aussitôt, avec les photos choisies là-bas. Plusieurs : on regarde le
   * modèle qu'elles remplissent ; aucune ou une : on en ajoute d'abord.
   */
  onMount(() => {
    const depart = (props.photosDeDepart ?? []).slice(0, PHOTOS_MAX);
    if (!props.ouvrirDEmblee && !depart.length) return;
    ouvrir();
    setVolet(depart.length > 1 ? "modele" : "photos");
    if (depart.length) void ajouterFichiers(depart);
  });
  function surTouche(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ouverte()) return;
    if (recadree() != null) {
      setRecadree(null);
      return;
    }
    fermer();
  }
  onMount(() => window.addEventListener("keydown", surTouche));
  onCleanup(() => {
    window.removeEventListener("keydown", surTouche);
    document.body.style.overflow = "";
  });

  // Relais du téléphone : au stand toujours, au site sur un grand écran
  // (même règle qu'AfficheIA.tsx).
  const grandEcranLu = () =>
    window.matchMedia("(min-width: 768px)").matches &&
    !(window.matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 600);
  const [grandEcran, setGrandEcran] = createSignal(grandEcranLu());
  onMount(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const suivre = () => setGrandEcran(grandEcranLu());
    mq.addEventListener("change", suivre);
    onCleanup(() => mq.removeEventListener("change", suivre));
  });

  let corps: HTMLDivElement | undefined;
  let rangee: HTMLDivElement | undefined;
  const idEtape = (o: Onglet) => `${uid}-etape-${o}`;
  function allerA(o: Onglet) {
    // Les polices du site sont en `font-display: block` : demandées d'avance,
    // les cases de police ne restent pas vides le temps de leur arrivée.
    if (o === "texte" || o === "photos")
      POLICES_AFFICHE.forEach((p) => void document.fonts?.load(`20px '${p.famille}'`).catch(() => {}));
    setVolet(o);
    setChoisie(null);
    setRecadree(null);
    queueMicrotask(() => {
      if (!corps || !rangee) return;
      const ecart = rangee.getBoundingClientRect().top - corps.getBoundingClientRect().top;
      if (ecart < 0 || ecart > corps.clientHeight * 0.4)
        corps.scrollTo({ top: Math.max(0, corps.scrollTop + ecart - 12) });
    });
  }
  const nomOnglet = (o: Onglet) => tr(`mur.etape.${o}` as CleUi);

  /* ------------------------------------------------------------- Rendus */

  /** La vignette d'un modèle : ses cases, à l'échelle, coins arrondis. */
  const vignetteModele = (m: ModeleMur) => {
    const c = catalogue()!;
    const g = geometrieDuMur(c.mesures, m, false, 70, 99);
    return (
      <svg viewBox="0 0 70 99" class="block h-auto w-full" aria-hidden="true">
        <rect width="70" height="99" fill={fond().couleur} />
        <For each={g.cases}>
          {(r) => <rect x={r.x} y={r.y} width={r.l} height={r.h} rx="2" fill={fond().sombre ? "#5b5b5b" : "#cfc6b6"} />}
        </For>
      </svg>
    );
  };

  /** Le grand aperçu en direct : la feuille entière, à l'échelle. */
  const apercuDirect = () => {
    const g = geo()!;
    const S = Math.min(g.largeur, g.hauteur);
    const vide = fond().sombre ? "#2c2c2c" : "#ece6da";
    const encreVide = fond().sombre ? "#8a8a8a" : "#9b907e";
    return (
      <svg
        viewBox={`0 0 ${g.largeur} ${g.hauteur}`}
        class="absolute inset-0 h-full w-full select-none"
        // Au doigt, `touch-action` ne compte que sur le <svg> lui-même (pas sur
        // ses <g>) : à l'étape « Photos », le doigt fait glisser une photo au
        // lieu de faire défiler la fenêtre ; ailleurs, il fait défiler.
        style={{ "touch-action": volet() === "photos" && photos().length > 0 ? "none" : "auto" }}
        role="img"
        aria-label={tr("mur.apercu_alt")}
      >
        <defs>
          <For each={g.cases}>
            {(r, i) => (
              <clipPath id={`${uid}-c${i()}`}>
                <rect x={r.x} y={r.y} width={r.l} height={r.h} rx={g.rayon} ry={g.rayon} />
              </clipPath>
            )}
          </For>
        </defs>
        <rect width={g.largeur} height={g.hauteur} fill={fond().couleur} />
        <For each={g.cases}>
          {(r, i) => {
            const p = () => photos()[i()];
            const cible = () => glisse()?.vers === i() && glisse()?.de !== i();
            const placement = () => placementDe(i());
            return (
              <g
                data-mur-indice={i()}
                onPointerDown={(e) => auContact(e, i())}
                onClick={() => {
                  if (!p()) {
                    allerA("photos");
                    choisirFichiers();
                  }
                }}
                style={{
                  cursor: p() ? "grab" : "pointer",
                  opacity: glisse()?.de === i() ? 0.45 : 1,
                }}
              >
                <Show
                  when={p()}
                  fallback={
                    <>
                      <rect x={r.x} y={r.y} width={r.l} height={r.h} rx={g.rayon} fill={vide} />
                      <text
                        x={r.x + r.l / 2}
                        y={r.y + r.h / 2 + S * 0.03}
                        text-anchor="middle"
                        font-size={String(S * 0.09)}
                        fill={encreVide}
                        font-family="'ML Inter', sans-serif"
                      >
                        +
                      </text>
                    </>
                  }
                >
                  {(ph) => (
                    <g clip-path={`url(#${uid}-c${i()})`}>
                      <rect x={r.x} y={r.y} width={r.l} height={r.h} fill={vide} />
                      <g transform={placement() ?? ""}>
                        <image href={ph().vignette} width={ph().l} height={ph().h} preserveAspectRatio="none" />
                      </g>
                      <Show when={ph().etat !== "ok"}>
                        <rect x={r.x} y={r.y} width={r.l} height={r.h} fill="#ffffff" opacity="0.55" />
                      </Show>
                    </g>
                  )}
                </Show>
                <Show when={cible() || choisie() === i()}>
                  <rect
                    x={r.x + S * 0.004}
                    y={r.y + S * 0.004}
                    width={r.l - S * 0.008}
                    height={r.h - S * 0.008}
                    rx={g.rayon}
                    fill="none"
                    stroke={cible() ? "#b5532f" : fond().sombre ? "#ffffff" : "#121212"}
                    stroke-width={S * 0.008}
                  />
                </Show>
                <Show when={flous().includes(i())}>
                  <circle cx={r.x + r.l - S * 0.045} cy={r.y + S * 0.045} r={S * 0.028} fill="#b5532f" />
                  <text
                    x={r.x + r.l - S * 0.045}
                    y={r.y + S * 0.045 + S * 0.014}
                    text-anchor="middle"
                    font-size={String(S * 0.04)}
                    font-weight="700"
                    fill="#ffffff"
                    font-family="'ML Inter', sans-serif"
                  >
                    !
                  </text>
                </Show>
              </g>
            );
          }}
        </For>
        {/* La photo ENTIÈRE de la case choisie, en transparence au-dessus des
            autres cases, comme le recadrage de Canva (30/11, Alexandra :
            « derrière ça doit afficher la photo en grand en opacité quand on a
            le focus pour montrer qu'on peut déplacer ») ; elle suit le geste,
            ne capte rien, et n'existe que dans cet aperçu (jamais au serveur). */}
        <Show when={caseActive() !== null && placementDe(caseActive()!)}>
          <g opacity="0.35" style={{ "pointer-events": "none" }} transform={placementDe(caseActive()!) ?? ""} data-mur-fantome>
            <image
              href={photos()[caseActive()!]?.vignette}
              width={photos()[caseActive()!]?.l}
              height={photos()[caseActive()!]?.h}
              preserveAspectRatio="none"
            />
          </g>
          <rect
            x={g.cases[caseActive()!]!.x + S * 0.004}
            y={g.cases[caseActive()!]!.y + S * 0.004}
            width={g.cases[caseActive()!]!.l - S * 0.008}
            height={g.cases[caseActive()!]!.h - S * 0.008}
            rx={g.rayon}
            fill="none"
            stroke="#121212"
            stroke-width={S * 0.008}
            style={{ "pointer-events": "none" }}
          />
        </Show>
        <Show when={g.texte && texteNet()}>
          <text
            ref={ligneSvg}
            x={placeTexte()?.cx ?? g.largeur / 2}
            y={placeTexte()?.base ?? g.texte!.base}
            text-anchor="middle"
            font-family={familleCss(POLICES_AFFICHE.find((x) => x.id === police()) ?? POLICES_AFFICHE[0]!)}
            font-size={String(corpsTexte() || g.texte!.corps)}
            fill={fond().sombre ? "#ffffff" : "#121212"}
            style={{ "pointer-events": "none" }}
          >
            {texteNet()}
          </text>
        </Show>
      </svg>
    );
  };

  const SECONDAIRE =
    "inline-flex min-h-10 items-center justify-center border border-ink/30 px-4 py-2 text-sm font-medium transition-colors hover:border-ink disabled:opacity-60";

  /** En pourcentage de la page, pour poser du HTML au-dessus du SVG. */
  const pc = (v: number, total: number) => `${(v / total) * 100}%`;
  const BOUTON_CASE =
    "flex h-8 w-8 items-center justify-center rounded-full bg-paper/95 text-base font-semibold leading-none text-ink shadow ring-1 ring-ink/20 hover:bg-paper";

  /**
   * La surface des gestes de la case choisie (30/11) : posée sur la case,
   * `touch-action: none` (le pincement ne zoome pas la page), focalisable
   * pour les flèches et +/−, et ses trois boutons − + ⟳.
   */
  const gestesDeLaCase = () => (
    <Show when={caseActive() !== null}>
      {(() => {
        const g = () => geo()!;
        const r = () => g().cases[caseActive() ?? 0]!;
        return (
          <div
            class="pointer-events-none absolute z-[5]"
            style={{
              left: pc(r().x, g().largeur),
              top: pc(r().y, g().hauteur),
              width: pc(r().l, g().largeur),
              height: pc(r().h, g().hauteur),
            }}
          >
            <div
              ref={(el) => queueMicrotask(() => el.focus({ preventScroll: true }))}
              tabindex="0"
              role="group"
              aria-label={tr("mur.case.gestes").replace("{n}", String((caseActive() ?? 0) + 1))}
              class="pointer-events-auto absolute inset-0 cursor-move select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              style={{ "touch-action": "none" }}
              onPointerDown={caseAppui}
              onPointerMove={caseMouvement}
              onPointerUp={caseLacher}
              onPointerCancel={caseLacher}
              onWheel={(e) => {
                const i = caseActive();
                if (i == null) return;
                e.preventDefault();
                modifierCadrage(i, 0, 0, e.deltaY < 0 ? 1.08 : 1 / 1.08);
              }}
              onKeyDown={caseTouche}
              // Une autre photo glissée sur la case choisie l'échange toujours.
              data-mur-indice={caseActive() ?? undefined}
              data-mur-gestes
            />
            <div class="pointer-events-auto absolute bottom-1.5 left-1/2 flex -translate-x-1/2 gap-1.5">
              <button
                type="button"
                class={BOUTON_CASE}
                aria-label={tr("mur.case.moins")}
                onClick={() => caseActive() != null && modifierCadrage(caseActive()!, 0, 0, 1 / 1.2)}
              >
                −
              </button>
              <button
                type="button"
                class={BOUTON_CASE}
                aria-label={tr("mur.case.plus")}
                onClick={() => caseActive() != null && modifierCadrage(caseActive()!, 0, 0, 1.2)}
              >
                +
              </button>
              <button
                type="button"
                class={BOUTON_CASE}
                aria-label={tr("mur.case.tourner")}
                onClick={() => caseActive() != null && tournerCase(caseActive()!)}
              >
                ⟳
              </button>
            </div>
          </div>
        );
      })()}
    </Show>
  );

  /**
   * La poignée de la ligne de texte, posée sur elle (30/11) : glisser à la
   * souris ou au doigt, à toutes les étapes, avec les repères « Canva ».
   */
  const poigneeDuTexte = () => (
    <Show when={!renduValable() && geo()?.texte && texteNet() ? placeTexte() : null}>
      {(p) => (
        <div
          title={tr("mur.texte.glisser")}
          aria-hidden="true"
          // 01/12, Alexandra : « montrer qu'on peut bouger les textes » (« en v
          // tablette aussi ») : contour pointillé, de la couleur du texte.
          class={`absolute z-[6] cursor-move select-none ${CLASSE_LIGNE_GLISSABLE}`}
          style={{
            color: fond().sombre ? "#ffffff" : "#121212",
            left: pc(p().cx, geo()!.largeur),
            top: `${p().fy * 100}%`,
            width: pc(Math.max(largeurTexte(), p().corps), geo()!.largeur),
            height: pc(p().corps * 1.3, geo()!.hauteur),
            transform: "translate(-50%, -50%)",
            "touch-action": "none",
          }}
          onPointerDown={attraperTexte}
          data-mur-poignee-texte
        />
      )}
    </Show>
  );

  /**
   * 01/12, Alexandra : « montrer qu'on peut bouger les textes » : la première
   * fois sur cet appareil, la ligne du SVG glisse un peu et une étiquette dit
   * le geste (IndiceGlisser.ts, packages/configurator). L'écran seulement :
   * le rendu final et le panier n'en savent rien.
   */
  createIndiceGlisser({
    cle: "mur",
    actif: () => !renduValable() && !!geo()?.texte && !!texteNet(),
    trouver: () => {
      const ligne = boiteApercu?.querySelector<HTMLElement>("[data-mur-poignee-texte]");
      const g = geo();
      if (!ligne || !boiteApercu || !g || !ligneSvg) return null;
      // 8 px à l'écran, dans les unités du SVG de la page.
      const pas = (8 * g.largeur) / Math.max(1, boiteApercu.clientWidth);
      return { ligne, conteneur: boiteApercu, animee: ligneSvg, pas };
    },
    texte: () => tr("texte.glisser_indice"),
  });

  /** La photo touchée : ses gestes. */
  const blocChoisie = () => (
    <Show when={choisie() != null && photos()[choisie()!] ? choisie() : null}>
      {(i) => (
        <div class="mt-4 border border-ink/15 p-3">
          <p class="text-sm font-medium">{tr("mur.photos.case").replace("{n}", String(i() + 1))}</p>
          <div class="mt-2 flex flex-wrap gap-2">
            <Show when={i() < nombre()}>
              <button
                type="button"
                class={SECONDAIRE}
                onClick={() => {
                  setRecadree(photos()[i()]!.id);
                  setChoisie(null);
                }}
              >
                {tr("mur.photos.recadrer")}
              </button>
            </Show>
            <button type="button" class={SECONDAIRE} disabled={i() === 0} onClick={() => echanger(i(), i() - 1)} aria-label={tr("mur.photos.avant")}>
              ←
            </button>
            <button
              type="button"
              class={SECONDAIRE}
              disabled={i() >= photos().length - 1}
              onClick={() => echanger(i(), i() + 1)}
              aria-label={tr("mur.photos.apres")}
            >
              →
            </button>
            <button type="button" class={SECONDAIRE} onClick={() => retirer(i())}>
              {tr("mur.photos.retirer")}
            </button>
          </div>
        </div>
      )}
    </Show>
  );

  /** La rangée des photos déposées, dans l'ordre des cases. */
  const rangeeDesPhotos = () => (
    <Show when={photos().length > 0}>
      <ol class="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-5" aria-label={tr("mur.etape.photos")}>
        <For each={photos()}>
          {(p, i) => {
            const horsModele = () => i() >= nombre();
            return (
              <li class="relative">
                <button
                  type="button"
                  data-mur-indice={i()}
                  onPointerDown={(e) => auContact(e, i())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setChoisie(choisie() === i() ? null : i());
                    }
                  }}
                  aria-pressed={choisie() === i()}
                  aria-label={tr("mur.photos.case").replace("{n}", String(i() + 1))}
                  class={`relative block aspect-square w-full overflow-hidden border touch-none ${
                    choisie() === i() ? "border-ink ring-2 ring-ink" : glisse()?.vers === i() ? "border-terracotta ring-2 ring-terracotta" : "border-ink/15"
                  } ${horsModele() ? "opacity-40" : ""}`}
                >
                  <img src={p.vignette} alt="" class="pointer-events-none h-full w-full object-cover" draggable={false} />
                  <span class="absolute left-1 top-1 rounded-full bg-paper/90 px-1.5 text-[11px] font-semibold tabular-nums text-ink">
                    {i() + 1}
                  </span>
                  <Show when={p.etat === "envoi"}>
                    <span class="absolute inset-0 flex items-center justify-center bg-paper/50">
                      <span class="ml-spinner" aria-hidden="true" />
                    </span>
                  </Show>
                  <Show when={flous().includes(i())}>
                    <span class="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-terracotta text-[11px] font-bold text-paper">
                      !
                    </span>
                  </Show>
                </button>
                <Show when={p.etat === "echec"}>
                  <button
                    type="button"
                    onClick={() => renvoyer(p.id)}
                    class="mt-1 w-full text-[11px] text-terracotta-deep underline underline-offset-2"
                  >
                    {tr("mur.photos.reessayer")}
                  </button>
                </Show>
              </li>
            );
          }}
        </For>
      </ol>
      <Show when={photos().length > nombre()}>
        <p class="mt-2 text-xs text-ink-soft">{tr("mur.photos.surplus")}</p>
      </Show>
    </Show>
  );

  /** Les avertissements de netteté, sous l'aperçu. */
  const avertissements = () => (
    <Show when={flous().length > 0}>
      <ul role="status" class="mt-3 space-y-1 border-l-4 border-terracotta bg-terracotta/5 px-4 py-2 text-sm text-terracotta-deep">
        <For each={flous()}>
          {(i) => (
            <li>
              {tr("mur.flou").replace("{n}", String(i + 1)).replace("{format}", format() === "A3" ? "A3" : "A4")}
            </li>
          )}
        </For>
      </ul>
    </Show>
  );

  const etatDuMur = () => {
    if (!modele()) return null;
    if (manquantes() > 0)
      return tr("mur.photos.manque").replace("{n}", String(manquantes()));
    if (enEnvoi()) return tr("mur.photos.envoi");
    if (enEchec()) {
      const code = photos().slice(0, nombre()).find((p) => p.etat === "echec")?.echec ?? "inconnu";
      return tr(`ia.err.${code === "inconnu" || code === "generation" ? "indisponible" : code}` as CleUi);
    }
    return null;
  };

  const barreDuBas = () => {
    const rang = () => ONGLETS.indexOf(volet());
    const precedente = () => ONGLETS[rang() - 1];
    const suivante = () => ONGLETS[rang() + 1];
    return (
      <div class="ml-cfg-pied sticky bottom-0 z-[3] mt-6 flex items-center justify-between gap-3 border-t border-ink/10 bg-paper py-3">
        <Show when={precedente()} fallback={<span />}>
          {(p) => (
            <button
              type="button"
              onClick={() => allerA(p())}
              class="inline-flex items-center gap-2 border border-ink/30 px-5 py-2.5 text-sm font-medium transition-colors hover:border-ink"
            >
              <span aria-hidden="true">←</span>
              {tr("cfg.retour")}
            </button>
          )}
        </Show>
        <Show when={suivante()}>
          {(s) => (
            <button
              type="button"
              onClick={() => allerA(s())}
              class="inline-flex items-center gap-2 rounded-full border border-ink bg-ink px-6 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-ink/85"
            >
              {tr("cfg.continuer")}
              <span aria-hidden="true">→</span>
            </button>
          )}
        </Show>
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={ouvrir}
        class="mt-8 inline-block rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors"
      >
        {tr("produit.personnaliser")}
      </button>

      <input
        ref={champFichier}
        type="file"
        accept={TYPES_PHOTO.join(",")}
        multiple
        class="hidden"
        onChange={(e) => {
          const l = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          if (l.length) void ajouterFichiers(remplacer != null ? l.slice(0, 1) : l);
        }}
      />

      <Show when={glisse()}>
        {(g) => (
          <img
            src={photos()[g().de]?.vignette}
            alt=""
            aria-hidden="true"
            class="pointer-events-none fixed z-[1000] h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-md object-cover shadow-lg ring-2 ring-paper"
            style={{ left: `${g().x}px`, top: `${g().y}px` }}
          />
        )}
      </Show>

      <Show when={ouverte()}>
        <div
          class="ml-modal-overlay ml-modal-plein-ecran"
          role="dialog"
          aria-modal="true"
          aria-label={tr("mur.titre")}
          data-mur-fenetre
        >
          <div class="ml-modal-panel md:h-[92vh]">
            <header class="ml-modal-head">
              <h2 class="text-xl sm:text-2xl">{tr("mur.titre")}</h2>
              <button type="button" class="ml-modal-close" aria-label={tr("cfg.fermer")} onClick={fermer}>
                ✕
              </button>
            </header>
            <div class="ml-modal-body" ref={corps}>
              <Show
                when={catalogue() && geo()}
                fallback={
                  <div class="py-16 text-center">
                    <Show
                      when={catalogueEchec()}
                      fallback={
                        <p class="flex items-center justify-center gap-2 text-ink-soft" role="status">
                          <span class="ml-spinner" aria-hidden="true" />
                        </p>
                      }
                    >
                      <p role="alert" class="text-terracotta-deep">
                        {tr("mur.err.modeles")}
                      </p>
                      <button type="button" class={`${SECONDAIRE} mt-4`} onClick={chargerCatalogue}>
                        {tr("mur.photos.reessayer")}
                      </button>
                    </Show>
                  </div>
                }
              >
                <div class="ml-ia-grille grid gap-8 items-start md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
                  {/* ------------------------------ Aperçu ---------------- */}
                  <div class="ml-ia-apercu md:sticky md:top-0" data-sens="portrait">
                    <div
                      class="relative w-full overflow-hidden border border-ink/10 bg-paper-deep"
                      style={{ "aspect-ratio": `${catalogue()!.page.largeur} / ${catalogue()!.page.hauteur}` }}
                      data-mur-apercu
                      ref={boiteApercu}
                    >
                      <Show when={renduValable()} fallback={apercuDirect()}>
                        {(r) => (
                          <img
                            src={apercuAbsolu(r().apercu)}
                            alt={tr("mur.apercu_alt")}
                            class="absolute inset-0 h-full w-full object-contain"
                            data-mur-rendu
                          />
                        )}
                      </Show>
                      {gestesDeLaCase()}
                      {poigneeDuTexte()}
                      <Show when={compose()}>
                        <div class="absolute inset-0 flex items-center justify-center bg-paper/60">
                          <p class="flex items-center gap-2 bg-paper px-4 py-2 text-sm" role="status">
                            <span class="ml-spinner" aria-hidden="true" />
                            {tr("mur.preparation")}
                          </p>
                        </div>
                      </Show>
                    </div>
                    <Show when={renduValable()}>
                      <p class="mt-2 text-xs text-ink-soft">{tr("mur.apercu_serveur")}</p>
                    </Show>
                    <Show
                      when={caseActive() !== null}
                      fallback={
                        <Show when={!renduValable() && volet() === "photos" && photos().length > 1}>
                          <p class="mt-2 text-xs text-ink-soft">{tr("mur.photos.aide")}</p>
                        </Show>
                      }
                    >
                      <p class="mt-2 text-xs text-ink-soft">{tr("mur.photos.geste")}</p>
                    </Show>
                    {avertissements()}
                  </div>

                  {/* ------------------------------ Étapes ---------------- */}
                  <div class="min-w-0">
                    <div ref={rangee} class="ml-cfg-etapes mt-1 flex flex-nowrap gap-1.5" role="group" aria-label={tr("mur.etapes")}>
                      <For each={ONGLETS}>
                        {(o, i) => (
                          <button
                            type="button"
                            data-etape={o}
                            aria-controls={idEtape(o)}
                            aria-current={volet() === o ? "step" : undefined}
                            onClick={() => allerA(o)}
                            class={`ml-cfg-etape inline-flex min-h-8 min-w-0 flex-auto items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold leading-tight transition-colors ${
                              volet() === o ? "bg-ink text-paper" : "bg-ink/10 text-ink hover:bg-ink/15"
                            }`}
                          >
                            <span class="min-w-0 overflow-hidden text-ellipsis">
                              {i() + 1}. {nomOnglet(o)}
                            </span>
                          </button>
                        )}
                      </For>
                    </div>

                    {/* « Une seule photo ? » (01/12) : retour à l'affiche photo, sur
                        les deux premières étapes, là où l'on choisit ses photos. */}
                    <Show when={props.onUnePhoto && (volet() === "modele" || volet() === "photos")}>
                      <button
                        type="button"
                        class="mt-3 text-sm font-medium underline underline-offset-4 hover:text-ink-soft"
                        onClick={() => props.onUnePhoto?.()}
                      >
                        {tr("mur.une_photo")}
                      </button>
                    </Show>

                    {/* 1. Le modèle et le fond. */}
                    <div id={idEtape("modele")} hidden={volet() !== "modele"}>
                      <p class="mt-5 text-sm font-medium">{tr("mur.modele.titre")}</p>
                      <div class="mt-3 grid grid-cols-3 gap-3" role="radiogroup" aria-label={tr("mur.modele.titre")}>
                        <For each={catalogue()!.modeles}>
                          {(m) => (
                            <button
                              type="button"
                              role="radio"
                              aria-checked={modele()?.id === m.id}
                              onClick={() => {
                                modeleALaMain = true;
                                setModeleId(m.id);
                              }}
                              data-mur-modele={m.id}
                              class="ml-choix border border-ink/20 p-2 text-center text-xs hover:border-ink/45"
                            >
                              {vignetteModele(m)}
                              <span class="mt-1.5 block font-semibold">
                                {tr("mur.modele.n").replace("{n}", String(m.nombre))}
                              </span>
                            </button>
                          )}
                        </For>
                      </div>
                      {/* Fond blanc seulement (30/11, Alexandra : « que fond blanc sur
                          mur de photos ! ») : le choix n'est plus montré, fondId reste « blanc ». */}
                      <Show when={false}>
                      <p class="mt-6 text-sm font-medium">{tr("mur.fond.titre")}</p>
                      <div class="mt-3 flex flex-wrap gap-3" role="radiogroup" aria-label={tr("mur.fond.titre")}>
                        <For each={catalogue()!.fonds}>
                          {(f) => (
                            <button
                              type="button"
                              role="radio"
                              aria-checked={fondId() === f.id}
                              onClick={() => setFondId(f.id)}
                              data-mur-fond={f.id}
                              class="ml-choix flex items-center gap-2 border border-ink/20 px-3 py-2 text-sm hover:border-ink/45"
                            >
                              <span
                                aria-hidden="true"
                                class="inline-block h-5 w-5 rounded-full border border-ink/25"
                                style={{ background: f.couleur }}
                              />
                              {tr(`mur.fond.${f.id}` as CleUi)}
                            </button>
                          )}
                        </For>
                      </div>
                      </Show>
                    </div>

                    {/* 2. Les photos. */}
                    <div id={idEtape("photos")} hidden={volet() !== "photos"}>
                      <Show
                        when={recadree() != null ? photos().find((p) => p.id === recadree()) : null}
                        keyed
                        fallback={
                          <>
                            <div
                              onDragOver={(e) => {
                                e.preventDefault();
                                setSurvolDepot(true);
                              }}
                              onDragLeave={() => setSurvolDepot(false)}
                              onDrop={(e) => {
                                e.preventDefault();
                                setSurvolDepot(false);
                                const l = [...(e.dataTransfer?.files ?? [])];
                                if (l.length) void ajouterFichiers(l);
                              }}
                              class={`mt-5 border-2 border-dashed px-4 py-5 text-center transition-colors ${
                                survolDepot() ? "border-ink bg-ink/5" : "border-ink/25"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => choisirFichiers()}
                                disabled={photos().length >= maxPhotos()}
                                class="rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60"
                                data-mur-ajouter
                              >
                                {tr("mur.photos.bouton")}
                              </button>
                              <p class="mt-2 hidden text-sm text-ink-soft md:block">{tr("mur.photos.depot")}</p>
                              <p class="mt-2 text-sm text-ink-soft">
                                {tr("mur.photos.compte")
                                  .replace("{n}", String(Math.min(photos().length, nombre())))
                                  .replace("{total}", String(nombre()))}
                              </p>
                            </div>
                            <Show when={message()}>
                              <p role="status" class="mt-3 text-sm text-terracotta-deep">
                                {message()}
                              </p>
                            </Show>
                            {rangeeDesPhotos()}
                            {blocChoisie()}
                            <Show when={props.stand || grandEcran()}>
                              <RelaisPhoto
                                langue={props.langue}
                                stand={!!props.stand}
                                disponible={photos().length < maxPhotos()}
                                occupe={false}
                                interrompre={false}
                                onPhoto={(f) => void ajouterFichiers([f])}
                              />
                            </Show>
                          </>
                        }
                      >
                        {(p) => {
                          const i = untrack(() => photos().findIndex((x) => x.id === p.id));
                          const r = untrack(() => geo()!.cases[i]);
                          return (
                            <div data-mur-recadrage>
                              <p class="mt-5 text-sm font-medium">{tr("mur.photos.case").replace("{n}", String(i + 1))}</p>
                              <RecadragePhoto
                                fichier={p.fichier}
                                sens="portrait"
                                langue={props.langue}
                                rapport={r ? r.l / r.h : undefined}
                                initial={p.cadrage ? untrack(() => cadrageCase(i)) : null}
                                onCadrage={(c) => {
                                  majPhoto(p.id, (x) => ({ ...x, cadrage: c }));
                                  setRecadree(null);
                                }}
                                onAnnuler={() => setRecadree(null)}
                              />
                            </div>
                          );
                        }}
                      </Show>
                    </div>

                    {/* 3. Le texte, facultatif. */}
                    <div id={idEtape("texte")} hidden={volet() !== "texte"}>
                      <label class="mt-5 block">
                        <span class="block text-sm font-medium">{tr("mur.texte.titre")}</span>
                        <input
                          type="text"
                          value={texte()}
                          maxlength={catalogue()!.mesures.caracteresMax}
                          placeholder={tr("mur.texte.exemple")}
                          onInput={(e) => {
                            // Relecture du 30/11 : les caractères que l'impression
                            // ne sait pas dessiner sont retirés à la frappe, et
                            // la phrase en dessous dit pourquoi.
                            const champ = e.currentTarget;
                            const sans = champ.value.replace(NON_IMPRIMABLE, "");
                            const propre = sans === champ.value ? sans : sans.replace(/ {2,}/g, " ");
                            if (propre !== champ.value) {
                              champ.value = propre;
                              setTexteNettoye(true);
                            }
                            setTexte(propre);
                          }}
                          aria-describedby={texteNettoye() ? `${uid}-texte-caracteres` : undefined}
                          class="mt-2 w-full border border-ink/25 bg-transparent px-3 py-2.5 text-base focus:border-ink focus:outline-none"
                          data-mur-texte
                        />
                      </label>
                      <span aria-live="polite" class="block">
                        <Show when={texteNettoye()}>
                          <span id={`${uid}-texte-caracteres`} class="mt-1.5 block text-[13px] leading-snug" style={{ color: "#92400e" }}>
                            {tr("mur.texte.caracteres")}
                          </span>
                        </Show>
                      </span>
                      <Show when={texteNet()}>
                        <p class="mt-5 text-sm font-medium">{tr("mur.texte.police")}</p>
                        <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label={tr("mur.texte.police")}>
                          <For each={POLICES_AFFICHE}>
                            {(p) => (
                              <button
                                type="button"
                                role="radio"
                                aria-checked={police() === p.id}
                                onClick={() => setPolice(p.id)}
                                class="ml-choix overflow-hidden text-ellipsis whitespace-nowrap border border-ink/20 px-3 py-2.5 text-lg hover:border-ink/45"
                                style={{ "font-family": familleCss(p) }}
                              >
                                {texteNet()}
                              </button>
                            )}
                          </For>
                        </div>
                        {/* 30/11 : la place de la ligne, comme sur les autres affiches.
                            Masquée le 01/12 (Alexandra : « enlève les 3 boutons
                            d'alignement […] toutes les affiches du site ») : la
                            ligne se place au doigt. */}
                        <p class="mt-5 text-sm font-medium" hidden>{tr("mur.texte.place")}</p>
                        <div class="mt-2 flex flex-wrap gap-2" hidden role="group" aria-label={tr("mur.texte.place")}>
                          <For each={["gauche", "centre", "droite"] as const}>
                            {(cote) => (
                              <button type="button" class={SECONDAIRE} onClick={() => alignerTexte(cote)} data-mur-aligner={cote}>
                                {tr(`mur.texte.${cote}` as CleUi)}
                              </button>
                            )}
                          </For>
                        </div>
                        {/* 01/12, Alexandra : « montrer qu'on peut bouger les
                            textes » : la même phrase que sur les autres affiches. */}
                        <p class="mt-2 text-xs text-ink-soft">{tr("texte.glisser_astuce")}</p>
                      </Show>
                    </div>

                    {/* 4. Le format, le rendu final, le panier. */}
                    <div id={idEtape("format")} hidden={volet() !== "format"}>
                      <Show when={formats().length > 1}>
                        <p class="mt-5 text-sm font-medium">{tr("produit.format")}</p>
                        <div class="mt-3 flex gap-3">
                          <For each={formats()}>
                            {(f) => (
                              <button
                                type="button"
                                onClick={() => setFormat(f.format)}
                                aria-pressed={format() === f.format}
                                class="ml-choix border border-ink/20 px-4 py-3 text-left text-sm hover:border-ink/45"
                              >
                                <span class="block font-semibold">{f.format}</span>
                                <Show when={!props.sansPrix}>
                                  <span class="block font-semibold text-ink-soft">{formatPrice(f.priceCents, locale)}</span>
                                </Show>
                              </button>
                            )}
                          </For>
                        </div>
                      </Show>
                      <Show when={etatDuMur()}>
                        <p class="mt-5 text-sm text-ink-soft">{etatDuMur()}</p>
                      </Show>
                      <Show when={echecFinal()}>
                        <p role="status" class="mt-4 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep">
                          {echecFinal()}
                        </p>
                      </Show>
                      <div class="mt-6 flex flex-wrap items-center gap-3">
                        <div class="inline-flex items-center border border-ink/20">
                          <button
                            type="button"
                            onClick={() => setQuantite((q) => bornerQuantite(q - 1))}
                            disabled={ajout() || quantite() <= 1}
                            aria-label={tr("panier.moins")}
                            class="px-3 py-2.5 text-lg leading-none text-ink-soft transition-colors hover:text-ink disabled:opacity-40"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min="1"
                            max="20"
                            value={quantite()}
                            onInput={(e) => setQuantite(bornerQuantite(Number(e.currentTarget.value)))}
                            disabled={ajout()}
                            aria-label={tr("panier.quantite")}
                            class="w-12 border-x border-ink/20 bg-transparent py-2.5 text-center text-sm focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setQuantite((q) => bornerQuantite(q + 1))}
                            disabled={ajout() || quantite() >= 20}
                            aria-label={tr("panier.plus")}
                            class="px-3 py-2.5 text-lg leading-none text-ink-soft transition-colors hover:text-ink disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={!pret() || ajout() || compose()}
                          aria-busy={ajout() || compose()}
                          onClick={() => void ajouterAuPanier()}
                          class="rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60"
                          data-mur-panier
                        >
                          <Show
                            when={!ajout() && !compose()}
                            fallback={
                              <>
                                <span class="ml-spinner ml-spinner-clair mr-2" aria-hidden="true" />
                                {compose() ? tr("mur.preparation") : tr("produit.ajout_en_cours")}
                              </>
                            }
                          >
                            {ligneModifiee() != null ? tr("cfg.valider_affiche") : tr("produit.ajouter")}
                          </Show>
                        </button>
                      </div>
                    </div>

                    {barreDuBas()}
                  </div>
                </div>
              </Show>
            </div>
          </div>
        </div>
      </Show>
    </>
  );
}
