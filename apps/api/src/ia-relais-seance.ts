/**
 * La SÉANCE SYNCHRONISÉE du relais de photo (02/12) : la liste des photos, la
 * même sur le téléphone du client et sur l'écran où il crée son affiche (la
 * tablette du stand, ou un ordinateur sur le site).
 *
 * Alexandra, 02/12 : « par contre il marche pas bien l'envoi par QR code, on
 * doit pouvoir synchroniser le site avec le tel, sur le tel on choisit toutes
 * les photos qu'on veut et ça les ajoute sur la tablette, si on en supprime
 * une ça la supp de la tablette, etc. »
 *
 * Ce fichier ne fait que des CALCULS sur l'état d'une séance, rangé en base
 * (colonne `seance` de ia_relais_photo, migration 0136) : ni base, ni disque,
 * ni réseau. Les routes (ia-relais.ts) lisent la ligne SOUS VERROU, appliquent
 * l'une de ces fonctions, réécrivent la ligne, puis effacent les fichiers
 * qu'elle leur désigne. Les essais les éprouvent sans base.
 *
 * L'ÉCRAN FAIT FOI. C'est lui qui montre les photos, sait combien il en prend
 * (9 au montage, 1 sur une affiche sans montage), refuse celles en trop et les
 * range dans ses cadres. Le serveur n'est qu'une boîte aux lettres, dans les
 * deux sens :
 *   - du téléphone vers l'écran : les photos annoncées puis déposées, que
 *     l'écran prend (« prise ») puis range dans sa liste (« listee ») ou
 *     refuse ; les retraits demandés d'une croix sur le téléphone ;
 *   - de l'écran vers le téléphone : sa liste, dans son ordre, et une vignette
 *     par photo — faite au dépôt pour celles du téléphone, envoyée par l'écran
 *     pour les siennes, et seulement une fois un téléphone relié.
 *
 * Chaque photo porte une CLÉ tirée par l'appareil qui l'ajoute. Un envoi
 * répété (réseau coupé au mauvais moment, page rechargée, double appui) ne la
 * double jamais : la clé est déjà là.
 */

/** Où en est une photo de la séance. */
export type EtatPhotoSeance =
  /** Le téléphone a annoncé son envoi : l'écran sait qu'elle arrive. */
  | "annoncee"
  /** Déposée sur le serveur : l'écran peut la prendre. */
  | "deposee"
  /** Prise par l'écran, pas encore rangée dans sa liste. */
  | "prise"
  /** Dans la liste de l'écran. */
  | "listee";

/** Pourquoi l'écran n'a pas gardé une photo du téléphone. */
export type MotifRefus = "max" | "format";

export interface PhotoDeSeance {
  cle: string;
  origine: "telephone" | "ecran";
  etat: EtatPhotoSeance;
  /** La photo entière (« ia/relais-….jpg »), tant que l'écran ne l'a pas prise. */
  photo: string | null;
  /** Sa vignette pour la liste du téléphone (« ia/relais-…-v.jpg »). */
  vignette: string | null;
  /** Le dernier changement d'état, en millisecondes. */
  t: number;
}

export interface SeanceRelaisPhoto {
  /**
   * L'empreinte du jeton du téléphone relié (SHA-256), null tant qu'aucun ne
   * l'est. UN téléphone par séance : le code court, aperçu par-dessus une
   * épaule, ne donne pas à voir les photos d'un autre.
   */
  telephone: string | null;
  /** Augmente à chaque changement. */
  version: number;
  /** Combien de photos l'écran prend : 9 au montage, 1 sans montage. */
  max: number;
  /** La liste de l'écran d'abord, dans son ordre, puis les photos en route, dans l'ordre d'envoi. */
  photos: PhotoDeSeance[];
  /** Retirées d'une croix sur le téléphone : l'écran les retire à son tour. */
  retraits: string[];
  /** Retirées avant d'être arrivées : un dépôt tardif sous ces clés est jeté. */
  tombes: string[];
  /** Refusées par l'écran : le téléphone dit pourquoi. */
  refus: { cle: string; motif: MotifRefus }[];
}

