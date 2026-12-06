/// <reference lib="dom" />
import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import {
  COULEURS_TEXTE_AFFICHE,
  COULEUR_TEXTE_DEFAUT,
  INTERLIGNE_LIGNE_POSEE,
  MARGE_DU_TEXTE,
  MORCEAUX_PAR_LIGNE,
  NB_LIGNES_AFFICHE,
  POLICES_AFFICHE,
  POLICE_SOUSTITRE_DEFAUT,
  POLICE_TITRE_DEFAUT,
  espacementDeLigne,
  facteurTailleLigne,
  familleCss,
  ligneEnMajuscules,
  limiterRetours,
  morceauxDeTexte,
  policeParId,
  policesDeLaLigne,
  sousLignes,
  tailleDeLigneCqw,
  type PoliceAffiche,
  type PosterConfig,
  type TextBlock,
} from "@memoryline/types";
import { t, lien, LANGUE_DEFAUT, LOCALE_COMPLETE, type CleUi, type Langue } from "../i18n/utils.ts";
import { browserApi, formatPrice, getCartId, versLePanier } from "../lib/api.ts";
import { lirePanier } from "../lib/api-navigateur.ts";
import { ErreurIA, verifierFormatPhoto, TYPES_PHOTO, type EchecIA } from "../lib/ia.ts";
import {
  cadrageDansLaCase,
  cadrageSurLaTuile,
  composerMurTuiles,
  convertirPhotoMur,
  envoyerPhotoMur,
  ErreurMur,
  geometrieDuMur,
  lireCatalogueMur,
  modeleDansLeSens,
  pageDansLeSens,
  paysagePossible,
  PhotoPerdue,
  pppDansLaCase,
  tuilesFaites,
  zoneDeDepart,
  ZONE_MIN_MUR,
  type CadrageMur,
  type CatalogueMur,
  type DemandeMurTuiles,
  type EchecMur,
  type ModeleMur,
  type SensMur,
  type TuileMur,
  type ZoneMur,
} from "../lib/mur-photos.ts";
import {
  calerSurLesReperes,
  creerReperes,
  mesurerVerticaux,
  createReductionDesLignes,
  enFormeEmoji,
  peutContenirEmoji,
  regleDesEmojis,
  type Calage,
  type CentreLigne,
  type RegleEmojis,
  CLASSE_LIGNE_GLISSABLE,
  createIndiceGlisser,
} from "@memoryline/configurator";
import RelaisPhoto, { photoRefusee, type RelaisTransmis } from "./RelaisPhoto.tsx";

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
 *   3. Texte — les trois lignes de l'affiche photo (02/12) : polices,
 *      tailles, couleur, chaque ligne glissée sur l'aperçu ;
 *   4. Format — A4 ou A3, « Voir le rendu final », « Ajouter au panier ».
 *
 * L'aperçu est dessiné EN DIRECT dans le navigateur (SVG aux dimensions de
 * la feuille, géométrie copiée du serveur) ; le rendu final, lui, est
 * composé par le serveur en pleine définition (POST /ia/mur) et montré
 * filigrané. La ligne de panier est celle d'une affiche IA sans personnage
 * (aiPublicId), sans rien toucher au panier ni à la caisse. Pas d'IA
 * jusqu'au 02/12 ; depuis, le montage est le style « Mur de photos » de
 * l'affiche photo. Du 02/12 au 06/12, sa plaque entière partait UNE fois à
 * l'IA ; depuis le 06/12 (Alexandra : « on convertisse chaque photo, mais du
 * coup dans un plus petit, une plus petite résolution pour que ce soit moins
 * cher. Et du coup, on pourra bouger le canevas »), chaque photo part seule,
 * en petit, au bouton « Créer mon affiche » (creerAffiche) : sa tuile en
 * style Memory Line remplace la photo dans l'aperçu, et tout reste réglable
 * sans nouvel appel. L'affiche finale est assemblée par le serveur à partir
 * des tuiles au moment du panier (POST /ia/mur/tuiles, gratuit).
 * Depuis le 02/12, les lignes de texte ne sont plus dans l'image : elles
 * partent avec la ligne de panier (`texts.lines`), au format de l'affiche
 * photo, et se posent comme elles sur l'aperçu, au panier et à l'impression.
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
   * Le relais du téléphone resté ouvert dans l'affiche photo (01/12 au soir,
   * quand c'est sa photo qui a fait passer au montage ; le 01/12, avec des
   * photos du disque aussi) : il continue ici, sur le même code, et le client
   * envoie la suivante sans rescanner.
   */
  relaisDeDepart?: RelaisTransmis | null;
  /** Ouvrir la fenêtre dès l'arrivée (01/12 : on vient de l'affiche photo). */
  ouvrirDEmblee?: boolean;
  /**
   * « Créer l'affiche avec cette seule photo » (01/12) : ramène à l'affiche
   * photo avec la photo restée seule dans le montage, et le relais du
   * téléphone s'il est ouvert (01/12) : il y continue, sur le même code.
   */
  onUnePhoto?: (fichier: File, relais?: RelaisTransmis) => void;
  /**
   * « Changer de style » (02/12) : le montage est le style « Mur de photos »
   * de l'affiche photo ; on revient à ses styles avec la première photo du
   * montage (null s'il n'y en a pas), et le relais du téléphone s'il est ouvert.
   */
  onStyles?: (premiere: File | null, relais?: RelaisTransmis) => void;
}

/**
 * Les onglets du montage. « Modèle » et « Photos » n'en font plus qu'un
 * (02/12, Alexandra : « le modèle doit être dans le même onglet que
 * photos ») : on ajoute ses photos, puis le modèle juste en dessous.
 */
/*
 * 03/12 (Alexandra : « simplifier à mort, les gens se perdent ») : 1. Photos
 * (le modèle suit tout seul ; le sens, le modèle et le bloc réglable dans
 * « Plus d'options », replié ; dessous, « Ajouter du texte (facultatif) »,
 * replié aussi) et « Créer mon affiche » ; 2. Votre affiche (l'attente, le
 * résultat, « Une autre version », « Continuer ») ; 3. Format et panier — les étapes de l'affiche
 * photo (AfficheIA.tsx). Les deux dernières attendent l'affiche créée.
 *
 * 06/12 : 2. Votre affiche suit la création des photos une à une (« Photos
 * créées : 2 / 5 »), porte « Continuer » et, depuis la demande de Margaux
 * (« mettre le texte au même niveau que les personnages, donc à l'étape 2 »),
 * « Ajouter du texte (facultatif) ». Plus d'« Une autre version » : « Refaire
 * cette photo » sur la photo choisie.
 */
type Onglet = "photos" | "affiche" | "format";
const ONGLETS: readonly Onglet[] = ["photos", "affiche", "format"];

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
  /**
   * Le cadrage choisi par le client ; absent : centré. En fractions de ce que
   * l'aperçu montre (source) : la photo, puis sa tuile dès qu'elle existe.
   */
  cadrage?: CadrageMur;
  /** 06/12 : la photo redessinée seule par l'IA ; elle remplace la photo partout dans le montage. */
  tuile?: TuileMur;
  /** 06/12 : sa conversion, attendue ou en cours, ou son échec. */
  conversion?: "attente" | "en_cours" | "echec";
  echecConversion?: EchecIA;
}

/**
 * Ce que l'aperçu montre d'une photo (06/12) : sa tuile dès qu'elle est là,
 * sinon la vignette de la photo. Le cadrage, la géométrie et le dessin
 * passent tous par ici.
 */
function source(p: PhotoMur): { href: string; l: number; h: number } {
  return p.tuile ? { href: p.tuile.apercu, l: p.tuile.l, h: p.tuile.h } : { href: p.vignette, l: p.l, h: p.h };
}

/** Combien de photos du même mur chez l'IA à la fois (06/12). */
const CONVERSIONS_SIMULTANEES = 3;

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

/*
 * L'étape Texte (02/12, Alexandra, devant celle d'une affiche — Ligne 1, 2, 3,
 * leurs polices, leurs trois tailles, « Couleur du texte » : « il faut garder
 * même en mur de photo, la possibilité de mettre plusieurs lignes de texte
 * donc faut rien changer ») : celle de l'affiche photo (AfficheIA.tsx), à
 * l'identique, avec ses clés de traduction. Le fichier d'impression écrit
 * ces lignes comme sur l'affiche photo (pdf.ts) : plus de caractères retirés
 * à la frappe comme pour l'ancienne ligne dessinée par le serveur, mais la
 * même phrase sous une ligne quand un emoji ne sera pas imprimé.
 */

/** Les trois tailles d'une ligne, petite à grande ; moyenne = absente (comme AfficheIA.tsx). */
const TAILLES_LIGNE = [
  { id: "s", cle: "cfg.taille_s", px: 12 },
  { id: "m", cle: "cfg.taille_m", px: 15 },
  { id: "l", cle: "cfg.taille_l", px: 19 },
] as const;
const CLES_LIGNES = [
  { champ: "cfg.ligne1_champ", exemple: "cfg.ligne1_exemple" },
  { champ: "cfg.ligne2_champ", exemple: "cfg.ligne2_exemple" },
  { champ: "cfg.ligne3_champ", exemple: "cfg.ligne3_exemple" },
] as const;
/** Le nom des polices et des couleurs, connu en français seulement de @memoryline/types. */
const CLES_POLICES: Record<string, CleUi> = {
  serif: "cfg.police.serif",
  abril: "cfg.police.abril",
  shabby: "cfg.police.shabby",
};
const CLES_COULEURS: Record<string, CleUi> = {
  blanc: "cfg.couleur.blanc",
  anthracite: "cfg.couleur.anthracite",
};

/** Repli de MESURES_MUR.bandeLignesMax (02/12) pour un catalogue lu avant lui. */
const BANDE_LIGNES_MAX = 0.6;

/**
 * Le texte d'une ligne, comme l'écrit le fichier d'impression (copie de
 * MorceauxDeLigne, AfficheIA.tsx) : un bloc par morceau coupé à la main,
 * chaque bout dans la police qui sait l'écrire ; `data-sous-ligne` est ce
 * que mesure la réduction des lignes trop longues.
 */
function MorceauxDeLigne(props: { valeur: string; police: PoliceAffiche }): JSX.Element {
  return (
    <For each={sousLignes(props.valeur)}>
      {(sousLigne) => (
        <div data-sous-ligne>
          <For each={morceauxDeTexte(sousLigne, props.police)}>
            {(morceau) => <span style={{ "font-family": familleCss(morceau.police) }}>{enFormeEmoji(morceau.texte)}</span>}
          </For>
        </div>
      )}
    </For>
  );
}

/** Combien d'envois de photo à la fois : le wifi d'un marché ne suit pas plus. */
const ENVOIS_SIMULTANES = 2;

/**
 * Au plus 9 photos (02/12, Alexandra : « max 9 photos ») : le plus grand
 * modèle en prend 9 (7 du 01/12 au 02/12 ; 12 déposées au plus avant).
 * Depuis le 02/12 au soir, Margaux règle un maximum plus bas au BO
 * (« ia.murPhotosMax ») : le catalogue le donne (`max`), celui-ci ne sert
 * qu'en repli, tant qu'il n'est pas lu.
 */
const PHOTOS_MAX = 9;

/** 30/11 : Alexandra ne veut plus d’avertissement « risque d’être floue ». */
const AVERTIR_FLOU: boolean = false;

/**
 * « Annuler » reste proposé 6 s après une photo retirée (01/12, Alexandra :
 * « faut que ça soit opti ui et ux ») : au stand, un doigt ganté touche vite
 * la croix d'à côté.
 */
const DELAI_ANNULER = 6000;

/**
 * L'indice des photos (01/12, « opti ui et ux ») : IndiceGlisser.ts, sous
 * cette clé, et retenu pour la SESSION du navigateur (sessionStorage).
 */
const CLE_INDICE_PHOTOS = "mur-photos";
const SESSION_INDICE_PHOTOS = "ml-mur-indice-photos";

