/**
 * Le relais de photo : du téléphone du client à l'écran qui crée l'affiche.
 *
 * Au marché de Noël, l'affiche tirée d'une photo se vend sur la tablette du
 * stand — mais la photo, elle, est dans le téléphone du client. La tablette
 * affiche donc un code (un QR et une adresse courte, /photo/K7M2QX), le client
 * y envoie sa photo depuis son téléphone, et la tablette la récupère toute
 * seule, comme si elle avait été choisie sur place.
 *
 * Depuis le 21/11, le site aussi (Alexandra : « tu peux mettre le module de
 * qr code pour envoyer une image sur le site classique aussi pas que en mode
 * stand ») : le client qui crée son affiche sur un ordinateur a, lui aussi,
 * ses photos dans son téléphone. Un relais a donc une ORIGINE : « stand »
 * (ouvert avec le code d'un stand, `stand_id` renseigné) ou « site » (ouvert
 * sans code, `stand_id` nul). Une fois ouvert, il marche exactement pareil.
 *
 * TROIS ACTEURS, TROIS DROITS DIFFÉRENTS :
 *
 *   - OUVRIR un relais. La tablette présente le code d'un stand OUVERT, le
 *     même que celui qui enregistre les ventes (salon.ts) ; un code faux ou
 *     un stand fermé est refusé comme avant. Le site, lui, n'en présente
 *     aucun — et alors n'importe quel visiteur pourrait se fabriquer des
 *     boîtes de dépôt sur notre disque. D'où deux garde-fous propres au site :
 *     un frein par adresse IP plus serré que celui des tablettes, et un
 *     plafond de relais « site » ouverts EN MÊME TEMPS, toutes adresses
 *     confondues, qui borne ce qu'un script réparti sur mille adresses peut
 *     occuper. Un relais vide ne coûte qu'une ligne ; une photo n'y entre
 *     qu'aux conditions de tout dépôt (ci-dessous) et n'y survit pas au code.
 *   - DÉPOSER une photo se fait avec le seul code court : c'est tout l'intérêt,
 *     le client le scanne ou le tape. Ce code ne permet QUE d'envoyer, jamais
 *     de voir ce qui a été envoyé. D'où les freins par adresse IP, le poids
 *     borné et la photo ré-encodée, exactement comme sur la boutique.
 *   - RÉCUPÉRER la photo exige le jeton long remis à l'écran (tablette ou
 *     page du site) à l'ouverture, qui ne s'affiche nulle part. Un code court
 *     deviné ou aperçu par-dessus l'épaule ne donne accès au visage de
 *     personne.
 *
 * La photo d'un client est une donnée personnelle, et c'est souvent un
 * visage : elle quitte le serveur dès que la tablette a CONFIRMÉ l'avoir
 * reçue, et au plus tard à l'expiration du code. Pas au moment où elle part :
 * une coupure du wifi pendant le transfert la perdait alors sans que personne
 * le sache. Le ménage passe toutes les minutes, et la purge des photos de
 * visiteurs (ia.ts, toutes les heures) rattrape ce qui aurait pu lui
 * échapper.
 *
 * Les sessions vivent EN BASE (table ia_relais_photo) : l'API redémarre à
 * chaque mise en ligne, et un relais tenu en mémoire se perdrait entre le
 * moment où la tablette montre le code et celui où le client envoie sa photo.
 * Les freins par IP, eux, restent en mémoire, comme ceux de /ia/generer : les
 * perdre à un redémarrage ne coûte rien.
 *
 * LA SÉANCE SYNCHRONISÉE (02/12, Alexandra : « on doit pouvoir synchroniser
 * le site avec le tel, sur le tel on choisit toutes les photos qu'on veut et
 * ça les ajoute sur la tablette, si on en supprime une ça la supp de la
 * tablette, etc. »). Un écran d'aujourd'hui ouvre son relais avec
 * X-Relais-Seance: 1 : le relais porte alors une séance (colonne `seance`,
 * calculs dans ia-relais-seance.ts) — la liste des photos, la même des deux
 * côtés, le temps du code. Sur le téléphone, plusieurs photos d'un coup, et
 * une croix sur chacune ; sur l'écran, ce qu'il en fait (affiche, montage,
 * croix) revient au téléphone. L'écran fait foi, le serveur fait la boîte
 * aux lettres. Le relais d'avant (une photo à la fois, `photo_path`) reste
 * servi tel quel aux écrans dont la page date d'avant le 02/12 — la tablette
 * d'un stand ne se recharge pas d'elle-même.
 *
 * La confidentialité y gagne un QUATRIÈME acteur : le téléphone RELIÉ. Voir
 * la liste exige plus que le code court, qui ne fait toujours qu'envoyer :
 * le premier téléphone qui ouvre la page du code reçoit un jeton long
 * (X-Relais-Telephone), gardé dans ce téléphone, et lui seul voit les
 * vignettes de la séance et peut en retirer. Un autre téléphone qui tape le
 * même code — aperçu par-dessus une épaule — est refusé : la tablette donne
 * un « Nouveau code » pour en relier un autre.
 */