/** Le montage prend 9 photos au plus (MurDePhotos.tsx, PHOTOS_MAX ; 7 avant le 02/12). */
export const MAX_PHOTOS_SEANCE = 9;
/** Photos d'une séance, toutes étapes confondues : de quoi en changer plusieurs fois, pas de quoi remplir le disque. */
export const PHOTOS_PAR_SEANCE = 40;
/** Une annonce sans dépôt depuis 3 minutes : le téléphone a renoncé (page fermée, réseau perdu). */
export const ANNONCE_MS = 3 * 60_000;
/** Une photo prise par l'écran et jamais rangée en une minute : l'écran a été fermé entre-temps. */
export const PRISE_MS = 60_000;
const TOMBES_MAX = 60;
const REFUS_MAX = 20;
const LISTE_MAX = 20;

/** Une clé tirée par un appareil : assez longue pour ne pas se rencontrer, rien d'autre. */
export function cleValable(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{8,48}$/.test(v);
}

export function nouvelleSeance(): SeanceRelaisPhoto {
  return {
    telephone: null,
    version: 1,
    max: MAX_PHOTOS_SEANCE,
    photos: [],
    retraits: [],
    tombes: [],
    refus: [],
  };
}

const ETATS: readonly EtatPhotoSeance[] = ["annoncee", "deposee", "prise", "listee"];
const chaine = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/**
 * L'état lu en base, remis d'aplomb — ou null pour un relais sans séance (un
 * écran d'avant le 02/12, qui relève une seule photo à la fois). Ce qui ne
 * ressemble à rien est écarté plutôt que de faire tomber la route.
 */
export function lireSeance(brut: unknown): SeanceRelaisPhoto | null {
  if (!brut || typeof brut !== "object") return null;
  const b = brut as Record<string, unknown>;
  const photos: PhotoDeSeance[] = [];
  for (const p of Array.isArray(b.photos) ? b.photos : []) {
    if (!p || typeof p !== "object") continue;
    const e = p as Record<string, unknown>;
    if (!cleValable(e.cle) || photos.some((x) => x.cle === e.cle)) continue;
    photos.push({
      cle: e.cle,
      origine: e.origine === "ecran" ? "ecran" : "telephone",
      etat: ETATS.includes(e.etat as EtatPhotoSeance) ? (e.etat as EtatPhotoSeance) : "listee",
      photo: chaine(e.photo),
      vignette: chaine(e.vignette),
      t: Number.isFinite(e.t) ? Number(e.t) : 0,
    });
  }
  const cles = (v: unknown) => (Array.isArray(v) ? v.filter(cleValable) : []);
  return {
    telephone: chaine(b.telephone),
    version: Number.isInteger(b.version) ? Number(b.version) : 1,
    max: bornerMax(b.max),
    photos,
    retraits: cles(b.retraits),
    tombes: cles(b.tombes),
    refus: (Array.isArray(b.refus) ? b.refus : []).flatMap((r) => {
      const x = r as Record<string, unknown> | null;
      return x && cleValable(x.cle) ? [{ cle: x.cle, motif: x.motif === "format" ? ("format" as const) : ("max" as const) }] : [];
    }),
  };
}

function bornerMax(v: unknown): number {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_PHOTOS_SEANCE) : MAX_PHOTOS_SEANCE;
}

/** Tous les fichiers que la séance désigne : à effacer quand elle se ferme. */
export function fichiersDeLaSeance(s: SeanceRelaisPhoto): string[] {
  return s.photos.flatMap((p) => [p.photo, p.vignette].filter((f): f is string => !!f));
}

const fichiersDe = (p: PhotoDeSeance) => [p.photo, p.vignette].filter((f): f is string => !!f);

function enterrer(s: SeanceRelaisPhoto, cle: string): void {
  if (!s.tombes.includes(cle)) s.tombes = [...s.tombes, cle].slice(-TOMBES_MAX);
}

