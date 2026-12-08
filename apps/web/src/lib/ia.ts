/// <reference lib="dom" />
import { PUBLIC_API_URL } from "./api.ts";
import { enteteNumeroStand, enteteStand } from "./api-navigateur.ts";

/**
 * Affiches générées par IA — appels effectués DEPUIS LE NAVIGATEUR.
 *
 * Le client envoie une photo, l'API la donne à OpenAI et renvoie un aperçu
 * FILIGRANÉ. Les garde-fous vivent côté serveur (dépense mensuelle,
 * anti-rafale par IP et, depuis le 27/11, trois essais par jour sur le site,
 * aucune limite à la tablette du stand), et se traduisent pour nous par un
 * code d'échec à afficher poliment.
 */

/** Types d'image acceptés. Aligné sur ce qu'un téléphone produit. */
export const TYPES_PHOTO = ["image/jpeg", "image/png", "image/webp"] as const;

/** Poids maximal d'une photo, en octets (10 Mo). */
export const POIDS_PHOTO_MAX = 10 * 1024 * 1024;

/**
 * Cause d'échec, réduite à ce que le client peut comprendre ET corriger.
 *
 * Jamais le message brut du fournisseur : il est en anglais, il change sans
 * prévenir, et il peut décrire l'intérieur de notre service.
 */
export type EchecIA =
  | "indisponible"
  | "format"
  | "trop_lourde"
  | "rafale"
  /** Les essais du jour sur le site sont faits (27/11) : revenir demain. */
  | "quota"
  | "plafond"
  /** Plus de crédit chez OpenAI (25/11) : le serveur le dit (creditEpuise). */
  | "credit"
  | "generation"
  | "attente"
  /** Le recadrage de l'étape 2 n'a pas pu se faire (06/12, POST /ia/recadrer). */
  | "recadrage"
  | "inconnu";

export class ErreurIA extends Error {
  readonly code: EchecIA;
  constructor(code: EchecIA) {
    super(code);
    this.name = "ErreurIA";
    this.code = code;
  }
}

/**
 * Les essais du jour sur le site, comptés dans CE navigateur (03/12,
 * Alexandra : « Une autre version » avec les essais restants). Le serveur
 * reste seul juge (ESSAIS_PAR_JOUR_SITE, apps/api/src/ia.ts : 3, à changer
 * avec lui) : ce compte ne bloque rien, il ne fait que l'annoncer. Ni la
 * tablette du stand (sans limite), ni les ciels étoilés n'y passent.
 */