import type { Context, Hono, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { and, asc, eq, gt, isNotNull, isNull, lt, lte, sql as raw } from "drizzle-orm";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { db, schema } from "./db/client.js";
import {
  IA_DIR,
  PHOTO_MAX_OCTETS,
  PREFIXE_RELAIS,
  balayerPhotosRelayees,
  cheminDisque,
  ipDeLaRequete,
  murPhotosMax,
  normaliserPhoto,
} from "./ia.js";
import { ALPHABET, nouveauCode, numeroFourni, standDuNumero } from "./salon.js";
import { standDeLaTablette } from "./stand-tablette.js";
import {
  MAX_PHOTOS_SEANCE,
  annoncer,
  appliquerRapport,
  cleValable,
  deposer,
  fichiersDeLaSeance,
  lireRapport,
  lireSeance,
  nouvelleSeance,
  photoAPrendre,
  poserVignette,
  retirerDuTelephone,
  vignetteAMontrer,
  vuePourLEcran,
  vuePourLeTelephone,
  type SeanceRelaisPhoto,
} from "./ia-relais-seance.js";

const relais = schema.aiPhotoRelays;

/**
 * Un quart d'heure : le temps de sortir son téléphone, de retrouver la photo
 * dans ses albums et de l'envoyer, même sur le réseau saturé d'un marché.
 * Au-delà, le code affiché sur une tablette oubliée resterait une porte ouverte.
 */
const DUREE_MS = 15 * 60_000;

/**
 * Une heure après son expiration, la ligne disparaît. Jusque-là, elle permet
 * de dire au téléphone « ce code a expiré, demandez-en un autre » plutôt que
 * « code inconnu », qui laisse croire à une faute de frappe.
 */
const GARDE_APRES_EXPIRATION_MS = 60 * 60_000;

/**
 * Relais ouverts en même temps par un même stand. Deux tablettes, une
 * vendeuse qui redemande un code : cinq suffisent. Au-delà, les plus anciens
 * sont fermés — un code de stand qui aurait fuité ne sert pas à remplir le
 * disque.
 */
const RELAIS_PAR_STAND = 5;

/**
 * Relais « site » (sans stand) ouverts en même temps, tous visiteurs
 * confondus (21/11). Un client garde son code un quart d'heure au plus ;
 * soixante clients qui envoient leur photo dans le même quart d'heure, la
 * boutique ne les a jamais vus. Au-delà, le site répond « patientez » :
 * c'est un script, ou une affluence qui supporte d'attendre une minute. Les
 * relais des stands n'y comptent pas — la tablette du marché ne doit jamais
 * être bloquée par ce qui se passe sur le site — et ceux du site ne comptent
 * pas dans le plafond d'un stand.
 */
const RELAIS_SITE_EN_MEME_TEMPS = 60;

/**
 * Photos acceptées sur un même code. Se tromper de photo, puis d'une autre
 * encore, arrive ; en envoyer dix de suite, non.
 */
const ENVOIS_PAR_RELAIS = 10;

/**
 * Photos acceptées sur une séance synchronisée (02/12) : neuf d'un coup pour
 * un montage, puis en changer, en retirer, en remettre. Quarante laissent de
 * quoi hésiter, pas de quoi remplir un disque.
 */
const ENVOIS_PAR_SEANCE = 40;

/** Le grand côté d'une vignette de la liste du téléphone : trois par ligne, nettes sur un écran dense. */
const COTE_VIGNETTE = 360;
/** Une vignette envoyée par l'écran : quelques dizaines de Ko ; au-delà, ce n'en est pas une. */
const VIGNETTE_MAX_OCTETS = 1024 * 1024;

/** L'adresse publique du site, comme dans les courriers (courriers.ts). */
const ORIGINE =
  (process.env.PUBLIC_ORIGIN ?? "").replace(/\/+$/, "") || "http://localhost:8080";

/* -------------------------------------------------------------------------- */
/*  Freins par adresse IP                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Un frein simple : au plus `max` passages par `fenetreMs` pour une même
 * clé, en mémoire (un seul process API, comme l'anti-bruteforce du login).
 *
 * Les seuils sont larges pour une personne — un client envoie une photo, deux
 * s'il s'est trompé — et étroits pour un script. Au marché, plusieurs
 * téléphones peuvent partager la même adresse IP chez leur opérateur : c'est
 * pour eux que les seuils ne descendent pas plus bas.
 */
export function frein(max: number, fenetreMs: number) {
  const passages = new Map<string, number[]>();
  return (cle: string): boolean => {
    const maintenant = Date.now();
    const recents = (passages.get(cle) ?? []).filter((t) => maintenant - t < fenetreMs);
    recents.push(maintenant);
    passages.set(cle, recents);
    // La Map ne doit pas grandir sans fin : on la vide des clés inactives.
    if (passages.size > 5000)
      for (const [k, v] of passages)
        if (!v.some((t) => maintenant - t < fenetreMs)) passages.delete(k);
    return recents.length > max;
  };
}

/** Ouvertures de relais : une tablette en demande une par client. */
const ouverturesDepassees = frein(20, 10 * 60_000);
/**
 * Ouvertures SANS code de stand, depuis le site (21/11), en plus du frein
 * ci-dessus. Un client en demande une, deux s'il laisse le code expirer ou
 * change d'avis ; six en dix minutes, c'est déjà beaucoup pour une personne,
 * et une tablette, elle, présente son code et n'y est pas soumise.
 */
const ouverturesSiteDepassees = frein(6, 10 * 60_000);
/**
 * Consultations d'un code par le téléphone. C'est aussi ce qui rend vaine
 * toute tentative de deviner un code : trente essais sur un milliard de codes
 * possibles, toutes les cinq minutes.
 */
const consultationsDepassees = frein(30, 5 * 60_000);
/** Envois de photo : le plus coûteux (décodage, ré-encodage), le plus serré. */
const envoisDepasses = frein(10, 10 * 60_000);

/**
 * Un frein qui ne compte que les ÉCHECS (02/12). Le téléphone relié passe
 * voir sa séance toutes les deux secondes : ces passages-là ne doivent pas
 * l'user, ni celui des autres téléphones du marché qui sortent par la même
 * adresse. Un code faux, un jeton faux, si — c'est ce que ferait quelqu'un
 * qui cherche à deviner. `bloque` ne compte rien : il dit seulement si
 * l'adresse a déjà trop échoué, AVANT toute lecture de la base.
 */
export function freinDesEchecs(max: number, fenetreMs: number) {
  const echecs = new Map<string, number[]>();
  const recents = (cle: string, maintenant: number) =>
    (echecs.get(cle) ?? []).filter((t) => maintenant - t < fenetreMs);
  return {
    bloque: (cle: string): boolean => recents(cle, Date.now()).length >= max,
    compter(cle: string): void {
      const maintenant = Date.now();
      echecs.set(cle, [...recents(cle, maintenant), maintenant]);
      if (echecs.size > 5000)
        for (const [k, v] of echecs)
          if (!v.some((t) => maintenant - t < fenetreMs)) echecs.delete(k);
    },
  };
}

/** Codes faux et jetons de téléphone faux, par adresse : le seuil des consultations. */
const echecsTelephone = freinDesEchecs(30, 5 * 60_000);
/**
 * Passages du téléphone relié sur SA séance (par relais, pas par adresse) :
 * un toutes les deux secondes, plus ses vignettes et ses croix. Ne borne
 * qu'une page qui s'emballerait.
 */
const appelsSeanceDepasses = frein(600, 5 * 60_000);
/**
 * Envois d'un téléphone relié, par adresse (02/12) : neuf photos d'un coup,
 * puis d'autres, et plusieurs clients du marché derrière la même adresse de
 * leur opérateur. Plus large que le frein d'avant (une photo à la fois), et
 * réservé à qui présente son jeton — que seul un code valable donne.
 */
const envoisSeanceDepasses = frein(120, 10 * 60_000);
/** Vignettes envoyées par un écran, par relais : neuf photos, renvoyées au besoin. */
const vignettesEcranDepassees = frein(80, 15 * 60_000);

/* -------------------------------------------------------------------------- */
/*  Outils                                                                    */
/* -------------------------------------------------------------------------- */

/** Empreinte du jeton de la tablette : la base ne garde jamais le jeton. */
function empreinte(jeton: string): string {
  return createHash("sha256").update(jeton).digest("hex");
}

/**
 * Le code court tel qu'il a été tapé, remis au propre — ou null s'il ne peut
 * pas en être un. Majuscules : « k7m2qx » tapé sur un téléphone est le même
 * code. Un code impossible (lettre ambiguë, mauvaise longueur) ne coûte
 * aucune requête en base.
 */
function codePropre(brut: string | undefined): string | null {
  const code = String(brut ?? "").trim().toUpperCase();
  return code.length === 6 && [...code].every((ch) => ALPHABET.includes(ch))
    ? code
    : null;
}

/** D'où vient un relais : la tablette d'un stand, ou le site (21/11). */
export type OrigineRelais = "stand" | "site";

/**
 * Le chemin d'une ouverture, d'après ce que porte la requête (21/11).
 *
 * « site » seulement quand AUCUN numéro de stand n'accompagne la requête
 * (en-tête X-Stand, 30/11 : il remplace le code du stand, supprimé —
 * Alexandra : « enlever le système de code de stand, c'est chiant et
 * inutile ! »). Un en-tête présent mais vide, ou qui ne désigne aucun stand
 * ouvert, reste sur le chemin du stand et y est refusé (403) : la tablette ne
 * doit pas glisser en silence vers les règles du site — elle y serait
 * freinée au sixième client.
 *
 * La valeur telle que Hono la rend : `undefined` quand l'en-tête est absent,
 * une chaîne (même vide) quand il est là.
 */
export function origineDeLOuverture(numeroEnEntete: string | undefined): OrigineRelais {
  return numeroEnEntete === undefined ? "site" : "stand";
}

/** Secondes restantes avant l'expiration, jamais négatives. */
function resteSecondes(expireA: Date): number {
  return Math.max(0, Math.round((expireA.getTime() - Date.now()) / 1000));
}

async function effacerFichier(relatif: string | null | undefined): Promise<void> {
  const chemin = cheminDisque(relatif);
  if (!chemin) return;
  try {
    await rm(chemin, { force: true });
  } catch (e) {
    console.error("[relais photo] suppression impossible de " + relatif + " :", e);
  }
}

/** Le relais de la tablette qui présente ce jeton. */
async function relaisDuJeton(c: Context) {
  const jeton = String(c.req.header("x-relais-jeton") ?? "").trim();
  if (!jeton) return undefined;
  const [ligne] = await db
    .select()
    .from(relais)
    .where(eq(relais.jetonHash, empreinte(jeton)));
  return ligne;
}

/**
 * Ferme un relais : la photo en attente est effacée, et le code expire tout
 * de suite. La ligne reste jusqu'au ménage, pour que le téléphone lise
 * « code expiré » et non « code inconnu ».
 *
 * Sa séance synchronisée (02/12) part avec lui : photos et vignettes
 * effacées, la séance vidée. Lue SOUS VERROU : une photo déposée à l'instant
 * ne reste pas sur le disque sans que rien ne la désigne plus.
 */
async function fermerRelais(ligne: { id: number; photoPath: string | null }): Promise<void> {
  const aEffacer = await db.transaction(async (tx) => {
    const [verrou] = await tx
      .select({ photoPath: relais.photoPath, seance: relais.seance })
      .from(relais)
      .where(eq(relais.id, ligne.id))
      .for("update");
    await tx
      .update(relais)
      .set({ photoPath: null, seance: null, expiresAt: raw`least(${relais.expiresAt}, now())` })
      .where(eq(relais.id, ligne.id));
    const seance = lireSeance(verrou?.seance);
    return [verrou?.photoPath ?? ligne.photoPath, ...(seance ? fichiersDeLaSeance(seance) : [])];
  });
  for (const f of aEffacer) await effacerFichier(f);
}

/**
 * La vignette d'une photo pour la liste du téléphone (02/12) : petite,
 * décodée puis ré-encodée par sharp comme toute image qui arrive ici — rien
 * de ce que portait le fichier ne la suit, position GPS comprise. Null si ce
 * n'est pas une image.
 */
async function fabriquerVignette(brut: Buffer): Promise<Buffer | null> {
  try {
    const meta = await sharp(brut).metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) return null;
    return await sharp(brut)
      .rotate()
      .resize({ width: COTE_VIGNETTE, height: COTE_VIGNETTE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 78 })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Pourquoi une séance n'a pas pu être lue ou changée. */
type RefusSeance = "inconnu" | "expire" | "simple";

/**
 * Change la séance d'un relais SOUS LE VERROU de sa ligne (02/12) : le
 * téléphone qui dépose, celui qui retire, l'écran qui rapporte — ils peuvent
 * tomber au même instant, et aucun ne doit écraser ce que l'autre vient
 * d'écrire. La version n'augmente que si quelque chose a changé ; les
 * fichiers que la modification libère sont effacés une fois le verrou rendu.
 */
async function modifierSeance<T>(
  id: number,
  modifier: (
    s: SeanceRelaisPhoto,
    maintenant: number,
  ) => { resultat: T; aEffacer?: (string | null | undefined)[] },
): Promise<{ resultat: T } | { refus: RefusSeance }> {
  const issue = await db.transaction(async (tx) => {
    const [ligne] = await tx
      .select({ seance: relais.seance, expiresAt: relais.expiresAt })
      .from(relais)
      .where(eq(relais.id, id))
      .for("update");
    if (!ligne) return { refus: "inconnu" as const };
    if (ligne.expiresAt.getTime() <= Date.now()) return { refus: "expire" as const };
    const s = lireSeance(ligne.seance);
    if (!s) return { refus: "simple" as const };
    const avant = JSON.stringify(s);
    const { resultat, aEffacer = [] } = modifier(s, Date.now());
    if (JSON.stringify(s) !== avant) {
      s.version++;
      await tx.update(relais).set({ seance: s }).where(eq(relais.id, id));
    }
    return { resultat, aEffacer };
  });
  if ("refus" in issue) return issue;
  for (const f of issue.aEffacer) await effacerFichier(f);
  return { resultat: issue.resultat };
}

/** La réponse d'une séance qui ne peut pas servir. */
function refusDeSeance(c: Context, refus: RefusSeance, origine?: OrigineRelais) {
  if (refus === "expire") return c.json({ error: "Ce code a expiré.", origine }, 410);
  if (refus === "simple")
    return c.json({ error: "Ce code envoie une photo à la fois.", simple: true, origine }, 409);
  return c.json({ error: "Code inconnu." }, 404);
}

type LigneRelais = typeof relais.$inferSelect;

/**
 * Le relais du code, pour le téléphone RELIÉ qui présente son jeton
 * (X-Relais-Telephone, 02/12) : la ligne et sa séance, ou la réponse d'erreur
 * toute prête. Un code faux ou un jeton faux comptent comme des échecs de
 * l'adresse ; les passages du bon téléphone, non (freinDesEchecs).
 */
async function seanceDuTelephone(
  c: Context,
): Promise<{ ligne: LigneRelais; seance: SeanceRelaisPhoto } | Response> {
  const ip = ipDeLaRequete(c);
  if (echecsTelephone.bloque(ip))
    return c.json({ error: "Trop d'essais d'affilée. Patientez quelques minutes." }, 429);
  const code = codePropre(c.req.param("code"));
  const [ligne] = code ? await db.select().from(relais).where(eq(relais.code, code)) : [];
  if (!ligne) {
    echecsTelephone.compter(ip);
    return c.json({ error: "Code inconnu." }, 404);
  }
  const origine: OrigineRelais = ligne.standId === null ? "site" : "stand";
  if (ligne.expiresAt.getTime() <= Date.now())
    return c.json({ error: "Ce code a expiré.", origine }, 410);
  const seance = lireSeance(ligne.seance);
  if (!seance) return refusDeSeance(c, "simple", origine);
  const jeton = String(c.req.header("x-relais-telephone") ?? "").trim();
  if (!jeton || !seance.telephone || empreinte(jeton) !== seance.telephone) {
    echecsTelephone.compter(ip);
    return c.json({ error: "Ce code est relié à un autre téléphone.", autre: true, origine }, 403);
  }
  if (appelsSeanceDepasses(String(ligne.id)))
    return c.json({ error: "Trop d'appels d'affilée. Patientez un instant." }, 429);
  return { ligne, seance };
}

/** Une image du disque, pour l'écran ou le téléphone relié : jamais en cache, jamais devinée. */
async function servirImage(c: Context, relatif: string | null): Promise<Response> {
  const chemin = cheminDisque(relatif);
  if (!chemin) return c.json({ error: "Photo introuvable." }, 404);
  try {
    const donnees = await readFile(chemin);
    return c.body(new Uint8Array(donnees), 200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  } catch {
    // Effacée entre-temps (retirée, prise, ménage) : l'appelant repassera.
    return c.json({ error: "Photo introuvable." }, 404);
  }
}

/**
 * Le ménage : photos des codes expirés effacées, lignes anciennes
 * supprimées, puis tout fichier « relais-* » plus vieux qu'une session —
 * qu'un arrêt de l'API au mauvais moment aurait laissé derrière lui. C'est
 * aussi le filet d'une confirmation de la tablette perdue en route : la photo
 * ne survit pas à son code.
 *
 * Ne lève jamais : c'est un travailleur de fond, une erreur ici ne doit pas
 * emporter sa minuterie.
 */
export async function menageDuRelais(): Promise<void> {
  try {
    const echus = await db
      .select({ id: relais.id, photoPath: relais.photoPath })
      .from(relais)
      .where(and(lte(relais.expiresAt, new Date()), isNotNull(relais.photoPath)));
    for (const ligne of echus) {
      await db
        .update(relais)
        .set({ photoPath: null })
        .where(and(eq(relais.id, ligne.id), eq(relais.photoPath, ligne.photoPath!)));
      await effacerFichier(ligne.photoPath);
    }
    // Les séances synchronisées échues (02/12) : leurs photos et vignettes,
    // effacées avec la séance (fermerRelais, sous verrou).
    const seancesEchues = await db
      .select({ id: relais.id })
      .from(relais)
      .where(and(lte(relais.expiresAt, new Date()), isNotNull(relais.seance)));
    for (const { id } of seancesEchues) await fermerRelais({ id, photoPath: null });
    await db
      .delete(relais)
      .where(lt(relais.expiresAt, new Date(Date.now() - GARDE_APRES_EXPIRATION_MS)));
    // Cinq minutes de marge au-delà d'une session : une photo déposée à la
    // dernière seconde d'un code n'est pas effacée sous le nez de la tablette.
    await balayerPhotosRelayees(DUREE_MS + 5 * 60_000);
  } catch (e) {
    console.error("[relais photo] ménage interrompu :", e);
  }
}

let minuterie: ReturnType<typeof setInterval> | null = null;

/**
 * Le ménage tourne une fois au démarrage — ce qu'un arrêt a pu laisser —,
 * puis toutes les minutes : une photo ne survit donc guère plus d'une minute
 * à son code. `unref()` évite que la minuterie retienne le processus au
 * moment de l'arrêter.
 */
export function demarrerMenageRelais(): void {
  if (minuterie) return;
  void menageDuRelais();
  minuterie = setInterval(() => void menageDuRelais(), 60_000);
  minuterie.unref?.();
}

/* -------------------------------------------------------------------------- */
/*  Routes                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Inscrit un relais neuf et renvoie son code, ou null si aucun code libre n'a
 * pu être tiré. `standId` nul : un relais du site. Un code déjà pris est
 * retiré au sort : un milliard de possibilités pour quelques codes en vie, la
 * boucle ne fait jamais qu'un tour.
 */
async function inscrireRelais(
  executant: Pick<typeof db, "insert">,
  standId: number | null,
  jeton: string,
  expireA: Date,
  seance: SeanceRelaisPhoto | null,
): Promise<string | null> {
  for (let essai = 0; essai < 12; essai++) {
    const code = nouveauCode();
    const [ligne] = await executant
      .insert(relais)
      .values({ code, jetonHash: empreinte(jeton), standId, expiresAt: expireA, seance })
      .onConflictDoNothing()
      .returning({ id: relais.id });
    if (ligne) return code;
  }
  return null;
}

/**
 * Dépose une photo du téléphone dans la séance du relais `id` (02/12), sous
 * sa clé : la photo déjà ré-encodée et sa vignette écrites sur le disque,
 * puis inscrites SOUS VERROU — l'écran a pu fermer, le code expirer, le
 * client la retirer pendant qu'elle montait. Les fichiers d'un dépôt qui n'a
 * pas lieu sont effacés aussitôt.
 */
async function deposerDansLaSeance(
  id: number,
  cle: string,
  donnees: Buffer,
): Promise<"ajoutee" | "deja" | "retiree" | "trop" | "expire"> {
  const vignette = await fabriquerVignette(donnees);
  const nom = `${PREFIXE_RELAIS}${randomUUID()}.jpg`;
  const nomVignette = vignette ? `${PREFIXE_RELAIS}${randomUUID()}-v.jpg` : null;
  await writeFile(resolve(IA_DIR, nom), donnees);
  if (vignette && nomVignette) await writeFile(resolve(IA_DIR, nomVignette), vignette);
  const issue = await db.transaction(async (tx) => {
    const [verrou] = await tx
      .select({ envois: relais.envois, expiresAt: relais.expiresAt, seance: relais.seance })
      .from(relais)
      .where(eq(relais.id, id))
      .for("update");
    const s = lireSeance(verrou?.seance);
    if (!verrou || !s || verrou.expiresAt.getTime() <= Date.now()) return "expire" as const;
    if (verrou.envois >= ENVOIS_PAR_SEANCE) return "trop" as const;
    const r = deposer(s, cle, `ia/${nom}`, nomVignette ? `ia/${nomVignette}` : null, Date.now());
    if (r !== "ajoutee") return r;
    s.version++;
    await tx
      .update(relais)
      .set({ seance: s, envois: raw`${relais.envois} + 1`, recueAt: new Date() })
      .where(eq(relais.id, id));
    return r;
  });
  if (issue !== "ajoutee") {
    await effacerFichier(`ia/${nom}`);
    await effacerFichier(nomVignette ? `ia/${nomVignette}` : null);
  }
  return issue;
}

/**
 * Réglages des routes. Seuls les essais s'en servent (21/11) : atteindre le
 * plafond du site avec ses soixante relais demanderait autant de lignes
 * fabriquées à la main.
 */
export type ReglagesRelais = {
  /** Relais « site » ouverts en même temps (RELAIS_SITE_EN_MEME_TEMPS). */
  plafondSite?: number;
};

export function mountRelaisPhotoRoutes(app: Hono, reglages: ReglagesRelais = {}): void {
  const plafondSite = reglages.plafondSite ?? RELAIS_SITE_EN_MEME_TEMPS;

  /* ----------------------- tablette ou page du site ----------------------- */

  /**
   * Ouvre un relais. En-tête X-Stand (30/11, à la place du code du stand) :
   * le numéro d'un stand ouvert, pour la tablette. Sans cet en-tête, un
   * relais du site (21/11), sous ses garde-fous propres
   * (frein par IP plus serré, plafond global).
   *
   * Renvoie le code court, l'adresse à ouvrir sur le téléphone, le jeton de
   * l'écran, la durée de validité et l'origine du relais. `resteSecondes`
   * plutôt qu'une heure d'expiration seule : l'horloge d'une tablette n'est
   * pas toujours à l'heure, un compte à rebours ne dépend pas d'elle.
   *
   * X-Relais-Seance: 1 (02/12) : l'écran tient la séance synchronisée — le
   * relais en porte une, vide. Sans cet en-tête, l'écran d'avant, une photo
   * à la fois, comme toujours.
   */
  app.post("/ia/relais", async (c) => {
    const ip = ipDeLaRequete(c);
    const origine = origineDeLOuverture(c.req.header("x-stand"));
    const seance = c.req.header("x-relais-seance") === "1" ? nouvelleSeance() : null;
    // Le maximum de photos par mur réglé au BO (02/12, « bloquer ») : la
    // séance n'en annonce pas plus au téléphone, dès sa création.
    if (seance) seance.max = Math.min(seance.max, await murPhotosMax());
    // Chaque chemin n'use QUE son frein (relecture du 21/11) : les demandes
    // du site, même refusées, ne doivent pas entamer celui de la tablette du
    // stand quand elles sortent par la même adresse (wifi, partage 4G).
    if (origine === "stand" ? ouverturesDepassees(ip) : ouverturesSiteDepassees(ip))
      return c.json({ error: "Trop de codes demandés d'affilée. Patientez quelques minutes." }, 429);
    const jeton = randomBytes(32).toString("base64url");
    const expireA = new Date(Date.now() + DUREE_MS);
    let code: string | null;

    // 02/12, Alexandra : « enlève cette vérification Tablette non reconnue » :
    // une tablette dont le stand n'est pas reconnu obtient quand même un code,
    // comme une page du site (sans stand rattaché), au lieu d'un refus.
    const stand = origine === "stand" ? ((await standDeLaTablette(c)) ?? null) : null;
    if (stand) {
      if (!stand.ouvert) return c.json({ error: "Le stand est fermé." }, 403);

      // Les plus anciens relais encore valables de ce stand sont fermés au-delà
      // du plafond : c'est le plus récent que la vendeuse montre au client.
      const ouverts = await db
        .select({ id: relais.id, photoPath: relais.photoPath })
        .from(relais)
        .where(and(eq(relais.standId, stand.id), gt(relais.expiresAt, new Date())))
        .orderBy(asc(relais.createdAt));
      for (const vieux of ouverts.slice(0, Math.max(0, ouverts.length - (RELAIS_PAR_STAND - 1))))
        await fermerRelais(vieux);

      code = await inscrireRelais(db, stand.id, jeton, expireA, seance);
    } else {
      // Une page d'un AUTRE site ne peut pas ouvrir de relais depuis le
      // navigateur de ses visiteurs (relecture du 21/11) : sans en-tête
      // propre, sa requête part sans pré-vérification et remplirait le
      // plafond. Le navigateur pose Sec-Fetch-Site, aucune page ne l'écrit.
      if (String(c.req.header("sec-fetch-site") ?? "").toLowerCase() === "cross-site")
        return c.json({ error: "Demande refusée." }, 403);
      // Plafond déjà atteint : réponse tout de suite, sans prendre le verrou
      // ni garder une connexion de la base en attente.
      const [avant] = await db
        .select({ n: raw<number>`count(*)::int` })
        .from(relais)
        .where(and(isNull(relais.standId), gt(relais.expiresAt, new Date())));
      if ((avant?.n ?? 0) >= plafondSite)
        return c.json({ error: "Trop de codes en cours. Patientez quelques minutes." }, 429);
      // Compter puis inscrire SOUS UN MÊME VERROU : deux visiteurs qui
      // demandent un code au même instant liraient sinon le même compte, et
      // le plafond se franchirait d'autant. Le verrou est rendu au COMMIT ;
      // les tablettes ne le prennent jamais.
      const issue = await db.transaction(async (tx) => {
        await tx.execute(raw`select pg_advisory_xact_lock(hashtext(${"relais-photo-site"}))`);
        const [compte] = await tx
          .select({ n: raw<number>`count(*)::int` })
          .from(relais)
          .where(and(isNull(relais.standId), gt(relais.expiresAt, new Date())));
        if ((compte?.n ?? 0) >= plafondSite) return { plein: true as const };
        return { code: await inscrireRelais(tx, null, jeton, expireA, seance) };
      });
      if ("plein" in issue)
        return c.json({ error: "Trop de codes en cours. Patientez quelques minutes." }, 429);
      code = issue.code;
    }

    if (!code) return c.json({ error: "Impossible de tirer un code libre. Réessayez." }, 500);
    const chemin = `/photo/${code}`;
    return c.json(
      {
        code,
        jeton,
        chemin,
        // L'adresse telle que l'API la connaît. L'écran lui préfère la
        // sienne (le site qu'il affiche) : c'est celle que le téléphone
        // est sûr de joindre, tunnel de test compris.
        adresse: `${ORIGINE}${chemin}`,
        expireA: expireA.toISOString(),
        resteSecondes: resteSecondes(expireA),
        origine,
        synchro: seance !== null,
      },
      201,
    );
  });

  /**
   * La tablette vient chercher la photo. En-tête X-Relais-Jeton.
   *
   * 204 tant que rien n'est arrivé, la photo en JPEG quand elle est là, 410
   * quand le code a expiré. La photo RESTE sur le serveur après être partie :
   * elle n'en est effacée que lorsque la tablette confirme l'avoir reçue
   * entière (POST /ia/relais/recue). Une réponse perdue en route — le wifi
   * d'un marché coupe sans prévenir — est ainsi resservie au passage suivant,
   * au lieu d'emporter la photo avec elle.
   *
   * X-Relais-Envoi numérote la photo servie : c'est ce numéro que la tablette
   * confirme, pour qu'une confirmation n'efface jamais une photo plus récente
   * que celle qu'elle a reçue. Le temps restant voyage dans X-Relais-Reste,
   * pour que le compte à rebours de la tablette ne dérive pas.
   *
   * Seule une tablette qui ANNONCE sa confirmation (X-Relais-Confirmation: 1)
   * voit la photo rester après l'envoi. Les autres la reçoivent à l'ancienne,
   * effacée au moment où elle part : une page ouverte avant la mise en ligne
   * de la confirmation garde son ancien code tant qu'on ne la recharge pas.
   * Resservie à chaque passage, un quart d'heure durant, la même photo y
   * repartait chaque fois vers /ia/photo — autant de copies du visage sur le
   * disque — et l'aperçu repartait de zéro toutes les secondes et demie.
   */
  app.get("/ia/relais", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
    if (ligne.expiresAt.getTime() <= Date.now()) {
      await fermerRelais(ligne);
      return c.json({ error: "Ce code a expiré." }, 410);
    }
    const entetes = {
      "Cache-Control": "private, no-store",
      "X-Relais-Reste": String(resteSecondes(ligne.expiresAt)),
    };
    const chemin = cheminDisque(ligne.photoPath);
    if (!chemin) return c.body(null, 204, entetes);

    let donnees: Buffer;
    try {
      donnees = await readFile(chemin);
    } catch {
      // Remplacée par une photo plus récente pendant qu'on la lisait : la
      // suivante sera servie au prochain passage de la tablette.
      return c.body(null, 204, entetes);
    }
    if (c.req.header("X-Relais-Confirmation") !== "1") {
      // La condition sur le chemin compte : si le téléphone a déposé une
      // autre photo entre-temps, c'est elle qui reste en attente, pas un vide.
      await db
        .update(relais)
        .set({ photoPath: null })
        .where(and(eq(relais.id, ligne.id), eq(relais.photoPath, ligne.photoPath!)));
      await effacerFichier(ligne.photoPath);
    }
    return c.body(new Uint8Array(donnees), 200, {
      ...entetes,
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "X-Relais-Envoi": String(ligne.envois),
    });
  });

  /**
   * La tablette confirme avoir reçu la photo n° `envoi` (corps JSON).
   * En-tête X-Relais-Jeton.
   *
   * La photo est alors effacée du serveur — seulement si c'est TOUJOURS
   * celle-là qui attend : si le téléphone en a déposé une autre entre-temps,
   * c'est elle qui compte, et la réponse le dit (`autre: true`) pour que la
   * tablette repasse la chercher au lieu de s'arrêter là.
   *
   * Le code, lui, reste ouvert jusqu'à son échéance : le client qui s'est
   * trompé de photo en renvoie une autre depuis la même page, et la tablette
   * la reçoit quand la vendeuse le lui demande.
   */
  app.post("/ia/relais/recue", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const envoi = Number(b.envoi);
    if (!Number.isInteger(envoi) || envoi < 1)
      return c.json({ error: "Numéro de photo invalide." }, 400);

    // Sous le verrou de la ligne, comme le dépôt : une photo qui arriverait à
    // cet instant attend que la confirmation soit tranchée, et ne peut pas
    // être effacée à la place de celle-ci.
    const { effacee, autre } = await db.transaction(async (tx) => {
      const [verrou] = await tx
        .select({ envois: relais.envois, photoPath: relais.photoPath })
        .from(relais)
        .where(eq(relais.id, ligne.id))
        .for("update");
      if (!verrou?.photoPath) return { effacee: null, autre: false };
      if (verrou.envois !== envoi) return { effacee: null, autre: true };
      await tx.update(relais).set({ photoPath: null }).where(eq(relais.id, ligne.id));
      return { effacee: verrou.photoPath, autre: false };
    });
    await effacerFichier(effacee);
    return c.json({ ok: true, autre });
  });

  /** La tablette renonce (Annuler, Nouveau code, création lancée). */
  app.delete("/ia/relais", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (ligne) await fermerRelais(ligne);
    // Même réponse sans relais : fermer ce qui l'est déjà n'est pas une erreur.
    return c.json({ ok: true });
  });

  /* ------------------- écran : la séance synchronisée (02/12) ------------------ */
  /*
   * Déclarées AVANT /ia/relais/:code : « ecran » n'a pas la forme d'un code
   * (cinq lettres), mais la route du téléphone l'aurait lu comme tel.
   */

  /**
   * L'écran passe voir sa séance, toutes les secondes et demie (en-tête
   * X-Relais-Jeton) : un téléphone est-il relié, quelles photos sont en
   * route (prêtes ou seulement annoncées), lesquelles le client a retirées,
   * et la liste telle que le serveur la connaît — l'écran la renvoie si elle
   * diffère de la sienne. Une lecture seule : aucun passage n'écrit en base.
   */
  app.get("/ia/relais/ecran", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
    if (ligne.expiresAt.getTime() <= Date.now()) {
      await fermerRelais(ligne);
      return c.json({ error: "Ce code a expiré." }, 410);
    }
    const seance = lireSeance(ligne.seance);
    if (!seance) return refusDeSeance(c, "simple");
    return c.json(
      { resteSecondes: resteSecondes(ligne.expiresAt), ...vuePourLEcran(seance, Date.now()) },
      200,
      { "Cache-Control": "private, no-store" },
    );
  });

  /**
   * L'écran prend une photo du téléphone (sa clé), en JPEG. Elle RESTE sur le
   * serveur jusqu'à ce que son rapport dise l'avoir prise : une réponse
   * coupée en route se redemande au passage suivant.
   */
  app.get("/ia/relais/ecran/photo/:cle", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
    if (ligne.expiresAt.getTime() <= Date.now()) return c.json({ error: "Ce code a expiré." }, 410);
    const seance = lireSeance(ligne.seance);
    const cle = c.req.param("cle");
    return servirImage(c, seance && cleValable(cle) ? photoAPrendre(seance, cle) : null);
  });

  /**
   * Le rapport de l'écran (JSON, ia-relais-seance.ts › RapportEcran) : sa
   * liste dans son ordre, les photos prises, refusées, les retraits faits.
   * Les photos prises quittent le serveur (leur vignette reste, pour le
   * téléphone). Renvoie les photos de sa liste qui n'ont pas de vignette :
   * l'écran les envoie une fois un téléphone relié, pas avant.
   */
  app.post("/ia/relais/ecran", async (c) => {
    const ligne = await relaisDuJeton(c);
    if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
    const rapport = lireRapport(await c.req.json().catch(() => null));
    if (!rapport) return c.json({ error: "Rapport illisible." }, 400);
    // L'écran dit combien il prend ; jamais plus que le maximum réglé au BO
    // (02/12), lu à chaque passage : un écran d'avant le réglage ne le
    // dépasse pas.
    rapport.max = Math.min(rapport.max, await murPhotosMax());
    const issue = await modifierSeance(ligne.id, (s, maintenant) => {
      const { aEffacer, manquantes } = appliquerRapport(s, rapport, maintenant);
      return {
        resultat: {
          telephone: s.telephone !== null,
          liste: s.photos.filter((p) => p.etat === "listee").map((p) => p.cle),
          manquantes,
        },
        aEffacer,
      };
    });
    if ("refus" in issue) return refusDeSeance(c, issue.refus);
    return c.json({ ok: true, ...issue.resultat }, 200, { "Cache-Control": "no-store" });
  });

  /**
   * La vignette d'une photo de l'écran (corps : l'image, petite), pour la
   * liste du téléphone. Refusée tant qu'aucun téléphone n'est relié : les
   * photos d'un client ne montent sur le serveur que pour être vues par SON
   * téléphone. Ré-encodée comme tout ce qui arrive (fabriquerVignette).
   */
  app.put(
    "/ia/relais/ecran/vignette/:cle",
    bodyLimit({
      maxSize: VIGNETTE_MAX_OCTETS,
      onError: (c) => c.json({ error: "Vignette trop lourde." }, 413),
    }),
    async (c) => {
      const ligne = await relaisDuJeton(c);
      if (!ligne) return c.json({ error: "Relais inconnu." }, 404);
      if (ligne.expiresAt.getTime() <= Date.now()) return c.json({ error: "Ce code a expiré." }, 410);
      const cle = c.req.param("cle");
      if (!cleValable(cle)) return c.json({ error: "Clé invalide." }, 400);
      if (!lireSeance(ligne.seance)?.telephone)
        return c.json({ error: "Aucun téléphone relié." }, 409);
      if (vignettesEcranDepassees(String(ligne.id)))
        return c.json({ error: "Trop de vignettes d'affilée." }, 429);
      const vignette = await fabriquerVignette(Buffer.from(await c.req.arrayBuffer()));
      if (!vignette) return c.json({ error: "Image illisible." }, 415);
      const chemin = `ia/${PREFIXE_RELAIS}${randomUUID()}-v.jpg`;
      await writeFile(resolve(IA_DIR, chemin.slice(3)), vignette);
      const issue = await modifierSeance(ligne.id, (s) => {
        if (!s.telephone) return { resultat: false, aEffacer: [chemin] };
        const { aEffacer, posee } = poserVignette(s, cle, chemin);
        return { resultat: posee, aEffacer };
      });
      if ("refus" in issue) {
        await effacerFichier(chemin);
        return refusDeSeance(c, issue.refus);
      }
      return c.json({ ok: issue.resultat });
    },
  );

  /* ------------------------------ téléphone ----------------------------- */

  /**
   * Le téléphone vérifie le code avant de proposer l'envoi : un code expiré
   * doit se dire AVANT que le client ait cherché sa photo, pas après.
   *
   * `origine` (21/11) dit au téléphone d'où vient le code, même expiré : « la
   * tablette du stand » n'a pas de sens pour un client qui crée son affiche
   * sur son ordinateur. Ce n'est pas un secret — le code ne permet toujours
   * que d'envoyer —, et un code inconnu ne dit rien de plus qu'avant.
   *
   * `synchro` (02/12) : l'écran tient la séance synchronisée, le téléphone
   * s'y relie (plus bas) ; sinon, c'est un écran d'avant, une photo à la fois.
   */
  app.get("/ia/relais/:code", async (c) => {
    if (consultationsDepassees(ipDeLaRequete(c)))
      return c.json({ error: "Trop d'essais d'affilée. Patientez quelques minutes." }, 429);
    const code = codePropre(c.req.param("code"));
    if (!code) return c.json({ error: "Code inconnu." }, 404);
    const [ligne] = await db.select().from(relais).where(eq(relais.code, code));
    if (!ligne) return c.json({ error: "Code inconnu." }, 404);
    const origine: OrigineRelais = ligne.standId === null ? "site" : "stand";
    if (ligne.expiresAt.getTime() <= Date.now())
      return c.json({ error: "Ce code a expiré.", origine }, 410);
    return c.json(
      {
        resteSecondes: resteSecondes(ligne.expiresAt),
        envois: ligne.envois,
        origine,
        synchro: ligne.seance !== null,
      },
      200,
      { "Cache-Control": "no-store" },
    );
  });

  /* ------------- téléphone : la séance synchronisée (02/12) ------------- */

  /**
   * Le téléphone se RELIE à la séance du code. Le premier reçoit un jeton
   * long, qu'il garde et présente ensuite (X-Relais-Telephone) — lui seul :
   * le même téléphone, page rechargée ou sorti de veille, se représente avec
   * son jeton et retrouve la séance telle quelle ; un autre est refusé (409,
   * `autre`), et la tablette donne un « Nouveau code » pour le relier. La
   * réponse porte déjà la séance : la page s'affiche sans attendre.
   */
  app.post("/ia/relais/:code/seance/telephone", async (c) => {
    const ip = ipDeLaRequete(c);
    if (echecsTelephone.bloque(ip))
      return c.json({ error: "Trop d'essais d'affilée. Patientez quelques minutes." }, 429);
    const code = codePropre(c.req.param("code"));
    const [ligne] = code ? await db.select().from(relais).where(eq(relais.code, code)) : [];
    if (!ligne) {
      echecsTelephone.compter(ip);
      return c.json({ error: "Code inconnu." }, 404);
    }
    const origine: OrigineRelais = ligne.standId === null ? "site" : "stand";
    const presente = String(c.req.header("x-relais-telephone") ?? "").trim();
    const neuf = randomBytes(32).toString("base64url");
    const issue = await modifierSeance(ligne.id, (s, maintenant) => {
      let jeton: string | null = null;
      if (presente && s.telephone === empreinte(presente)) jeton = presente;
      else if (!s.telephone) {
        s.telephone = empreinte(neuf);
        jeton = neuf;
      }
      return { resultat: jeton ? { jeton, ...vuePourLeTelephone(s, maintenant) } : null };
    });
    if ("refus" in issue) return refusDeSeance(c, issue.refus, origine);
    if (!issue.resultat) {
      echecsTelephone.compter(ip);
      return c.json(
        { error: "Ce code est déjà relié à un autre téléphone.", autre: true, origine },
        409,
      );
    }
    return c.json(
      { ...issue.resultat, resteSecondes: resteSecondes(ligne.expiresAt), origine },
      200,
      { "Cache-Control": "no-store" },
    );
  });

  /**
   * La séance vue du téléphone relié, toutes les deux secondes tant que sa
   * page est à l'écran : la liste de l'écran dans son ordre, puis les photos
   * en route, sans celles qu'il a retirées ; les refus de l'écran (plus de 9).
   */
  app.get("/ia/relais/:code/seance", async (c) => {
    const acces = await seanceDuTelephone(c);
    if (acces instanceof Response) return acces;
    return c.json(
      {
        resteSecondes: resteSecondes(acces.ligne.expiresAt),
        ...vuePourLeTelephone(acces.seance, Date.now()),
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  });

  /** La vignette d'une photo de la séance, pour le téléphone relié seulement. */
  app.get("/ia/relais/:code/seance/vignette/:cle", async (c) => {
    const acces = await seanceDuTelephone(c);
    if (acces instanceof Response) return acces;
    const cle = c.req.param("cle");
    return servirImage(c, cleValable(cle) ? vignetteAMontrer(acces.seance, cle, Date.now()) : null);
  });

  /**
   * Le téléphone annonce les photos qu'il vient de choisir, avant de les
   * envoyer une à une (corps : `{ cles }`) : l'écran sait combien arrivent —
   * plusieurs font un montage dès la première —, et l'ordre du choix tient.
   */
  app.post("/ia/relais/:code/seance/lot", async (c) => {
    const acces = await seanceDuTelephone(c);
    if (acces instanceof Response) return acces;
    const b = (await c.req.json().catch(() => null)) as { cles?: unknown } | null;
    const cles = (Array.isArray(b?.cles) ? b.cles : []).filter(cleValable).slice(0, 2 * MAX_PHOTOS_SEANCE);
    if (!cles.length) return c.json({ error: "Aucune photo annoncée." }, 400);
    const issue = await modifierSeance(acces.ligne.id, (s, maintenant) => ({
      resultat: annoncer(s, cles, maintenant),
    }));
    if ("refus" in issue) return refusDeSeance(c, issue.refus);
    if ("refus" in issue.resultat)
      return c.json({ error: "Trop de photos sur ce code : demandez-en un nouveau." }, 429);
    return c.json({ ok: true });
  });

  /**
   * Le téléphone relié envoie une photo de la séance (multipart : « photo »
   * et sa « cle »). Mêmes contrôles qu'à l'envoi d'avant — rythme par IP
   * avant de lire le corps, poids pendant qu'on le lit, photo décodée puis
   * ré-encodée — et une vignette faite au passage pour sa liste. Un envoi
   * répété sous la même clé ne double rien (`deja`) ; une photo retirée
   * pendant qu'elle montait est jetée (`retiree`).
   */
  app.post(
    "/ia/relais/:code/seance/photo",
    async (c: Context, next: Next) => {
      const acces = await seanceDuTelephone(c);
      if (acces instanceof Response) return acces;
      if (envoisSeanceDepasses(ipDeLaRequete(c)))
        return c.json({ error: "Trop d'envois d'affilée. Patientez quelques minutes." }, 429);
      if (acces.ligne.envois >= ENVOIS_PAR_SEANCE)
        return c.json({ error: "Trop de photos sur ce code : demandez-en un nouveau." }, 429);
      await next();
    },
    bodyLimit({
      maxSize: PHOTO_MAX_OCTETS + 64 * 1024,
      onError: (c) => c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413),
    }),
    async (c) => {
      const code = codePropre(c.req.param("code"));
      const [ligne] = code ? await db.select().from(relais).where(eq(relais.code, code)) : [];
      const seance = lireSeance(ligne?.seance);
      if (!ligne || !seance) return c.json({ error: "Code inconnu." }, 404);
      const form = await c.req.formData().catch(() => null);
      const cle = form?.get("cle");
      if (!cleValable(cle)) return c.json({ error: "Clé de photo manquante." }, 400);
      const fichier = form?.get("photo");
      if (!(fichier instanceof File) || !fichier.size)
        return c.json({ error: "Aucune photo reçue (champ « photo »)" }, 400);
      if (fichier.size > PHOTO_MAX_OCTETS)
        return c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413);
      // Un envoi répété dont la réponse s'était perdue : la photo est là,
      // inutile de la décoder une seconde fois.
      const deja = seance.photos.find((p) => p.cle === cle);
      if (deja && deja.etat !== "annoncee") return c.json({ ok: true, deja: true });
      if (seance.tombes.includes(cle) || seance.retraits.includes(cle))
        return c.json({ ok: true, retiree: true });

      const photo = await normaliserPhoto(Buffer.from(await fichier.arrayBuffer()));
      if (!photo.ok) {
        // Elle ne viendra jamais : son annonce s'efface, l'écran ne l'attend plus.
        await modifierSeance(ligne.id, (s) => ({ resultat: null, aEffacer: retirerDuTelephone(s, cle) }));
        return c.json({ error: photo.erreur }, 415);
      }
      const issue = await deposerDansLaSeance(ligne.id, cle, photo.donnees);
      if (issue === "expire") return c.json({ error: "Ce code a expiré." }, 410);
      if (issue === "trop")
        return c.json({ error: "Trop de photos sur ce code : demandez-en un nouveau." }, 429);
      if (issue === "deja") return c.json({ ok: true, deja: true });
      if (issue === "retiree") return c.json({ ok: true, retiree: true });
      return c.json({ ok: true });
    },
  );

  /**
   * La croix du téléphone relié. Une photo pas encore arrivée disparaît ;
   * une photo que l'écran a (ou peut avoir) lui est demandée en retrait, et
   * il la retire à son tour au passage suivant.
   */
  app.delete("/ia/relais/:code/seance/photo/:cle", async (c) => {
    const acces = await seanceDuTelephone(c);
    if (acces instanceof Response) return acces;
    const cle = c.req.param("cle");
    if (!cleValable(cle)) return c.json({ error: "Clé invalide." }, 400);
    const issue = await modifierSeance(acces.ligne.id, (s) => ({
      resultat: true,
      aEffacer: retirerDuTelephone(s, cle),
    }));
    if ("refus" in issue) return refusDeSeance(c, issue.refus);
    return c.json({ ok: true });
  });

  /**
   * Le téléphone dépose sa photo (multipart, champ « photo »).
   *
   * Aucun compte, aucun jeton : le code court suffit, c'est la promesse faite
   * au client. En échange, tout ce qui peut l'être est borné — le rythme par
   * IP AVANT de lire le corps, le poids pendant qu'on le lit, le nombre de
   * photos par code — et la photo est décodée puis ré-encodée par sharp comme
   * sur la boutique : ce qui arrive sur le disque est un JPEG propre, sans
   * rien de ce que portait le fichier d'origine, position GPS comprise.
   *
   * Une nouvelle photo REMPLACE celle que la tablette n'aurait pas encore
   * reçue : le client qui s'est trompé renvoie la bonne, c'est elle qui compte.
   *
   * Sur un relais à séance (02/12), la photo d'une page de téléphone ouverte
   * avant la mise en ligne arrive par ici, sans clé : elle s'ajoute à la
   * séance sous une clé tirée ici, comme celles du téléphone relié.
   */
  app.post(
    "/ia/relais/:code/photo",
    async (c: Context, next: Next) => {
      if (envoisDepasses(ipDeLaRequete(c)))
        return c.json({ error: "Trop d'envois d'affilée. Patientez quelques minutes." }, 429);
      await next();
    },
    // Le poids est tenu PENDANT la lecture : une annonce mensongère, ou pas
    // d'annonce du tout, ne fait pas entrer 200 Mo en mémoire.
    bodyLimit({
      maxSize: PHOTO_MAX_OCTETS + 64 * 1024,
      onError: (c) => c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413),
    }),
    async (c) => {
      const code = codePropre(c.req.param("code"));
      if (!code) return c.json({ error: "Code inconnu." }, 404);
      const [ligne] = await db.select().from(relais).where(eq(relais.code, code));
      if (!ligne) return c.json({ error: "Code inconnu." }, 404);
      if (ligne.expiresAt.getTime() <= Date.now())
        return c.json({ error: "Ce code a expiré." }, 410);
      const avecSeance = lireSeance(ligne.seance) !== null;
      if (ligne.envois >= (avecSeance ? ENVOIS_PAR_SEANCE : ENVOIS_PAR_RELAIS))
        return c.json(
          { error: "Trop de photos sur ce code : demandez-en un nouveau sur la tablette." },
          429,
        );

      const form = await c.req.formData().catch(() => null);
      const fichier = form?.get("photo") ?? form?.get("file");
      if (!(fichier instanceof File) || !fichier.size)
        return c.json({ error: "Aucune photo reçue (champ « photo »)" }, 400);
      if (fichier.size > PHOTO_MAX_OCTETS)
        return c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413);

      const photo = await normaliserPhoto(Buffer.from(await fichier.arrayBuffer()));
      if (!photo.ok) return c.json({ error: photo.erreur }, 415);

      if (avecSeance) {
        const issue = await deposerDansLaSeance(
          ligne.id,
          `s${randomBytes(12).toString("base64url")}`,
          photo.donnees,
        );
        if (issue === "expire") return c.json({ error: "Ce code a expiré." }, 410);
        if (issue === "trop")
          return c.json(
            { error: "Trop de photos sur ce code : demandez-en un nouveau sur la tablette." },
            429,
          );
        return c.json({ ok: true, envois: ligne.envois + 1 });
      }

      const nom = `${PREFIXE_RELAIS}${randomUUID()}.jpg`;
      await writeFile(resolve(IA_DIR, nom), photo.donnees);
      // Le remplacement se fait SOUS LE VERROU de la ligne : la photo qu'on
      // remplace est lue au même instant que l'on écrit la nouvelle. Lue plus
      // haut, avant l'envoi, elle était la même pour deux envois simultanés
      // — et la photo du premier, écrasée par le second sans être effacée,
      // restait sur le disque sans que rien ne la désigne plus. Tout est
      // revérifié ici : la tablette a pu annuler, le code expirer, ou le
      // plafond d'envois être atteint pendant que la photo montait.
      const issue = await db.transaction(async (tx) => {
        const [verrou] = await tx
          .select({
            envois: relais.envois,
            photoPath: relais.photoPath,
            expiresAt: relais.expiresAt,
          })
          .from(relais)
          .where(eq(relais.id, ligne.id))
          .for("update");
        if (!verrou || verrou.expiresAt.getTime() <= Date.now())
          return { refus: "expire" as const };
        if (verrou.envois >= ENVOIS_PAR_RELAIS) return { refus: "trop" as const };
        const [pris] = await tx
          .update(relais)
          .set({
            photoPath: `ia/${nom}`,
            envois: raw`${relais.envois} + 1`,
            recueAt: new Date(),
          })
          .where(eq(relais.id, ligne.id))
          .returning({ envois: relais.envois });
        return { envois: pris!.envois, precedente: verrou.photoPath };
      });
      if ("refus" in issue) {
        await effacerFichier(`ia/${nom}`);
        return issue.refus === "expire"
          ? c.json({ error: "Ce code a expiré." }, 410)
          : c.json(
              { error: "Trop de photos sur ce code : demandez-en un nouveau sur la tablette." },
              429,
            );
      }
      // La photo remplacée, si la tablette ne l'avait pas encore reçue.
      await effacerFichier(issue.precedente);
      return c.json({ ok: true, envois: issue.envois });
    },
  );
}