/** Le système demande moins d'animations : rien ne glisse ni ne se pose en douceur. */
function mouvementReduit(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** L'élément est-il vraiment à l'écran ? (la même règle qu'IndiceGlisser.ts) */
function aLEcran(el: Element): boolean {
  if (!el.isConnected || el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

/**
 * Les icônes de la barre de la photo choisie (01/12) : un trait, à la couleur
 * du texte. Des dessins plutôt que des caractères : « ⟳ » n'est pas dans
 * toutes les polices des téléphones.
 */
function Icone(p: { children: JSX.Element }): JSX.Element {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {p.children}
    </svg>
  );
}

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
  const [volet, setVolet] = createSignal<Onglet>("photos");
  const [modeleId, setModeleId] = createSignal("sept");
  // « la couleur du fond est blanc pas crème » (Alexandra, 30/11).
  const [fondId, setFondId] = createSignal("blanc");
  /**
   * Les trois lignes de texte de l'affiche photo (02/12, AfficheIA.tsx) : la
   * valeur, la police, la taille (absente = moyenne) et, une fois la ligne
   * glissée, sa place à elle (x, y : son centre en fractions de la page).
   */
  type Ligne = { value: string; font: string; x?: number; y?: number; taille?: "s" | "m" | "l" };
  const [lignes, setLignes] = createSignal<Ligne[]>(
    Array.from({ length: NB_LIGNES_AFFICHE }, (_, i) => ({
      value: "",
      font: i === 0 ? POLICE_TITRE_DEFAUT : POLICE_SOUSTITRE_DEFAUT,
    })),
  );
  const modifierLigne = (rang: number, patch: Partial<Ligne>) =>
    setLignes((l) => l.map((x, i) => (i === rang ? { ...x, ...patch } : x)));
  /** Les lignes réellement écrites, dans l'ordre, avec leur numéro de ligne (`rang`). */
  const lignesRemplies = () =>
    lignes()
      .map((l, rang) => ({ ...l, rang }))
      .filter((l) => l.value.trim() !== "");
  /** La police d'une ligne, par son rang parmi les lignes remplies (comme AfficheIA.tsx). */
  const policeDeLigne = (font: string | undefined, rang: number) =>
    policeParId(font, rang === 0 ? POLICE_TITRE_DEFAUT : POLICE_SOUSTITRE_DEFAUT);
  const formats = () =>
    props.formats?.length ? props.formats : [{ format: "A4", priceCents: props.product.basePriceCents }];
  const [format, setFormat] = createSignal(props.formats?.[0]?.format ?? "A4");
  const prixCourant = () => formats().find((f) => f.format === format())?.priceCents ?? props.product.basePriceCents;
  const [quantite, setQuantite] = createSignal(1);
  const bornerQuantite = (n: number) => Math.min(20, Math.max(1, Math.trunc(n) || 1));

  const [photos, setPhotos] = createSignal<PhotoMur[]>([]);
  /**
   * La dernière photo retirée, et sa case, tant qu'« Annuler » la propose
   * (01/12, « opti ui et ux ») : sa vignette n'est libérée qu'à l'échéance,
   * quand une autre photo retirée prend sa place, quand 9 photos sont de
   * nouveau là (oublierLeRetrait), ou quand le montage laisse la place à
   * l'affiche photo (onCleanup).
   */
  const [annulable, setAnnulable] = createSignal<{ photo: PhotoMur; i: number } | null>(null);
  let minuterieAnnuler: number | undefined;
  let prochainId = 1;
  /** La case de la photo choisie sur l'aperçu (contour rouge depuis le 01/12) : on la recadre, la déplace, la retire là (01/12). */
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
  /**
   * Le sens de la page (02/12, Alexandra : « penser qu'on peut avoir envie
   * d'un mur de photos en paysage ») : portrait d'emblée, comme avant. En
   * paysage, la feuille se couche, les cases sont celles de paysage du modèle
   * (transposées par le serveur), la génération s'enregistre couchée
   * (« 4961x3508 ») et la ligne de panier part avec `orientation: "paysage"`,
   * comme le ciel du couple : vignette du panier et fichier d'impression
   * couchés. Proposé seulement quand le catalogue lu connaît le paysage.
   */
  const [sens, setSens] = createSignal<SensMur>("portrait");
  const sensDuMontage = (): SensMur => (sens() === "paysage" && paysagePossible(catalogue()) ? "paysage" : "portrait");
  /**
   * Changer de sens : le bloc de photos réglé à la main (fractions d'une page
   * dans l'autre sens) revient à sa place de départ, la photo choisie se
   * libère. Les cadrages gardent leur centre (cadrageDansLaCase), les lignes
   * glissées leur place en fractions de la page.
   */
  function changerDeSens(s: SensMur) {
    if (s === untrack(sens)) return;
    setSens(s);
    setZone(null);
    setChoisie(null);
  }
  /** La page dans le sens choisi, en pixels de 300 ppp. */
  const page = createMemo(() => {
    const c = catalogue();
    return c ? pageDansLeSens(c, sensDuMontage()) : null;
  });
  /**
   * Les tailles des lignes sont en cqw (largeur du cadre) ; en paysage, le
   * cadre est plus large pour la même feuille : on les ramène au petit côté,
   * comme l'affiche photo (AfficheIA.tsx, echelleTexte) et comme pdf.ts.
   */
  const echelleTexte = () => {
    const p = page();
    return p ? Math.min(p.largeur, p.hauteur) / p.largeur : 1;
  };
  /**
   * Au plus PHOTOS_MAX photos, toutes dans le modèle : il grandit avec elles
   * (01/12). Le maximum réglé au BO (02/12, `max` du catalogue) le baisse.
   */
  const maxPhotos = () => {
    const m = Math.trunc(Number(catalogue()?.max));
    return Number.isFinite(m) && m >= 2 ? Math.min(m, PHOTOS_MAX) : PHOTOS_MAX;
  };

  /**
   * Le modèle suit le nombre de photos (01/12, montage de l'affiche photo :
   * « si la personne ajoute plusieurs photos ça fait un montage ») : un modèle
   * par nombre, de 2 à 9, donc aucune case vide, tant que le client n'a pas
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
    const voulu = Math.min(Math.max(n, 2), maxPhotos());
    const m =
      c.modeles.find((x) => x.nombre === voulu) ??
      // Un catalogue sans ce nombre-là : le plus petit modèle qui les prend toutes.
      [...c.modeles].sort((a, b) => a.nombre - b.nombre).find((x) => x.nombre >= n);
    if (!m) return;
    if (n > cadres) modeleALaMain = false;
    if (m.id !== untrack(modeleId)) setModeleId(m.id);
  });
  /**
   * La bande des lignes de texte sous les photos, et la place de chaque
   * ligne dedans (02/12), à la manière du ciel étoilé qui pose les siennes
   * près de son dessin (placesDuCiel, AfficheIA.tsx) : un bloc, les lignes
   * empilées avec un vrai écart entre elles, mesuré sur les polices (une
   * Manuscrite ne mord pas sur sa voisine), à un espace entre photos des
   * photos et de la marge du bas. Toutes les lignes sont POSÉES (x, y) :
   * c'est ce que lisent le panier et le fichier d'impression, qui sans place
   * les empileraient en haut de l'affiche, sur les photos.
   *
   * La bande (en fraction du petit côté, comme celle de l'ancienne ligne)
   * part au serveur, qui raccourcit les photos d'autant. Elle ne dépend que
   * des lignes écrites, de leurs polices et de leurs tailles, jamais de
   * leurs places : une ligne glissée ne fait bouger ni les photos, ni les
   * autres lignes, qui gardent leur place dans la bande.
   */
  /** Le bloc de photos réglé par le client (02/12) ; voir plus bas. Déclaré ici : les lignes le suivent. */
  const [zone, setZone] = createSignal<ZoneMur | null>(null);
  const placesDuMontage = createMemo(() => {
    const c = catalogue();
    const p = page();
    const remplies = lignesRemplies();
    const places = new Map<number, CentreLigne>();
    if (!c || !p || !remplies.length) return { places, bande: 0 };
    // La page dans son sens (02/12) : en paysage, le petit côté est la hauteur.
    const { largeur, hauteur } = p;
    const S = Math.min(largeur, hauteur);
    // La taille d'une ligne en fraction de la HAUTEUR : celle de l'impression
    // (pdf.ts : le petit côté × tailleDeLigne), × la taille choisie.
    const taille = (rang: number) => (tailleDeLigneCqw(rang) / 100) * (1 - 2 * MARGE_DU_TEXTE) * (S / hauteur);
    const boites = remplies.map((l, rang) => {
      const police = policeDeLigne(l.font, rang);
      const t = taille(rang) * facteurTailleLigne(l.taille);
      const n = Math.max(1, sousLignes(l.value).length);
      // Ce qui dépasse de la boîte de ligne, en haut et en bas : les grandes
      // hampes de la Manuscrite (et de sa police de secours pour les chiffres).
      const polices = [police, ...morceauxDeTexte(l.value, police).map((m) => m.police)];
      const deborde = Math.max(0, ...polices.map((p) => (p.ascendante + p.descendante - INTERLIGNE_LIGNE_POSEE) / 2)) * t;
      return { t, boite: n * t * INTERLIGNE_LIGNE_POSEE, deborde };
    });
    // Entre deux lignes : leurs débords, plus un tiers de la plus petite (comme le ciel).
    const ecarts = boites.slice(1).map((b, i) => boites[i]!.deborde + b.deborde + 0.33 * Math.min(b.t, boites[i]!.t));
    const bloc =
      boites.reduce((s, b) => s + b.boite, 0) +
      ecarts.reduce((s, e) => s + e, 0) +
      boites[0]!.deborde +
      boites[boites.length - 1]!.deborde;
    const ecart = (c.mesures.espace * S) / hauteur;
    const marge = (c.mesures.marge * S) / hauteur;
    const bande = Math.min(
      c.mesures.bandeLignesMax ?? BANDE_LIGNES_MAX,
      Math.round((((bloc + 2 * ecart) * hauteur) / S) * 1e4) / 1e4,
    );
    // Le bas du bloc à un espace de la marge du bas : centré dans sa bande, et
    // plus haut qu'elle (trois grandes lignes coupées à la main), il monte
    // sur les photos plutôt que de sortir de la feuille.
    let y = 1 - marge - ecart - bloc + boites[0]!.deborde;
    // 02/12, Alexandra : « faut que ça pousse le texte quand on descend »,
    // puis « faut que ça pousse quitte à ce que les textes se superposent » :
    // le bloc de photos réglé à la main, les lignes non glissées se posent
    // TOUJOURS sous lui (un espace entre photos), jamais sur les photos. Sans
    // la place pour tout le bloc avant la marge du bas, leurs écarts se
    // resserrent jusqu'à se chevaucher, chaque ligne restant dans la page.
    const z = zone();
    let serre = 1;
    if (z) {
      const haut = z.y + z.h + ecart;
      const place = 1 - marge - haut;
      y = haut + boites[0]!.deborde;
      if (bloc > place) serre = Math.max(0, (place - boites[0]!.deborde) / Math.max(1e-6, bloc - boites[0]!.deborde));
    }
    remplies.forEach((l, i) => {
      const b = boites[i]!;
      const centre = Math.min(y + b.boite / 2, 1 - b.boite / 2);
      places.set(l.rang, { x: 0.5, y: Math.round(centre * 1e4) / 1e4 });
      y += (b.boite + (ecarts[i] ?? 0)) * serre;
    });
    return { places, bande };
  });
  /**
   * La bande seule : la géométrie ne se refait pas à chaque lettre tapée.
   *
   * 06/12 : plus de bande figée à la création (03/12) — l'IA ne voit plus la
   * plaque, seulement chaque photo, et l'affiche s'assemble gratuitement :
   * la bande suit le texte, tapé maintenant à l'étape 2, et le bloc de
   * photos lui laisse la place en direct.
   */
  const bandeLignes = createMemo(() => placesDuMontage().bande);
  /**
   * Les lignes remplies telles qu'on les dessine et qu'elles partent au
   * panier : à leur place à elles une fois glissées, sinon à la leur dans la
   * bande (placesDuMontage).
   */
  const lignesAffichees = () =>
    lignesRemplies().map((l) =>
      typeof l.x === "number" && typeof l.y === "number" ? l : { ...l, ...placesDuMontage().places.get(l.rang) },
    );

  /**
   * Le bloc de photos placé par le client (02/12, Alexandra, sur une capture
   * du montage : « pouvoir moduler soi-même le "mur" par rapport au blanc, au
   * doigt/souris ») : null = la place de départ (marges fixes, bande des
   * lignes), exactement comme avant. Il part au serveur (`zone`) : il change
   * la signature, et le rendu final se recompose comme après un recadrage.
   */
  const zoneMin = () => catalogue()?.mesures.zoneMin ?? ZONE_MIN_MUR;
  /** La place du bloc telle qu'on la voit : celle du client, sinon celle de départ. */
  const zoneVue = createMemo<ZoneMur | null>(() => {
    const c = catalogue();
    const p = page();
    if (!c || !p) return null;
    return zone() ?? zoneDeDepart(c.mesures, p.largeur, p.hauteur, bandeLignes());
  });

  /** La feuille entière, en pixels de 300 ppp : l'aperçu et le serveur tombent au même endroit. */
  const geo = createMemo(() => {
    const c = catalogue();
    const m = modele();
    const p = page();
    if (!c || !m || !p) return null;
    // Plus de ligne dessinée par le serveur (02/12) : la bande des lignes de
    // l'affiche ; le bloc placé par le client (02/12), s'il l'a déplacé ; les
    // cases et la page du sens choisi (02/12).
    return geometrieDuMur(c.mesures, modeleDansLeSens(m, sensDuMontage()), false, p.largeur, p.hauteur, bandeLignes(), zone());
  });

  /** Le cadrage utilisé pour la photo de la case `i`. */
  const cadrageCase = (i: number): CadrageMur | null => {
    const p = photos()[i];
    const g = geo();
    const r = g?.cases[i];
    if (!p || !r) return null;
    const s = source(p);
    return cadrageDansLaCase(p.cadrage, s.l, s.h, r.l / r.h);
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
      // La tuile (06/12) a ses pixels à elle ; sinon, ceux de la photo envoyée.
      const pl = p?.tuile ? p.tuile.l : p?.largeur;
      const ph = p?.tuile ? p.tuile.h : p?.hauteur;
      if (!p || !cad || !pl || !ph) return;
      const W = cad.tour % 2 ? ph : pl;
      if (pppDansLaCase(c, cad.l * W, r.l, format()) < c.seuilPppFlou) sortie.push(i);
    });
    return sortie;
  });

  const manquantes = () => Math.max(0, nombre() - photos().length);
  const enEnvoi = () => photos().slice(0, nombre()).some((p) => p.etat === "envoi");
  const enEchec = () => photos().slice(0, nombre()).some((p) => p.etat === "echec");
  const pret = () => !!modele() && manquantes() === 0 && !enEnvoi() && !enEchec();
  /*
   * 06/12 : les photos du montage encore sans tuile, et l'état de leur
   * création. Les photos en surplus, hors des cases du modèle, ne sont
   * jamais converties.
   */
  const aConvertir = () =>
    photos()
      .slice(0, nombre())
      .filter((p) => !p.tuile);
  const toutesConverties = () => pret() && aConvertir().length === 0;
  const enConversion = () => photos().some((p) => p.conversion === "en_cours" || p.conversion === "attente");
  const echecsConversion = () => photos().filter((p) => p.conversion === "echec");
  /** Photos créées / à créer dans le montage, pour « Photos créées : 2 / 5 ». */
  const compteConversion = () => {
    const l = photos().slice(0, nombre());
    return { n: l.filter((p) => p.tuile).length, total: l.length };
  };

  /* ---------------------------------------------------------------- Envois */

  const attente: number[] = [];
  let envoisEnCours = 0;
  /** Les photos dont l'envoi est en route (01/12) : remise par « Annuler », une photo qui n'y est pas repart. */
  const enRoute = new Set<number>();
  function majPhoto(id: number, f: (p: PhotoMur) => PhotoMur) {
    setPhotos((l) => l.map((p) => (p.id === id ? f(p) : p)));
    // Retirée en plein envoi, elle peut revenir (« Annuler ») : elle garde
    // ce que son envoi a rendu, le nom du serveur compris.
    const a = untrack(annulable);
    if (a?.photo.id === id) setAnnulable({ ...a, photo: f(a.photo) });
  }
  function lancerEnvois() {
    while (envoisEnCours < ENVOIS_SIMULTANES && attente.length) {
      const id = attente.shift()!;
      const p = photos().find((x) => x.id === id);
      if (!p) continue;
      envoisEnCours++;
      enRoute.add(id);
      majPhoto(id, (x) => ({ ...x, etat: "envoi", echec: undefined }));
      envoyerPhotoMur(p.fichier)
        .then((e) => majPhoto(id, (x) => ({ ...x, etat: "ok", chemin: e.chemin, largeur: e.largeur, hauteur: e.hauteur })))
        .catch((e) =>
          majPhoto(id, (x) => ({ ...x, etat: "echec", echec: e instanceof ErreurIA ? e.code : "inconnu" })),
        )
        .finally(() => {
          envoisEnCours--;
          enRoute.delete(id);
          lancerEnvois();
          // 06/12 : une photo qui attendait sa création n'attendait que son envoi.
          lancerConversions();
        });
    }
  }
  function renvoyer(id: number) {
    attente.push(id);
    lancerEnvois();
  }

  /* ------------------------------------------- Conversions (06/12) */

  /*
   * Chaque photo du montage passe seule à l'IA (06/12, Alexandra : « on
   * convertisse chaque photo… dans une plus petite résolution pour que ce
   * soit moins cher. Et du coup, on pourra bouger le canevas ») : trois à la
   * fois au plus, chaque tuile remplaçant sa photo dans l'aperçu dès qu'elle
   * arrive. Une photo qui a sa tuile n'y retourne jamais, sauf par
   * « Refaire cette photo ». Les photos sont suivies par leur id, jamais par
   * leur place : elles bougent pendant l'attente.
   */
  const attenteConv: number[] = [];
  let convEnCours = 0;
  /** Les photos chez l'IA en ce moment (une photo remise par « Annuler » ne repart pas deux fois). */
  const convEnRoute = new Set<number>();
  /** La fenêtre est partie (retour à l'affiche photo) : les tuiles arrivées vont au cache seulement. */
  let detruite = false;
  onCleanup(() => {
    detruite = true;
    attenteConv.length = 0;
  });
  /** Ces causes vaudraient pour toutes les photos : la file s'arrête là. */
  const arreteLaFile = (code: EchecIA) => code === "credit" || code === "plafond" || code === "indisponible";

  function lancerConversions() {
    if (detruite) return;
    let i = 0;
    while (convEnCours < CONVERSIONS_SIMULTANEES && i < attenteConv.length) {
      const id = attenteConv[i]!;
      const p = untrack(photos).find((x) => x.id === id);
      if (!p) {
        // Retirée entre-temps : elle sort de la file (« Annuler » l'y remet).
        attenteConv.splice(i, 1);
        continue;
      }
      // Encore à l'envoi : elle garde sa place, le .then de l'envoi relance.
      if (p.etat !== "ok" || !p.chemin) {
        i++;
        continue;
      }
      attenteConv.splice(i, 1);
      void convertir(p);
    }
  }

  async function convertir(p: PhotoMur) {
    const id = p.id;
    convEnCours++;
    convEnRoute.add(id);
    // « Refaire cette photo » : le même tour que la tuile d'avant, donc la même
    // découpe, et le cadrage (en fractions de l'ancienne tuile) reste juste.
    const refaire = !!p.tuile;
    const tour: TuileMur["tour"] = p.tuile ? p.tuile.tour : (p.cadrage?.tour ?? 0);
    const productId = props.product.id;
    const cartId = getCartId();
    majPhoto(id, (x) => ({ ...x, conversion: "en_cours", echecConversion: undefined }));
    let chemin = p.chemin!;
    try {
      let r: Awaited<ReturnType<typeof convertirPhotoMur>>;
      try {
        r = await convertirPhotoMur({ productId, cartId, photo: chemin, tour });
      } catch (e) {
        if (!(e instanceof PhotoPerdue)) throw e;
        // La photo a quitté le serveur (6 h) : elle repart, puis un seul nouvel essai.
        const envoi = await envoyerPhotoMur(p.fichier);
        chemin = envoi.chemin;
        majPhoto(id, (x) => ({ ...x, chemin: envoi.chemin, largeur: envoi.largeur, hauteur: envoi.hauteur }));
        r = await convertirPhotoMur({ productId, cartId, photo: chemin, tour });
      }
      const tuile: TuileMur = { ...r, tour, cartId, productId };
      // Payée : gardée même si la fenêtre est partie, elle resservira au retour.
      tuilesFaites.set(p.fichier, tuile);
      if (detruite) return;
      majPhoto(id, (x) => {
        let cadrage = x.cadrage;
        if (!refaire) {
          const t = x.cadrage?.tour ?? 0;
          // Tournée pendant la création : la tuile garde le tour envoyé, le
          // reste du tour s'applique à elle, la tuile entière dans sa case.
          cadrage =
            t === tour
              ? cadrageSurLaTuile(x.cadrage, r.decoupe)
              : { x: 0, y: 0, l: 1, h: 1, tour: (((t - tour) % 4) + 4) % 4 as CadrageMur["tour"] };
        }
        return { ...x, tuile, conversion: undefined, echecConversion: undefined, cadrage };
      });
    } catch (e) {
      if (detruite) return;
      // Perdue une deuxième fois juste après l'envoi : le service ne suit pas.
      const code: EchecIA = e instanceof ErreurIA ? e.code : e instanceof PhotoPerdue ? "indisponible" : "inconnu";
      majPhoto(id, (x) => ({ ...x, conversion: "echec", echecConversion: code }));
      // Crédit, plafond, service absent : les suivantes échoueraient pareil.
      if (arreteLaFile(code)) {
        const restantes = attenteConv.splice(0);
        for (const k of restantes) majPhoto(k, (x) => ({ ...x, conversion: "echec", echecConversion: code }));
      }
    } finally {
      convEnCours--;
      convEnRoute.delete(id);
      lancerConversions();
    }
  }

  /** Met la photo `id` dans la file des créations (sans doublon) et lance la file. */
  function aConvertirDeNouveau(id: number) {
    if (convEnRoute.has(id)) return;
    majPhoto(id, (x) => ({ ...x, conversion: "attente", echecConversion: undefined }));
    if (!attenteConv.includes(id)) attenteConv.push(id);
    lancerConversions();
  }

  /** « Refaire cette photo » (06/12) : une seule nouvelle création, pour elle ; l'ancienne reste comptée. */
  function refaireLaPhoto(i: number) {
    const p = photos()[i];
    if (!p?.tuile || p.conversion === "en_cours" || p.conversion === "attente") return;
    aConvertirDeNouveau(p.id);
  }

  /** Remplacer la photo d'une case (`remplacer`), sinon remplir les cases vides dans l'ordre. */
  let remplacer: number | null = null;
  /**
   * `duTelephone` (02/12) : des photos de la séance synchronisée. Elles
   * s'ajoutent toujours au bout — jamais à la place d'une case dont le choix
   * des fichiers a été ouvert puis abandonné (`remplacer`). Les photos
   * refusées (format, plus de 9) sont notées (photoRefusee) : venues du
   * téléphone, il le dit et les retire de sa liste.
   */
  async function ajouterFichiers(liste: File[], duTelephone = false) {
    setMessage(null);
    const cible = duTelephone ? null : remplacer;
    if (!duTelephone) remplacer = null;
    // Le maximum réglé au BO (02/12) vient du catalogue : lu d'abord, pour
    // que des photos arrivées avant lui (affiche photo, téléphone) ne le
    // dépassent pas. Illisible : le repli (PHOTOS_MAX), le serveur bloque.
    if (!catalogue())
      await lireCatalogueMur()
        .then((c) => setCatalogue(c))
        .catch(() => undefined);
    let refusees = 0;
    let enTrop = 0;
    for (const f of liste) {
      if (verifierFormatPhoto(f)) {
        refusees++;
        photoRefusee(f, "format");
        continue;
      }
      if (cible == null && photos().length >= maxPhotos()) {
        enTrop++;
        photoRefusee(f, "max");
        continue;
      }
      const v = await fabriquerVignette(f);
      if (!v) {
        refusees++;
        photoRefusee(f, "format");
        continue;
      }
      // Recompté après la vignette (02/12) : des photos du téléphone et du
      // disque arrivées en même temps ne font pas un huitième cadre.
      if (cible == null && photos().length >= maxPhotos()) {
        URL.revokeObjectURL(v.url);
        enTrop++;
        photoRefusee(f, "max");
        continue;
      }
      const nouvelle: PhotoMur = { id: prochainId++, fichier: f, vignette: v.url, l: v.l, h: v.h, etat: "envoi" };
      // 06/12 : une photo déjà redessinée pour ce panier et ce produit (retour
      // de « Changer de style », photo remise) reprend sa tuile, sans appel.
      // Jamais de création à l'arrivée : seulement à « Créer mon affiche ».
      const deja = tuilesFaites.get(f);
      if (deja && deja.cartId === getCartId() && String(deja.productId) === String(props.product.id)) nouvelle.tuile = deja;
      if (cible != null && photos()[cible]) {
        const ancienne = photos()[cible]!;
        URL.revokeObjectURL(ancienne.vignette);
        setPhotos((l) => l.map((p, k) => (k === cible ? nouvelle : p)));
      } else setPhotos((l) => [...l, nouvelle]);
      attente.push(nouvelle.id);
      lancerEnvois();
      if (cible != null) break;
    }
    // 9 déjà là : les suivantes ne s'ajoutent pas, et on le dit (01/12) —
    // même quand d'autres fichiers ont été refusés : les deux phrases se
    // suivent (sans espace en japonais et en chinois, qui finissent par « 。 »).
    setMessage(
      [refusees ? tr("ia.err.format") : "", enTrop ? tr("mur.photos.max").replaceAll("{n}", String(maxPhotos())) : ""]
        .filter(Boolean)
        .join(langue === "ja" || langue === "zh" ? "" : " ") || null,
    );
  }

  /**
   * Retirer une photo (×, Suppr, Retour arrière) : « Photo retirée.
   * Annuler » s'affiche 6 s au bas de l'aperçu (01/12, Alexandra : « faut
   * que ça soit opti ui et ux »). Une deuxième photo retirée remplace la
   * première dans « Annuler » : celle-là part pour de bon.
   */
  function retirer(i: number) {
    const p = photos()[i];
    if (!p) return;
    // Un geste en cours visait une case qui va changer de photo : il s'arrête là.
    if (geste) arreterGeste();
    // Le focus était sur la photo (sa surface, sa barre) : il passe à
    // « Annuler », qui la remplace à l'écran, au lieu de tomber dans le vide.
    const focusIci = !!boiteApercu?.contains(document.activeElement);
    oublierLeRetrait();
    setPhotos((l) => l.filter((_, k) => k !== i));
    setChoisie(null);
    setAnnulable({ photo: p, i });
    minuterieAnnuler = window.setTimeout(oublierLeRetrait, DELAI_ANNULER);
    if (focusIci)
      queueMicrotask(() => boiteApercu?.querySelector<HTMLElement>("[data-mur-annuler]")?.focus({ preventScroll: true }));
  }
  /**
   * Le client a retiré des photos d'une croix sur son téléphone (02/12,
   * séance synchronisée) : elles partent d'ici aussi, sans « Annuler » — le
   * geste vient de lui, sur son téléphone. Comme à la croix d'ici, un geste
   * en cours s'arrête et la photo choisie est libérée ; le focus qui était
   * sur l'aperçu revient sur son premier cadre.
   */
  function retireesDuTelephone(fichiers: File[]) {
    const parties = photos().filter((p) => fichiers.includes(p.fichier));
    if (!parties.length) return;
    if (geste) arreterGeste();
    const focusIci = !!boiteApercu?.contains(document.activeElement);
    setChoisie(null);
    setPhotos((l) => l.filter((p) => !parties.includes(p)));
    for (const p of parties) URL.revokeObjectURL(p.vignette);
    if (focusIci)
      queueMicrotask(() =>
        boiteApercu?.querySelector<HTMLElement>("[data-mur-case], [data-mur-vide]")?.focus({ preventScroll: true }),
      );
  }

  /** Le retrait en attente devient définitif : sa vignette est libérée. */
  function oublierLeRetrait() {
    window.clearTimeout(minuterieAnnuler);
    const a = untrack(annulable);
    if (!a) return;
    const focusSurAnnuler = !!document.activeElement?.closest("[data-mur-annuler]");
    setAnnulable(null);
    URL.revokeObjectURL(a.photo.vignette);
    // « Annuler » disparaît sous le focus : il revient sur le premier cadre —
    // sa photo, ou « Ajouter une photo » quand il n'y en a plus.
    if (focusSurAnnuler)
      boiteApercu?.querySelector<HTMLElement>("[data-mur-case], [data-mur-vide]")?.focus({ preventScroll: true });
  }
  /**
   * « Annuler » : la photo revient dans sa case, avec son cadrage, son quart
   * de tour, son envoi (et le nom que le serveur lui a donné), et elle est
   * choisie, prête à être reprise.
   */
  function annulerLeRetrait() {
    const a = untrack(annulable);
    if (!a) return;
    if (photos().length >= maxPhotos()) {
      oublierLeRetrait();
      return;
    }
    window.clearTimeout(minuterieAnnuler);
    setAnnulable(null);
    if (geste) arreterGeste();
    const i = Math.min(a.i, photos().length);
    setPhotos((l) => [...l.slice(0, i), a.photo, ...l.slice(i)]);
    // Retirée avant son tour d'envoi, elle était sortie de la file : elle y revient.
    if (a.photo.etat === "envoi" && !enRoute.has(a.photo.id) && !attente.includes(a.photo.id)) {
      attente.push(a.photo.id);
      lancerEnvois();
    }
    // De même pour sa création (06/12), si elle attendait encore son tour.
    if (a.photo.conversion === "attente" && !convEnRoute.has(a.photo.id) && !attenteConv.includes(a.photo.id)) {
      attenteConv.push(a.photo.id);
      lancerConversions();
    }
    setChoisie(i);
    queueMicrotask(() => caseActive() != null && surfaceGestes?.focus({ preventScroll: true }));
  }
  // De nouveau 9 photos (ajoutées entre-temps) : la photo retirée ne peut plus revenir.
  createEffect(() => {
    if (annulable() && photos().length >= maxPhotos()) oublierLeRetrait();
  });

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
  /**
   * La zone de dépôt et le bouton fichier : partout sur le site ; au stand,
   * seulement en développement (03/12, Alexandra : « sur stand ça dégage en
   * prod (pas en test) ») — en ligne, la tablette n'a que le QR code.
   */
  const depotFichiers = () => !props.stand || import.meta.env.DEV;
  function choisirFichiers(rempl: number | null = null) {
    remplacer = rempl;
    champFichier?.click();
  }

  onCleanup(() => {
    photos().forEach((p) => URL.revokeObjectURL(p.vignette));
    // La photo retirée qu'« Annuler » gardait encore part avec la fenêtre.
    window.clearTimeout(minuterieAnnuler);
    const a = untrack(annulable);
    if (a) URL.revokeObjectURL(a.photo.vignette);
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
   *
   * 01/12, Alexandra : « faut que ça soit opti ui et ux » (mêmes gestes,
   * mieux montrés) : − + ⟳ × dans une barre collée au cadre, jamais sur la
   * photo (barreDeLaPhoto) ; un contour rouge net sur la photo choisie, et
   * pendant un déplacement sa case estompée, le cadre visé teinté en
   * pointillés, la copie soulevée ; « Annuler » 6 s après une photo
   * retirée ; « + Ajouter une photo » sur les cadres vides ; le doigt ne
   * reste retenu que sur les photos (prisesDesPhotos) — autour, la fenêtre
   * défile.
   */
  let boiteApercu: HTMLDivElement | undefined;
  const ZOOM_MAX = 4;
  /** La case dont la photo se manipule (contour rouge), quand l'aperçu en direct est montré. */
  const caseActive = (): number | null => {
    const i = choisie();
    if (i == null || i >= nombre() || !photos()[i] || !geo()) return null;
    return i;
  };
  /** La transformée SVG de la photo de la case `i` (coordonnées de la page). */
  const placementDe = (i: number): string | null => {
    const ph = photos()[i];
    const r = geo()?.cases[i];
    const cad = cadrageCase(i);
    if (!ph || !r || !cad) return null;
    const src = source(ph);
    const W = cad.tour % 2 ? src.h : src.l;
    const H = cad.tour % 2 ? src.l : src.h;
    const s = Math.max(r.l / (cad.l * W), r.h / (cad.h * H));
    const tx = r.x + r.l / 2 - (cad.x + cad.l / 2) * W * s;
    const ty = r.y + r.h / 2 - (cad.y + cad.h / 2) * H * s;
    return `translate(${tx} ${ty}) scale(${s}) ${transformeeDuTour(cad.tour, src.l, src.h)}`;
  };
  /** Déplace la photo de la case `i` de dx, dy (unités de la page) et la zoome de `zoom`, sans jamais découvrir la case. */
  function modifierCadrage(i: number, dx: number, dy: number, zoom: number) {
    const p = photos()[i];
    const r = geo()?.cases[i];
    const cad = cadrageCase(i);
    if (!p || !r || !cad) return;
    const src = source(p);
    const W = cad.tour % 2 ? src.h : src.l;
    const H = cad.tour % 2 ? src.l : src.h;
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
  /** Le zoom de la photo de la case `i` : 1 au plus large (toute la case couverte), ZOOM_MAX au plus serré. */
  function zoomDeLaCase(i: number | null): number {
    const p = i == null ? undefined : photos()[i];
    const r = i == null ? undefined : geo()?.cases[i];
    const cad = i == null ? null : cadrageCase(i);
    if (!p || !r || !cad) return 1;
    const src = source(p);
    const W = cad.tour % 2 ? src.h : src.l;
    const H = cad.tour % 2 ? src.l : src.h;
    return Math.min(W, H * (r.l / r.h)) / (cad.l * W);
  }

  /*
   * La taille de l'aperçu à l'écran, suivie (01/12, « opti ui et ux ») : la
   * barre de la photo choisie se pose à côté de son cadre, et les contours
   * gardent leurs 3 px quelle que soit la taille de l'aperçu.
   */
  const [tailleApercu, setTailleApercu] = createSignal({ l: 0, h: 0 });
  function mesurerApercu() {
    const el = boiteApercu;
    if (!el) return;
    const t = untrack(tailleApercu);
    if (t.l !== el.clientWidth || t.h !== el.clientHeight) setTailleApercu({ l: el.clientWidth, h: el.clientHeight });
  }
  const observateurApercu = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mesurerApercu);
  onMount(() => {
    window.addEventListener("resize", mesurerApercu);
    onCleanup(() => {
      window.removeEventListener("resize", mesurerApercu);
      observateurApercu?.disconnect();
    });
  });
  /** L'aperçu (re)naît avec la fenêtre : on le suit. */
  function suivreApercu(el: HTMLDivElement) {
    boiteApercu = el;
    observateurApercu?.disconnect();
    observateurApercu?.observe(el);
    requestAnimationFrame(mesurerApercu);
  }
  /** `px` pixels d'écran, en unités de la page (les traits du SVG). */
  const pxEnUnites = (px: number) => {
    const g = geo();
    const l = tailleApercu().l;
    return g ? (px * g.largeur) / (l > 0 ? l : 400) : px;
  };

  /**
   * La photo qui part dans un autre cadre (01/12) : la case d'où elle part.
   * Posé une fois, au départ : le pointeur, lui, ne passe plus par un signal
   * (la copie suit par `transform`, une fois par image), et seul le cadre
   * visé (caseVisee) change en route — l'aperçu ne se redessine plus à
   * chaque mouvement (01/12, « opti ui et ux »).
   */
  const [glisse, setGlisse] = createSignal<{ de: number } | null>(null);
  /** Le cadre visé par la photo qui part : un autre cadre qui a une photo. */
  const [caseVisee, setCaseVisee] = createSignal<number | null>(null);
  /** La copie légère qui suit le pointeur, et où la poser à la prochaine image. */
  let fantome: HTMLImageElement | undefined;
  let fantomeX = 0;
  let fantomeY = 0;
  let imageFantome = 0;
  function poserFantome() {
    if (fantome) fantome.style.transform = `translate3d(${fantomeX}px, ${fantomeY}px, 0) translate(-50%, -50%) scale(1.03)`;
  }
  function suivreDuFantome(x: number, y: number) {
    fantomeX = x;
    fantomeY = y;
    if (!imageFantome)
      imageFantome = requestAnimationFrame(() => {
        imageFantome = 0;
        poserFantome();
      });
  }
  /** Après un déplacement, les deux cadres se posent : 140 ms, rien si le système demande moins d'animations. */
  function poserEnDouceur(...cases: number[]) {
    if (!boiteApercu || mouvementReduit()) return;
    for (const i of cases)
      boiteApercu
        .querySelector<SVGGElement>(`[data-mur-tuile="${i}"]`)
        ?.animate?.([{ opacity: 0.55, scale: "0.97" }, { opacity: 1, scale: "1" }], { duration: 140, easing: "ease-out" });
  }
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
  /**
   * Un appui sur l'aperçu : une photo (sa prise, posée sur elle), le SVG
   * autour, ou la surface de la photo choisie.
   */
  function appuiApercu(e: PointerEvent, surLaPhotoChoisie: boolean) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Le bloc de photos se règle déjà (02/12) : ce doigt-là le pince avec l'autre.
    if (gesteBloc) {
      attraperBloc(e, "deplacer");
      return;
    }
    // Le même pointeur appuie de nouveau sans avoir été vu lâcher (fenêtre
    // quittée en plein geste) : l'ancien geste s'arrête là.
    if (geste && pointeurs.has(e.pointerId)) arreterGeste();
    if (geste) {
      // Un deuxième doigt sur une photo qui n'était pas encore choisie
      // (02/12) : c'est le bloc de photos qui se pince, pas elle.
      if (pincerLeBlocDepuisLaPhoto(e)) return;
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
    const libre = surLaPhotoChoisie || e.pointerType === "mouse" || (volet() === "photos" || volet() === "affiche");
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
    // Seul un AUTRE cadre qui a une photo s'allume et la reçoit (01/12 au
    // soir) : les photos se suivent sans trou, une case vide vaut « ailleurs ».
    // Le signal ne change que quand le cadre visé change.
    const k = caseSous(x, y);
    setCaseVisee(k != null && k !== geste.i && photos()[k] ? k : null);
    suivreDuFantome(x, y);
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
        // La copie naît sous le pointeur (poserFantome, à sa création).
        fantomeX = e.clientX;
        fantomeY = e.clientY;
        setGlisse({ de: i });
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
    const vers = caseVisee();
    arreterGeste();
    if (e.type === "pointercancel") return;
    if (g.deplace) {
      // Lâchée sur un autre cadre, elle y va, et les deux cadres se posent ;
      // ailleurs, rien ne change.
      if (vers != null && vers !== g.i) {
        echanger(g.i, vers);
        poserEnDouceur(g.i, vers);
      }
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
    setCaseVisee(null);
    if (imageFantome) cancelAnimationFrame(imageFantome);
    imageFantome = 0;
    fantome = undefined;
    window.removeEventListener("pointermove", gesteMouvement);
    window.removeEventListener("pointerup", gesteFin);
    window.removeEventListener("pointercancel", gesteFin);
  }
  onCleanup(arreterGeste);

  /*
   * Le bloc de photos à sa place (02/12, Alexandra, sur une capture du
   * montage : « pouvoir moduler soi-même le "mur" par rapport au blanc, au
   * doigt/souris ») : sur l'aperçu en direct, quand aucune photo n'est
   * choisie, le bloc a des poignées comme dans Canva :
   *  - ses quatre bords s'étirent (un seul côté bouge) ;
   *  - ses quatre coins l'agrandissent ou le rétrécissent sans le déformer,
   *    le coin opposé restant en place ;
   *  - sa poignée (sous le bloc), ou son cadre hors des photos, le déplacent,
   *    calé sur le centre de la page avec les repères roses ;
   *  - deux doigts posés sur le bloc le pincent (une photo déjà choisie, elle,
   *    se zoome toujours).
   * Pendant le geste, seul un cadre pointillé suit ; au lâcher, le bloc s'y
   * pose et les cases s'y redécoupent (les cadrages suivent leurs nouvelles
   * proportions, cadrageDansLaCase). Jamais hors de la page, jamais un côté
   * sous `zoneMin`. Au clavier : la poignée, flèches pour le déplacer,
   * Maj + flèches pour l'élargir ou l'allonger.
   */
  type PoigneeBloc = "deplacer" | "n" | "s" | "e" | "o" | "no" | "ne" | "so" | "se";
  /**
   * « Plus d'options » ouvert (03/12, « simplifier à mort ») : le sens, le
   * modèle, et le bloc de photos qui se règle sur l'aperçu. Replié, le bloc
   * reste à sa place (déjà réglé, il y reste aussi) et ses poignées s'effacent.
   */
  const [optionsOuvertes, setOptionsOuvertes] = createSignal(false);
  /** Le bloc se règle sur l'aperçu en direct, le même aux trois étapes depuis le 06/12. */
  // 07/12 : le bloc se règle à l'étape 2 « Votre affiche », toujours, sans volet
  // (« à l'étape 2 ça doit être la redimension, juste ça »).
  const blocReglable = () => volet() === "affiche" && !!geo() && !!zoneVue();
  /** Le cadre pointillé qui suit le geste ; null hors du geste. */
  const [zoneEnCours, setZoneEnCours] = createSignal<ZoneMur | null>(null);
  let gesteBloc: {
    poignee: PoigneeBloc | "pince";
    /** La place du bloc au début du geste (ou du changement de doigts). */
    depart: ZoneMur;
    /** Les pointeurs posés, et où ils étaient au début. */
    pointeurs: Map<number, { x: number; y: number }>;
    debut: Map<number, { x: number; y: number }>;
    reperes: ReturnType<typeof creerReperes> | null;
    calage: Calage;
  } | null = null;

  /** Dans la page, aucun côté sous le minimum, arrondie au dix-millième (sans jamais déborder). */
  function bornerZone(z: ZoneMur): ZoneMur {
    const min = zoneMin();
    const l = Math.round(Math.min(1, Math.max(min, z.l)) * 1e4);
    const h = Math.round(Math.min(1, Math.max(min, z.h)) * 1e4);
    const x = Math.min(Math.max(0, Math.round(z.x * 1e4)), 1e4 - l);
    const y = Math.min(Math.max(0, Math.round(z.y * 1e4)), 1e4 - h);
    return { x: x / 1e4, y: y / 1e4, l: l / 1e4, h: h / 1e4 };
  }
  /** La place de départ retrouvée (à un rien près) : le bloc redevient « par défaut ». */
  function poserZone(z: ZoneMur | null) {
    const d = untrack(() => {
      const c = catalogue();
      const p = page();
      return c && p ? zoneDeDepart(c.mesures, p.largeur, p.hauteur, bandeLignes()) : null;
    });
    if (!z || (d && Math.abs(z.x - d.x) < 5e-4 && Math.abs(z.y - d.y) < 5e-4 && Math.abs(z.l - d.l) < 5e-4 && Math.abs(z.h - d.h) < 5e-4))
      setZone(null);
    else setZone(z);
  }
  /** Le centre du bloc calé sur celui de la page (repères roses, comme les lignes de texte). */
  function calerLeBloc(z: ZoneMur, b: DOMRect): ZoneMur {
    if (!gesteBloc) return z;
    const cale = calerSurLesReperes({ x: z.x + z.l / 2, y: z.y + z.h / 2 }, [], b.width, b.height, gesteBloc.calage);
    gesteBloc.calage = cale.calage;
    gesteBloc.reperes?.montrer(cale.calage);
    return { ...z, x: cale.position.x - z.l / 2, y: cale.position.y - z.h / 2 };
  }
  /** La nouvelle place du bloc, d'après les pointeurs (fractions de la page). */
  function zoneDuGeste(): ZoneMur | null {
    const gb = gesteBloc;
    const f = feuilleALEcran();
    if (!gb || !f) return null;
    const d = gb.depart;
    const min = zoneMin();
    if (gb.poignee === "pince") {
      const ids = [...gb.pointeurs.keys()].slice(0, 2);
      const [a1, b1] = ids.map((id) => gb.pointeurs.get(id)!);
      const [a0, b0] = ids.map((id) => gb.debut.get(id)!);
      if (!a1 || !b1 || !a0 || !b0) return null;
      const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
      const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
      const kMin = Math.max(min / d.l, min / d.h);
      const kMax = Math.min(1 / d.l, 1 / d.h);
      const k = kMin > kMax ? 1 : Math.min(kMax, Math.max(kMin, d0 > 0 ? d1 / d0 : 1));
      // Le milieu des doigts déplace le bloc en même temps.
      const cx = d.x + d.l / 2 + ((a1.x + b1.x - a0.x - b0.x) / 2) / f.b.width;
      const cy = d.y + d.h / 2 + ((a1.y + b1.y - a0.y - b0.y) / 2) / f.b.height;
      const l = d.l * k;
      const h = d.h * k;
      return bornerZone(calerLeBloc(bornerZone({ x: cx - l / 2, y: cy - h / 2, l, h }), f.b));
    }
    const [id] = gb.pointeurs.keys();
    const p = id == null ? undefined : gb.pointeurs.get(id);
    const p0 = id == null ? undefined : gb.debut.get(id);
    if (!p || !p0) return null;
    const dx = (p.x - p0.x) / f.b.width;
    const dy = (p.y - p0.y) / f.b.height;
    const x1 = d.x + d.l;
    const y1 = d.y + d.h;
    switch (gb.poignee) {
      case "deplacer":
        return bornerZone(calerLeBloc(bornerZone({ ...d, x: d.x + dx, y: d.y + dy }), f.b));
      case "e":
        return bornerZone({ ...d, l: Math.min(1 - d.x, Math.max(min, d.l + dx)) });
      case "s":
        return bornerZone({ ...d, h: Math.min(1 - d.y, Math.max(min, d.h + dy)) });
      case "o": {
        const x = Math.min(x1 - min, Math.max(0, d.x + dx));
        return bornerZone({ ...d, x, l: x1 - x });
      }
      case "n": {
        const y = Math.min(y1 - min, Math.max(0, d.y + dy));
        return bornerZone({ ...d, y, h: y1 - y });
      }
      default: {
        // Un coin : le bloc grandit sans se déformer, le coin opposé reste en
        // place. Le geste se lit le long de la diagonale, en pixels de la page.
        const sx = gb.poignee.endsWith("e") ? 1 : -1;
        const sy = gb.poignee.startsWith("s") ? 1 : -1;
        const w0 = d.l * f.g.largeur;
        const h0 = d.h * f.g.hauteur;
        const dX = dx * f.g.largeur;
        const dY = dy * f.g.hauteur;
        const brut = ((w0 + sx * dX) * w0 + (h0 + sy * dY) * h0) / (w0 * w0 + h0 * h0);
        const kMin = Math.max(min / d.l, min / d.h);
        const kMax = Math.min((sx > 0 ? 1 - d.x : x1) / d.l, (sy > 0 ? 1 - d.y : y1) / d.h);
        const k = kMin > kMax ? 1 : Math.min(kMax, Math.max(kMin, brut));
        const l = d.l * k;
        const h = d.h * k;
        return bornerZone({ x: sx > 0 ? d.x : x1 - l, y: sy > 0 ? d.y : y1 - h, l, h });
      }
    }
  }
  /** Le geste repart de la place actuelle du cadre (un doigt posé ou levé en route). */
  function reprendreLeGesteBloc(poignee: PoigneeBloc | "pince") {
    const gb = gesteBloc;
    if (!gb) return;
    gb.depart = untrack(zoneEnCours) ?? gb.depart;
    gb.debut = new Map(gb.pointeurs);
    gb.poignee = poignee;
    gb.calage = { x: null, y: null };
    gb.reperes?.effacer();
  }
  function commencerGesteBloc(poignee: PoigneeBloc | "pince", pointeursPoses: [number, { x: number; y: number }][]) {
    const depart = zoneVue();
    if (!depart || !boiteApercu) return;
    gesteBloc = {
      poignee,
      depart,
      pointeurs: new Map(pointeursPoses),
      debut: new Map(pointeursPoses),
      reperes: creerReperes(boiteApercu),
      calage: { x: null, y: null },
    };
    setZoneEnCours(depart);
    window.addEventListener("pointermove", gesteBlocMouvement, { passive: false });
    window.addEventListener("pointerup", gesteBlocFin);
    window.addEventListener("pointercancel", gesteBlocFin);
  }
  /** Un appui sur une poignée du bloc, ou sur son cadre hors des photos. */
  function attraperBloc(e: PointerEvent, poignee: PoigneeBloc) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    // Un doigt déjà sur une photo : les deux doigts pincent le bloc.
    if (geste) {
      pincerLeBlocDepuisLaPhoto(e);
      return;
    }
    if (gesteBloc) {
      // Un deuxième doigt : le bloc se pince.
      if (gesteBloc.pointeurs.size !== 1 || gesteBloc.pointeurs.has(e.pointerId)) return;
      gesteBloc.pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      tenir(e);
      reprendreLeGesteBloc("pince");
      return;
    }
    if (!blocReglable()) return;
    tenir(e);
    commencerGesteBloc(poignee, [[e.pointerId, { x: e.clientX, y: e.clientY }]]);
  }
  /**
   * Un deuxième doigt pendant le geste d'une photo (02/12) : si elle n'était
   * pas déjà choisie avant ce geste, et qu'elle n'est pas partie vers un
   * autre cadre, c'est le bloc qui se pince — la photo revient comme avant.
   * Rend vrai quand le geste est passé au bloc.
   */
  function pincerLeBlocDepuisLaPhoto(e: PointerEvent): boolean {
    const g = geste;
    if (!g || g.dejaChoisie || g.deplace || g.pince || pointeurs.size !== 1 || pointeurs.has(e.pointerId) || !blocReglable())
      return false;
    const [premier] = [...pointeurs.entries()];
    if (!premier) return false;
    majPhoto(g.id, (x) => ({ ...x, cadrage: g.avant }));
    arreterGeste();
    setChoisie(null);
    tenir(e);
    commencerGesteBloc("pince", [premier, [e.pointerId, { x: e.clientX, y: e.clientY }]]);
    return true;
  }
  function gesteBlocMouvement(e: PointerEvent) {
    const gb = gesteBloc;
    if (!gb || !gb.pointeurs.has(e.pointerId)) return;
    e.preventDefault();
    gb.pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const z = zoneDuGeste();
    if (z) setZoneEnCours(z);
  }
  function gesteBlocFin(e: PointerEvent) {
    const gb = gesteBloc;
    if (!gb || !gb.pointeurs.delete(e.pointerId)) return;
    // Un doigt levé d'un pincement : l'autre continue de déplacer le bloc.
    if (gb.pointeurs.size > 0) {
      reprendreLeGesteBloc("deplacer");
      return;
    }
    const z = zoneEnCours();
    const annule = e.type === "pointercancel";
    arreterGesteBloc();
    // Au lâcher, le bloc se pose : l'aperçu suit, et le rendu final se recompose.
    if (z && !annule) poserZone(z);
  }
  function arreterGesteBloc() {
    gesteBloc?.reperes?.effacer();
    gesteBloc = null;
    setZoneEnCours(null);
    window.removeEventListener("pointermove", gesteBlocMouvement);
    window.removeEventListener("pointerup", gesteBlocFin);
    window.removeEventListener("pointercancel", gesteBlocFin);
  }
  onCleanup(arreterGesteBloc);
  /** Au clavier, sur la poignée : flèches pour déplacer, Maj + flèches pour élargir ou allonger (1 % de la page). */
  function toucheBloc(e: KeyboardEvent) {
    const z = zoneVue();
    if (!z) return;
    const pas = 0.01;
    const sens: Record<string, [number, number]> = {
      ArrowLeft: [-pas, 0],
      ArrowRight: [pas, 0],
      ArrowUp: [0, -pas],
      ArrowDown: [0, pas],
    };
    const v = sens[e.key];
    if (!v) return;
    e.preventDefault();
    if (e.shiftKey) {
      // Élargi ou allongé autour de son centre.
      const l = z.l + 2 * v[0];
      const h = z.h - 2 * v[1];
      poserZone(bornerZone({ x: z.x + z.l / 2 - l / 2, y: z.y + z.h / 2 - h / 2, l, h }));
    } else poserZone(bornerZone({ ...z, x: z.x + v[0], y: z.y + v[1] }));
  }

  /*
   * 02/12, Alexandra : « si on clique à côté ça doit enlever le focus sur
   * l'image » : un appui n'importe où hors des photos de l'aperçu et de la
   * barre de la photo choisie la libère (avant, seul un nouvel appui sur
   * elle le faisait).
   */
  createEffect(() => {
    if (choisie() == null) return;
    const ailleurs = (e: PointerEvent) => {
      const cible = e.target as Element | null;
      if (cible?.closest?.("[data-mur-prise], [data-mur-surface], [data-mur-barre]")) return;
      setChoisie(null);
    };
    document.addEventListener("pointerdown", ailleurs, true);
    onCleanup(() => document.removeEventListener("pointerdown", ailleurs, true));
  });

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
    if (e.key === "Delete" || (e.key === "Backspace" && (volet() === "photos" || volet() === "affiche"))) {
      e.preventDefault();
      retirer(i);
      return;
    }
    if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const j = e.key === "ArrowLeft" ? i - 1 : i + 1;
      if (j >= 0 && j < photos().length) {
        echanger(i, j);
        poserEnDouceur(i, j);
      }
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

  /* ------------------------------------------------- Texte : les lignes */

  /*
   * La couleur, commune aux trois lignes comme sur l'affiche photo : blanc ou
   * gris anthracite. Les lignes sont posées sous les photos, sur le fond :
   * en anthracite sur un fond clair (le blanc, seul proposé), en blanc sur un
   * fond sombre, tant que le client n'a pas choisi (comme le ciel étoilé sur
   * un fond clair, AfficheIA.tsx).
   */
  const ANTHRACITE = COULEURS_TEXTE_AFFICHE.find((c) => c.id === "anthracite")?.hex ?? COULEUR_TEXTE_DEFAUT;
  let couleurChoisie = false;
  const [couleur, setCouleur] = createSignal(ANTHRACITE);
  createEffect(() => {
    const sombre = fond().sombre;
    if (!couleurChoisie) setCouleur(sombre ? COULEUR_TEXTE_DEFAUT : ANTHRACITE);
  });
  const nomTraduit = (cles: Record<string, CleUi>, choix: { id: string; libelle: string }) => {
    const cle = cles[choix.id];
    return cle ? tr(cle) : choix.libelle;
  };

  /*
   * Comme sur l'affiche photo : sous une ligne, une phrase dit quel emoji ne
   * sera pas imprimé (jeu Twemoji de l'impression, même règle que pdf.ts).
   * Chargée avec le premier pictogramme tapé seulement.
   */
  const [regleEmojis, setRegleEmojis] = createSignal<RegleEmojis | null>(null);
  createEffect(() => {
    if (regleEmojis() || !lignes().some((l) => peutContenirEmoji(l.value))) return;
    void regleDesEmojis().then((r) => {
      if (r) setRegleEmojis(() => r);
    });
  });
  /** Les emojis de ce texte que le papier n'aura pas. */
  const emojisNonImprimes = (valeur: string): string[] => {
    const r = regleEmojis();
    return r && peutContenirEmoji(valeur) ? r(valeur) : [];
  };

  /**
   * La frappe dans une ligne, avec les règles de l'affiche photo
   * (AfficheIA.tsx, saisirLigne) : trois morceaux au plus (Entrée coupe la
   * ligne, les retours en trop deviennent des espaces), la première ligne en
   * capitales à la saisie, et le curseur gardé à sa place.
   */
  function saisirLigne(rang: number, champ: HTMLTextAreaElement) {
    const brut = champ.value;
    const limite = limiterRetours(brut);
    const value = ligneEnMajuscules(rang) ? limite.toLocaleUpperCase() : limite;
    if (value !== brut) {
      const debut = champ.selectionStart;
      const fin = champ.selectionEnd;
      champ.value = value;
      // `ß` devient `SS` : la longueur change, l'ancienne position ne veut plus rien dire.
      if (value.length === brut.length && debut !== null && fin !== null) champ.setSelectionRange(debut, fin);
    }
    modifierLigne(rang, { value });
  }

  /**
   * Le calque des lignes sur l'aperçu, et la réduction des lignes trop
   * longues pour la largeur du bloc : réduites, jamais repliées, comme à
   * l'impression (createReductionDesLignes, packages/configurator).
   */
  let calqueLignes: HTMLDivElement | undefined;
  const reductionDeLigne = createReductionDesLignes(
    () => [calqueLignes],
    // Le sens (02/12) : la largeur du calque change, les lignes se remesurent.
    () => lignesRemplies().map((l) => `${l.font}\u0000${l.value}\u0000${l.taille ?? "m"}`).join("\n") + sensDuMontage(),
  );

  /** La largeur du TEXTE d'une ligne à l'écran : celle de ses morceaux, pas de sa boîte. */
  function largeurDuTexte(el: HTMLElement): number {
    const morceaux = [...el.querySelectorAll("span")].map((s) => s.getBoundingClientRect());
    if (!morceaux.length) return el.getBoundingClientRect().width;
    return Math.max(...morceaux.map((r) => r.right)) - Math.min(...morceaux.map((r) => r.left));
  }

  /**
   * Glisser une ligne à la souris ou au doigt, à toutes les étapes, le geste
   * de l'affiche photo (AfficheIA.tsx, attraperLigne) : repères roses
   * « Canva » et calage sur le centre de l'affiche, sur les marges de la zone
   * de texte et sur l'axe des autres lignes. La ligne glissée garde sa place
   * à elle (x, y) ; les autres restent où elles sont. Un simple appui ne lui
   * en donne pas : elle reste dans la bande.
   */
  function attraperLigne(e: PointerEvent, rangDansLignes: number) {
    if ((e.pointerType === "mouse" && e.button !== 0) || !boiteApercu) return;
    const boite = boiteApercu;
    const cadre = boite.getBoundingClientRect();
    if (cadre.width <= 0 || cadre.height <= 0) return;
    e.preventDefault();
    const cible = e.currentTarget as HTMLElement;
    const b = cible.getBoundingClientRect();
    // Le pointeur n'est pas forcément au centre de la ligne : elle ne saute pas sous le doigt.
    const ecartX = e.clientX - (b.left + b.width / 2);
    const ecartY = e.clientY - (b.top + b.height / 2);
    const bords = { demiLargeur: largeurDuTexte(cible) / 2 / cadre.width, marge: MARGE_DU_TEXTE };
    // Toutes les lignes ont leur place (placesDuMontage) : leurs axes sont les repères.
    const autres: CentreLigne[] = lignesAffichees().flatMap((l) =>
      l.rang !== rangDansLignes && typeof l.x === "number" && typeof l.y === "number" ? [{ x: l.x, y: l.y }] : [],
    );
    // 02/12 : écarts verticaux égaux entre lignes (reperes-alignement.ts,
    // mesurerVerticaux) : la hauteur de la ligne prise, mesurée à l'appui ;
    // les autres lignes au premier mouvement, une fois l'empilement refait.
    const rangVert = Number(cible.closest<HTMLElement>("[data-rang-texte]")?.dataset.rangTexte ?? -1);
    const vert0 = mesurerVerticaux(boite, cible, rangVert);
    let vertAutres: [number, number][] | null = null;
    const verticaux = () => {
      vertAutres ??= mesurerVerticaux(boite, cible, rangVert)?.autres ?? [];
      return vert0 ? { moi: vert0.moi, autres: vertAutres } : undefined;
    };
    const reperes = creerReperes(boite);
    let calage: Calage = { x: null, y: null };
    const id = e.pointerId;
    let bouge = false;
    const poser = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!bouge && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      bouge = true;
      const x = (ev.clientX - ecartX - cadre.left) / cadre.width;
      const y = (ev.clientY - ecartY - cadre.top) / cadre.height;
      const cale = calerSurLesReperes(
        { x: Math.min(0.97, Math.max(0.03, x)), y: Math.min(0.97, Math.max(0.03, y)) },
        autres,
        cadre.width,
        cadre.height,
        calage,
        bords,
        verticaux(),
      );
      calage = cale.calage;
      reperes.montrer(calage);
      modifierLigne(rangDansLignes, cale.position);
    };
    // Sur la fenêtre, comme l'affiche photo : le doigt peut quitter la ligne.
    const selectionAvant = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const finir = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      window.removeEventListener("pointermove", poser);
      window.removeEventListener("pointerup", finir);
      window.removeEventListener("pointercancel", finir);
      document.body.style.userSelect = selectionAvant;
      reperes.effacer();
    };
    window.addEventListener("pointermove", poser);
    window.addEventListener("pointerup", finir);
    window.addEventListener("pointercancel", finir);
  }

  /* ----------------------------------------------- Rendu final, panier */

  /*
   * 06/12 : l'affiche n'est plus la plaque entière redessinée par l'IA (02/12
   * au 06/12), mais l'assemblage des tuiles, fait par le serveur en pleine
   * définition (POST /ia/mur/tuiles), sans IA ni coût. Il se fait au clic
   * « Ajouter au panier », et resert tant que rien de ce qui s'y voit n'a
   * changé (signatureTuiles) : le modèle, les tuiles, leurs cadrages, le
   * fond, la bande des lignes, le bloc, le sens. Ni le format (le mur est
   * toujours composé en A3, l'impression A4 le réduit, relecture du 30/11),
   * ni la quantité, ni le texte lui-même (il part avec la ligne de panier).
   */
  const demande = createMemo<DemandeMurTuiles | null>(() => {
    const m = modele();
    if (!m || !toutesConverties()) return null;
    const liste = photos().slice(0, m.nombre);
    return {
      productId: Number(props.product.id),
      cartId: "",
      modele: m.id,
      tuiles: liste.map((p) => p.tuile!.publicId),
      // En fractions des tuiles : la source de l'aperçu (06/12).
      cadrages: liste.map((p, i) => (p.cadrage ? cadrageCase(i) : null)),
      fond: fondId(),
      // Plus de ligne dans l'image (02/12) : les lignes de l'affiche partent
      // avec la ligne de panier ; le serveur leur garde leur bande sous les photos.
      texte: null,
      ...(bandeLignes() > 0 ? { bandeLignes: bandeLignes() } : {}),
      // Le bloc de photos placé par le client (02/12) ; absent : la place de départ.
      ...(zone() ? { zone: zone()! } : {}),
      // La page couchée (02/12) ; absent : portrait, la demande d'avant au champ près.
      ...(sensDuMontage() === "paysage" ? { sens: "paysage" as const } : {}),
      format: format() === "A3" ? "A3" : "A4",
    };
  });
  const signatureTuiles = () => {
    const d = demande();
    return d ? JSON.stringify({ ...d, format: "" }) : "";
  };
  /** L'affiche assemblée, et ce d'où elle vient. */
  const [rendu, setRendu] = createSignal<{ publicId: string; signature: string } | null>(null);
  /** L'assemblage en cours, au clic « Ajouter au panier ». */
  const [compose, setCompose] = createSignal(false);
  const [ajout, setAjout] = createSignal(false);
  const [echecFinal, setEchecFinal] = createSignal<string | null>(null);

  function messageMur(code: EchecMur): string {
    if (code === "photo_perdue") return tr("mur.err.tuiles");
    if (code === "rafale") return tr("ia.err.rafale");
    if (code === "indisponible") return tr("ia.err.indisponible");
    return tr("mur.err.composition");
  }

  /** Le message d'un échec de l'IA, comme sur l'affiche photo (AfficheIA.tsx, messageEchec). */
  function messageIA(code: EchecIA): string {
    if (code === "credit") return tr(props.stand ? "ia.err.credit_stand" : "ia.err.credit");
    if (code === "quota" || code === "plafond" || code === "rafale" || code === "attente" || code === "generation")
      return tr(`ia.err.${code}` as CleUi);
    if (code === "indisponible") return tr("ia.err.indisponible");
    return tr("ia.err.inconnu");
  }

  /**
   * « Créer mon affiche » (06/12) : seules les photos du montage encore sans
   * tuile, et pas déjà en route, partent à l'IA, chacune seule ; l'étape
   * « Votre affiche » suit leur arrivée. Toutes là : « Continuer », sans appel.
   */
  function creerAffiche() {
    if (ajout() || !pret()) return;
    setEchecFinal(null);
    for (const p of photos().slice(0, nombre()))
      if (!p.tuile && p.conversion !== "en_cours" && p.conversion !== "attente") {
        majPhoto(p.id, (x) => ({ ...x, conversion: "attente", echecConversion: undefined }));
        if (!attenteConv.includes(p.id)) attenteConv.push(p.id);
      }
    lancerConversions();
    allerA("affiche");
  }

  /*
   * « Modifier » depuis le panier (relecture du 30/11) : la fiche reçoit
   * `?edit=ID_DE_LIGNE` (CartIsland, editHref). Sans rien pour le lire, le
   * nouveau mur s'AJOUTAIT à côté de l'ancien, et la cliente payait deux
   * affiches. Le mur ne se recompose pas depuis la ligne (ses photos ne sont
   * plus sur le serveur au bout de 6 h) : la fenêtre s'ouvre sur le format et
   * le nombre de la ligne — et ses lignes de texte depuis le 02/12 —, et le
   * bouton final REMPLACE la ligne, comme pour une affiche IA (AfficheIA.tsx).
   */
  const [ligneModifiee, setLigneModifiee] = createSignal<number | null>(null);
  /** Des lignes relues du panier attendent qu'on libère celles restées à leur place (voir plus bas). */
  const [placesALiberer, setPlacesALiberer] = createSignal(false);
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
      // Un montage en paysage (02/12) se rouvre couché.
      if (item.config.orientation === "paysage") setSens("paysage");
      // Ses lignes de texte (02/12), relues comme l'affiche photo relit les
      // siennes (AfficheIA.tsx) : textes, polices, tailles, couleur, places.
      // Un montage d'avant le 02/12 n'en a pas : sa ligne était dans l'image.
      const cfg = item.config;
      const lues = cfg.texts && "lines" in cfg.texts ? (cfg.texts.lines ?? []) : [];
      setLignes((l) =>
        l.map((x, i) => {
          const b = lues[i];
          if (!b) return { ...x, value: "" };
          return {
            value: b.value ?? "",
            font: b.font ?? x.font,
            ...(b.taille === "s" || b.taille === "l" ? { taille: b.taille } : {}),
            ...(typeof b.x === "number" && typeof b.y === "number" ? { x: b.x, y: b.y } : {}),
          };
        }),
      );
      const premiereCouleur = lues.find((b) => b?.color)?.color;
      if (premiereCouleur) {
        couleurChoisie = true;
        setCouleur(premiereCouleur);
      }
      if (lues.length) setPlacesALiberer(true);
      setLigneModifiee(item.id);
      ouvrir();
    } catch {
      // Panier illisible : la fiche reste celle d'un nouveau mur.
    }
  });
  /*
   * Rouverte depuis le panier (02/12) : le panier porte la place de CHAQUE
   * ligne. Celle qui tombe sur sa place dans la bande (à 0,002 près) n'a
   * jamais été glissée : elle redevient libre de suivre la bande, comme
   * avant ; les autres gardent leur place (comme le ciel étoilé,
   * AfficheIA.tsx). Une fois le catalogue lu : la bande en dépend.
   */
  createEffect(() => {
    if (!placesALiberer() || !catalogue()) return;
    setPlacesALiberer(false);
    const calculees = untrack(placesDuMontage).places;
    setLignes((l) =>
      l.map((x, rang) => {
        const p = calculees.get(rang);
        if (typeof x.x !== "number" || typeof x.y !== "number" || !p) return x;
        if (Math.abs(x.x - p.x) > 0.002 || Math.abs(x.y - p.y) > 0.002) return x;
        const { x: _x, y: _y, ...reste } = x;
        return reste;
      }),
    );
  });

  async function ajouterAuPanier() {
    if (ajout() || compose() || !toutesConverties()) return;
    const d = demande();
    if (!d) return;
    // Les lignes telles qu'elles sont au moment de composer : la bande du
    // rendu est la leur.
    const lignesDuPanier = lignesAffichees();
    const encre = couleur();
    // Le sens du rendu composé : celui de la demande (02/12).
    const couche = sensDuMontage() === "paysage";
    setEchecFinal(null);
    // L'affiche assemblée à partir des tuiles (06/12) : déjà faite pour ce
    // montage, elle resert ; sinon le serveur l'assemble (gratuit).
    const sig = signatureTuiles();
    let r = rendu()?.signature === sig ? rendu() : null;
    if (!r) {
      setCompose(true);
      try {
        const c = await composerMurTuiles({ ...d, cartId: getCartId() });
        r = { publicId: c.publicId, signature: sig };
        setRendu(r);
      } catch (e) {
        const perdues = e instanceof ErreurMur ? e.tuilesPerdues : [];
        if (perdues.length) {
          // Des tuiles ne sont plus au serveur : elles se recréent (« Créer
          // mon affiche »), les autres restent.
          for (const p of photos())
            if (p.tuile && perdues.includes(p.tuile.publicId)) {
              tuilesFaites.delete(p.fichier);
              const tour = p.tuile.tour;
              majPhoto(p.id, (x) => ({
                ...x,
                tuile: undefined,
                cadrage: tour ? { x: 0, y: 0, l: 1, h: 1, tour } : undefined,
              }));
            }
          allerA("photos");
          setEchecFinal(tr("mur.err.tuiles"));
        } else setEchecFinal(messageMur(e instanceof ErreurMur ? e.code : "inconnu"));
        return;
      } finally {
        setCompose(false);
      }
    }
    setAjout(true);
    // La ligne d'une affiche IA sans personnage (contrat du serveur, 30/11),
    // avec ses lignes de texte (02/12) au format de l'affiche photo
    // (AfficheIA.tsx, ajouterUneAffiche) : toutes posées, à la place qu'on
    // voit — le panier (TexteAfficheIA.tsx) et le fichier d'impression
    // (pdf.ts) les dessinent par-dessus le montage, dans la bande que le
    // serveur leur a laissée. Sans texte, `lines: []`, comme avant.
    const config: PosterConfig = {
      schemaVersion: 1,
      productId: props.product.id,
      format: format() === "A3" ? "A3" : "A4",
      view: "front",
      texts: {
        lines: lignesDuPanier.map(
          (l): TextBlock => ({
            value: l.value.trim(),
            font: l.font,
            color: encre,
            // Petite ou grande seulement : « moyenne » n'écrit rien (27/11).
            ...(l.taille && l.taille !== "m" ? { taille: l.taille } : {}),
            ...(typeof l.x === "number" && typeof l.y === "number" ? { x: l.x, y: l.y } : {}),
          }),
        ),
      },
      characters: [],
      aiPublicId: r.publicId,
      aiApercuUrl: `/ia/apercu/${r.publicId}`,
      // Un montage en paysage (02/12) part couché, comme le ciel du couple :
      // vignette du panier couchée (CartIsland), page d'impression couchée et
      // lignes mesurées sur le petit côté (pdf.ts, dansLeSens). En portrait,
      // rien : la ligne d'avant, au champ près.
      ...(couche ? { orientation: "paysage" as const } : {}),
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
   * aussitôt, avec les photos choisies là-bas, sur l'onglet « Photos »
   * (02/12 : le modèle y est aussi, sous les photos).
   * Toutes passent par ajouterFichiers (01/12) : au-delà de 9, les suivantes
   * ne s'ajoutent pas, et l'étape « Photos », ouverte alors, le dit
   * aussitôt (mur.photos.max).
   *
   * 01/12 au soir : avec le relais du téléphone (relaisDeDepart — sa photo
   * a fait passer au montage, ou il était ouvert quand des photos du disque
   * y ont fait passer, 01/12), l'étape « Photos » d'emblée, où le relais
   * repris attend la suivante ; et un refus (format, photo illisible, plus
   * de 9) y ramène aussi, là où son message se lit.
   */
  onMount(() => {
    const depart = props.photosDeDepart ?? [];
    if (!props.ouvrirDEmblee && !depart.length) return;
    ouvrir();
    // 02/12 (Alexandra : « quand on clique sur mur de photos on doit pouvoir
    // choisir nos photos avec 9 max ») : toujours l'onglet « Photos », qui
    // porte aussi le modèle, « Ajouter des photos » en tête ; les photos
    // déjà choisies y sont, un refus s'y lit.
    setVolet("photos");
    if (depart.length) void ajouterFichiers(depart);
  });
  function surTouche(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ouverte()) return;
    // Le bloc de photos en plein geste (02/12) : il reste où il était.
    if (gesteBloc) {
      arreterGesteBloc();
      return;
    }
    // La photo choisie se libère d'abord (01/12) ; une photo en route vers
    // un autre cadre reste où elle était. Le focus était sur elle — sa
    // surface, sa barre, qui s'en vont — : il revient sur sa photo (01/12),
    // au lieu de tomber derrière la fenêtre.
    if (geste || choisie() != null) {
      const i = choisie();
      const focusIci = !!boiteApercu?.contains(document.activeElement);
      arreterGeste();
      setChoisie(null);
      if (focusIci && i != null)
        boiteApercu?.querySelector<HTMLElement>(`[data-mur-case="${i}"]`)?.focus({ preventScroll: true });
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
  /** De quoi passer le relais à l'affiche photo (01/12, RelaisPhoto.tsx, `passerLaMain`). */
  let passerLeRelais: (() => RelaisTransmis | null) | undefined;
  /** Le relais qui retourne à l'affiche photo : celui qui est ouvert ici, sinon celui pas encore repris. */
  function relaisAPasser(): RelaisTransmis | undefined {
    const r = passerLeRelais?.() ?? relaisAReprendre;
    relaisAReprendre = null;
    return r ?? undefined;
  }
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
    if (o === "affiche" || o === "photos")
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
  // Les noms de l'affiche photo pour les deux dernières (03/12).
  const nomOnglet = (o: Onglet) =>
    tr(o === "photos" ? "mur.etape.photos" : o === "affiche" ? "ia.etape.votre_affiche" : "ia.etape.format_panier");
  /**
   * Une étape qui se touche : « Photos » toujours ; « Votre affiche » dès
   * qu'une photo est créée ou en route (06/12) ; le format quand toutes les
   * photos du montage ont leur tuile.
   */
  const ongletOuvert = (o: Onglet) =>
    o === "photos" ||
    toutesConverties() ||
    (o === "affiche" && photos().some((p) => p.tuile || p.conversion));

  /* ------------------------------------------------------------- Rendus */

  /** La vignette d'un modèle : ses cases, à l'échelle, coins arrondis. */
  const vignetteModele = (m: ModeleMur) => {
    const c = catalogue()!;
    // Couchée en paysage (02/12), avec les cases de paysage du modèle.
    const couche = sensDuMontage() === "paysage";
    const [l, h] = couche ? [99, 70] : [70, 99];
    const g = geometrieDuMur(c.mesures, modeleDansLeSens(m, sensDuMontage()), false, l, h);
    return (
      <svg viewBox={`0 0 ${l} ${h}`} class="block h-auto w-full" aria-hidden="true">
        <rect width={l} height={h} fill={fond().couleur} />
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
    /** Les contours : 1,5 px hors de la photo, 3 px d'épaisseur, quelle que soit la taille de l'aperçu. */
    const ecartTrait = () => pxEnUnites(1.5);
    return (
      <svg
        viewBox={`0 0 ${g.largeur} ${g.hauteur}`}
        class="absolute inset-0 h-full w-full select-none"
        // Plus de `touch-action: none` sur tout le SVG (01/12, « opti ui et
        // ux ») : sur un téléphone, un doigt posé n'importe où sur l'aperçu ne
        // faisait plus défiler la fenêtre. Seules les photos retiennent le
        // doigt (prisesDesPhotos, et la surface de la photo choisie) ; autour
        // d'elles, il fait défiler. Ici : un deuxième doigt posé à côté de la
        // photo choisie, pour la pincer.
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
            const placement = () => placementDe(i());
            return (
              <g
                // La tuile entière (01/12, « opti ui et ux ») : estompée (40 %)
                // pendant que sa photo part dans un autre cadre ; l'indice des
                // photos la fait glisser, et elle se pose en douceur, autour de
                // son centre, après un déplacement (poserEnDouceur). Une case
                // vide se remplit par le bouton posé dessus (calqueDesPhotos).
                style={{
                  opacity: glisse()?.de === i() ? 0.4 : 1,
                  "transform-origin": `${r.x + r.l / 2}px ${r.y + r.h / 2}px`,
                }}
                data-mur-tuile={i()}
              >
                <Show when={p()} fallback={<rect x={r.x} y={r.y} width={r.l} height={r.h} rx={g.rayon} fill={vide} />}>
                  {(ph) => (
                    <g clip-path={`url(#${uid}-c${i()})`}>
                      <rect x={r.x} y={r.y} width={r.l} height={r.h} fill={vide} />
                      <g transform={placement() ?? ""}>
                        {/* La tuile dès qu'elle arrive (06/12), sinon la photo. */}
                        <image href={source(ph()).href} width={source(ph()).l} height={source(ph()).h} preserveAspectRatio="none" />
                      </g>
                      {/* Son envoi (01/12) : un voile léger tant qu'elle part — la
                          photo reste visible, et se manipule déjà —, une teinte
                          rouge légère si l'envoi a échoué (« Réessayer » dessus). */}
                      {/* Sa création chez l'IA (06/12) : le même voile que l'envoi. */}
                      <Show when={ph().etat === "envoi" || ph().conversion === "attente" || ph().conversion === "en_cours"}>
                        <rect x={r.x} y={r.y} width={r.l} height={r.h} fill="#ffffff" opacity="0.35" />
                      </Show>
                      <Show when={ph().etat === "echec" || ph().conversion === "echec"}>
                        <rect
                          x={r.x}
                          y={r.y}
                          width={r.l}
                          height={r.h}
                          opacity="0.2"
                          style={{ fill: "var(--color-terracotta)" }}
                        />
                      </Show>
                    </g>
                  )}
                </Show>
                {/* Le cadre où la photo qui part va se poser (01/12, « opti ui
                    et ux ») : teinté de rouge, contour rouge en tirets. */}
                <Show when={caseVisee() === i()}>
                  <rect
                    x={r.x}
                    y={r.y}
                    width={r.l}
                    height={r.h}
                    rx={g.rayon}
                    opacity="0.16"
                    style={{ fill: "var(--color-terracotta)", "pointer-events": "none" }}
                  />
                  <rect
                    x={r.x - ecartTrait()}
                    y={r.y - ecartTrait()}
                    width={r.l + 2 * ecartTrait()}
                    height={r.h + 2 * ecartTrait()}
                    rx={g.rayon + ecartTrait()}
                    fill="none"
                    stroke-width={pxEnUnites(3)}
                    stroke-dasharray={`${pxEnUnites(8)} ${pxEnUnites(5)}`}
                    style={{ stroke: "var(--color-terracotta)", "pointer-events": "none" }}
                    data-mur-cadre-vise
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
              href={photos()[caseActive()!] ? source(photos()[caseActive()!]!).href : undefined}
              width={photos()[caseActive()!] ? source(photos()[caseActive()!]!).l : undefined}
              height={photos()[caseActive()!] ? source(photos()[caseActive()!]!).h : undefined}
              preserveAspectRatio="none"
            />
          </g>
        </Show>
        {/* La photo choisie (01/12, « opti ui et ux ») : un contour rouge net
            de 3 px, juste autour d'elle, par-dessus sa photo entière en
            transparence. Il s'efface pendant qu'elle part dans un autre cadre :
            sa case, estompée, dit d'où elle vient. */}
        <Show when={caseActive() !== null && !glisse() ? g.cases[caseActive()!] : null}>
          {(r) => (
            <rect
              x={r().x - ecartTrait()}
              y={r().y - ecartTrait()}
              width={r().l + 2 * ecartTrait()}
              height={r().h + 2 * ecartTrait()}
              rx={g.rayon + ecartTrait()}
              fill="none"
              stroke-width={pxEnUnites(3)}
              style={{ stroke: "var(--color-terracotta)", "pointer-events": "none" }}
              data-mur-cadre-choisi
            />
          )}
        </Show>
        {/* Les lignes de texte ne sont plus dans le SVG (02/12) : leur calque
            HTML, celui de l'affiche photo, est posé par-dessus (calqueDesLignes). */}
      </svg>
    );
  };

  /** Un bouton secondaire : 44 px de haut au moins, pour le doigt (01/12). */
  const SECONDAIRE =
    "inline-flex min-h-11 items-center justify-center border border-ink/30 px-4 py-2 text-sm font-medium transition-colors hover:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 disabled:opacity-60";

  /** En pourcentage de la page, pour poser du HTML au-dessus du SVG. */
  const pc = (v: number, total: number) => `${(v / total) * 100}%`;
  /** Les coins arrondis d'une case, pour le HTML posé dessus (en % de la case). */
  const arrondiDe = (r: { l: number; h: number }) => {
    const g = geo();
    return g ? `${(g.rayon / r.l) * 100}% / ${(g.rayon / r.h) * 100}%` : "0";
  };
  /** La place d'une case dans l'aperçu, en % : le HTML posé dessus. */
  const boiteDe = (r: { x: number; y: number; l: number; h: number }, g: { largeur: number; hauteur: number }) => ({
    left: pc(r.x, g.largeur),
    top: pc(r.y, g.hauteur),
    width: pc(r.l, g.largeur),
    height: pc(r.h, g.hauteur),
    "border-radius": arrondiDe(r),
  });
  /** Un outil de la barre de la photo choisie (01/12) : 44 px sous le doigt, sans fond à lui (la barre en a un). */
  const BOUTON_CASE =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-ink/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-paper aria-disabled:cursor-not-allowed aria-disabled:opacity-35 aria-disabled:hover:bg-transparent";
  /**
   * La croix qui retire une photo, la même dans les deux fenêtres (01/12,
   * « opti ui et ux », avec la vignette de l'affiche IA, AfficheIA.tsx) : un
   * rond noir de 32 px, la croix blanche, 44 px sous le doigt (le bouton,
   * transparent, autour du rond). Le contour de focus, rouge, décollé de
   * 2 px, est sur le rond : posé sur le bouton, il aurait le noir des
   * boutons pleins (global.css) en plus. L'appui des boutons noirs du site
   * (global.css) y est repris : le rond passe au rouge avec son halo, et se
   * tasse un peu, sauf si l'appareil demande moins d'animations.
   */
  const BOUTON_CROIX =
    "group flex h-11 w-11 shrink-0 items-center justify-center outline-hidden [-webkit-tap-highlight-color:transparent]";
  const ROND_CROIX =
    "flex h-8 w-8 items-center justify-center rounded-full bg-ink text-lg leading-none text-paper group-hover:bg-ink/85 group-active:bg-terracotta group-active:shadow-[0_0_0_4px_rgba(156,22,22,0.3)] group-focus-visible:ring-2 group-focus-visible:ring-terracotta group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-paper motion-safe:transition motion-safe:group-active:scale-95";
  /** Le focus au clavier sur une photo : un double liseré, blanc puis noir, DANS la photo — le rouge, autour, dit qu'elle est choisie. */
  const FOCUS_PHOTO =
    "focus:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-paper),inset_0_0_0_4px_var(--color-ink)]";

  /*
   * La barre de la photo choisie (01/12, Alexandra : « faut que ça soit opti
   * ui et ux ») : − + ⟳ et × réunis dans UNE barre flottante, collée au
   * cadre — au-dessus quand l'aperçu a la place, sinon en dessous —, centrée
   * sur lui sans sortir de l'aperçu. Elle ne couvre jamais la photo choisie,
   * même dans les petits cadres du modèle à 7 (ou à 9) sur un téléphone, où les
   * boutons posés dedans la cachaient. Placée en pixels, d'après sa taille
   * mesurée et celle de l'aperçu ; absente pendant un déplacement. Dans un
   * aperçu plus étroit qu'elle (un téléphone tenu en largeur : à peine
   * 130 px), elle passe sur deux rangées plutôt que de perdre sa croix sous
   * le bord de l'aperçu.
   */
  // 06/12 : 240 px avec « Refaire cette photo » ; mesurée ensuite de toute façon.
  const [tailleBarre, setTailleBarre] = createSignal({ l: 240, h: 52 });
  const observateurBarre =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver((entrees) => {
          const el = entrees[entrees.length - 1]?.target as HTMLElement | undefined;
          if (!el) return;
          const t = untrack(tailleBarre);
          if (t.l !== el.offsetWidth || t.h !== el.offsetHeight) setTailleBarre({ l: el.offsetWidth, h: el.offsetHeight });
        });
  onCleanup(() => observateurBarre?.disconnect());
  function suivreBarre(el: HTMLDivElement) {
    observateurBarre?.disconnect();
    observateurBarre?.observe(el);
  }
  const placeBarre = createMemo(() => {
    const i = caseActive();
    const g = geo();
    const { l: L, h: H } = tailleApercu();
    if (i == null || glisse() || !g || L <= 0 || H <= 0) return null;
    const r = g.cases[i];
    if (!r) return null;
    const { l: bl, h: bh } = tailleBarre();
    const ECART = 6;
    const BORD = 4;
    const haut = r.y * (H / g.hauteur);
    const bas = (r.y + r.h) * (H / g.hauteur);
    let y: number;
    if (haut - ECART - bh >= BORD) y = haut - ECART - bh;
    else if (bas + ECART + bh <= H - BORD) y = bas + ECART;
    // Ni au-dessus ni en dessous : du côté qui a le plus de place, dans l'aperçu.
    else y = haut >= H - bas ? Math.max(BORD, haut - ECART - bh) : Math.min(H - BORD - bh, bas + ECART);
    const x = Math.min(Math.max(BORD, (r.x + r.l / 2) * (L / g.largeur) - bl / 2), Math.max(BORD, L - BORD - bl));
    return { x, y, l: bl, h: bh };
  });
  /**
   * Où se pose, dans la case `i`, ce qui s'y affiche (le rond de l'envoi,
   * « Réessayer », « Ajouter une photo ») : au milieu, ou à l'autre bout
   * quand la barre de la photo choisie mord sur la case — jamais dessous.
   */
  const placeDansLaCase = (i: number): "centre" | "haut" | "bas" => {
    const b = placeBarre();
    const g = geo();
    const r = g?.cases[i];
    const { l: L, h: H } = tailleApercu();
    if (!b || !g || !r || L <= 0 || H <= 0) return "centre";
    const x0 = r.x * (L / g.largeur);
    const x1 = (r.x + r.l) * (L / g.largeur);
    const y0 = r.y * (H / g.hauteur);
    const y1 = (r.y + r.h) * (H / g.hauteur);
    if (b.x >= x1 || b.x + b.l <= x0 || b.y >= y1 || b.y + b.h <= y0) return "centre";
    return b.y + b.h / 2 < (y0 + y1) / 2 ? "bas" : "haut";
  };

  /**
   * Les poignées du bloc de photos (02/12, voir attraperBloc) : son cadre
   * (hors des photos, et 6 px autour) et la poignée ronde au milieu du bord
   * du haut le déplacent ; une bande de 14 px sur chaque bord l'étire ; un
   * rond à chaque coin l'agrandit sans le déformer. Pendant le geste, un
   * cadre pointillé rouge montre où il se posera.
   */
  const BORDS_BLOC = [
    { id: "n", curseur: "cursor-ns-resize" },
    { id: "s", curseur: "cursor-ns-resize" },
    { id: "o", curseur: "cursor-ew-resize" },
    { id: "e", curseur: "cursor-ew-resize" },
  ] as const;
  const COINS_BLOC = [
    { id: "no", curseur: "cursor-nwse-resize" },
    { id: "ne", curseur: "cursor-nesw-resize" },
    { id: "so", curseur: "cursor-nesw-resize" },
    { id: "se", curseur: "cursor-nwse-resize" },
  ] as const;
  const cadreDuBloc = () => (
    <Show when={blocReglable() && caseActive() === null && !glisse() ? (zoneEnCours() ?? zoneVue()) : null}>
      {(z) => {
        const pct = (v: number) => `${v * 100}%`;
        const styleBord = (id: (typeof BORDS_BLOC)[number]["id"]): JSX.CSSProperties => {
          const { x, y, l, h } = z();
          if (id === "n" || id === "s")
            return { left: pct(x), width: pct(l), top: `calc(${pct(id === "n" ? y : y + h)} - 7px)`, height: "14px" };
          return { top: pct(y), height: pct(h), left: `calc(${pct(id === "o" ? x : x + l)} - 7px)`, width: "14px" };
        };
        const styleCoin = (id: (typeof COINS_BLOC)[number]["id"]): JSX.CSSProperties => {
          const { x, y, l, h } = z();
          return {
            left: `calc(${pct(id.endsWith("e") ? x + l : x)} - 16px)`,
            top: `calc(${pct(id.startsWith("s") ? y + h : y)} - 16px)`,
          };
        };
        return (
          <>
            {/* Le cadre du bloc : là où il n'y a pas de photo, il déplace le bloc. */}
            <div
              aria-hidden="true"
              class="absolute z-[3] cursor-move"
              style={{
                left: `calc(${pct(z().x)} - 6px)`,
                top: `calc(${pct(z().y)} - 6px)`,
                width: `calc(${pct(z().l)} + 12px)`,
                height: `calc(${pct(z().h)} + 12px)`,
                "touch-action": "none",
              }}
              onPointerDown={(e) => attraperBloc(e, "deplacer")}
              data-mur-bloc
            />
            <Show when={zoneEnCours()}>
              <div
                aria-hidden="true"
                class="pointer-events-none absolute z-[6] border-2 border-dashed border-terracotta"
                style={{ left: pct(z().x), top: pct(z().y), width: pct(z().l), height: pct(z().h) }}
                data-mur-bloc-geste
              />
            </Show>
            <For each={BORDS_BLOC}>
              {(b) => (
                <div
                  aria-hidden="true"
                  class={`absolute z-[5] flex items-center justify-center ${b.curseur}`}
                  style={{ ...styleBord(b.id), "touch-action": "none" }}
                  onPointerDown={(e) => attraperBloc(e, b.id)}
                  data-mur-bloc-bord={b.id}
                >
                  {/* Le bord du haut a la poignée de déplacement en son milieu. */}
                  <Show when={b.id !== "n"}>
                    <span
                      class={`block rounded-full bg-paper shadow ring-1 ring-ink/60 ${b.id === "s" ? "h-1.5 w-6" : "h-6 w-1.5"}`}
                    />
                  </Show>
                </div>
              )}
            </For>
            {/* Plus de coins (02/12, Alexandra : « faut pas qu'on puisse réduire en
                diagonale ») : seulement les bords, un côté à la fois. */}
            {/* La poignée de déplacement, au milieu du bord du haut : la seule au
                clavier (flèches, Maj + flèches). */}
            <button
              type="button"
              class="absolute z-[6] flex h-8 w-8 cursor-move items-center justify-center rounded-full bg-paper text-ink shadow ring-1 ring-ink/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
              style={{
                left: `calc(${pct(z().x + z().l / 2)} - 16px)`,
                top: `calc(${pct(z().y)} - 16px)`,
                "touch-action": "none",
              }}
              title={tr("mur.zone.deplacer")}
              aria-label={tr("mur.zone.deplacer")}
              aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
              onPointerDown={(e) => attraperBloc(e, "deplacer")}
              onKeyDown={toucheBloc}
              data-mur-bloc-poignee
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
              </svg>
            </button>
          </>
        );
      }}
    </Show>
  );

  /** Le relais du téléphone, à amener à l'écran au stand. */
  let boiteRelais: HTMLDivElement | undefined;
  /**
   * « Ajouter une photo », sur un cadre vide (01/12, « opti ui et ux ») : le
   * choix des fichiers, comme « Choisir des photos » ; au stand, où l'on n'en
   * choisit pas, le relais du téléphone, amené à l'écran.
   */
  function ajouterDansUnCadre() {
    allerA("photos");
    if (depotFichiers()) {
      choisirFichiers();
      return;
    }
    queueMicrotask(() => {
      if (!boiteRelais) return;
      boiteRelais.scrollIntoView({ block: "center", behavior: mouvementReduit() ? "auto" : "smooth" });
      boiteRelais.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
    });
  }

  /**
   * La surface des gestes de la case choisie (30/11) : posée sur la case,
   * `touch-action: none` (le pincement ne zoome pas la page), focalisable
   * pour les flèches et +/−, Suppr et Alt + ← →. Ses boutons sont dans la
   * barre de la photo choisie (barreDeLaPhoto), hors de la surface : un
   * appui sur eux ne commence aucun geste.
   */
  const gestesDeLaCase = () => (
    <Show when={caseActive() !== null}>
      {(() => {
        const g = () => geo()!;
        const r = () => g().cases[caseActive() ?? 0]!;
        return (
          <div
            // Pas de focus pris ici (01/12 au soir) : la surface renaît aussi
            // quand l'aperçu en direct revient (le texte retapé tel qu'au
            // rendu final), et prenait alors le focus du champ du texte —
            // les lettres suivantes zoomaient, Retour arrière retirait la
            // photo. Choisir une photo le lui donne (gesteFin, calqueDesPhotos).
            ref={(el) => (surfaceGestes = el)}
            data-mur-surface
            tabindex="0"
            role="group"
            aria-label={tr("mur.case.gestes").replace("{n}", String((caseActive() ?? 0) + 1))}
            // Ce que le nom n'annonce pas (01/12 au soir) : changer de cadre, retirer.
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete"
            class={`absolute z-[5] select-none ${glisse() ? "cursor-grabbing" : "cursor-move"} ${FOCUS_PHOTO}`}
            style={{ ...boiteDe(r(), g()), "touch-action": "none" }}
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
        );
      })()}
    </Show>
  );

  /** La barre de la photo choisie (voir placeBarre) : réduire, agrandir, tourner, retirer. */
  const barreDeLaPhoto = () => (
    <Show when={placeBarre()}>
      {(b) => {
        const n = () => String((caseActive() ?? 0) + 1);
        const retirerLaPhoto = () => tr("mur.photos.retirer_n").replace("{n}", n());
        // Au bout du zoom, le bouton se grise (sans quitter le focus) : rien ne
        // semble en panne quand la photo ne peut plus rétrécir.
        const zoom = () => zoomDeLaCase(caseActive());
        /** L'outil agit sur la photo choisie au moment de l'appui. */
        const agir = (f: (i: number) => void) => () => {
          const i = caseActive();
          if (i != null) f(i);
        };
        return (
          <div
            ref={suivreBarre}
            role="group"
            aria-label={tr("mur.photos.case").replace("{n}", n())}
            // 26 px d'arrondi : une pilule sur une rangée de 52 px, des coins
            // qui gardent les boutons sur deux rangées.
            class="absolute z-[8] flex w-max flex-wrap items-center justify-center gap-0.5 rounded-[26px] bg-paper p-1 shadow-lg ring-1 ring-ink/15"
            style={{ left: `${b().x}px`, top: `${b().y}px`, "max-width": `${Math.max(0, tailleApercu().l - 8)}px` }}
            data-mur-barre
          >
            <button
              type="button"
              class={BOUTON_CASE}
              title={tr("mur.case.moins")}
              aria-label={tr("mur.case.moins")}
              aria-disabled={zoom() <= 1.001 || undefined}
              onClick={agir((i) => modifierCadrage(i, 0, 0, 1 / 1.2))}
            >
              <Icone>
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="M15.5 15.5 20 20M7.5 10.5h6" />
              </Icone>
            </button>
            <button
              type="button"
              class={BOUTON_CASE}
              title={tr("mur.case.plus")}
              aria-label={tr("mur.case.plus")}
              aria-disabled={zoom() >= ZOOM_MAX - 0.001 || undefined}
              onClick={agir((i) => modifierCadrage(i, 0, 0, 1.2))}
            >
              <Icone>
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="M15.5 15.5 20 20M7.5 10.5h6M10.5 7.5v6" />
              </Icone>
            </button>
            <button
              type="button"
              class={BOUTON_CASE}
              title={tr("mur.case.tourner")}
              aria-label={tr("mur.case.tourner")}
              onClick={agir(tournerCase)}
            >
              <Icone>
                <path d="M20 12a8 8 0 1 1-1.9-5.2" />
                <path d="M18.1 2.4v4.4h-4.4" />
              </Icone>
            </button>
            {/* « Refaire cette photo » (06/12) : seulement sur une photo déjà
                redessinée ; une seule nouvelle création, pour elle. */}
            <Show when={caseActive() != null && photos()[caseActive()!]?.tuile}>
              <button
                type="button"
                class={BOUTON_CASE}
                title={tr("mur.refaire_photo")}
                aria-label={tr("mur.refaire_photo")}
                aria-disabled={
                  (() => {
                    const c = photos()[caseActive() ?? -1]?.conversion;
                    return c === "en_cours" || c === "attente";
                  })() || undefined
                }
                onClick={agir(refaireLaPhoto)}
                data-mur-refaire
              >
                <Icone>
                  <path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.6" />
                  <path d="M20 3.5v5.1h-5.1" />
                  <path d="M20 12a8 8 0 0 1-13.7 5.7L4 15.4" />
                  <path d="M4 20.5v-5.1h5.1" />
                </Icone>
              </button>
            </Show>
            <button
              type="button"
              class={`${BOUTON_CROIX} ml-1`}
              title={retirerLaPhoto()}
              aria-label={retirerLaPhoto()}
              onClick={agir(retirer)}
              data-mur-retirer
            >
              <span aria-hidden="true" class={ROND_CROIX}>
                ×
              </span>
            </button>
          </div>
        );
      }}
    </Show>
  );

  /**
   * Les prises des photos (01/12, « opti ui et ux ») : posées sur chaque
   * photo de l'aperçu, elles reçoivent l'appui à la place du SVG, et elles
   * seules retiennent le doigt à l'étape « Photos » (`touch-action: none`) :
   * à côté des photos, le doigt fait défiler la fenêtre. Ailleurs qu'à cette
   * étape, il la fait défiler partout, et un simple appui choisit la photo,
   * comme avant. La photo choisie a sa surface des gestes, par-dessus.
   */
  const prisesDesPhotos = () => (
    <Show when={geo()}>
      {(g) => (
        <For each={g().cases}>
          {(r, i) => (
            <Show when={photos()[i()]}>
              <div
                class={`absolute z-[4] ${glisse()?.de === i() ? "cursor-grabbing" : "cursor-grab"}`}
                style={{ ...boiteDe(r, g()), "touch-action": (volet() === "photos" || volet() === "affiche") ? "none" : "auto" }}
                onPointerDown={(e) => appuiApercu(e, false)}
                data-mur-prise={i()}
              />
            </Show>
          )}
        </For>
      )}
    </Show>
  );

  /**
   * Par-dessus chaque case de l'aperçu (01/12) :
   *  - une photo : son envoi (un petit rond qui tourne, sans rien bloquer,
   *    ou « Réessayer » s'il a échoué), et un bouton invisible pour la
   *    choisir au clavier (Tab, puis Entrée : ses gestes prennent le focus).
   *    Le pointeur passe au travers, jusqu'aux prises des photos, sauf sur
   *    « Réessayer » ;
   *  - une case vide (un modèle plus grand choisi à la main, ou une seule
   *    photo dans celui à 2) : « + Ajouter une photo », en pointillés (01/12,
   *    « opti ui et ux »). Elle ne reçoit toujours pas de photo glissée.
   * Ce qui s'affiche dans une case passe à l'autre bout quand la barre de la
   * photo choisie mord dessus (placeDansLaCase).
   */
  const calqueDesPhotos = () => (
    <Show when={geo()}>
      {(g) => (
        <For each={g().cases}>
          {(r, i) => {
            const place = () => placeDansLaCase(i());
            return (
              <Show
                when={photos()[i()]}
                fallback={
                  <button
                    type="button"
                    class={`absolute z-[6] flex cursor-pointer flex-col items-center gap-1 border-2 border-dashed border-ink/30 p-2 text-center text-ink-soft transition-colors hover:border-ink/60 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 ${
                      place() === "haut" ? "justify-start" : place() === "bas" ? "justify-end" : "justify-center"
                    }`}
                    style={boiteDe(r, g())}
                    onClick={ajouterDansUnCadre}
                    data-mur-vide={i()}
                  >
                    <span aria-hidden="true" class="text-2xl font-light leading-none">
                      +
                    </span>
                    <span class="text-xs font-medium leading-tight">{tr("mur.photos.ajouter_ici")}</span>
                  </button>
                }
              >
                {(p) => (
                  <div
                    class={`pointer-events-none absolute z-[6] flex justify-center p-1.5 ${
                      place() === "haut" ? "items-start" : place() === "bas" ? "items-end" : "items-center"
                    }`}
                    style={boiteDe(r, g())}
                  >
                    <button
                      type="button"
                      class={`absolute inset-0 rounded-[inherit] ${FOCUS_PHOTO}`}
                      aria-label={tr("mur.photos.case").replace("{n}", String(i() + 1))}
                      aria-pressed={choisie() === i()}
                      onClick={() => {
                        setChoisie(choisie() === i() ? null : i());
                        queueMicrotask(() => caseActive() != null && surfaceGestes?.focus({ preventScroll: true }));
                      }}
                      data-mur-case={i()}
                    />
                    <Show when={p().etat === "envoi"}>
                      <span
                        class="relative flex h-8 w-8 items-center justify-center rounded-full bg-paper/90 shadow-sm"
                        aria-hidden="true"
                      >
                        <span class="ml-spinner" />
                      </span>
                    </Show>
                    <Show when={p().etat === "echec"}>
                      <button
                        type="button"
                        onClick={() => renvoyer(p().id)}
                        // Entier même dans un petit cadre (modèle à 7 ou 9, téléphone) :
                        // il déborde alors un peu, centré, plutôt que de se couper.
                        class="pointer-events-auto relative inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-paper px-4 py-1 text-sm font-medium text-terracotta-deep shadow ring-1 ring-terracotta/40 transition-colors hover:bg-paper-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2"
                        data-mur-reessayer={i()}
                      >
                        {tr("mur.photos.reessayer")}
                      </button>
                    </Show>
                    {/* Sa création chez l'IA (06/12) : le rond qui tourne et ce
                        qui se passe ; en échec, « Réessayer » la remet dans la file. */}
                    <Show when={p().etat === "ok" && (p().conversion === "attente" || p().conversion === "en_cours")}>
                      <span
                        class="relative flex max-w-full items-center gap-1.5 rounded-full bg-paper/90 px-2.5 py-1 text-xs font-medium shadow-sm"
                        role="status"
                      >
                        <span class="ml-spinner shrink-0" aria-hidden="true" />
                        <span class="min-w-0 truncate">{tr("mur.conversion")}</span>
                      </span>
                    </Show>
                    <Show when={p().etat === "ok" && p().conversion === "echec"}>
                      <button
                        type="button"
                        onClick={() => aConvertirDeNouveau(p().id)}
                        class="pointer-events-auto relative inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-paper px-4 py-1 text-sm font-medium text-terracotta-deep shadow ring-1 ring-terracotta/40 transition-colors hover:bg-paper-deep focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2"
                        data-mur-reessayer-conversion={i()}
                      >
                        {tr("mur.photos.reessayer")}
                      </button>
                    </Show>
                  </div>
                )}
              </Show>
            );
          }}
        </For>
      )}
    </Show>
  );

  /**
   * « Photo retirée. Annuler » (01/12, « opti ui et ux ») : au bas de
   * l'aperçu, 6 s (retirer, annulerLeRetrait). La zone est toujours là, vide
   * le reste du temps : un lecteur d'écran annonce ce qui y apparaît.
   */
  const ligneAnnuler = () => (
    <div role="status" class="pointer-events-none absolute inset-x-2 bottom-2 z-[9] flex justify-center">
      <Show when={annulable()}>
        <div class="pointer-events-auto flex max-w-full items-center gap-1 rounded-full bg-ink py-0.5 pl-4 pr-0.5 text-sm text-paper shadow-lg">
          <span class="min-w-0">{tr("mur.photos.retiree")}</span>
          <button
            type="button"
            class="min-h-11 shrink-0 rounded-full px-4 font-semibold underline underline-offset-2 transition-colors hover:bg-paper/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-paper"
            onClick={annulerLeRetrait}
            data-mur-annuler
          >
            {tr("mur.photos.annuler")}
          </button>
        </div>
      </Show>
    </div>
  );

  /**
   * Les lignes de texte sur l'aperçu (02/12) : le calque des lignes posées de
   * l'affiche photo (AfficheIA.tsx) — même unité de taille (`cqw` de la
   * largeur du bloc, marges ôtées), mêmes polices, même interligne, même
   * espacement des lettres, même réduction des lignes trop longues —, donc
   * ce que le fichier d'impression posera (pdf.ts). Sur l'aperçu en direct
   * comme sur le rendu final, qui n'a plus de texte. Au-dessus des photos,
   * sous la barre de la photo choisie ; chaque ligne s'attrape
   * (attraperLigne), avec le contour pointillé des lignes glissables.
   */
  const calqueDesLignes = () => (
    <Show when={lignesAffichees().length > 0}>
      <div
        ref={calqueLignes}
        style={{
          position: "absolute",
          inset: "0",
          "z-index": "7",
          "pointer-events": "none",
          padding: `0 ${MARGE_DU_TEXTE * 100}%`,
          "container-type": "inline-size",
        }}
        data-mur-lignes
      >
        <Index each={lignesAffichees()}>
          {(ligne, rang) => (
            <div
              data-rang-texte={rang}
              title={tr("ia.deplacer_ligne")}
              class={CLASSE_LIGNE_GLISSABLE}
              onPointerDown={(e) => attraperLigne(e, ligne().rang)}
              style={{
                position: "absolute",
                left: `${(ligne().x ?? 0.5) * 100}%`,
                top: `${(ligne().y ?? 0.9) * 100}%`,
                transform: "translate(-50%, -50%)",
                // Les morceaux d'une ligne coupée à la main, centrés l'un
                // sous l'autre, comme le fichier d'impression les pose.
                "text-align": "center",
                "white-space": "nowrap",
                "pointer-events": "auto",
                cursor: "move",
                "touch-action": "none",
                "user-select": "none",
                "font-family": familleCss(policeDeLigne(ligne().font, rang)),
                color: couleur(),
                "font-size": `${tailleDeLigneCqw(rang) * echelleTexte() * reductionDeLigne(rang) * facteurTailleLigne(ligne().taille)}cqw`,
                "line-height": String(INTERLIGNE_LIGNE_POSEE),
                "letter-spacing": `${espacementDeLigne(rang)}em`,
              }}
            >
              <MorceauxDeLigne valeur={ligne().value} police={policeDeLigne(ligne().font, rang)} />
            </div>
          )}
        </Index>
      </div>
    </Show>
  );

  /**
   * 01/12, Alexandra : « montrer qu'on peut bouger les textes » : la première
   * fois sur cet appareil, la première ligne glisse un peu et une étiquette
   * dit le geste (IndiceGlisser.ts, packages/configurator), comme sur
   * l'affiche photo. L'écran seulement : le panier n'en sait rien.
   */
  createIndiceGlisser({
    cle: "mur",
    actif: () => lignesAffichees().length > 0,
    trouver: () => {
      const ligne = calqueLignes?.querySelector<HTMLElement>("[data-rang-texte]");
      return ligne && boiteApercu ? { ligne, conteneur: boiteApercu } : null;
    },
    texte: () => tr("texte.glisser_indice"),
  });

  /*
   * 01/12, « opti ui et ux » : la première fois, dans cette session du
   * navigateur, que l'étape « Photos » montre au moins deux photos, la
   * première photo glisse un peu et une étiquette dit le geste
   * (mur.photos.aide) — l'indice du texte, repris tel quel. Une fois par
   * SESSION, pas par appareil : au stand, la même tablette sert à tous les
   * clients de la journée. IndiceGlisser.ts retient, lui, pour l'appareil
   * (localStorage) : sa marque est effacée sitôt posée. Le premier geste,
   * ou une photo choisie, l'arrête ; rien ne glisse si le système demande
   * moins d'animations.
   */
  let indicePhotosVu = false;
  try {
    indicePhotosVu = sessionStorage.getItem(SESSION_INDICE_PHOTOS) === "1";
  } catch {
    // Stockage refusé : retenu le temps de cette fenêtre seulement.
  }
  const indicePhotosPermis = !indicePhotosVu;
  createIndiceGlisser({
    cle: CLE_INDICE_PHOTOS,
    actif: () =>
      indicePhotosPermis &&
      ouverte() &&
      volet() === "affiche" &&
      photos().length >= 2 &&
      caseActive() === null &&
      !glisse(),
    trouver: () => {
      const g = geo();
      if (indicePhotosVu || !boiteApercu || !g) return null;
      const ligne = boiteApercu.querySelector<HTMLElement>('[data-mur-case="0"]');
      const animee = boiteApercu.querySelector<SVGGElement>('[data-mur-tuile="0"]');
      const conteneur = boiteApercu.querySelector<HTMLElement>("[data-mur-indice-photos]");
      if (!ligne || !animee || !conteneur || !aLEcran(ligne)) return null;
      // L'indice part (IndiceGlisser.ts le pose dans la foulée) : retenu pour la session.
      indicePhotosVu = true;
      try {
        sessionStorage.setItem(SESSION_INDICE_PHOTOS, "1");
      } catch {
        // Stockage refusé : retenu le temps de cette fenêtre seulement.
      }
      queueMicrotask(() => {
        try {
          localStorage.removeItem(`ml-indice-glisser-${CLE_INDICE_PHOTOS}`);
        } catch {
          // Rien à effacer.
        }
      });
      // La tuile entière glisse de 8 px à l'écran, dans les unités du SVG de la page.
      return { ligne, conteneur, animee, pas: (8 * g.largeur) / Math.max(1, boiteApercu.clientWidth) };
    },
    texte: () => tr("mur.photos.aide"),
  });

  /*
   * Plus d'animation du bloc de photos (03/12, Alexandra : « pas besoin des
   * petites animations finalement ») : le titre « Plus d'options : sens,
   * modèle, taille du bloc de photos » dit ce qui s'y règle.
   */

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
    // Plus de « Encore N à ajouter » (02/12, Alexandra : « supp ça ») : rien à dire.
    if (manquantes() > 0) return null;
    if (enEnvoi()) return tr("mur.photos.envoi");
    if (enEchec()) {
      const code = photos().slice(0, nombre()).find((p) => p.etat === "echec")?.echec ?? "inconnu";
      return tr(`ia.err.${code === "inconnu" || code === "generation" ? "indisponible" : code}` as CleUi);
    }
    return null;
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

      {/* La copie légère de la photo qui part dans un autre cadre (01/12),
          un peu soulevée (ombre, ×1,03) : posée par `transform`, une fois par
          image (poserFantome), sans repasser par l'aperçu. */}
      <Show when={glisse()}>
        {(g) => (
          <img
            ref={(el) => {
              fantome = el;
              poserFantome();
            }}
            src={photos()[g().de] ? source(photos()[g().de]!).href : undefined}
            alt=""
            aria-hidden="true"
            draggable={false}
            class="pointer-events-none fixed left-0 top-0 z-[1000] h-20 w-20 rounded-md object-cover opacity-90 shadow-xl ring-2 ring-paper will-change-transform"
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
                  {/* Le sens (02/12) : couché, l'aperçu s'élargit à la même hauteur (global.css). */}
                  <div class="ml-ia-apercu md:sticky md:top-0" data-sens={sensDuMontage()}>
                    <div
                      // Ni menu d'appui long ni texte sélectionné sous le doigt (01/12,
                      // « opti ui et ux ») : un appui un peu long sur une photo, au
                      // stand, ouvrait « Enregistrer l'image ».
                      class="relative w-full select-none overflow-hidden border border-ink/10 bg-paper-deep"
                      style={{
                        "aspect-ratio": `${page()!.largeur} / ${page()!.hauteur}`,
                        "-webkit-touch-callout": "none",
                      }}
                      data-mur-apercu
                      ref={suivreApercu}
                    >
                      {/* L'aperçu en direct aux trois étapes (06/12) : les tuiles y
                          remplacent les photos ; l'affiche assemblée par le
                          serveur ne sert qu'au panier. */}
                      {apercuDirect()}
                      {prisesDesPhotos()}
                      {calqueDesPhotos()}
                      {cadreDuBloc()}
                      {gestesDeLaCase()}
                      {calqueDesLignes()}
                      {barreDeLaPhoto()}
                      {ligneAnnuler()}
                      {/* L'étiquette de l'indice des photos (01/12) : sur plusieurs
                          lignes, dans l'aperçu (IndiceGlisser.ts la veut sur une). */}
                      <div
                        class="pointer-events-none absolute inset-0 z-[9] [&>div]:max-w-[calc(100%-8px)] [&>div]:whitespace-normal!"
                        data-mur-indice-photos
                      />
                      <Show when={compose()}>
                        <div class="absolute inset-0 z-[10] flex items-center justify-center bg-paper/60">
                          <p class="flex items-center gap-2 bg-paper px-4 py-2 text-sm" role="status">
                            <span class="ml-spinner" aria-hidden="true" />
                            {tr("mur.preparation")}
                          </p>
                        </div>
                      </Show>
                      {/* Plus de voile d'attente sur tout l'aperçu (06/12) : chaque
                          photo montre sa création dans sa case (calqueDesPhotos). */}
                    </div>
                    {/* Ce qui se fait sur la photo choisie (01/12). Plus de phrase
                        permanente « Touchez une photo… » (03/12, « simplifier à
                        mort ») : l'animation de la première fois le montre. */}
                    <Show when={caseActive() !== null}>
                      <p class="mt-2 text-xs text-ink-soft">{tr("mur.photos.geste")}</p>
                    </Show>
                    {/* Le bloc de photos, réglable « Plus d'options » ouvert
                        (03/12) : de quoi revenir à la place de départ. Plus
                        de phrase « Glissez les bords du bloc… » (03/12,
                        Alexandra : « supp ça ») : le titre du volet dit
                        qu'on y règle la taille du bloc (ia.plus_options). */}
                    <Show when={zone() && volet() === "affiche"}>
                      <button
                        type="button"
                        class="mt-1 inline-flex min-h-8 items-center text-xs text-ink-soft underline underline-offset-2 transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta"
                        onClick={() => setZone(null)}
                        data-mur-bloc-remettre
                      >
                        {tr("mur.zone.remettre")}
                      </button>
                    </Show>
                    {avertissements()}
                  </div>

                  {/* ------------------------------ Étapes ---------------- */}
                  <div class="min-w-0">
                    {/* Le montage est le style « Mur de photos » de l'affiche
                        photo (02/12) : on revient à ses autres styles, avec la
                        première photo. Plus de phrase d'aide dessous (03/12). */}
                    <Show when={props.onStyles}>
                      <div class="mb-3">
                        <button
                          type="button"
                          disabled={ajout()}
                          onClick={() => props.onStyles?.(photos()[0]?.fichier ?? null, relaisAPasser())}
                          class="inline-flex min-h-8 items-center gap-1.5 text-sm text-ink-soft underline underline-offset-4 transition-colors hover:text-ink disabled:opacity-60"
                          data-mur-styles
                        >
                          <span aria-hidden="true">←</span>
                          {tr("mur.styles")}
                        </button>
                      </div>
                    </Show>
                    <div ref={rangee} class="ml-cfg-etapes mt-1 flex flex-nowrap gap-1.5" role="group" aria-label={tr("mur.etapes")}>
                      <For each={ONGLETS}>
                        {(o, i) => (
                          <button
                            type="button"
                            data-etape={o}
                            aria-controls={idEtape(o)}
                            aria-current={volet() === o ? "step" : undefined}
                            // Grisées tant que l'affiche n'existe pas (03/12).
                            disabled={!ongletOuvert(o)}
                            onClick={() => allerA(o)}
                            class={`ml-cfg-etape inline-flex min-h-8 min-w-0 flex-auto items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                              volet() === o ? "bg-ink text-paper" : "bg-ink/10 text-ink enabled:hover:bg-ink/15"
                            }`}
                          >
                            <span class="min-w-0 overflow-hidden text-ellipsis">
                              {i() + 1}. {nomOnglet(o)}
                            </span>
                          </button>
                        )}
                      </For>
                    </div>

                    {/* 1. Les photos (03/12) : de quoi les ajouter, le relais du
                        téléphone, le compte ; le modèle suit tout seul, et le
                        sens, le modèle et le bloc réglable sont dans « Plus
                        d'options », replié ; en bas, « Créer mon affiche ». Le
                        texte est à l'étape 2 depuis le 06/12. Tout le reste
                        se fait sur l'aperçu, sur la photo choisie. */}
                    <div id={idEtape("photos")} hidden={volet() !== "photos"}>
                      {/* Au stand, ni zone de dépôt ni bouton fichier (03/12,
                          Alexandra : « c'est juste pour moi en mode test ») :
                          le QR code seul, ouvert d'emblée ; « Ajouter une photo »
                          sur un cadre vide l'amène à l'écran (boiteRelais). En
                          développement, elle reste, pour les essais (depotFichiers). */}
                      <Show when={depotFichiers()}>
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
                        </div>
                      </Show>
                      <p class="mt-3 text-sm text-ink-soft" data-mur-compte>
                        {tr("mur.photos.compte")
                          .replace("{n}", String(Math.min(photos().length, nombre())))
                          .replace("{total}", String(nombre()))}
                      </p>
                      <Show when={message()}>
                        <p role="status" class="mt-3 text-sm text-terracotta-deep">
                          {message()}
                        </p>
                      </Show>
                      {/* Les photos du téléphone s'ajoutent au bout ; le relais
                          de l'affiche photo, s'il était ouvert, continue ici
                          (`reprise`), et y retourne avec la seule photo qui
                          reste (`passerLaMain`, 01/12). La séance synchronisée
                          (02/12) : le téléphone voit les photos du montage, en
                          ajoute plusieurs d'un coup, en retire d'une croix. */}
                      <Show when={props.stand || grandEcran()}>
                        <div ref={boiteRelais} data-mur-relais>
                          <RelaisPhoto
                            langue={props.langue}
                            stand={!!props.stand}
                            disponible={true}
                            occupe={false}
                            photos={photos().map((p) => p.fichier)}
                            max={maxPhotos()}
                            ouvrirSeul={!!props.stand}
                            reprise={() => {
                              const r = relaisAReprendre;
                              relaisAReprendre = null;
                              return r;
                            }}
                            passerLaMain={(f) => (passerLeRelais = f)}
                            onPhotos={(l) => void ajouterFichiers(l, true)}
                            onRetrait={retireesDuTelephone}
                          />
                        </div>
                      </Show>

                      {/* « Plus d'options » (03/12), à l'étape 1 : le sens et le modèle. La taille du bloc de photos se règle à l'étape 2 (07/12, Alexandra : « à l'étape 2 ça doit être la redimension, juste ça »). le sens (02/12, avant le
                          modèle), le modèle (il suit le nombre de photos tant que
                          le client n'en a pas choisi un, modeleALaMain), et, tant
                          que le volet est ouvert, le bloc de photos réglable sur
                          l'aperçu (blocReglable). Fond blanc seulement (30/11) :
                          plus de choix du fond. */}
                      <details
                        class="group mt-5 border border-ink/15"
                        open={optionsOuvertes()}
                        onToggle={(e) => setOptionsOuvertes(e.currentTarget.open)}
                        data-mur-options
                      >
                        <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                          {tr("ia.plus_options")}
                          <span aria-hidden="true" class="text-lg leading-none transition-transform group-open:rotate-45">
                            +
                          </span>
                        </summary>
                        <div class="border-t border-ink/10 px-4 pb-4">
                          <Show when={paysagePossible(catalogue())}>
                            <p class="mt-4 text-sm font-medium">{tr("ia.orientation")}</p>
                            <div class="mt-3 grid grid-cols-2 gap-3" role="radiogroup" aria-label={tr("ia.orientation")}>
                              <For each={["portrait", "paysage"] as const}>
                                {(s) => (
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={sensDuMontage() === s}
                                    onClick={() => changerDeSens(s)}
                                    data-mur-sens={s}
                                    class={`ml-choix flex items-center justify-center gap-2 border border-ink/15 px-3 py-2.5 text-sm hover:border-ink/45 ${
                                      sensDuMontage() === s ? "font-semibold" : ""
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      class={`inline-block border-2 border-current ${s === "portrait" ? "h-5 w-3.5" : "h-3.5 w-5"}`}
                                    />
                                    {tr(s === "portrait" ? "ia.portrait" : "ia.paysage")}
                                  </button>
                                )}
                              </For>
                            </div>
                          </Show>
                          <p class="mt-5 text-sm font-medium">{tr("mur.modele.titre")}</p>
                          <div class="mt-3 grid grid-cols-3 gap-3" role="radiogroup" aria-label={tr("mur.modele.titre")}>
                            <For each={catalogue()!.modeles}>
                              {(m) => {
                                // Moins de cadres que de photos : il en cacherait, il ne se
                                // choisit donc pas (01/12) — grisé, vraiment désactivé.
                                const tropPetit = () => m.nombre < photos().length;
                                return (
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={modele()?.id === m.id}
                                    disabled={tropPetit()}
                                    onClick={() => {
                                      if (tropPetit()) return;
                                      modeleALaMain = true;
                                      setModeleId(m.id);
                                    }}
                                    data-mur-modele={m.id}
                                    class="ml-choix border border-ink/20 p-2 text-center text-xs enabled:hover:border-ink/45 disabled:cursor-not-allowed disabled:opacity-40"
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
                        </div>
                      </details>

                      <Show when={etatDuMur()}>
                        <p class="mt-5 text-sm text-ink-soft">{etatDuMur()}</p>
                      </Show>
                      <Show when={echecFinal() && volet() === "photos"}>
                        <p role="status" class="mt-4 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep">
                          {echecFinal()}
                        </p>
                      </Show>
                      {/* « Créer mon affiche » (06/12) : chaque photo du montage
                          encore sans tuile part seule à l'IA, et l'étape « Votre
                          affiche » suit leur arrivée. Toutes déjà créées :
                          « Continuer », sans appel (comme l'affiche photo, 06/12). */}
                      <div class="mt-6">
                        <button
                          type="button"
                          disabled={!pret() || ajout() || compose()}
                          onClick={() => (toutesConverties() ? allerA("affiche") : creerAffiche())}
                          class="w-full rounded-full bg-ink px-8 py-3.5 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60 sm:w-auto"
                          data-mur-creer
                        >
                          {toutesConverties() ? tr("cfg.continuer") : tr("ia.generer")}
                        </button>
                        <Show when={!toutesConverties()}>
                          <p class="mt-3 text-sm text-ink-soft">{tr("mur.creer_aide")}</p>
                        </Show>
                      </div>
                    </div>

                    {/* 2. Votre affiche (06/12) : la création des photos une à
                        une, « Continuer » quand toutes sont là, puis le texte
                        (Margaux, 06/12 : « mettre le texte au même niveau que
                        les personnages, donc à l'étape 2 ») ; le mur n'a pas de
                        personnages. */}
                    <div id={idEtape("affiche")} hidden={volet() !== "affiche"}>
                      <Show when={enConversion()}>
                        <div class="mt-6 flex items-start gap-3" role="status" data-mur-attente>
                          <span class="ml-spinner mt-0.5 shrink-0" aria-hidden="true" />
                          <p class="font-medium">
                            {tr("mur.conversion_n")
                              .replace("{n}", String(compteConversion().n))
                              .replace("{total}", String(compteConversion().total))}
                          </p>
                        </div>
                      </Show>
                      <Show when={echecsConversion().length > 0}>
                        <div role="status" class="mt-5 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep">
                          <p>{tr("mur.conversion_echec_liste")}</p>
                          <Show
                            when={(() => {
                              const c = echecsConversion()[0]?.echecConversion;
                              return c && arreteLaFile(c) ? c : null;
                            })()}
                          >
                            {(c) => <p class="mt-1">{messageIA(c())}</p>}
                          </Show>
                        </div>
                      </Show>
                      <div class="mt-5 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={!toutesConverties()}
                          onClick={() => allerA("format")}
                          class="inline-flex items-center gap-2 rounded-full bg-ink px-8 py-3 font-medium text-paper transition-colors hover:bg-ink/85 disabled:opacity-60"
                          data-mur-continuer
                        >
                          {tr("cfg.continuer")}
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                      {/* 07/12 : la taille du bloc de photos se règle ici, sur l'aperçu. */}
                      <Show when={toutesConverties()}>
                        <p class="mt-4 text-sm text-ink-soft">{tr("mur.bloc_aide")}</p>
                      </Show>
                      {/* Le texte À L'ÉTAPE 2 (06/12, Margaux : « mettre le texte au
                          même niveau que les personnages, donc à l'étape 2 ») ;
                          à l'étape 1 du 03/12 au 06/12. FERMÉ par défaut (03/12,
                          « par défaut fermer stp »). Celui de l'affiche photo, à
                          l'identique — trois lignes, leurs polices et tailles, la
                          première en capitales, la couleur. Posé par-dessus, il ne
                          coûte rien : sa bande (bandeLignes) suit la frappe et le
                          bloc de photos lui laisse la place en direct. */}
                      <div class="mt-4">
                      <details class="group border border-ink/15" data-volet="texte">
                        <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                          {tr("ia.ajouter_texte")}
                          <span aria-hidden="true" class="text-lg leading-none transition-transform group-open:rotate-45">
                            +
                          </span>
                        </summary>
                        <div class="border-t border-ink/10 px-4 pb-4">
                          <div class="mt-5 space-y-3">
                            <Index each={lignes()}>
                              {(ligne, rang) => (
                                <label class="block text-sm">
                                  <span class="font-medium">{tr(CLES_LIGNES[rang]!.champ)}</span>
                                  {/* Entrée coupe la ligne, trois morceaux au plus. */}
                                  <span class="relative mt-1 block">
                                  <textarea
                                    rows={Math.min(MORCEAUX_PAR_LIGNE, ligne().value.split("\n").length)}
                                    value={ligne().value}
                                    maxLength={60}
                                    placeholder={tr(CLES_LIGNES[rang]!.exemple)}
                                    onInput={(e) => saisirLigne(rang, e.currentTarget)}
                                    aria-describedby={emojisNonImprimes(ligne().value).length > 0 ? `${uid}-emoji-${rang}` : undefined}
                                    class="w-full resize-none border border-ink/20 bg-paper py-2 pl-3 pr-9 text-sm leading-snug focus:border-ink focus:outline-none"
                                    data-mur-ligne={rang}
                                  />
                                  {/* 02/12 : la petite croix qui vide le champ d'un coup. */}
                                  <Show when={ligne().value !== ""}>
                                    <button
                                      type="button"
                                      aria-label={tr("texte.vider")}
                                      title={tr("texte.vider")}
                                      onClick={(e) => {
                                        e.preventDefault();
                                        modifierLigne(rang, { value: "" });
                                      }}
                                      class="absolute right-1 top-1 flex h-7 w-7 items-center justify-center text-base leading-none text-ink/50 hover:text-ink"
                                    >
                                      ✕
                                    </button>
                                  </Show>
                                  </span>
                                  {/* L'emoji que le papier n'aura pas, dit sous la ligne :
                                      toujours là, vide le plus souvent, pour qu'un lecteur
                                      d'écran annonce la phrase quand elle arrive. */}
                                  <span aria-live="polite" class="block">
                                    <Show when={emojisNonImprimes(ligne().value).length > 0}>
                                      <span id={`${uid}-emoji-${rang}`} class="mt-1.5 block text-[13px] leading-snug" style={{ color: "#92400e" }}>
                                        {tr(
                                          emojisNonImprimes(ligne().value).length > 1 ? "cfg.emojis_non_imprimes" : "cfg.emoji_non_imprime",
                                        ).replace("{emojis}", emojisNonImprimes(ligne().value).join(" "))}
                                      </span>
                                    </Show>
                                  </span>
                                  {/* Écarts de 10 px : la coche du choix fait (`ml-choix`)
                                      déborde de son coin d'autant. */}
                                  <div class="mt-2.5 flex flex-wrap gap-2.5">
                                    <For each={policesDeLaLigne(rang)}>
                                      {(p) => (
                                        <button
                                          type="button"
                                          aria-pressed={ligne().font === p.id}
                                          title={nomTraduit(CLES_POLICES, p)}
                                          onClick={() => modifierLigne(rang, { font: p.id })}
                                          class="ml-choix border border-ink/20 px-3 py-1.5 text-lg leading-snug hover:border-ink/45"
                                          style={{ "font-family": familleCss(p) }}
                                        >
                                          {nomTraduit(CLES_POLICES, p)}
                                        </button>
                                      )}
                                    </For>
                                  </div>
                                  {/* Trois « A » de tailles croissantes ; moyen = la taille d'avant. */}
                                  <div role="group" aria-label={tr("cfg.taille_ligne")} class="mt-2.5 flex items-end gap-2.5">
                                    <For each={TAILLES_LIGNE}>
                                      {(t) => (
                                        <button
                                          type="button"
                                          aria-pressed={(ligne().taille ?? "m") === t.id}
                                          aria-label={tr(t.cle)}
                                          title={tr(t.cle)}
                                          onClick={() => modifierLigne(rang, { taille: t.id })}
                                          class="ml-choix min-w-[2.25rem] border border-ink/20 px-2 py-1 leading-none hover:border-ink/45"
                                          style={{ "font-size": `${t.px}px` }}
                                        >
                                          A
                                        </button>
                                      )}
                                    </For>
                                  </div>
                                </label>
                              )}
                            </Index>

                            <div>
                              <p class="text-sm font-medium">{tr("cfg.couleur_texte")}</p>
                              <div class="mt-2.5 flex gap-3">
                                <For each={COULEURS_TEXTE_AFFICHE}>
                                  {(c) => (
                                    <button
                                      type="button"
                                      aria-pressed={couleur() === c.hex}
                                      aria-label={nomTraduit(CLES_COULEURS, c)}
                                      title={nomTraduit(CLES_COULEURS, c)}
                                      onClick={() => {
                                        couleurChoisie = true;
                                        setCouleur(c.hex);
                                      }}
                                      class="ml-choix h-9 w-9 border border-ink/30 hover:border-ink/60"
                                      style={{ background: c.hex }}
                                    />
                                  )}
                                </For>
                              </div>
                            </div>
                          </div>
                        </div>
                      </details>
                      </div>
                    </div>

                    {/* 3. Format et panier. */}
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
                      <Show when={echecFinal() && ajout() === false && volet() === "format"}>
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
                          disabled={!toutesConverties() || ajout() || compose()}
                          aria-busy={ajout() || compose()}
                          onClick={() => void ajouterAuPanier()}
                          class="rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60"
                          data-mur-panier
                        >
                          {/* 06/12 : « Préparation de votre affiche… » pendant que le
                              serveur assemble les tuiles, puis l'ajout. */}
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

                    {/* Plus de barre « Retour / Continuer » (03/12) : chaque
                        étape a son bouton, et les pastilles ramènent en arrière. */}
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