export const ESSAIS_PAR_JOUR_SITE = 3;
const cleEssaisDuJour = () => {
  const d = new Date();
  return `ml_ia_essais_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
/** Les essais qui restent aujourd'hui d'après ce navigateur ; null s'il ne sait pas les compter. */
export function essaisRestantsDuJour(): number | null {
  try {
    const faits = Number(localStorage.getItem(cleEssaisDuJour()) ?? "0") || 0;
    return Math.max(0, ESSAIS_PAR_JOUR_SITE - faits);
  } catch {
    return null;
  }
}
/** Un essai de plus (une affiche créée) ; `tous` : le serveur a dit qu'il n'en restait plus. */
export function compterUnEssai(tous = false): void {
  try {
    const cle = cleEssaisDuJour();
    const faits = Number(localStorage.getItem(cle) ?? "0") || 0;
    localStorage.setItem(cle, String(tous ? ESSAIS_PAR_JOUR_SITE : faits + 1));
  } catch {
    // Mémoire refusée : on n'annonce rien, le serveur compte de toute façon.
  }
}

/** Une génération, telle que l'API la décrit. */
export interface GenerationIA {
  publicId: string;
  apercuUrl: string;
  status: "en_cours" | "prete" | "echec" | string;
}

/** Réponse brute de /ia/generer — l'aperçu se nomme « apercu » ou « apercuUrl ». */
interface GenerationBrute {
  publicId?: string;
  apercuUrl?: string;
  apercu?: string;
  status?: string;
}

/**
 * Traduit un code HTTP en cause d'échec.
 *
 * 404 vaut « indisponible » et pas « introuvable » : la fiche produit annonce
 * les affiches IA, une route absente doit donc dire au client que le service
 * n'est pas là — pas lui laisser une page cassée.
 */
export function causeDuStatut(statut: number): EchecIA {
  if (statut === 404) return "indisponible";
  if (statut === 413) return "trop_lourde";
  if (statut === 415 || statut === 422) return "format";
  if (statut === 429) return "rafale";
  if (statut === 402 || statut === 403) return "plafond";
  // 502/503/504 : le service ne répond pas du tout (redémarrage, coupure).
  // Dire « la création a échoué » enverrait le client relancer dans le vide.
  if (statut === 502 || statut === 503 || statut === 504) return "indisponible";
  if (statut >= 500) return "generation";
  return "inconnu";
}

/**
 * Le plus grand côté d'une photo réduite.
 *
 * La même valeur que celle du serveur : au-delà, on enverrait des pixels que
 * le modèle n'utilise pas. Un chiffre plus petit ici ferait perdre du détail
 * pour rien ; un plus grand ferait payer le trajet sans rien y gagner.
 */
const COTE_MAX = 2048;

/**
 * Réduit une photo dans le navigateur, avant tout envoi.
 *
 * Rend `null` si le navigateur n'y arrive pas — pas de canvas, format qu'il ne
 * sait pas décoder, image démesurée pour sa mémoire. L'appelant repart alors
 * sur le fichier d'origine et ses contrôles habituels : mieux vaut un envoi
 * lourd qu'un refus.
 *
 * `createImageBitmap` applique l'orientation EXIF au décodage, ce que
 * `<img>` ne garantit pas : sans cela, les photos prises à la verticale
 * arriveraient couchées.
 */
export async function reduirePhoto(fichier: File): Promise<File | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(fichier, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const facteur = Math.min(1, COTE_MAX / Math.max(bitmap.width, bitmap.height));
    const largeur = Math.max(1, Math.round(bitmap.width * facteur));
    const hauteur = Math.max(1, Math.round(bitmap.height * facteur));

    const toile = document.createElement("canvas");
    toile.width = largeur;
    toile.height = hauteur;
    const ctx = toile.getContext("2d");
    if (!ctx) return null;
    // Un fond blanc : un PNG transparent deviendrait noir en JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, largeur, hauteur);
    ctx.drawImage(bitmap, 0, 0, largeur, hauteur);

    const blob = await new Promise<Blob | null>((resoudre) =>
      toile.toBlob(resoudre, "image/jpeg", 0.85),
    );
    if (!blob || !blob.size) return null;
    // Si la « réduction » a grossi le fichier — une petite image déjà
    // compressée au maximum — on garde l'original. Sauf s'il est dans un
    // format que le serveur refuse (le HEIC d'un iPhone, que Safari sait
    // décoder) : le JPEG, même plus lourd, est alors la seule photo qui passe.
    if (
      blob.size >= fichier.size &&
      fichier.size <= POIDS_PHOTO_MAX &&
      (TYPES_PHOTO as readonly string[]).includes(fichier.type)
    )
      return null;
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } catch {
    return null;
  } finally {
    bitmap.close?.();
  }
}

/** Vérifie la photo AVANT de la téléverser : inutile d'envoyer 30 Mo pour rien. */
export function verifierPhoto(fichier: File): EchecIA | null {
  const format = verifierFormatPhoto(fichier);
  if (format) return format;
  if (fichier.size > POIDS_PHOTO_MAX) return "trop_lourde";
  return null;
}

/**
 * Le FORMAT seul, sans le poids.
 *
 * L'écran s'en sert au moment où la personne choisit son fichier : le poids
 * n'y veut plus rien dire, puisque la photo sera réduite avant de partir. Un
 * fichier vide ou d'un type que le navigateur ne décodera pas, en revanche,
 * se refuse tout de suite plutôt qu'après une tentative de réduction.
 *
 * Un type VIDE passe : Android renvoie parfois une chaîne vide pour une photo
 * prise à l'instant, et la réduction dira bien assez tôt si c'en est une.
 */
export function verifierFormatPhoto(fichier: File): EchecIA | null {
  if (!fichier.size) return "format";
  if (fichier.type && !(TYPES_PHOTO as readonly string[]).includes(fichier.type))
    return "format";
  return null;
}

/** Envoie la photo du client. Renvoie le chemin que l'API lui a donné. */
export async function envoyerPhoto(fichier: File, dejaReduite = false): Promise<string> {
  /*
   * On réduit AVANT de vérifier, et c'est tout l'intérêt : une photo de 20 Mo
   * sortie d'un téléphone récent était refusée d'emblée, alors qu'elle pèse
   * 400 Ko une fois ramenée à la taille que le modèle utilise réellement.
   *
   * Les contrôles ne portent donc que sur ce qui part vraiment. Ils restent
   * là pour le cas où la réduction n'a pas pu se faire : le fichier d'origine
   * repart alors tel quel, avec ses limites d'avant.
   */
  // `dejaReduite` (30/11) : la photo recadrée sort de RecadragePhoto.tsx déjà
  // à 2048 px au plus et en JPEG — la réduire encore la recompresserait.
  const reduite = dejaReduite ? null : await reduirePhoto(fichier);
  const aEnvoyer = reduite ?? fichier;

  const cause = verifierPhoto(aEnvoyer);
  if (cause) throw new ErreurIA(cause);

  const corps = new FormData();
  corps.append("photo", aEnvoyer, aEnvoyer.name);

  let reponse: Response;
  try {
    reponse = await fetch(`${PUBLIC_API_URL}/ia/photo`, {
      method: "POST",
      body: corps,
    });
  } catch {
    // API injoignable : même effet visible qu'une route absente.
    throw new ErreurIA("indisponible");
  }
  if (!reponse.ok) throw new ErreurIA(causeDuStatut(reponse.status));

  // Le chemin de la photo se lit sous « chemin » ou sous « photo » : les deux
  // noms circulent, et une réponse valide ne doit pas tomber sur un message
  // d'erreur pour un mot près.
  const data = (await reponse.json().catch(() => null)) as {
    chemin?: string;
    photo?: string;
  } | null;
  const chemin = data?.chemin ?? data?.photo;
  if (!chemin) throw new ErreurIA("inconnu");
  return chemin;
}

/** Lance une génération. `precision` est la consigne libre du client. */
/** Un style proposé à la cliente : son titre, ses images. Jamais sa consigne. */
export interface StyleIA {
  id: number;
  titre: string;
  images: string[];
}

/**
 * Les styles que la boutique propose.
 *
 * Un tableau vide n'est PAS une panne : c'est l'état d'une boutique qui n'en
 * a pas encore créé, et le parcours doit alors être exactement celui d'avant.
 * Une erreur réseau donne le même résultat — on ne prive personne de son
 * affiche parce qu'une liste d'ornements n'a pas pu être lue.
 */
export async function lireStyles(langue?: string): Promise<StyleIA[]> {
  try {
    const r = await fetch(
      `${PUBLIC_API_URL}/ia/prompts${langue ? `?lang=${encodeURIComponent(langue)}` : ""}`,
    );
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d) ? (d as StyleIA[]) : [];
  } catch {
    return [];
  }
}

export async function genererAffiche(entree: {
  productId: number | string;
  /** La photo envoyée (POST /ia/photo) ; absente pour un montage (`mur`). */
  photo?: string;
  /**
   * Le montage à passer en style Memory Line (02/12, « Montage, puis IA sur
   * le tout ») : le publicId de sa composition (POST /ia/mur). La plaque
   * entière part une seule fois au modèle ; son sens est celui du montage.
   */
  mur?: string;
  cartId: string;
  precision?: string;
  /** Le style choisi, s'il y en a un. */
  promptId?: number | null;
  /** Le sens de l'affiche ; absent = portrait. */
  orientation?: "portrait" | "paysage";
}): Promise<GenerationIA> {
  // À la tablette du stand : le numéro du stand de son adresse, en en-tête
  // (30/11 : plus de code du stand ; le même qu'au relais photo et à la
  // validation). L'API écrit d'où vient l'affiche (BO › Affiches IA) et ne
  // limite pas les essais d'un stand ouvert ; sur le site, rien de tout cela.
  let reponse: Response;
  try {
    reponse = await fetch(`${PUBLIC_API_URL}/ia/generer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...enteteStand(),
        ...enteteNumeroStand(),
      },
      body: JSON.stringify({
        productId: entree.productId,
        photo: entree.photo,
        mur: entree.mur || undefined,
        cartId: entree.cartId,
        precision: entree.precision?.trim() || undefined,
        promptId: entree.promptId ?? undefined,
        orientation: entree.orientation === "paysage" ? "paysage" : undefined,
      }),
    });
  } catch {
    throw new ErreurIA("indisponible");
  }
  if (!reponse.ok) {
    // Plus de crédit chez OpenAI (25/11) : un message à lui, pas celui du
    // plafond du mois — la boutique doit savoir quoi faire.
    if (reponse.status === 402) {
      const corps = (await reponse.json().catch(() => null)) as { creditEpuise?: boolean } | null;
      if (corps?.creditEpuise) throw new ErreurIA("credit");
    }
    // Les essais de l'heure faits, sur le site (08/12 ; du jour jusqu'au
    // 03/12) : pas la même phrase que l'anti-rafale (« patientez une
    // minute »), qui partage le code 429.
    if (reponse.status === 429) {
      const corps = (await reponse.json().catch(() => null)) as
        | { limiteDeLHeure?: boolean; limiteDuJour?: boolean }
        | null;
      if (corps?.limiteDeLHeure || corps?.limiteDuJour) throw new ErreurIA("quota");
    }
    throw new ErreurIA(causeDuStatut(reponse.status));
  }

  const data = (await reponse
    .json()
    .catch(() => null)) as GenerationBrute | null;
  if (!data?.publicId) throw new ErreurIA("inconnu");
  if (data.status === "echec") throw new ErreurIA("generation");
  return {
    publicId: data.publicId,
    // À défaut d'adresse renvoyée, celle du contrat : elle se déduit du
    // publicId, qui suffit à retrouver l'aperçu.
    apercuUrl: data.apercuUrl || data.apercu || urlApercu(data.publicId),
    status: data.status ?? "prete",
  };
}