/** Périmée : une annonce restée sans dépôt, une photo prise que l'écran n'a jamais rangée. */
function perimee(p: PhotoDeSeance, maintenant: number): boolean {
  return (
    (p.etat === "annoncee" && maintenant - p.t > ANNONCE_MS) ||
    (p.etat === "prise" && maintenant - p.t > PRISE_MS)
  );
}

/** Retire les photos périmées ; rend les fichiers à effacer. */
export function oublierLesPerimees(s: SeanceRelaisPhoto, maintenant: number): string[] {
  const parties = s.photos.filter((p) => perimee(p, maintenant));
  if (!parties.length) return [];
  s.photos = s.photos.filter((p) => !perimee(p, maintenant));
  return parties.flatMap(fichiersDe);
}

/**
 * Le téléphone annonce les photos qu'il va envoyer, d'un coup (sélection
 * multiple) : l'écran sait qu'elles arrivent — plusieurs font un montage dès
 * la première, sans attendre les autres —, et elles gardent l'ordre du choix
 * même si l'une monte plus vite que l'autre.
 */
export function annoncer(
  s: SeanceRelaisPhoto,
  cles: string[],
  maintenant: number,
): { ajoutees: number } | { refus: "trop" } {
  const neuves = [...new Set(cles)].filter(
    (c) => !s.photos.some((p) => p.cle === c) && !s.tombes.includes(c) && !s.retraits.includes(c),
  );
  if (s.photos.length + neuves.length > PHOTOS_PAR_SEANCE) return { refus: "trop" };
  for (const cle of neuves)
    s.photos.push({ cle, origine: "telephone", etat: "annoncee", photo: null, vignette: null, t: maintenant });
  return { ajoutees: neuves.length };
}

/**
 * Une photo du téléphone arrive, sous sa clé. « deja » : un envoi répété, la
 * photo est déjà là — rien ne se double. « retiree » : le client l'a retirée
 * pendant qu'elle montait. Dans ces deux cas, les fichiers neufs sont à jeter.
 */
export function deposer(
  s: SeanceRelaisPhoto,
  cle: string,
  photo: string,
  vignette: string | null,
  maintenant: number,
): "ajoutee" | "deja" | "retiree" | "trop" {
  if (s.tombes.includes(cle) || s.retraits.includes(cle)) return "retiree";
  const e = s.photos.find((p) => p.cle === cle);
  if (e && e.etat !== "annoncee") return "deja";
  if (!e && s.photos.length >= PHOTOS_PAR_SEANCE) return "trop";
  // Le lot est toujours en route : ses autres annonces ne se périment pas
  // pendant qu'elles attendent leur tour sur un réseau lent.
  for (const p of s.photos) if (p.etat === "annoncee") p.t = maintenant;
  if (e) Object.assign(e, { etat: "deposee", photo, vignette, t: maintenant });
  else s.photos.push({ cle, origine: "telephone", etat: "deposee", photo, vignette, t: maintenant });
  return "ajoutee";
}

/**
 * La croix du téléphone. Une photo pas encore arrivée disparaît tout de suite,
 * et sa clé est retenue (un dépôt qui serait déjà en route est jeté). Une
 * photo que l'écran peut avoir (déposée, prise, dans sa liste) est un RETRAIT
 * demandé à l'écran, qui la retire à son tour : c'est lui qui fait foi.
 */
export function retirerDuTelephone(s: SeanceRelaisPhoto, cle: string): string[] {
  const e = s.photos.find((p) => p.cle === cle);
  if (!e || e.etat === "annoncee") {
    if (e) s.photos = s.photos.filter((p) => p !== e);
    enterrer(s, cle);
    return [];
  }
  if (!s.retraits.includes(cle)) s.retraits = [...s.retraits, cle];
  return [];
}

