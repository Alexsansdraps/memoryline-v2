/// <reference lib="dom" />
import { PUBLIC_API_URL } from "./api.ts";
import { reduirePhoto, verifierPhoto } from "./ia.ts";

/**
 * La SÉANCE SYNCHRONISÉE du relais de photo (02/12), appels DU NAVIGATEUR :
 * ceux de l'écran (RelaisPhoto.tsx) et ceux du téléphone
 * (PhotosTelephone.tsx). Le serveur : apps/api/src/ia-relais.ts et
 * ia-relais-seance.ts.
 *
 * Alexandra, 02/12 : « on doit pouvoir synchroniser le site avec le tel, sur
 * le tel on choisit toutes les photos qu'on veut et ça les ajoute sur la
 * tablette, si on en supprime une ça la supp de la tablette, etc. »
 *
 * Chaque photo a une CLÉ, tirée par l'appareil qui l'ajoute : c'est elle qui
 * voyage, et un envoi répété sous la même clé ne double jamais rien.
 */

/** Pourquoi l'écran n'a pas gardé une photo du téléphone. */
export type MotifRefus = "max" | "format";

/** Une clé neuve : 16 caractères tirés au hasard, ni devinés ni rencontrés. */
export function nouvelleCle(): string {
  const octets = new Uint8Array(12);
  crypto.getRandomValues(octets);
  return btoa(String.fromCharCode(...octets))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const tableau = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const secondes = (v: unknown): number | null => (Number.isFinite(v) ? Number(v) : null);

/* -------------------------------------------------------------------------- */
/*  L'écran (en-tête X-Relais-Jeton)                                           */
/* -------------------------------------------------------------------------- */

/** Ce que l'écran lit à chaque passage. */
export interface VueEcran {
  resteSecondes: number | null;
  /** Un téléphone est relié : l'écran envoie alors les vignettes de ses photos. */
  telephone: boolean;
  /** Sa liste telle que le serveur la connaît (et si chaque photo a sa vignette). */
  liste: { cle: string; vignette: boolean }[];
  /** Les photos en route depuis le téléphone, dans l'ordre du choix : prêtes, ou seulement annoncées. */
  arrivees: { cle: string; pret: boolean }[];
  /** Les photos que le client a retirées sur son téléphone. */
  retraits: string[];
}

/**
 * La séance vue de l'écran. « expire » : le code est mort (ou n'a pas de
 * séance — une API d'avant le 02/12), il n'y a plus rien à relever. Une
 * erreur réseau LÈVE : on repasse au tour suivant.
 */
export async function lireSeanceEcran(jeton: string): Promise<VueEcran | "expire"> {
  const r = await fetch(`${PUBLIC_API_URL}/ia/relais/ecran`, {
    headers: { "X-Relais-Jeton": jeton },
    cache: "no-store",
  });
  if (r.status === 404 || r.status === 409 || r.status === 410) return "expire";
  if (!r.ok) throw new Error(`séance HTTP ${r.status}`);
  const d = (await r.json()) as Record<string, unknown>;
  return {
    resteSecondes: secondes(d.resteSecondes),
    telephone: d.telephone === true,
    liste: tableau(d.liste),
    arrivees: tableau(d.arrivees),
    retraits: tableau(d.retraits),
  };
}

/**
 * Prend une photo du téléphone, comme un fichier choisi ici : l'écran la
 * traite ensuite par le même chemin qu'une photo de son disque. Lue en
 * entier avant de répondre : une coupure au milieu lève, et la photo attend
 * toujours sur le serveur.
 */
export async function prendrePhotoSeance(jeton: string, cle: string, nom: string): Promise<File> {
  const r = await fetch(`${PUBLIC_API_URL}/ia/relais/ecran/photo/${encodeURIComponent(cle)}`, {
    headers: { "X-Relais-Jeton": jeton },
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`photo HTTP ${r.status}`);
  const blob = await r.blob();
  return new File([blob], nom, { type: "image/jpeg" });
}

/** Ce que l'écran dit de lui-même (apps/api/src/ia-relais-seance.ts › RapportEcran). */
export interface RapportEcran {
  liste: string[];
  prises: string[];
  refus: { cle: string; motif: MotifRefus }[];
  retraits: string[];
  max: number;
}

/**
 * Le rapport de l'écran : sa liste dans son ordre, ce qu'il a pris, refusé,
 * retiré. Rend la liste que le serveur garde, et les photos de cette liste
 * qui n'ont pas encore de vignette. Une erreur réseau LÈVE : tout sera
 * redit au passage suivant.
 */
export async function rapporterSeance(
  jeton: string,
  rapport: RapportEcran,
): Promise<{ telephone: boolean; liste: string[]; manquantes: string[] } | "expire"> {
  const r = await fetch(`${PUBLIC_API_URL}/ia/relais/ecran`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Relais-Jeton": jeton },
    body: JSON.stringify(rapport),
  });
  if (r.status === 404 || r.status === 409 || r.status === 410) return "expire";
  if (!r.ok) throw new Error(`rapport HTTP ${r.status}`);
  const d = (await r.json()) as Record<string, unknown>;
  return { telephone: d.telephone === true, liste: tableau(d.liste), manquantes: tableau(d.manquantes) };
}

/**
 * Envoie la vignette d'une photo de l'écran, pour la liste du téléphone.
 * Vrai si elle est posée ; faux sinon (photo sortie de la liste entre-temps,
 * réseau) — elle sera renvoyée si elle manque toujours.
 */
export async function envoyerVignetteSeance(
  jeton: string,
  cle: string,
  vignette: Blob,
): Promise<boolean | "expire"> {
  try {
    const r = await fetch(`${PUBLIC_API_URL}/ia/relais/ecran/vignette/${encodeURIComponent(cle)}`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", "X-Relais-Jeton": jeton },
      body: vignette,
    });
    if (r.status === 404 || r.status === 410) return "expire";
    if (!r.ok) return false;
    return ((await r.json().catch(() => null)) as { ok?: unknown } | null)?.ok === true;
  } catch {
    return false;
  }
}