/* -------------------------------------------------------------------------- */
/*  Recadrage de l'affiche déjà créée (étape 2)                                 */
/* -------------------------------------------------------------------------- */

/*
 * 06/12, Alexandra : « l'ajustement doit se faire à l'étape 2 pour IA ». Les
 * clients ne cadrent plus la photo avant la création : ils déplacent et
 * zooment l'affiche DÉJÀ CRÉÉE dans le format de l'affiche, sans rien recréer
 * ni payer. L'aperçu suit en CSS seulement ; au passage au format (ou au
 * panier), POST /ia/recadrer découpe l'image pleine côté serveur et rend une
 * nouvelle génération, que la ligne du panier porte comme aujourd'hui.
 *
 * x, y : le centre de la zone gardée, en fractions de l'IMAGE (0..1) ;
 * zoom : 1..4, 1 = la plus grande zone aux proportions de l'affiche qui tient
 * dans l'image (ce que l'impression fait déjà, « cover » centré).
 */
export type CadrageIA = { x: number; y: number; zoom: number };

/** Le cadrage d'origine : centré, sans zoom (= l'affiche telle qu'imprimée aujourd'hui). */
export const CADRAGE_DEPART: CadrageIA = { x: 0.5, y: 0.5, zoom: 1 };

/** Vrai quand le cadrage ne change rien : aucun appel au serveur. */
export function cadrageNeutre(c?: CadrageIA | null): boolean {
  if (!c) return true;
  return c.zoom === 1 && Math.abs(c.x - 0.5) < 0.0005 && Math.abs(c.y - 0.5) < 0.0005;
}