/** Ce que l'écran dit de lui-même à chaque passage (POST /ia/relais/ecran). */
export interface RapportEcran {
  /** Sa liste, dans son ordre : les clés des photos qu'il montre. */
  liste: string[];
  /** Les photos du téléphone qu'il vient de prendre. */
  prises: string[];
  /** Celles qu'il a prises puis refusées (plus de 9, illisibles). */
  refus: { cle: string; motif: MotifRefus }[];
  /** Les retraits du téléphone qu'il a faits (ou qui ne le concernaient pas). */
  retraits: string[];
  max: number;
}

/** Le rapport de l'écran, lu sans lui faire confiance. Null s'il n'a pas la bonne forme. */
export function lireRapport(brut: unknown): RapportEcran | null {
  if (!brut || typeof brut !== "object") return null;
  const b = brut as Record<string, unknown>;
  if (!Array.isArray(b.liste)) return null;
  const cles = (v: unknown, n: number) =>
    (Array.isArray(v) ? v.filter(cleValable) : []).slice(0, n);
  return {
    liste: [...new Set(cles(b.liste, LISTE_MAX))],
    prises: cles(b.prises, PHOTOS_PAR_SEANCE),
    refus: (Array.isArray(b.refus) ? b.refus : []).slice(0, PHOTOS_PAR_SEANCE).flatMap((r) => {
      const x = r as Record<string, unknown> | null;
      return x && cleValable(x.cle) ? [{ cle: x.cle, motif: x.motif === "format" ? ("format" as const) : ("max" as const) }] : [];
    }),
    retraits: cles(b.retraits, PHOTOS_PAR_SEANCE),
    max: bornerMax(b.max),
  };
}

/**
 * Le rapport de l'écran appliqué à la séance : ce qu'il a pris, refusé,
 * retiré, et sa liste telle qu'elle est. Rend les fichiers à effacer et les
 * photos de sa liste qui n'ont pas encore de vignette (l'écran les envoie
 * quand un téléphone est relié).
 *
 * Une photo prise mais pas encore dans sa liste n'est PAS refusée pour autant :
 * le montage la range un instant plus tard (MurDePhotos.tsx, une vignette à
 * fabriquer), ou l'affiche photo vient de passer la main au montage. Seul un
 * refus dit (motif) en est un ; une prise jamais rangée se périme (PRISE_MS).
 */
export function appliquerRapport(
  s: SeanceRelaisPhoto,
  r: RapportEcran,
  maintenant: number,
): { aEffacer: string[]; manquantes: string[] } {
  const aEffacer: string[] = [];
  const trouver = (cle: string) => s.photos.find((p) => p.cle === cle);

  // 1. Les photos prises : la photo entière quitte le serveur, la vignette
  //    reste pour la liste du téléphone.
  for (const cle of r.prises) {
    const e = trouver(cle);
    if (!e || e.etat !== "deposee") continue;
    if (e.photo) aEffacer.push(e.photo);
    Object.assign(e, { photo: null, etat: "prise", t: maintenant });
  }

  // 2. Les refus de l'écran (sauf s'il la montre quand même : sa liste fait foi).
  for (const { cle, motif } of r.refus) {
    const e = trouver(cle);
    if (!e || r.liste.includes(cle)) continue;
    aEffacer.push(...fichiersDe(e));
    s.photos = s.photos.filter((p) => p !== e);
    s.refus = [...s.refus.filter((x) => x.cle !== cle), { cle, motif }].slice(-REFUS_MAX);
  }

  // 3. Sa liste, dans son ordre. Une clé inconnue est une photo de l'écran
  //    (choisie sur son disque, ou venue d'une séance précédente).
  const listees: PhotoDeSeance[] = [];
  for (const cle of r.liste) {
    const e = trouver(cle);
    if (!e) {
      listees.push({ cle, origine: "ecran", etat: "listee", photo: null, vignette: null, t: maintenant });
      continue;
    }
    if (e.photo) aEffacer.push(e.photo);
    e.photo = null;
    if (e.etat !== "listee") Object.assign(e, { etat: "listee", t: maintenant });
    listees.push(e);
  }
  const restes: PhotoDeSeance[] = [];
  for (const e of s.photos) {
    if (r.liste.includes(e.cle)) continue;
    // Sortie de la liste de l'écran (retirée là-bas) : elle quitte la séance.
    if (e.etat === "listee") aEffacer.push(...fichiersDe(e));
    else restes.push(e);
  }
  s.photos = [...listees, ...restes];

  // 4. Les retraits faits par l'écran : la photo, s'il ne la montre plus,
  //    quitte la séance — y compris celle qu'il n'avait pas encore prise.
  for (const cle of r.retraits) {
    s.retraits = s.retraits.filter((c) => c !== cle);
    const e = trouver(cle);
    if (!e || r.liste.includes(cle)) continue;
    aEffacer.push(...fichiersDe(e));
    s.photos = s.photos.filter((p) => p !== e);
    enterrer(s, cle);
  }
  // Un retrait qui ne désigne plus rien n'a plus rien à attendre.
  s.retraits = s.retraits.filter((c) => s.photos.some((p) => p.cle === c));

  aEffacer.push(...oublierLesPerimees(s, maintenant));
  s.max = r.max;
  return {
    aEffacer,
    manquantes: s.photos.filter((p) => p.etat === "listee" && !p.vignette).map((p) => p.cle),
  };
}