/**
 * Une petite image d'une photo, en JPEG : la vignette que l'écran envoie, ou
 * celle que le téléphone montre dans sa liste sans décoder chaque fois la
 * photo entière (sept photos de 12 Mpx, c'est la mémoire d'un vieux
 * téléphone). Null si le navigateur n'y arrive pas.
 */
export async function petiteImage(fichier: Blob, cote = 360): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function") return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(fichier, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const k = Math.min(1, cote / Math.max(bitmap.width, bitmap.height));
    const toile = document.createElement("canvas");
    toile.width = Math.max(1, Math.round(bitmap.width * k));
    toile.height = Math.max(1, Math.round(bitmap.height * k));
    const ctx = toile.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, toile.width, toile.height);
    ctx.drawImage(bitmap, 0, 0, toile.width, toile.height);
    return await new Promise<Blob | null>((fin) => toile.toBlob(fin, "image/jpeg", 0.8));
  } catch {
    return null;
  } finally {
    bitmap.close?.();
  }
}

/* -------------------------------------------------------------------------- */
/*  Le téléphone relié (en-tête X-Relais-Telephone)                            */
/* -------------------------------------------------------------------------- */

/** Une photo de la séance, vue du téléphone. */
export interface PhotoVueTelephone {
  cle: string;
  origine: "telephone" | "ecran";
  /** annoncée, déposée (en attente de l'écran), prise (l'écran la range), listée (à l'écran). */
  etat: "annoncee" | "deposee" | "prise" | "listee";
  /** Le serveur a sa vignette. */
  vignette: boolean;
}

export interface VueTelephone {
  resteSecondes: number | null;
  version: number;
  /** Combien l'écran prend de photos : 7 au montage, 1 sinon. */
  max: number;
  /** La liste de l'écran dans son ordre, puis les photos en route. */
  photos: PhotoVueTelephone[];
  /** Les photos que l'écran n'a pas gardées, et pourquoi. */
  refus: { cle: string; motif: MotifRefus }[];
}

/**
 * Pourquoi la séance ne sert pas : code inconnu ou expiré, relié à un autre
 * téléphone, écran d'avant le 02/12 (« simple » : une photo à la fois), trop
 * d'essais, pas de réseau.
 */
export type EchecSeance = "inconnu" | "expire" | "autre" | "simple" | "rafale" | "injoignable";

function echecDuStatut(statut: number, corps: Record<string, unknown> | null): EchecSeance {
  if (statut === 404) return "inconnu";
  if (statut === 410) return "expire";
  if (statut === 403 || (statut === 409 && corps?.autre === true)) return "autre";
  if (statut === 409) return "simple";
  if (statut === 429) return "rafale";
  return "injoignable";
}