/**
 * La part de l'image visible dans l'affiche au zoom 1, en fractions de sa
 * largeur (fw) et de sa hauteur (fh). Mêmes formules que zoneDuRecadrage
 * (apps/api/src/ia-recadrage.ts).
 */
export function visibleALUn(
  largeur: number,
  hauteur: number,
  sens: "portrait" | "paysage",
): { fw: number; fh: number } {
  const r = sens === "paysage" ? Math.SQRT2 : 1 / Math.SQRT2;
  const a = largeur > 0 && hauteur > 0 ? largeur / hauteur : r;
  return a > r ? { fw: r / a, fh: 1 } : { fw: 1, fh: a / r };
}

const arrondi4 = (v: number) => Math.round(v * 10_000) / 10_000;

/** Ramène un cadrage dans ses bornes : zoom 1..4, jamais de bord vide. */
export function bornerCadrage(
  c: CadrageIA,
  largeurImage: number,
  hauteurImage: number,
  sens: "portrait" | "paysage",
): CadrageIA {
  const { fw, fh } = visibleALUn(largeurImage, hauteurImage, sens);
  const zoom = Math.min(4, Math.max(1, Number.isFinite(c.zoom) ? c.zoom : 1));
  const borne = (v: number, demi: number) =>
    Math.min(1 - demi, Math.max(demi, Number.isFinite(v) ? v : 0.5));
  return {
    x: arrondi4(borne(c.x, fw / (2 * zoom))),
    y: arrondi4(borne(c.y, fh / (2 * zoom))),
    zoom: arrondi4(zoom),
  };
}