/**
 * La vignette d'une photo de l'écran, envoyée par lui. Posée seulement si la
 * photo est toujours dans sa liste ; sinon, le fichier neuf est à jeter.
 */
export function poserVignette(
  s: SeanceRelaisPhoto,
  cle: string,
  chemin: string,
): { aEffacer: string[]; posee: boolean } {
  const e = s.photos.find((p) => p.cle === cle && p.etat === "listee");
  if (!e) return { aEffacer: [chemin], posee: false };
  const ancienne = e.vignette;
  e.vignette = chemin;
  return { aEffacer: ancienne && ancienne !== chemin ? [ancienne] : [], posee: true };
}

/** La photo entière qu'un écran peut prendre sous cette clé, ou null. */
export function photoAPrendre(s: SeanceRelaisPhoto, cle: string): string | null {
  const e = s.photos.find((p) => p.cle === cle);
  return e && e.etat === "deposee" && !s.retraits.includes(cle) ? e.photo : null;
}

/** La vignette que le téléphone peut voir sous cette clé, ou null. */
export function vignetteAMontrer(s: SeanceRelaisPhoto, cle: string, maintenant: number): string | null {
  const e = s.photos.find((p) => p.cle === cle);
  return e && !s.retraits.includes(cle) && !perimee(e, maintenant) ? e.vignette : null;
}

/** Ce que l'écran lit à chaque passage (GET /ia/relais/ecran). */
export function vuePourLEcran(s: SeanceRelaisPhoto, maintenant: number) {
  return {
    telephone: s.telephone !== null,
    max: s.max,
    liste: s.photos
      .filter((p) => p.etat === "listee")
      .map((p) => ({ cle: p.cle, vignette: p.vignette !== null })),
    // Les photos en route, dans l'ordre du choix : prêtes à prendre, ou
    // seulement annoncées. Celles que le client a retirées n'y sont plus.
    arrivees: s.photos
      .filter(
        (p) =>
          (p.etat === "deposee" || p.etat === "annoncee") &&
          !perimee(p, maintenant) &&
          !s.retraits.includes(p.cle),
      )
      .map((p) => ({ cle: p.cle, pret: p.etat === "deposee" })),
    retraits: [...s.retraits],
  };
}

/** Ce que le téléphone lit (GET /ia/relais/:code/seance) : la liste, sans rien de ce qu'il a retiré. */
export function vuePourLeTelephone(s: SeanceRelaisPhoto, maintenant: number) {
  return {
    version: s.version,
    max: s.max,
    photos: s.photos
      .filter((p) => !s.retraits.includes(p.cle) && !perimee(p, maintenant))
      .map((p) => ({ cle: p.cle, origine: p.origine, etat: p.etat, vignette: p.vignette !== null })),
    refus: [...s.refus],
  };
}