function vueLue(d: Record<string, unknown>): VueTelephone {
  return {
    resteSecondes: secondes(d.resteSecondes),
    version: Number(d.version) || 0,
    max: Math.max(1, Math.min(7, Number(d.max) || 7)),
    photos: tableau<PhotoVueTelephone>(d.photos).filter((p) => p && typeof p.cle === "string"),
    refus: tableau(d.refus),
  };
}

const CLE_JETONS = "ml-relais-telephone";
/** Deux heures : bien plus qu'un code (un quart d'heure), et le téléphone ne garde rien au-delà. */
const JETON_GARDE_MS = 2 * 60 * 60_000;

/**
 * Le jeton de ce téléphone pour ce code, gardé dans le navigateur : la page
 * rechargée, ou rouverte après la veille, se relie sans rien redemander.
 * Rien de grave sans lui (navigation privée, stockage refusé) : la page
 * tient le jeton en mémoire tant qu'elle est ouverte.
 */
export function jetonGarde(code: string): string | null {
  try {
    const tous = JSON.parse(localStorage.getItem(CLE_JETONS) ?? "{}") as Record<string, { j: string; t: number }>;
    const e = tous[code];
    return e && Date.now() - e.t < JETON_GARDE_MS ? e.j : null;
  } catch {
    return null;
  }
}

export function garderJeton(code: string, jeton: string): void {
  try {
    const tous = JSON.parse(localStorage.getItem(CLE_JETONS) ?? "{}") as Record<string, { j: string; t: number }>;
    const maintenant = Date.now();
    // Les jetons des codes d'avant ne servent plus : ils partent.
    for (const [c, e] of Object.entries(tous)) if (!e || maintenant - e.t > JETON_GARDE_MS) delete tous[c];
    tous[code] = { j: jeton, t: tous[code]?.j === jeton ? tous[code]!.t : maintenant };
    localStorage.setItem(CLE_JETONS, JSON.stringify(tous));
  } catch {
    /* stockage refusé : le jeton reste en mémoire */
  }
}

async function corpsJson(r: Response): Promise<Record<string, unknown> | null> {
  return (await r.json().catch(() => null)) as Record<string, unknown> | null;
}

/**
 * Relie ce téléphone à la séance du code — avec son jeton s'il en a un
 * (page rechargée), sans quoi le serveur en donne un au premier téléphone,
 * et à lui seul.
 */
export async function relierTelephone(
  code: string,
  jeton: string | null,
): Promise<{ jeton: string; vue: VueTelephone } | { echec: EchecSeance }> {
  let r: Response;
  try {
    r = await fetch(`${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance/telephone`, {
      method: "POST",
      headers: jeton ? { "X-Relais-Telephone": jeton } : {},
      cache: "no-store",
    });
  } catch {
    return { echec: "injoignable" };
  }
  const d = await corpsJson(r);
  if (!r.ok || !d || typeof d.jeton !== "string") return { echec: echecDuStatut(r.status, d) };
  return { jeton: d.jeton, vue: vueLue(d) };
}

/** La séance vue du téléphone relié. Une erreur réseau rend « injoignable » : on repasse. */
export async function lireSeanceTelephone(
  code: string,
  jeton: string,
): Promise<VueTelephone | { echec: EchecSeance }> {
  let r: Response;
  try {
    r = await fetch(`${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance`, {
      headers: { "X-Relais-Telephone": jeton },
      cache: "no-store",
    });
  } catch {
    return { echec: "injoignable" };
  }
  const d = await corpsJson(r);
  if (!r.ok || !d) return { echec: echecDuStatut(r.status, d) };
  return vueLue(d);
}

/**
 * Annonce les photos que le téléphone va envoyer : l'écran sait qu'elles
 * arrivent, et dans quel ordre. Faute de réseau, les envois partent quand
 * même : l'annonce n'est qu'une avance.
 */
export async function annoncerPhotos(code: string, jeton: string, cles: string[]): Promise<void> {
  try {
    await fetch(`${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance/lot`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Relais-Telephone": jeton },
      body: JSON.stringify({ cles }),
    });
  } catch {
    /* les envois partent quand même */
  }
}

/** Pourquoi une photo n'est pas partie du téléphone. */
export type EchecEnvoiSeance =
  | "inconnu"
  | "expire"
  | "autre"
  | "format"
  | "trop_lourde"
  | "rafale"
  | "reseau"
  | "annule";

export class ErreurEnvoiSeance extends Error {
  readonly code: EchecEnvoiSeance;
  constructor(code: EchecEnvoiSeance) {
    super(code);
    this.name = "ErreurEnvoiSeance";
    this.code = code;
  }
}