/**
 * Applique le cadrage côté serveur : une nouvelle génération, gratuite, sans
 * OpenAI. Rend son publicId et l'adresse brute de son aperçu.
 */
export async function recadrerAffiche(e: {
  productId: number | string;
  cartId: string;
  publicId: string;
  cadrage: CadrageIA;
  orientation: "portrait" | "paysage";
}): Promise<{ publicId: string; apercu: string }> {
  let reponse: Response;
  try {
    reponse = await fetch(`${PUBLIC_API_URL}/ia/recadrer`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...enteteStand(),
        ...enteteNumeroStand(),
      },
      body: JSON.stringify({
        productId: Number(e.productId),
        cartId: e.cartId,
        publicId: e.publicId,
        cadrage: e.cadrage,
        orientation: e.orientation,
      }),
    });
  } catch {
    throw new ErreurIA("indisponible");
  }
  if (!reponse.ok) {
    if (reponse.status === 429) throw new ErreurIA("rafale");
    if (reponse.status === 502 || reponse.status === 503 || reponse.status === 504)
      throw new ErreurIA("indisponible");
    throw new ErreurIA("recadrage");
  }
  const d = (await reponse.json().catch(() => null)) as { publicId?: string; apercu?: string } | null;
  if (!d?.publicId || !d.apercu) throw new ErreurIA("recadrage");
  return { publicId: d.publicId, apercu: d.apercu };
}

/** Adresse de l'aperçu filigrané d'une génération. */
export function urlApercu(publicId: string): string {
  return `${PUBLIC_API_URL}/ia/apercu/${publicId}`;
}

/**
 * Rend absolue une adresse d'aperçu renvoyée par l'API (souvent relative).
 *
 * Sans effet sur une adresse qui l'est déjà (03/12) : PUBLIC_API_URL vaut
 * « /api » en ligne comme en local, et une adresse déjà préfixée ne commence
 * pas par « http ». L'affiche du mur de photos, passée deux fois ici,
 * demandait « /api/api/ia/apercu/… » : une image cassée à l'étape « Votre
 * affiche », au stand comme sur le site. Même chose pour urlApercu (déjà
 * préfixée), repli du panier et de la caisse.
 */
