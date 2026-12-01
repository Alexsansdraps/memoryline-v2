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
import RelaisPhoto, { type RelaisTransmis } from "./RelaisPhoto.tsx";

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
 *      le relais au stand et sur un grand écran) ; tout se fait ensuite sur
 *      l'aperçu, sur la photo choisie (01/12) : la recadrer, la glisser dans
 *      un autre cadre, la retirer (plus de rangée de vignettes) ;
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
  /**
   * Le relais du téléphone de l'affiche photo, quand c'est sa photo qui a
   * fait passer au montage (01/12 au soir) : il continue ici, sur le même
   * code, et le client envoie la suivante sans rescanner.
   */
  relaisDeDepart?: RelaisTransmis | null;
  /** Ouvrir la fenêtre dès l'arrivée (01/12 : on vient de l'affiche photo). */
  ouvrirDEmblee?: boolean;
  /**
   * « Créer l'affiche avec cette seule photo » (01/12) : ramène à l'affiche
   * photo avec la photo restée seule dans le montage.
   */
  onUnePhoto?: (fichier: File) => void;
}

type Onglet = "modele" | "photos" | "texte" | "format";
const ONGLETS: readonly Onglet[] = ["modele", "photos", "texte", "format"];

/** Une photo du montage : l'original (envoyé au serveur, et rendu à l'affiche IA quand il reste seul), sa vignette, son envoi. */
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
  /** La case de la photo choisie sur l'aperçu (cadre noir) : on la recadre, la déplace, la retire là (01/12). */
  const [choisie, setChoisie] = createSignal<number | null>(null);
  const [message, setMessage] = createSignal<string | null>(null);
  const [survolDepot, setSurvolDepot] = createSignal(false);

  const modele = createMemo<ModeleMur | null>(() => {
    const c = catalogue();
    if (!c) return null;
    return c.modeles.find((m) => m.id === modeleId()) ?? c.modeles[0] ?? null;
  });
  const fond = createMemo(() => catalogue()?.fonds.find((f) => f.id === fondId()) ?? { id: "blanc", couleur: "#ffffff", sombre: false });
  const nombre = () => modele()?.nombre ?? 0;
  /** Au plus PHOTOS_MAX photos, toutes dans le modèle : il grandit avec elles (01/12). */
  const maxPhotos = () => PHOTOS_MAX;

  /**
   * Le modèle suit le nombre de photos (01/12, montage de l'affiche photo :
   * « si la personne ajoute plusieurs photos ça fait un montage ») : un modèle
   * par nombre, de 2 à 7, donc aucune case vide, tant que le client n'a pas
   * choisi un modèle lui-même. Sans photo, celui de départ reste (sept).
   *
   * Choisi à la main, le modèle ne rétrécit plus, mais il GRANDIT dès que les
   * photos dépassent ses cadres (01/12, au soir) : la rangée des vignettes,
   * qui gardait les photos en trop hors du modèle, n'est plus là, et aucune
   * photo ne doit être cachée. Il redevient alors automatique.
   */
  let modeleALaMain = false;
  createEffect(() => {
    const n = photos().length;
    const c = catalogue();
    if (!c || n === 0) return;
    const cadres = untrack(modele)?.nombre ?? 0;
    if (modeleALaMain && n <= cadres) return;
    const voulu = Math.min(Math.max(n, 2), PHOTOS_MAX);
    const m =
      c.modeles.find((x) => x.nombre === voulu) ??
      // Un catalogue sans ce nombre-là : le plus petit modèle qui les prend toutes.
      [...c.modeles].sort((a, b) => a.nombre - b.nombre).find((x) => x.nombre >= n);
    if (!m) return;
    if (n > cadres) modeleALaMain = false;
    if (m.id !== untrack(modeleId)) setModeleId(m.id);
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
    // 7 déjà là : les suivantes ne s'ajoutent pas, et on le dit (01/12) —
    // même quand d'autres fichiers ont été refusés : les deux phrases se
    // suivent (sans espace en japonais et en chinois, qui finissent par « 。 »).
    setMessage(
      [refusees ? tr("ia.err.format") : "", enTrop ? tr("mur.photos.max") : ""]
        .filter(Boolean)
        .join(langue === "ja" || langue === "zh" ? "" : " ") || null,
    );
  }

  function retirer(i: number) {
    const p = photos()[i];
    if (!p) return;
    URL.revokeObjectURL(p.vignette);
    setPhotos((l) => l.filter((_, k) => k !== i));
    setChoisie(null);
  }

  /**
   * La photo de la case `a` va dans la case `b` : les deux photos s'échangent,
   * chacune avec son cadrage. La photo déplacée reste choisie, dans sa
   * nouvelle case (01/12). Le geste et Alt + ← → ne visent que des cases qui
   * ont une photo (01/12 au soir : les photos se suivent sans trou) ; la
   * branche « case vide », qui la mettrait au bout de la liste, n'est plus
   * atteinte.
   */
  function echanger(a: number, b: number) {
    const l = [...photos()];
    if (!l[a] || b < 0 || b >= Math.max(nombre(), l.length)) return;
    let arrivee = b;
    if (!l[b]) {
      // Glissée sur une case vide : elle y va, au bout de la liste.
      const [p] = l.splice(a, 1);
      l.push(p!);
      arrivee = l.length - 1;
    } else [l[a], l[b]] = [l[b]!, l[a]!];
    setPhotos(l);
    setChoisie(arrivee);
  }

  let champFichier: HTMLInputElement | undefined;
  function choisirFichiers(rempl: number | null = null) {
    remplacer = rempl;
    champFichier?.click();
  }

  onCleanup(() => photos().forEach((p) => URL.revokeObjectURL(p.vignette)));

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
   * zoom de ×1 à ×4.
   *
   * 01/12, Alexandra, devant la rangée des vignettes numérotées et le panneau
   * « Photo 2 » (Recadrer, ←, →, Retirer) : « enlève ça », « faut que tout se
   * fasse quand on selecte une image », et « on doit pouvoir déplacer la photo
   * dans un autre cadre ». Tout se fait donc sur l'aperçu, d'un seul geste :
   *  - un appui sur une photo la choisit ; un appui sur la photo choisie, ou
   *    à côté des photos, la libère ;
   *  - glisser la photo dans son cadre la recadre ; sortie de son cadre de
   *    plus de SORTIE_DU_CADRE pixels, elle se DÉPLACE : son cadrage revient
   *    tel qu'il était à l'appui, une copie légère suit le pointeur et le
   *    cadre visé s'allume s'il a une photo ; lâchée sur un autre cadre qui
   *    en a une, elle prend sa place (les deux photos s'échangent, chacune
   *    avec son cadrage, comme avec les anciennes flèches ← →) ; lâchée
   *    ailleurs, ou sur un cadre vide, rien ne change ;
   *  - deux doigts zooment, et ne la déplacent jamais ;
   *  - × la retire, Suppr aussi (Retour arrière à l'étape « Photos »
   *    seulement) ; Alt + ← → la déplace au clavier.
   */
  let boiteApercu: HTMLDivElement | undefined;
  const ZOOM_MAX = 4;
  /** La case dont la photo se manipule (cadre noir), quand l'aperçu en direct est montré. */
  const caseActive = (): number | null => {
    const i = choisie();
    if (i == null || i >= nombre() || !photos()[i] || renduMontre() || !geo()) return null;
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

  /** La photo qui part dans un autre cadre : où est le pointeur, et le cadre visé. */
  const [glisse, setGlisse] = createSignal<{ de: number; x: number; y: number; vers: number | null } | null>(null);
  /** De combien de pixels d'écran la photo sort de son cadre avant de partir dans un autre (01/12). */
  const SORTIE_DU_CADRE = 12;
  /** Les pointeurs posés (souris, doigts) et le geste qu'ils font. */
  const pointeurs = new Map<number, { x: number; y: number }>();
  let geste: {
    /** La case de départ, et l'identifiant de sa photo. */
    i: number;
    id: number;
    x0: number;
    y0: number;
    /** Le cadrage à l'appui : rendu tel quel si la photo part dans un autre cadre. */
    avant: CadrageMur | undefined;
    /** La photo était déjà choisie : un simple appui la libère. */
    dejaChoisie: boolean;
    /**
     * Recadrer et déplacer : à la souris partout, au doigt sur la photo
     * choisie et à l'étape « Photos », là où le doigt ne fait pas défiler la
     * fenêtre (`touch-action`). Ailleurs, un doigt sur une photo ne fait que
     * la choisir au lâcher : il voulait peut-être faire défiler.
     */
    libre: boolean;
    bouge: boolean;
    deplace: boolean;
    /** Deux doigts ont touché : un zoom, jamais un déplacement. */
    pince: boolean;
  } | null = null;
  /** La surface des gestes de la case choisie, pour lui rendre le focus (Suppr, Alt + flèches). */
  let surfaceGestes: HTMLDivElement | undefined;

  /** La feuille à l'écran : sa boîte, et l'échelle de la page vers l'écran. */
  function feuilleALEcran() {
    const g = geo();
    const b = boiteApercu?.getBoundingClientRect();
    if (!g || !b || b.width <= 0 || b.height <= 0) return null;
    return { g, b, kx: b.width / g.largeur, ky: b.height / g.hauteur };
  }
  /** La case sous un point de l'écran, par la géométrie de la page : la copie qui suit le pointeur ne gêne pas. */
  function caseSous(x: number, y: number): number | null {
    const f = feuilleALEcran();
    if (!f) return null;
    const px = (x - f.b.left) / f.kx;
    const py = (y - f.b.top) / f.ky;
    const i = f.g.cases.findIndex((r) => px >= r.x && px <= r.x + r.l && py >= r.y && py <= r.y + r.h);
    return i < 0 ? null : i;
  }
  /** De combien de pixels d'écran un point est sorti de la case `i` (0 : dedans). */
  function horsDeLaCase(i: number, x: number, y: number): number {
    const f = feuilleALEcran();
    const r = f?.g.cases[i];
    if (!f || !r) return 0;
    const gauche = f.b.left + r.x * f.kx;
    const haut = f.b.top + r.y * f.ky;
    const dx = Math.max(gauche - x, 0, x - (gauche + r.l * f.kx));
    const dy = Math.max(haut - y, 0, y - (haut + r.h * f.ky));
    return Math.hypot(dx, dy);
  }

  /** Le pointeur reste à l'élément touché, même sorti de l'aperçu. */
  function tenir(e: PointerEvent) {
    try {
      (e.currentTarget as Element | null)?.setPointerCapture(e.pointerId);
    } catch {
      // Pointeur déjà levé : les écouteurs de la fenêtre suffisent.
    }
  }
  /** Un appui sur l'aperçu : le SVG, ou la surface de la photo choisie posée dessus. */
  function appuiApercu(e: PointerEvent, surLaPhotoChoisie: boolean) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Le même pointeur appuie de nouveau sans avoir été vu lâcher (fenêtre
    // quittée en plein geste) : l'ancien geste s'arrête là.
    if (geste && pointeurs.has(e.pointerId)) arreterGeste();
    if (geste) {
      // Un deuxième doigt : la photo choisie se zoome, jamais pendant un déplacement.
      if (!geste.libre || geste.deplace || pointeurs.size !== 1) return;
      tenir(e);
      pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      geste.pince = true;
      geste.bouge = true;
      return;
    }
    const i = surLaPhotoChoisie ? caseActive() : caseSous(e.clientX, e.clientY);
    const p = i == null ? undefined : photos()[i];
    if (i == null || !p) return;
    const libre = surLaPhotoChoisie || e.pointerType === "mouse" || volet() === "photos";
    geste = {
      i,
      id: p.id,
      x0: e.clientX,
      y0: e.clientY,
      avant: p.cadrage,
      dejaChoisie: choisie() === i,
      libre,
      bouge: false,
      deplace: false,
      pince: false,
    };
    tenir(e);
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Choisie dès l'appui : le geste qui suit la recadre, ou l'emmène.
    if (libre) setChoisie(i);
    window.addEventListener("pointermove", gesteMouvement, { passive: false });
    window.addEventListener("pointerup", gesteFin);
    window.addEventListener("pointercancel", gesteFin);
  }
  function suivreLeDeplacement(x: number, y: number) {
    if (!geste) return;
    // Seul un cadre qui a une photo s'allume et la reçoit (01/12 au soir) :
    // les photos se suivent sans trou, une case vide vaut « ailleurs ».
    const k = caseSous(x, y);
    setGlisse({ de: geste.i, x, y, vers: k != null && photos()[k] ? k : null });
  }
  function gesteMouvement(e: PointerEvent) {
    const avant = pointeurs.get(e.pointerId);
    if (!geste || !avant) return;
    const anciens = [...pointeurs.values()];
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!geste.bouge && Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) < 4) return;
    geste.bouge = true;
    if (!geste.libre) return;
    e.preventDefault();
    if (geste.deplace) {
      suivreLeDeplacement(e.clientX, e.clientY);
      return;
    }
    const i = caseActive();
    if (i == null || i !== geste.i) return;
    const k = echelleEcran();
    if (pointeurs.size === 1) {
      if (!geste.pince && horsDeLaCase(i, e.clientX, e.clientY) > SORTIE_DU_CADRE) {
        // Elle part dans un autre cadre : son cadrage revient tel qu'il était à l'appui.
        const { id, avant: cadrage } = geste;
        geste.deplace = true;
        majPhoto(id, (x) => ({ ...x, cadrage }));
        suivreLeDeplacement(e.clientX, e.clientY);
        return;
      }
      modifierCadrage(i, (e.clientX - avant.x) * k, (e.clientY - avant.y) * k, 1);
      return;
    }
    // Deux doigts : l'écart zoome, le milieu déplace.
    const nouveaux = [...pointeurs.values()];
    const [a0, b0] = anciens as [{ x: number; y: number }, { x: number; y: number }];
    const [a1, b1] = nouveaux as [{ x: number; y: number }, { x: number; y: number }];
    const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
    const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
    modifierCadrage(i, ((a1.x + b1.x - a0.x - b0.x) / 2) * k, ((a1.y + b1.y - a0.y - b0.y) / 2) * k, d0 > 0 ? d1 / d0 : 1);
  }
  function gesteFin(e: PointerEvent) {
    if (!geste || !pointeurs.delete(e.pointerId)) return;
    // Un doigt levé d'un pincement : l'autre continue de recadrer.
    if (pointeurs.size > 0) return;
    const g = geste;
    const vers = glisse()?.vers ?? null;
    arreterGeste();
    if (e.type === "pointercancel") return;
    if (g.deplace) {
      // Lâchée sur un autre cadre, elle y va ; ailleurs, rien ne change.
      if (vers != null && vers !== g.i) echanger(g.i, vers);
    } else if (!g.bouge) {
      // Un simple appui : la photo est choisie, ou libérée si elle l'était déjà.
      setChoisie(g.dejaChoisie ? null : g.i);
    }
    // Le focus revient à la photo choisie (Suppr, Alt + flèches) : l'appui
    // sur le SVG le lui avait pris.
    if (caseActive() != null) surfaceGestes?.focus({ preventScroll: true });
  }
  function arreterGeste() {
    geste = null;
    pointeurs.clear();
    setGlisse(null);
    window.removeEventListener("pointermove", gesteMouvement);
    window.removeEventListener("pointerup", gesteFin);
    window.removeEventListener("pointercancel", gesteFin);
  }
  onCleanup(arreterGeste);

  function caseTouche(e: KeyboardEvent) {
    const i = caseActive();
    const r = i == null ? null : geo()?.cases[i];
    if (i == null || !r) return;
    // 01/12 : au clavier aussi, tout se fait sur la photo choisie. Suppr la
    // retire — Retour arrière aussi, à l'étape « Photos » seulement (01/12
    // au soir) : ailleurs, une touche tapée pour le texte ne doit pas faire
    // disparaître une photo. Alt + ← → la met dans le cadre d'avant ou
    // d'après (les anciens boutons ← → du panneau « Photo N »). Alt + ← ne
    // revient jamais à la page d'avant, même au premier cadre.
    if (e.key === "Delete" || (e.key === "Backspace" && volet() === "photos")) {
      e.preventDefault();
      retirer(i);
      return;
    }
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const j = e.key === "ArrowLeft" ? i - 1 : i + 1;
      if (j >= 0 && j < photos().length) echanger(i, j);
      return;
    }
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
  /**
   * Le rendu final montré à la place de l'aperçu en direct, sauf à l'étape
   * « Photos » (01/12) : tout s'y fait sur l'aperçu, qui doit rester là même
   * en revenant du format (la rangée des vignettes, elle, restait utilisable
   * sous le rendu final).
   */
  const renduMontre = () => (volet() === "photos" ? null : renduValable());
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
   * Toutes passent par ajouterFichiers (01/12) : au-delà de 7, les suivantes
   * ne s'ajoutent pas, et l'étape « Photos », ouverte alors, le dit
   * aussitôt (mur.photos.max).
   *
   * 01/12 au soir : venues du téléphone (relaisDeDepart), l'étape « Photos »
   * d'emblée, où le relais repris attend la suivante ; et un refus (format,
   * photo illisible, plus de 7) y ramène aussi, là où son message se lit.
   */
  onMount(() => {
    const depart = props.photosDeDepart ?? [];
    if (!props.ouvrirDEmblee && !depart.length) return;
    ouvrir();
    setVolet(!props.relaisDeDepart && depart.length > 1 && depart.length <= PHOTOS_MAX ? "modele" : "photos");
    if (depart.length)
      void ajouterFichiers(depart).then(() => {
        if (message()) setVolet("photos");
      });
  });
  function surTouche(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ouverte()) return;
    // La photo choisie se libère d'abord (01/12) ; une photo en route vers
    // un autre cadre reste où elle était.
    if (geste || choisie() != null) {
      arreterGeste();
      setChoisie(null);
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
  /** Le relais de l'affiche photo, repris une seule fois (01/12 au soir) : remonté plus tard, il repart fermé. */
  let relaisAReprendre = props.relaisDeDepart ?? null;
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
        // Le geste d'une photo (01/12) : la choisir, la recadrer, l'emmener dans un autre cadre.
        onPointerDown={(e) => appuiApercu(e, false)}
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
        {/* Un appui à côté des photos libère la photo choisie (01/12). */}
        <rect width={g.largeur} height={g.hauteur} fill={fond().couleur} onClick={() => setChoisie(null)} />
        <For each={g.cases}>
          {(r, i) => {
            const p = () => photos()[i()];
            const cible = () => glisse()?.vers === i() && glisse()?.de !== i();
            const placement = () => placementDe(i());
            return (
              <g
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
            ne capte rien, et n'existe que dans cet aperçu (jamais au serveur).
            Pendant que la photo part dans un autre cadre, seule sa copie
            légère suit le pointeur (01/12). */}
        <Show when={caseActive() !== null && !glisse() && placementDe(caseActive()!)}>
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
   * pour les flèches et +/−, et ses boutons − + ⟳, plus × (01/12) qui
   * retire la photo, la première comme la dernière. Les boutons sont à côté
   * de la surface, pas dedans : un appui sur eux ne commence aucun geste.
   * Ils s'effacent pendant que la photo part dans un autre cadre.
   */
  const gestesDeLaCase = () => (
    <Show when={caseActive() !== null}>
      {(() => {
        const g = () => geo()!;
        const r = () => g().cases[caseActive() ?? 0]!;
        const retirerLaPhoto = () => tr("mur.photos.retirer_n").replace("{n}", String((caseActive() ?? 0) + 1));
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
              // Pas de focus pris ici (01/12 au soir) : la surface renaît aussi
              // quand l'aperçu en direct revient (le texte retapé tel qu'au
              // rendu final), et prenait alors le focus du champ du texte —
              // les lettres suivantes zoomaient, Retour arrière retirait la
              // photo. Choisir une photo le lui donne (gesteFin, calqueDesPhotos).
              ref={(el) => (surfaceGestes = el)}
              tabindex="0"
              role="group"
              aria-label={tr("mur.case.gestes").replace("{n}", String((caseActive() ?? 0) + 1))}
              // Ce que le nom n'annonce pas (01/12 au soir) : changer de cadre, retirer.
              aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete"
              class="pointer-events-auto absolute inset-0 cursor-move select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              style={{ "touch-action": "none" }}
              onPointerDown={(e) => appuiApercu(e, true)}
              onWheel={(e) => {
                const i = caseActive();
                if (i == null) return;
                e.preventDefault();
                modifierCadrage(i, 0, 0, e.deltaY < 0 ? 1.08 : 1 / 1.08);
              }}
              onKeyDown={caseTouche}
              data-mur-gestes
            />
            <Show when={!glisse()}>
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
              <button
                type="button"
                class={`${BOUTON_CASE} pointer-events-auto absolute right-1.5 top-1.5`}
                aria-label={retirerLaPhoto()}
                title={retirerLaPhoto()}
                onClick={() => caseActive() != null && retirer(caseActive()!)}
                data-mur-retirer
              >
                ×
              </button>
            </Show>
          </div>
        );
      })()}
    </Show>
  );

  /**
   * Par-dessus chaque photo de l'aperçu (01/12), ce que montrait la rangée
   * des vignettes : son envoi (le rond qui tourne, ou « Réessayer » s'il a
   * échoué), et un bouton invisible pour la choisir au clavier (Tab, puis
   * Entrée : ses gestes prennent le focus). Le pointeur passe au travers,
   * jusqu'au SVG, sauf sur « Réessayer ».
   */
  const calqueDesPhotos = () => (
    <Show when={!renduMontre() ? geo() : null}>
      {(g) => (
        <For each={g().cases}>
          {(r, i) => (
            <Show when={photos()[i()]}>
              {(p) => (
                <div
                  class="pointer-events-none absolute z-[6] flex items-center justify-center"
                  style={{
                    left: pc(r.x, g().largeur),
                    top: pc(r.y, g().hauteur),
                    width: pc(r.l, g().largeur),
                    height: pc(r.h, g().hauteur),
                  }}
                >
                  <button
                    type="button"
                    class="absolute inset-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                    aria-label={tr("mur.photos.case").replace("{n}", String(i() + 1))}
                    aria-pressed={choisie() === i()}
                    onClick={() => {
                      setChoisie(choisie() === i() ? null : i());
                      queueMicrotask(() => caseActive() != null && surfaceGestes?.focus({ preventScroll: true }));
                    }}
                    data-mur-case={i()}
                  />
                  <Show when={p().etat === "envoi"}>
                    <span class="ml-spinner" aria-hidden="true" />
                  </Show>
                  <Show when={p().etat === "echec"}>
                    <button
                      type="button"
                      onClick={() => renvoyer(p().id)}
                      class="pointer-events-auto relative rounded-full bg-paper px-3 py-1.5 text-xs font-medium text-terracotta-deep shadow ring-1 ring-ink/20 hover:bg-paper-deep"
                    >
                      {tr("mur.photos.reessayer")}
                    </button>
                  </Show>
                </div>
              )}
            </Show>
          )}
        </For>
      )}
    </Show>
  );

  /**
   * La poignée de la ligne de texte, posée sur elle (30/11) : glisser à la
   * souris ou au doigt, à toutes les étapes, avec les repères « Canva ».
   */
  const poigneeDuTexte = () => (
    <Show when={!renduMontre() && geo()?.texte && texteNet() ? placeTexte() : null}>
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
    actif: () => !renduMontre() && !!geo()?.texte && !!texteNet(),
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

      {/* La copie légère de la photo qui part dans un autre cadre (01/12). */}
      <Show when={glisse()}>
        {(g) => (
          <img
            src={photos()[g().de]?.vignette}
            alt=""
            aria-hidden="true"
            class="pointer-events-none fixed z-[1000] h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-md object-cover opacity-80 shadow-lg ring-2 ring-paper"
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
                      <Show when={renduMontre()} fallback={apercuDirect()}>
                        {(r) => (
                          <img
                            src={apercuAbsolu(r().apercu)}
                            alt={tr("mur.apercu_alt")}
                            class="absolute inset-0 h-full w-full object-contain"
                            data-mur-rendu
                          />
                        )}
                      </Show>
                      {calqueDesPhotos()}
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
                    <Show when={renduMontre()}>
                      <p class="mt-2 text-xs text-ink-soft">{tr("mur.apercu_serveur")}</p>
                    </Show>
                    {/* Ce qui se fait sur l'aperçu (01/12) : choisir une photo, puis,
                        choisie, la recadrer ou l'emmener dans un autre cadre —
                        dès deux photos (01/12 au soir) : seule, elle n'a pas
                        d'autre cadre où aller. */}
                    <Show
                      when={caseActive() !== null}
                      fallback={
                        <Show when={volet() === "photos" && photos().length > 1}>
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

                    {/* 1. Le modèle et le fond. */}
                    <div id={idEtape("modele")} hidden={volet() !== "modele"}>
                      <p class="mt-5 text-sm font-medium">{tr("mur.modele.titre")}</p>
                      <div class="mt-3 grid grid-cols-3 gap-3" role="radiogroup" aria-label={tr("mur.modele.titre")}>
                        <For each={catalogue()!.modeles}>
                          {(m) => {
                            // Moins de cadres que de photos : il en cacherait (01/12, plus de
                            // rangée des vignettes pour les garder), il ne se choisit donc pas.
                            const tropPetit = () => m.nombre < photos().length;
                            return (
                              <button
                                type="button"
                                role="radio"
                                aria-checked={modele()?.id === m.id}
                                aria-disabled={tropPetit() || undefined}
                                onClick={() => {
                                  if (tropPetit()) return;
                                  modeleALaMain = true;
                                  setModeleId(m.id);
                                }}
                                data-mur-modele={m.id}
                                class={`ml-choix border border-ink/20 p-2 text-center text-xs ${
                                  tropPetit() ? "cursor-not-allowed opacity-40" : "hover:border-ink/45"
                                }`}
                              >
                                {vignetteModele(m)}
                                <span class="mt-1.5 block font-semibold">
                                  {tr("mur.modele.n").replace("{n}", String(m.nombre))}
                                </span>
                              </button>
                            );
                          }}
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

                    {/* 2. Les photos. La rangée des vignettes et le panneau
                        « Photo N » (Recadrer, ←, →, Retirer) ne sont plus là
                        (01/12, Alexandra : « enlève ça ») : tout se fait sur
                        l'aperçu, sur la photo choisie. */}
                    <div id={idEtape("photos")} hidden={volet() !== "photos"}>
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
                      {/* Une seule photo dans le montage (01/12) : l'affiche se fait avec
                          elle seule, dans la fenêtre de l'affiche photo (AffichePhoto.tsx). */}
                      <Show when={props.onUnePhoto && photos().length === 1 ? photos()[0] : null}>
                        {(p) => (
                          <button
                            type="button"
                            class={`${SECONDAIRE} mt-4`}
                            onClick={() => props.onUnePhoto?.(p().fichier)}
                            data-mur-une-photo
                          >
                            {tr("mur.une_photo")}
                          </button>
                        )}
                      </Show>
                      {/* La photo du téléphone s'ajoute (`ajoute`, 01/12 au
                          soir : plus de « Pas la bonne ? … », qui parlait de
                          la remplacer) ; le relais de l'affiche photo, s'il a
                          fait passer au montage, continue ici (`reprise`). */}
                      <Show when={props.stand || grandEcran()}>
                        <RelaisPhoto
                          langue={props.langue}
                          stand={!!props.stand}
                          disponible={photos().length < maxPhotos()}
                          occupe={false}
                          interrompre={false}
                          ajoute
                          reprise={() => {
                            const r = relaisAReprendre;
                            relaisAReprendre = null;
                            return r;
                          }}
                          onPhoto={(f) => void ajouterFichiers([f])}
                        />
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