function causeEnvoi(statut: number): EchecEnvoiSeance {
  if (statut === 404) return "inconnu";
  if (statut === 410) return "expire";
  if (statut === 403) return "autre";
  if (statut === 413) return "trop_lourde";
  if (statut === 400 || statut === 415) return "format";
  if (statut === 429) return "rafale";
  return "reseau";
}

/**
 * Envoie une photo de la séance, sous sa clé. Réduite AVANT de partir, comme
 * avant le 02/12 : une photo de 12 Mo sur la 4G saturée d'un marché, c'est
 * une minute ; réduite, quelques secondes. XMLHttpRequest pour la barre qui
 * avance, et pour pouvoir l'arrêter (la croix pendant l'envoi).
 *
 * Rend « retiree » si le client l'a retirée pendant qu'elle montait. Un
 * envoi répété (réponse perdue) répond comme le premier : rien ne se double.
 */
export function envoyerPhotoSeance(
  code: string,
  jeton: string,
  cle: string,
  fichier: File,
  progression: (etape: "preparation" | "envoi", pourcent: number) => void,
): { promesse: Promise<"ok" | "retiree">; annuler: () => void } {
  let requete: XMLHttpRequest | null = null;
  let annule = false;
  const promesse = (async () => {
    progression("preparation", 0);
    const aEnvoyer = (await reduirePhoto(fichier)) ?? fichier;
    if (annule) throw new ErreurEnvoiSeance("annule");
    const cause = verifierPhoto(aEnvoyer);
    if (cause === "format" || cause === "trop_lourde") throw new ErreurEnvoiSeance(cause);
    progression("envoi", 0);
    const corps = new FormData();
    corps.append("cle", cle);
    corps.append("photo", aEnvoyer, aEnvoyer.name);
    return new Promise<"ok" | "retiree">((resoudre, rejeter) => {
      const xhr = new XMLHttpRequest();
      requete = xhr;
      xhr.open("POST", `${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance/photo`);
      xhr.setRequestHeader("X-Relais-Telephone", jeton);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) progression("envoi", Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status < 200 || xhr.status >= 300) {
          rejeter(new ErreurEnvoiSeance(causeEnvoi(xhr.status)));
          return;
        }
        let retiree = false;
        try {
          retiree = (JSON.parse(xhr.responseText) as { retiree?: unknown }).retiree === true;
        } catch {
          /* la photo est arrivée : une réponse illisible n'en fait pas un échec */
        }
        resoudre(retiree ? "retiree" : "ok");
      };
      xhr.onerror = () => rejeter(new ErreurEnvoiSeance("reseau"));
      xhr.ontimeout = () => rejeter(new ErreurEnvoiSeance("reseau"));
      xhr.onabort = () => rejeter(new ErreurEnvoiSeance("annule"));
      // Deux minutes : large pour une photo réduite, même sur un réseau lent.
      xhr.timeout = 120_000;
      xhr.send(corps);
    });
  })();
  return {
    promesse,
    annuler: () => {
      annule = true;
      requete?.abort();
    },
  };
}

/** La croix du téléphone : la photo quitte la séance, et l'écran la retire. */
export async function retirerPhotoSeance(
  code: string,
  jeton: string,
  cle: string,
): Promise<"ok" | "fini" | "reseau"> {
  try {
    const r = await fetch(
      `${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance/photo/${encodeURIComponent(cle)}`,
      { method: "DELETE", headers: { "X-Relais-Telephone": jeton } },
    );
    if (r.ok) return "ok";
    // Code expiré, inconnu, autre téléphone : il n'y a plus rien à retirer d'ici.
    if (r.status === 403 || r.status === 404 || r.status === 410) return "fini";
    return "reseau";
  } catch {
    return "reseau";
  }
}

/**
 * La vignette d'une photo de la séance, en adresse locale (object URL) : une
 * image ne peut pas porter le jeton du téléphone, on la lit donc ici. Null
 * si elle n'est pas (ou plus) là.
 */
export async function lireVignetteSeance(code: string, jeton: string, cle: string): Promise<string | null> {
  try {
    const r = await fetch(
      `${PUBLIC_API_URL}/ia/relais/${encodeURIComponent(code)}/seance/vignette/${encodeURIComponent(cle)}`,
      { headers: { "X-Relais-Telephone": jeton }, cache: "no-store" },
    );
    if (!r.ok) return null;
    return URL.createObjectURL(await r.blob());
  } catch {
    return null;
  }
}