export function apercuAbsolu(url: string): string {
  if (/^(?:https?:|blob:|data:)/.test(url)) return url;
  const base = PUBLIC_API_URL.replace(/\/+$/, "");
  if (base && (url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`))) return url;
  return `${base}${url}`;
}

/* -------------------------------------------------------------------------- */
/*  Relais de photo : du téléphone du client à la tablette du stand            */
/* -------------------------------------------------------------------------- */

/**
 * Au stand, la photo est dans le téléphone du client. La tablette ouvre un
 * relais (un code court, montré en QR et en adresse), le téléphone y dépose
 * la photo, la tablette la relève. Voir apps/api/src/ia-relais.ts.
 *
 * Depuis le 21/11, le site aussi, sur un écran d'ordinateur : la photo est
 * souvent dans le téléphone, pas dans l'ordinateur qui affiche la fiche. Ce
 * relais-là s'ouvre SANS code de stand ; l'API le note « site » et le borne
 * à sa manière (frein par IP plus serré, plafond global).
 */

/** D'où vient un relais : la tablette d'un stand, ou un écran du site. */
export type OrigineRelais = "stand" | "site";

/** Un relais ouvert par la tablette (ou par un écran du site). */
export interface RelaisOuvert {
  /** Le code court de l'adresse : /photo/K7M2QX. */
  code: string;
  /** Le chemin de la page du téléphone, sans préfixe de langue. */
  chemin: string;
  /** Ce qui permet à la tablette, et à elle seule, de relever la photo. */
  jeton: string;
  resteSecondes: number;
  /** Absente d'une API d'avant le 21/11, qui n'ouvrait que des relais de stand. */
  origine?: OrigineRelais;
  /** Le relais porte la séance synchronisée (02/12, lib/seance-photos.ts). */
  synchro?: boolean;
}

/** L'origine annoncée par l'API, si elle est lisible. */
const origineLue = (v: unknown): OrigineRelais | undefined =>
  v === "stand" || v === "site" ? v : undefined;

/**
 * Pourquoi un relais n'a pas pu s'ouvrir : la tablette refusée (stand fermé
 * ou archivé — 30/11, plus de code du stand), trop de demandes, ou pas de
 * réseau.
 */
export type EchecRelais = "stand_refuse" | "rafale" | "injoignable";

export class ErreurRelais extends Error {
  readonly code: EchecRelais;
  constructor(code: EchecRelais) {
    super(code);
    this.name = "ErreurRelais";
    this.code = code;
  }
}

/**
 * Ouvre un relais. Au stand, le numéro du stand voyage dans un en-tête
 * (X-Stand, 30/11 : il remplace le code du stand).
 *
 * Sans numéro (le site, 21/11) : AUCUN en-tête — c'est son absence qui dit à
 * l'API « site » ; un numéro qui ne désigne aucun stand ouvert est refusé (403).
 *
 * X-Relais-Seance (02/12) : l'écran tient la séance synchronisée — la liste
 * des photos, la même sur le téléphone et ici (lib/seance-photos.ts).
 */
export async function ouvrirRelais(): Promise<RelaisOuvert> {
  let reponse: Response;
  try {
    reponse = await fetch(`${PUBLIC_API_URL}/ia/relais`, {
      method: "POST",
      headers: { ...enteteNumeroStand(), "X-Relais-Seance": "1" },
    });
  } catch {
    throw new ErreurRelais("injoignable");
  }
  if (reponse.status === 403) throw new ErreurRelais("stand_refuse");
  if (reponse.status === 429) throw new ErreurRelais("rafale");
  if (!reponse.ok) throw new ErreurRelais("injoignable");
  const d = (await reponse.json().catch(() => null)) as Partial<RelaisOuvert> | null;
  if (!d?.code || !d.jeton || !d.chemin) throw new ErreurRelais("injoignable");
  return {
    code: d.code,
    chemin: d.chemin,
    jeton: d.jeton,
    resteSecondes: Number(d.resteSecondes) || 0,
    origine: origineLue(d.origine),
    synchro: d.synchro === true,
  };
}

/*
 * La relève d'une photo à la fois (GET /ia/relais, puis /ia/relais/recue) a
 * laissé la place, le 02/12, à la séance synchronisée (lib/seance-photos.ts).
 * L'API la sert encore aux tablettes dont la page date d'avant.
 */

/**
 * Ferme le relais : la photo qui attendrait encore est effacée du serveur, le
 * code expire. `keepalive` : la demande part même si la page se ferme.
 * Silencieuse — le ménage du serveur finit de toute façon le travail.
 */
export async function fermerRelais(jeton: string): Promise<void> {
  try {
    await fetch(`${PUBLIC_API_URL}/ia/relais`, {
      method: "DELETE",
      headers: { "X-Relais-Jeton": jeton },
      keepalive: true,
    });
  } catch {
    /* le code expirera de lui-même */
  }
}

/** Ce que le téléphone apprend de son code avant de proposer l'envoi. */
export type EtatCodeRelais = "valide" | "inconnu" | "expire" | "rafale" | "injoignable";

/**
 * L'état du code, et (21/11) d'où vient le relais : la page du téléphone
 * parle alors de « la tablette du stand » ou de « votre écran ». L'API la
 * donne pour un code valable ou expiré ; sans elle (code inconnu, API
 * d'avant le 21/11), `origine` est absente.
 *
 * `synchro` (02/12) : l'écran tient la séance synchronisée ; faux pour un
 * écran dont la page date d'avant (une photo à la fois).
 */
export async function verifierCodeRelais(
  code: string,
): Promise<{ etat: EtatCodeRelais; origine?: OrigineRelais; synchro?: boolean }> {
  let reponse: Response;
  try {
    reponse = await fetch(`${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}`, {
      cache: "no-store",
    });
  } catch {
    return { etat: "injoignable" };
  }
  const etat: EtatCodeRelais = reponse.ok
    ? "valide"
    : reponse.status === 404
      ? "inconnu"
      : reponse.status === 410
        ? "expire"
        : reponse.status === 429
          ? "rafale"
          : "injoignable";
  if (etat !== "valide" && etat !== "expire") return { etat };
  // Un corps illisible ne change rien à l'état : seule l'origine manque.
  const d = (await reponse.json().catch(() => null)) as { origine?: unknown; synchro?: unknown } | null;
  return { etat, origine: origineLue(d?.origine), synchro: d?.synchro === true };
}

/** Pourquoi une photo n'est pas partie du téléphone. */
export type EchecEnvoiTelephone =
  | "inconnu"
  | "expire"
  | "format"
  | "trop_lourde"
  | "rafale"
  | "reseau";

export class ErreurEnvoiTelephone extends Error {
  readonly code: EchecEnvoiTelephone;
  constructor(code: EchecEnvoiTelephone) {
    super(code);
    this.name = "ErreurEnvoiTelephone";
    this.code = code;
  }
}

function causeEnvoiTelephone(statut: number): EchecEnvoiTelephone {
  if (statut === 404) return "inconnu";
  if (statut === 410) return "expire";
  if (statut === 413) return "trop_lourde";
  if (statut === 400 || statut === 415) return "format";
  if (statut === 429) return "rafale";
  return "reseau";
}

/**
 * Envoie la photo du téléphone vers la tablette.
 *
 * Réduite AVANT de partir, comme sur la boutique : une photo de 12 Mo sur le
 * réseau 4G saturé d'un marché de Noël, c'est une minute d'attente ; réduite,
 * quelques secondes. Le serveur la ré-encode de toute façon.
 *
 * XMLHttpRequest plutôt que fetch : c'est le seul qui dise où en est un
 * envoi, et une barre qui avance est ce qui retient le client de réessayer
 * pendant que sa photo monte.
 *
 * Renvoie le rang de la photo sur ce code (1 pour la première, 0 s'il n'a
 * pas pu être lu) : une fois la première reçue, la tablette n'affiche plus
 * les suivantes d'elle-même, et la page du téléphone doit le dire.
 */
export async function envoyerPhotoTelephone(
  code: string,
  fichier: File,
  progression: (etape: "preparation" | "envoi", pourcent: number) => void,
): Promise<number> {
  progression("preparation", 0);
  const aEnvoyer = (await reduirePhoto(fichier)) ?? fichier;
  const cause = verifierPhoto(aEnvoyer);
  if (cause === "format" || cause === "trop_lourde") throw new ErreurEnvoiTelephone(cause);

  progression("envoi", 0);
  const corps = new FormData();
  corps.append("photo", aEnvoyer, aEnvoyer.name);
  return new Promise<number>((resoudre, rejeter) => {
    const requete = new XMLHttpRequest();
    requete.open("POST", `${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/photo`);
    requete.upload.onprogress = (e) => {
      if (e.lengthComputable) progression("envoi", Math.round((e.loaded / e.total) * 100));
    };
    requete.onload = () => {
      if (requete.status < 200 || requete.status >= 300) {
        rejeter(new ErreurEnvoiTelephone(causeEnvoiTelephone(requete.status)));
        return;
      }
      // La photo est arrivée : un rang illisible ne doit pas en faire un échec.
      let rang = 0;
      try {
        rang = Number((JSON.parse(requete.responseText) as { envois?: unknown }).envois);
      } catch {
        rang = 0;
      }
      resoudre(Number.isInteger(rang) && rang > 0 ? rang : 0);
    };
    requete.onerror = () => rejeter(new ErreurEnvoiTelephone("reseau"));
    requete.ontimeout = () => rejeter(new ErreurEnvoiTelephone("reseau"));
    // Deux minutes : large pour une photo réduite, même sur un réseau lent.
    requete.timeout = 120_000;
    requete.send(corps);
  });
}

/**
 * Attend qu'un aperçu devienne chargeable.
 *
 * Le contrat n'expose pas d'état de génération : le seul signal disponible est
 * l'image elle-même, qui répond en erreur tant qu'elle n'est pas écrite. On
 * réessaie donc, avec un paramètre changeant pour ne pas se faire servir
 * l'échec mis en cache.
 */
export function attendreApercu(
  url: string,
  options: { delaiMs?: number; limiteMs?: number } = {},
): Promise<string> {
  const delai = options.delaiMs ?? 2500;
  const limite = options.limiteMs ?? 150_000;
  const depart = Date.now();

  return new Promise((resoudre, rejeter) => {
    let annule = false;
    const essayer = () => {
      if (annule) return;
      const image = new Image();
      const candidate = `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
      image.onload = () => resoudre(candidate);
      image.onerror = () => {
        if (Date.now() - depart > limite) {
          annule = true;
          rejeter(new ErreurIA("attente"));
          return;
        }
        setTimeout(essayer, delai);
      };
      image.src = candidate;
    };
    essayer();
  });
}
