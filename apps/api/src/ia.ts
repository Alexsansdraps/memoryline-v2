/**
 * Affiches générées par IA : la photo du client, la consigne envoyée au
 * modèle, et les deux images qui en sortent.
 *
 * DEUX fichiers, jamais un seul. L'APERÇU porte un filigrane brûlé dans les
 * pixels et c'est le seul que la boutique montre ; la PLEINE DÉFINITION vit
 * dans le même dossier mais n'est servie que par une route /admin/* ou une
 * fois le paiement vérifié. La servir par erreur reviendrait à donner
 * l'affiche — c'est le point le plus sensible de ce module.
 *
 * L'aperçu est SANS QUOTA client : la cliente a tranché en connaissance du
 * coût. Ce qui est protégé ici, c'est son porte-monnaie contre un script
 * (plafond mensuel, garde anti-rafale par IP), pas l'usage d'un vrai visiteur.
 *
 * Sans SDK, comme payments.ts : `fetch` et rien d'autre. La clé est lue dans
 * l'environnement et n'est jamais écrite, ni journalisée, ni renvoyée.
 */
import type { Hono } from "hono";
import type { Context } from "hono";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  isNotNull,
  lt,
  ne,
  not,
  notInArray,
  or,
  sql as raw,
  type SQL,
} from "drizzle-orm";
import { basename, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { FILIGRANE, debutDuMoisAParis } from "@memoryline/types";
import { db, schema } from "./db/client.js";
import { clientDeLaRequete } from "./comptes.js";
import { numeroFourni, standDuNumero } from "./stand-tablette.js";
import { HORS_VENTES } from "./statuts-vente.js";
import { supprimerPourToujours } from "./suppression.js";
import { traductionDe } from "./traductions.js";
import {
  STYLE_MEMORY_LINE,
  ajouterDemandeClient,
  appliquerVariables,
} from "./ia-style.js";
import { CLE_PLAFOND_FONDS, plafondDesFonds } from "./fonds-ia-consigne.js";
import { consigneEnTexte } from "./consigne-texte.js";
import { envoyer } from "./mail.js";
import {
  cleDansLeEnv,
  comptesAEssayer,
  iaBranchee,
  mountComptesOpenAI,
  nomDuCompte,
  nomsDesComptesAvecCle,
  noterRefusDuCompte,
  pasDAppelOpenAIReel,
  refusDuCompte,
  type IdCompte,
} from "./openai-comptes.js";

/** Mêmes assets que le reste de l'API (cf. ASSETS_DIR dans index.ts). */
const ASSETS_DIR = resolve(fileURLToPath(import.meta.url), "../../../../data/assets");
/** Sous-dossier dédié : rien de ce qui vit ici n'est servi par /assets/:file. */
export const IA_DIR = resolve(ASSETS_DIR, "ia");
await mkdir(IA_DIR, { recursive: true });

/**
 * true si une clé OpenAI est dans le .env du serveur. Depuis le 06/12, une clé
 * peut aussi être collée au BO (openai-comptes.ts) : elle se lit en base, et
 * c'est `iaBranchee()` qui dit si l'IA peut servir.
 */
export const iaConfiguree = cleDansLeEnv();
/**
 * EN DÉVELOPPEMENT SEULEMENT, sans clé OpenAI (03/12, Alexandra : « pas de clé
 * API en dev, il ne faut pas générer de vraies images, mais ajoute un truc
 * genre filigrane en dev pour dire que c'est généré ») : la création est
 * SIMULÉE — la photo d'entrée, un peu stylisée, avec un grand filigrane
 * « SIMULATION ». Jamais en production : il faut à la fois l'absence de clé
 * ET un NODE_ENV qui n'est pas « production » (l'image de prod le fixe).
 *
 * Depuis le 06/12 (Alexandra), la simulation ne dépend plus de la clé : hors
 * production, elle vaut TOUJOURS, même avec une clé dans le .env de
 * développement ou collée au BO de la copie locale — sauf vers un faux
 * serveur local (OPENAI_BASE_URL en http://127.0.0.1 ou http://localhost,
 * les essais). Voir pasDAppelOpenAIReel (openai-comptes.ts).
 */
export const simulationDev = pasDAppelOpenAIReel();

/** L'image rendue par la simulation de développement (voir simulationDev). */
async function imageDeSimulation(photo: Buffer, taille: string): Promise<Buffer> {
  // Des CHIFFRES (\d) : sans eux, « 2240x1584 » ne se lisait pas et la
  // simulation sortait toujours en portrait, même en paysage (03/12,
  // Alexandra : « j'ai select paysage ça m'a coupé la photo en portrait avec
  // des bandes de chaque coté »). En production, la vraie taille part au modèle.
  const m = /^(\d+)x(\d+)$/.exec(taille);
  const [l, h] = m ? [Number(m[1]), Number(m[2])] : [1024, 1536];
  // Une petite attente, pour voir l'écran d'attente comme en vrai.
  await new Promise((r) => setTimeout(r, 1500));
  const base = await sharp(photo)
    .rotate()
    .resize(l, h, { fit: "cover" })
    .modulate({ saturation: 1.35, brightness: 1.03 })
    .median(5)
    .toBuffer();
  const t = Math.round(Math.min(l, h) / 9);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}">` +
    `<g transform="translate(${l / 2} ${h / 2}) rotate(-30)" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" text-anchor="middle">` +
    `<text y="0" font-size="${t}" fill="#ffffff" fill-opacity="0.8" stroke="#9c1616" stroke-width="${Math.max(2, Math.round(t / 18))}">SIMULATION</text>` +
    `<text y="${Math.round(t * 0.95)}" font-size="${Math.round(t * 0.38)}" fill="#ffffff" fill-opacity="0.9" stroke="#9c1616" stroke-width="${Math.max(1, Math.round(t / 45))}">image non générée (développement)</text>` +
    `</g></svg>`;
  return sharp(base).composite([{ input: Buffer.from(svg) }]).png().toBuffer();
}

/**
 * Point d'entrée de l'API images, surchargeable par OPENAI_BASE_URL.
 *
 * Dans l'environnement, jamais dans les réglages : cette adresse reçoit la clé
 * secrète, elle n'a rien à faire dans un formulaire du back-office. Elle sert
 * à passer par une passerelle d'entreprise — et à rejouer le parcours complet
 * contre un banc d'essai local, sans dépenser un centime.
 */
const OPENAI_BASE = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
  /\/+$/,
  "",
);
const OPENAI_IMAGES_EDITS = `${OPENAI_BASE}/images/edits`;
/**
 * Une génération d'image dépasse allègrement la minute : on laisse du temps.
 *
 * 280 s et non plus 180 (26/11, « il faut que les affiches soient haute
 * qualité ! ») : en qualité « high », une image de 1584 × 2240 compte 1,6 fois
 * plus de jetons à produire qu'en 1024 × 1536, et 3 fois plus en 2416 × 3424
 * (`jetonsDeSortie`) ; or OpenAI annonce déjà « up to 2 minutes » pour une
 * consigne complexe. Couper à 180 s jetait une image déjà payée. Pas au-delà
 * de 280 : le `fetch` de Node abandonne de lui-même à 300 s sans en-têtes
 * reçus (undici, headersTimeout), et Firefox abandonne la requête du site au
 * même seuil — il faut encore, après l'image, l'aperçu et la base. Ni Caddy
 * (reverse_proxy sans délai de réponse) ni le serveur Node (requestTimeout ne
 * vaut que pour RECEVOIR la requête) ne coupent avant.
 *
 * Coupée quand même, l'image est perdue mais PAYÉE : elle compte au plafond
 * pour son coût attendu (`coutDUnEchec`, relecture du 26/11 — à 0 c, une
 * taille trop lente pour ce délai faisait payer chaque nouvel essai de la
 * cliente sans que le plafond le voie jamais). Pas de nouvel essai plus
 * petit après un délai dépassé : il ferait attendre encore autant.
 */
const OPENAI_TIMEOUT_MS = 280_000;

/* -------------------------------------------------------------------------- */
/*  Réglages                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Réglages du groupe « ia », avec leurs valeurs par défaut.
 *
 * Tout est modifiable au back-office (POST /admin/settings) sans toucher au
 * code : le modèle change tous les six mois, le style de la boutique aussi.
 * Les défauts sont volontairement prudents — modèle et qualité moyens,
 * plafond bas — parce qu'ils s'appliquent tant que personne n'a rien réglé.
 */
const DEFAUTS = {
  /** La consigne officielle, rédigée par la cliente (voir ia-style.ts). */
  "ia.stylePrompt": STYLE_MEMORY_LINE,
  "ia.modele": "gpt-image-2.5-sunburst",
  /**
   * 1584 x 2240 : exactement le rapport 297:420, celui de l'A3 vertical, et
   * deux multiples de 16 comme le modèle l'exige. Composer directement à ce
   * format évite de générer un carré puis de le couper, ce qui ampute la
   * scène ou oblige à inventer ce qui manque.
   */
  "ia.taille": "1584x2240",
  "ia.qualite": "high",
  /** « high » conserve les visages de la photo ; « low » coûte moins cher. */
  "ia.fidelite": "high",
  /** Plafond de dépense du mois, en centimes. 50 € = environ 600 aperçus. */
  "ia.plafondMensuelCents": 5000,
  /** ESTIMATION du coût d'un appel : sert au plafond et au suivi, pas à facturer. */
  "ia.coutParImageCents": 8,
  /** Au-delà, photos et aperçus non payés sont effacés (donnée personnelle). */
  "ia.purgeJours": 30,
  /** Garde anti-rafale par IP, par minute. Ce n'est PAS un quota client. */
  "ia.rafaleParMinute": 10,
  /**
   * 02/12, Alexandra : « faut que Margaux puisse mettre un nombre max
   * d'images par mur dans le BO (bloquer) ». Le plus grand mur de photos
   * permis, de MUR_PHOTOS_MIN à MUR_PHOTOS_MAX (les modèles de
   * mur-photos-modeles.ts) ; hors de ces bornes, le défaut (9).
   */
  "ia.murPhotosMax": 9,
  /**
   * 06/12, Alexandra : « on convertisse chaque photo… dans une plus petite
   * résolution pour que ce soit moins cher. Et du coup, on pourra bouger le
   * canevas ». La qualité de chaque photo d'un mur redessinée seule (POST
   * /ia/mur/photo, mur-photos.ts), en 1024 × 1536, 1536 × 1024 ou
   * 1024 × 1024 : « low », « medium » ou « high » (environ 2,5, 6 à 7 et
   * 20 c la photo). Toute autre valeur rend le défaut.
   */
  "ia.murQualitePhoto": "medium",
} as const;

/** Les valeurs permises du réglage « ia.murQualitePhoto » (06/12). */
export const QUALITES_PHOTO_MUR = ["low", "medium", "high"] as const;

/** Les bornes du réglage « ia.murPhotosMax » : les modèles vont de 2 à 9 photos. */
export const MUR_PHOTOS_MIN = 2;
export const MUR_PHOTOS_MAX = 9;

type CleReglage = keyof typeof DEFAUTS;
type Reglages = { [K in CleReglage]: (typeof DEFAUTS)[K] };

/* -------------------------------------------------------------------------- */
/*  Plus de crédit chez OpenAI (25/11)                                         */
/* -------------------------------------------------------------------------- */

/**
 * Le compte OpenAI n'a plus de crédit : la réponse d'OpenAI le dit ainsi
 * (« insufficient_quota », « credit_balance_exhausted »).
 *
 * Le 25/11 au soir, au marché, les clientes ont vu « la création a échoué »
 * et réessayaient pour rien (Alexandra : « mettre un message clair quand y'a
 * plus de crédits, genre envoyer un mail à Margaux ! »). Désormais : 402, que
 * le site traduit par « La création d'affiches est momentanément
 * suspendue » ; une alerte par courrier à la boutique ; et, cinq minutes
 * durant, les demandes suivantes sont refusées tout de suite au lieu de
 * faire attendre une génération vouée à l'échec.
 */
export const CREDIT_EPUISE = /insufficient_quota|credit_balance_exhausted|no credits/i;
/** Après un refus faute de crédit, on ne réessaie pas OpenAI avant ce délai. */
const ATTENTE_APRES_CREDIT_MS = 5 * 60_000;
/** Une alerte au plus par période : pas un courrier par cliente bloquée. */
const ALERTE_CREDIT_TOUS_LES_MS = 3 * 60 * 60_000;
const CLE_ALERTE_CREDIT = "alerte.creditOpenAIEnvoyeeLe";
export const MESSAGE_SUSPENDU =
  "La création d'affiches par IA est momentanément suspendue. Réessayez plus tard ou contactez-nous.";

/** Un refus faute de crédit dans les cinq dernières minutes ? */
export async function creditEpuiseRecemment(): Promise<boolean> {
  try {
    const [g] = await db
      .select({ erreur: schema.aiGenerations.erreur })
      .from(schema.aiGenerations)
      .where(
        and(
          eq(schema.aiGenerations.status, "echec"),
          isNull(schema.aiGenerations.fondId),
          gte(schema.aiGenerations.createdAt, new Date(Date.now() - ATTENTE_APRES_CREDIT_MS)),
        ),
      )
      .orderBy(desc(schema.aiGenerations.createdAt))
      .limit(1);
    return CREDIT_EPUISE.test(String(g?.erreur ?? ""));
  } catch {
    return false;
  }
}

/** L'adresse de la boutique pour ses alertes, comme les avis de commande. */
function adresseDesAlertes(): string {
  for (const brut of [process.env.MAIL_BOUTIQUE, process.env.CONTACT_TO, process.env.MAIL_BCC, process.env.MAIL_FROM]) {
    const valeur = (brut ?? "").trim();
    if (!valeur) continue;
    const adresse = (valeur.match(/<([^>]+)>/)?.[1] ?? valeur).trim();
    if (adresse.includes("@")) return adresse;
  }
  return process.env.MAIL_TEST_URL ? "boutique@memoryline.test" : "";
}

/**
 * Prévient la boutique par courrier que le crédit OpenAI est épuisé — une
 * fois toutes les trois heures au plus (la date du dernier envoi est gardée
 * en base : un redémarrage n'en renvoie pas un). Ne lève jamais.
 */
export async function alerterCreditEpuise(): Promise<void> {
  try {
    const a = adresseDesAlertes();
    if (!a) return;
    const [dernier] = await db
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(eq(schema.settings.key, CLE_ALERTE_CREDIT));
    const le = typeof dernier?.value === "string" ? Date.parse(dernier.value) : NaN;
    if (Number.isFinite(le) && Date.now() - le < ALERTE_CREDIT_TOUS_LES_MS) return;
    const maintenant = new Date().toISOString();
    await db
      .insert(schema.settings)
      .values({ key: CLE_ALERTE_CREDIT, value: maintenant, label: "Dernière alerte « plus de crédit OpenAI »" })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: maintenant, updatedAt: new Date() } });
    const lien = "https://platform.openai.com/settings/organization/billing/overview";
    // Les comptes dont la clé est posée (06/12 : il peut y en avoir deux), par leur adresse.
    const lesquels = (await nomsDesComptesAvecCle()).join(" et ") || "compte de la boutique";
    await envoyer({
      to: a,
      subject: "⚠️ Plus de crédit OpenAI : les affiches à partir d'une photo sont bloquées",
      text: [
        "Le compte OpenAI de la boutique n'a plus de crédit : plus aucune affiche à partir d'une photo ne peut être créée, au stand comme sur le site.",
        `Pour relancer : ajoute du crédit sur ${lien} (${lesquels}). Les créations repartent toutes seules, sans rien redémarrer.`,
        "Conseil : active la recharge automatique (Auto recharge) sur la même page, pour que ça ne coupe plus.",
        "Tes clients voient pour l'instant « La création d'affiches est momentanément suspendue ». Ce courrier ne repart pas avant trois heures.",
      ].join("\n\n"),
      html: [
        "<p><strong>Le compte OpenAI de la boutique n'a plus de crédit</strong> : plus aucune affiche à partir d'une photo ne peut être créée, au stand comme sur le site.</p>",
        `<p>Pour relancer : <a href="${lien}">ajoute du crédit sur OpenAI</a> (${lesquels}). Les créations repartent toutes seules, sans rien redémarrer.</p>`,
        "<p>Conseil : active la <strong>recharge automatique</strong> (Auto recharge) sur la même page, pour que ça ne coupe plus.</p>",
        '<p style="color:#666">Tes clients voient pour l\'instant « La création d\'affiches est momentanément suspendue ». Ce courrier ne repart pas avant trois heures.</p>',
      ].join(""),
    });
  } catch (e) {
    console.error("[ia] alerte « plus de crédit » non envoyée :", e);
  }
}

const CLE_ALERTE_BASCULE = "alerte.basculeOpenAIEnvoyeeLe";
/**
 * Prévient la boutique que le compte OpenAI qui sert a été refusé et que les
 * créations passent par l'autre (06/12, le compte de secours) — une fois
 * toutes les trois heures au plus. Ne lève jamais : la création continue.
 */
async function alerterBasculeDeCompte(refuse: IdCompte, pris: IdCompte): Promise<void> {
  try {
    const a = adresseDesAlertes();
    if (!a) return;
    const [dernier] = await db
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(eq(schema.settings.key, CLE_ALERTE_BASCULE));
    const le = typeof dernier?.value === "string" ? Date.parse(dernier.value) : NaN;
    if (Number.isFinite(le) && Date.now() - le < ALERTE_CREDIT_TOUS_LES_MS) return;
    const maintenant = new Date().toISOString();
    await db
      .insert(schema.settings)
      .values({ key: CLE_ALERTE_BASCULE, value: maintenant, label: "Dernière alerte « compte OpenAI de secours utilisé »" })
      .onConflictDoUpdate({ target: schema.settings.key, set: { value: maintenant, updatedAt: new Date() } });
    const sans = await nomDuCompte(refuse);
    const avec = await nomDuCompte(pris);
    const lien = "https://platform.openai.com/settings/organization/billing/overview";
    await envoyer({
      to: a,
      subject: "⚠️ Un compte OpenAI n'a plus de crédit : les affiches passent par l'autre compte",
      text: [
        `Le compte OpenAI ${sans} vient d'être refusé : plus de crédit, ou clé retirée. Les affiches à partir d'une photo continuent, par le compte ${avec}, sans rien faire.`,
        `Pour revenir au compte habituel : ajoute du crédit sur ${lien}, en étant connectée au compte ${sans}. Il reprend tout seul dans les dix minutes.`,
        "Tes clients ne voient rien de ce changement. Ce courrier ne repart pas avant trois heures.",
      ].join("\n\n"),
      html: [
        `<p><strong>Le compte OpenAI ${sans} vient d'être refusé</strong> : plus de crédit, ou clé retirée. Les affiches à partir d'une photo continuent, par le compte ${avec}, sans rien faire.</p>`,
        `<p>Pour revenir au compte habituel : <a href="${lien}">ajoute du crédit sur OpenAI</a>, en étant connectée au compte ${sans}. Il reprend tout seul dans les dix minutes.</p>`,
        '<p style="color:#666">Tes clients ne voient rien de ce changement. Ce courrier ne repart pas avant trois heures.</p>',
      ].join(""),
    });
  } catch (e) {
    console.error("[ia] alerte « compte de secours utilisé » non envoyée :", e);
  }
}

/** L'A3 couché : 420:297, deux multiples de 16. */
const TAILLE_PAYSAGE = "2240x1584";

/**
 * La taille d'une affiche en portrait qui passe partout (26/11) : la plus
 * grande au format A que gpt-image-2 et ses suites font sans réserve
 * (3 548 160 pixels, sous les 2560 × 1440 au-delà desquels OpenAI dit
 * gpt-image-2.5 « expérimental »). C'est là que le filet de la taille ramène
 * une taille refusée (`editerImages`).
 */
const TAILLE_SURE = "1584x2240";

/**
 * La plus grande image au format A que gpt-image-2 accepte (26/11,
 * Alexandra : « faut que les affiches IA aient la même taille que les autres
 * affiches tu vois ») : deux multiples de 16, rapport 1,417 (A : 1,414),
 * 8 272 384 pixels pour 8 294 400 permis, aucun côté au-delà de 3840. Les
 * fichiers d'impression de TOUTES les affiches font 2480 × 3508 en A4 et
 * 3508 × 4960 en A3 (300 points par pouce, pdf.ts) : de là, une affiche IA
 * s'imprime à 292 points par pouce en A4 et 207 en A3, au lieu de 192 et 136
 * en 1584 × 2240. Environ 47 c l'image en haute qualité au lieu de 26
 * (`coutAttenduCents`), et plus lente.
 */
const TAILLE_MAX = "2416x3424";
/**
 * La même, couchée : une affiche en paysage suit la taille maximale quand
 * elle est réglée. ia-composition.ts la reconnaît comme une génération en
 * paysage (TAILLES_GENERATION_PAYSAGE, un essai le vérifie).
 */
const TAILLE_PAYSAGE_MAX = "3424x2416";

/**
 * Ce qui remplace, pour une affiche en paysage, la section « A3 VERTICAL —
 * MANDATORY » de la consigne officielle. En anglais, comme elle.
 */
const CONSIGNE_PAYSAGE = `==================================================
ORIENTATION OVERRIDE — A3 HORIZONTAL (LANDSCAPE) — MANDATORY
==================================================

This poster is ordered in LANDSCAPE orientation.
IGNORE every instruction above about a vertical / portrait A3 format.

The final artwork is an A3 HORIZONTAL poster: width:height ratio 420:297.
Compose for a wide canvas: keep the whole scene of the source photo, use the
horizontal space naturally, and keep the upper part of the image calm and
uncluttered (sky, wall, soft background) — the poster title is printed there.
Do not add borders, frames, text or letters.`;

/**
 * Le repère du montage passé en style Memory Line (02/12) : il ouvre la
 * consigne propre au montage (consigneDuMur), écrite sur la ligne de
 * l'affiche. GET /ia/generations le relit pour dire « c'est un montage » :
 * la fiche rouverte depuis le panier rouvre alors la fenêtre du montage.
 */
export const REPERE_MUR_STYLISE = "MEMORY LINE PHOTO COLLAGE — KEEP THE EXACT LAYOUT";

/**
 * Ce qui suit la consigne Memory Line de la boutique quand l'image envoyée
 * est un MONTAGE de photos (02/12, Alexandra : « ce sont des vraies photos
 * mais elles doivent passer dans le prompt d'une IA […] ça doit juste mettre
 * les photos en style Memory Line », « il ne faut PAS passer chaque photo
 * dans l'IA », puis « juste la plaque entière ») : la plaque entière part
 * une seule fois. En anglais, comme la consigne officielle, et EN DERNIER :
 * elle contredit explicitement ce qui, plus haut, vaut pour une photo seule
 * (« No border », « A3 VERTICAL », recadrer, prolonger le décor).
 */
export function consigneDuMur(paysage: boolean): string {
  return `==================================================
${REPERE_MUR_STYLISE}
==================================================

IMAGE 1 is NOT a single photograph: it is a PHOTO COLLAGE made by the customer —
several real photos placed in rectangular tiles with rounded corners, separated
by even gaps, on a plain background with margins around them.

YOUR ONLY TASK: redraw this image in the Memory Line illustration style described
above, while keeping EXACTLY the same layout.

MANDATORY — LAYOUT:
- Keep the same number of tiles, at the same positions and the same sizes.
- Keep the gaps between tiles, the rounded corners, and the plain margins around
  the tiles exactly as they are, in the same background color. Leave them empty.
- Never merge tiles, never move content from one tile to another, never extend a
  scene beyond its tile, never add or remove a tile.

MANDATORY — CONTENT OF EACH TILE:
- Each tile is a separate photo: redraw it like a single Memory Line photo, with
  the same people, faces, poses, animals, objects, places and framing as in that
  tile. Do not reframe, crop or zoom inside a tile.

IGNORE every instruction above about borders, frames, decorative margins,
adapting or reframing the composition, or extending the photo: they apply to a
single photograph, not to this collage. The tiles, gaps and margins ARE the
design.

${
  paysage
    ? `IGNORE every instruction above about a vertical / portrait A3 format: this
collage is an A3 HORIZONTAL (landscape) page, width:height ratio 420:297.`
    : `The page is an A3 VERTICAL (portrait) page, width:height ratio 297:420.`
}
Do not add any text, letters, numbers, logo or signature: the customer's text is
printed over the image afterwards, in the empty background area.`;
}

/**
 * Le repère d'une photo de mur redessinée SEULE (06/12) : il ouvre la
 * consigne de la tuile (consigneDUnePhotoDuMur). C'est à lui qu'on reconnaît
 * une tuile en base — POST /ia/mur/tuiles n'assemble que des lignes qui le
 * portent, et la galerie du BO les cache. Il ne contient PAS
 * REPERE_MUR_STYLISE : une tuile n'est pas un montage à rouvrir.
 */
export const REPERE_TUILE_MUR = "MEMORY LINE COLLAGE TILE — ONE SINGLE PHOTO";

/** La forme d'une tuile de mur, d'après la photo (tailleDeLaTuile, mur-photos.ts). */
export type FormeTuileMur = "portrait" | "paysage" | "carre";

/**
 * Ce qui suit la consigne Memory Line de la boutique quand UNE photo d'un mur
 * part seule au modèle (06/12, Alexandra : « on convertisse chaque photo,
 * mais du coup dans un plus petit, une plus petite résolution pour que ce
 * soit moins cher. Et du coup, on pourra bouger le canevas »). La photo
 * devient une tuile, que le site place, recadre et déplace ensuite sans
 * nouvel appel ; l'affiche est assemblée par le serveur (POST
 * /ia/mur/tuiles). En anglais et EN DERNIER, comme consigneDuMur : elle lève
 * ce qui, plus haut, vaut pour une affiche A3 entière.
 */
export function consigneDUnePhotoDuMur(forme: FormeTuileMur): string {
  const sens =
    forme === "portrait"
      ? "a VERTICAL (portrait) image, width:height ratio 2:3"
      : forme === "paysage"
        ? "a HORIZONTAL (landscape) image, width:height ratio 3:2"
        : "a SQUARE image, width:height ratio 1:1";
  return `==================================================
${REPERE_TUILE_MUR}
==================================================

IMAGE 1 is ONE single real photograph. It will become one tile of a photo collage
poster that is assembled afterwards, outside of this image.

YOUR ONLY TASK: redraw THIS photo alone in the Memory Line illustration style
described above.

MANDATORY — PEOPLE AND CONTENT:
- Keep every person of the photo: the same number of people, the same poses, and
  faces that stay recognisable. Keep the animals, objects and place of the photo.
- Do not add or remove anyone or anything important.

MANDATORY — FRAME:
- Fill the WHOLE frame, edge to edge, with the illustrated scene.
- No border, no frame, no margin, no rounded corners, no empty background band.
- No text, no letters, no numbers, no logo, no signature.

This is NOT a full A3 poster: IGNORE every instruction above about the "A3
VERTICAL — MANDATORY" format, about borders, frames or decorative margins, and
about keeping an empty area for a title. The output is ${sens}, with the same
framing as the photo.`;
}

/** Tailles acceptées par l'API images : un réglage fantaisiste ferait 400. */
const TAILLES = new Set([
  TAILLE_SURE,
  TAILLE_MAX,
  TAILLE_PAYSAGE,
  "1024x1024",
  "1024x1536",
  "1536x1024",
  "auto",
]);

/**
 * La taille d'une affiche EN PORTRAIT que ce modèle sait faire (26/11). Les
 * tailles libres (1584 × 2240) ne valent que pour gpt-image-2 et ses suites
 * (2.5…) ; OpenAI ne donne aux autres (gpt-image-1.5, gpt-image-1-mini) que
 * 1024 × 1024, 1024 × 1536, 1536 × 1024 et auto, et refuse le reste (400).
 * Depuis que le BO propose 1584 × 2240 (« qualité affiches IA pas top »),
 * choisir un modèle moins cher sans changer la taille aurait fait échouer
 * chaque affiche : elle part alors à la taille standard du même sens.
 */
const TAILLES_STANDARD = new Set(["1024x1024", "1024x1536", "1536x1024"]);
function tailleDuModele(modele: string, taille: string): string {
  const [l = 0, h = 0] = taille.split("x").map(Number);
  if (modele.startsWith("gpt-image-2") || !l || !h || TAILLES_STANDARD.has(taille)) return taille;
  return l > h ? "1536x1024" : l < h ? "1024x1536" : "1024x1024";
}

/**
 * Le dossier des affiches de référence, qui montrent le rendu au modèle.
 *
 * Elles ne sont PAS dans les visuels de la boutique : ce sont des références
 * de style, pas des produits, et les mélanger reviendrait à les voir
 * disparaître le jour où l'une est retirée de la vente.
 *
 * Trois au maximum partent avec la photo. Au-delà, le modèle dilue le rendu et
 * l'appel grossit pour rien.
 */
const REFERENCES_DIR = resolve(process.cwd(), "references-ia");
const REFERENCES_MAX = 3;
/**
 * Cinq images par style, au plus.
 *
 * C'est le plafond demandé par la boutique. Il vaut aussi pour ce qui part au
 * modèle : au-delà, chaque image supplémentaire coûte un aller-retour de plus
 * et dilue le style au lieu de le préciser.
 */
const STYLE_IMAGES_MAX = 5;

/**
 * Les images d'exemple d'un style partent-elles au modèle avec la photo ?
 * Non depuis le 25/11 : les résultats ressemblaient aux exemples (voir
 * l'appel, dans /ia/generer). Vrai pour revenir à l'ancien comportement.
 */
const ENVOYER_LES_EXEMPLES_DE_STYLE = false;

/**
 * Les images de style à envoyer, dans l'ordre.
 *
 * L'ordre compte : la consigne parle d'IMAGE 2, IMAGE 3 et IMAGE 4. On les
 * trie donc par nom de fichier, ce qui rend l'ordre visible et modifiable
 * sans toucher au code.
 *
 * Aucune référence n'est une panne : la génération part alors avec la seule
 * consigne écrite, comme avant que ces images existent. Le back-office le dit.
 */
async function referencesDeStyle(): Promise<{ nom: string; donnees: Buffer }[]> {
  try {
    const noms = (await readdir(REFERENCES_DIR))
      .filter((n) => /\.(png|jpe?g|webp)$/i.test(n))
      .sort();
    const sortie: { nom: string; donnees: Buffer }[] = [];
    for (const nom of noms.slice(0, REFERENCES_MAX)) {
      try {
        sortie.push({ nom, donnees: await readFile(resolve(REFERENCES_DIR, nom)) });
      } catch {
        // Un fichier illisible ne doit pas emporter la génération entière.
      }
    }
    return sortie;
  } catch {
    return [];
  }
}

/**
 * Les images d'un style, lues dans data/assets.
 *
 * `null` — et non un tableau vide — quand le style n'en a aucune : l'appelant
 * doit pouvoir distinguer « ce style n'a pas d'images, prends celles du
 * dossier » de « ce style en a, et elles sont toutes illisibles ».
 *
 * `basename()` : ces chemins viennent de la base, donc du back-office, donc
 * d'un formulaire. Ils ne désigneront rien d'autre qu'un fichier de
 * data/assets — jamais un « ../../.env ».
 */
async function imagesDuStyle(
  chemins: string[] | null | undefined,
): Promise<{ nom: string; donnees: Buffer }[] | null> {
  if (!Array.isArray(chemins) || !chemins.length) return null;
  const sortie: { nom: string; donnees: Buffer }[] = [];
  for (const brut of chemins.slice(0, STYLE_IMAGES_MAX)) {
    const nom = basename(String(brut).split("?")[0] ?? "");
    if (!nom || !/\.(png|jpe?g|webp)$/i.test(nom)) continue;
    try {
      sortie.push({ nom, donnees: await readFile(resolve(ASSETS_DIR, nom)) });
    } catch {
      // Une image effacée du disque ne doit pas emporter la génération.
    }
  }
  return sortie.length ? sortie : null;
}

/**
 * Lit les réglages « ia.* » en base, complétés par les défauts.
 *
 * Pas de cache : un aller-retour SQL ne pèse rien à côté d'un appel au modèle,
 * et la cliente doit voir l'effet d'un réglage immédiatement, pas au prochain
 * redémarrage.
 */
export async function reglages(): Promise<Reglages> {
  const rows = await db.select().from(schema.settings);
  const trouves = new Map(rows.map((r) => [r.key, r.value]));
  const sortie = { ...DEFAUTS } as Record<string, unknown>;
  for (const cle of Object.keys(DEFAUTS) as CleReglage[]) {
    const v = trouves.get(cle);
    if (v === undefined || v === null || v === "") continue;
    sortie[cle] =
      typeof DEFAUTS[cle] === "number" ? Number(v) : String(v);
  }
  if (!TAILLES.has(String(sortie["ia.taille"])))
    sortie["ia.taille"] = DEFAUTS["ia.taille"];
  for (const cle of [
    "ia.plafondMensuelCents",
    "ia.coutParImageCents",
    "ia.purgeJours",
    "ia.rafaleParMinute",
  ] as const) {
    const n = Number(sortie[cle]);
    sortie[cle] = Number.isFinite(n) && n >= 0 ? n : DEFAUTS[cle];
  }
  sortie["ia.murPhotosMax"] = bornerMurPhotosMax(sortie["ia.murPhotosMax"]);
  // La qualité des photos d'un mur (06/12) : une valeur inconnue rend le défaut.
  if (!(QUALITES_PHOTO_MUR as readonly string[]).includes(String(sortie["ia.murQualitePhoto"])))
    sortie["ia.murQualitePhoto"] = DEFAUTS["ia.murQualitePhoto"];
  return sortie as Reglages;
}

/** Un entier de MUR_PHOTOS_MIN à MUR_PHOTOS_MAX ; tout le reste rend le défaut. */
export function bornerMurPhotosMax(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= MUR_PHOTOS_MIN && n <= MUR_PHOTOS_MAX ? n : DEFAUTS["ia.murPhotosMax"];
}

/**
 * Le plus grand mur de photos permis (« ia.murPhotosMax », réglé au BO ›
 * Affiches IA). Lu à chaque demande, sans cache, comme les autres réglages ;
 * la base injoignable rend le défaut plutôt que de faire tomber la route.
 */
export async function murPhotosMax(): Promise<number> {
  try {
    const [ligne] = await db
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(eq(schema.settings.key, "ia.murPhotosMax"));
    const v = ligne?.value;
    return v === undefined || v === null || v === "" ? DEFAUTS["ia.murPhotosMax"] : bornerMurPhotosMax(v);
  } catch {
    return DEFAUTS["ia.murPhotosMax"];
  }
}

/* -------------------------------------------------------------------------- */
/*  Garde-fous — protègent la DÉPENSE, pas le client                          */
/* -------------------------------------------------------------------------- */

/**
 * Nombre de demandes récentes par IP, en mémoire (un seul process API, comme
 * l'anti-bruteforce du login).
 *
 * À dix par minute, un visiteur qui essaie sérieusement plusieurs styles ne
 * touchera jamais la limite ; un script en boucle, si. Ce n'est PAS un quota
 * client : personne n'est plafonné à N affiches, on refuse seulement la
 * cadence qu'aucune main humaine ne produit.
 */
const rafales = new Map<string, number[]>();

export function rafaleDepassee(ip: string, parMinute: number): boolean {
  const maintenant = Date.now();
  const recentes = (rafales.get(ip) ?? []).filter((t) => maintenant - t < 60_000);
  recentes.push(maintenant);
  rafales.set(ip, recentes);
  // Le tableau ne grandit pas indéfiniment (filtré à chaque passage), mais la
  // Map, si : on la vide des IP inactives quand elle devient grosse.
  if (rafales.size > 5000) {
    for (const [k, v] of rafales)
      if (!v.some((t) => maintenant - t < 60_000)) rafales.delete(k);
  }
  return recentes.length > parMinute;
}

export function ipDeLaRequete(c: Context): string {
  return (
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    c.req.header("x-real-ip") ||
    "local"
  );
}

/**
 * Le 1er du mois en cours, à minuit de PARIS — borne du plafond et des
 * statistiques. Il était pris en temps universel : le 1er entre minuit et 1 h
 * (2 h l'été), le « mois en cours » était encore l'ancien : le plafond
 * comptait tout le mois écoulé et pouvait bloquer la génération ; ensuite, ce
 * qui avait été dépensé dans cette première heure ne comptait plus nulle part.
 */
function debutDuMois(): Date {
  return debutDuMoisAParis(new Date());
}

/**
 * Ce que compte une dépense : les affiches que les CLIENTS font à partir de
 * leur photo, les fonds que la boutique fait dessiner (BO › Atelier › Créer
 * un fond, lignes à `fond_id`), ou les deux.
 *
 * Deux plafonds, deux dépenses (relecture du 20/11) : un lot de fonds ne doit
 * jamais couper les affiches des clients — au stand du marché de Noël, une
 * affiche refusée, c'est une vente perdue. Les affiches se comptent contre
 * « ia.plafondMensuelCents », les fonds contre le leur (fonds-ia.ts).
 */
export type PerimetreDepense = "affiches" | "fonds" | "tout";

/**
 * Le modèle des ciels étoilés (ciel.ts). Ils sont rangés dans la même table
 * que les affiches IA pour la suite (panier, commande, impression), mais ce
 * n'en sont pas : calculés ici, sans OpenAI, et gratuits. 27/11, Alexandra :
 * « on ne garde pas les affiches étoile ! », « c'est généré et pas gardé
 * dans le bo sur la partie "affiches" », « enfin je veux dire pas dans
 * affiche IA ». Ils restent donc hors de BO › Affiches IA, de sa galerie
 * comme de ses chiffres, et hors du plafond.
 */
export const MODELE_CIEL = "ciel";

/**
 * Le modèle des murs de photos (30/11, mur-photos.ts) : comme le ciel,
 * rangés avec les affiches IA pour la suite (panier, commande, impression),
 * composés sans OpenAI et gratuits — hors de BO › Affiches IA, de ses
 * chiffres, du plafond et des 3 essais du jour. Depuis le 02/12, le montage
 * passé en style Memory Line (POST /ia/generer avec `mur`) est, lui, une
 * affiche IA comme les autres : sa ligne compte au plafond et aux essais.
 */
export const MODELE_MUR = "mur";

/**
 * Le modèle des affiches recadrées (06/12, ia-recadrage.ts). Alexandra :
 * « l'ajustement doit se faire à l'étape 2 pour IA », option A : à l'étape 2,
 * le client recadre l'affiche DÉJÀ créée (il déplace et zoome l'image dans
 * le format de l'affiche), sans rien recréer ni payer. POST /ia/recadrer
 * découpe la pleine définition de la génération et écrit une nouvelle ligne
 * de ce modèle, gratuite et sans OpenAI, rangée avec les affiches IA pour la
 * suite (panier, commande, impression). Hors de la galerie et des chiffres
 * de BO › Affiches IA, du plafond et des 3 essais du jour : un recadrage ne
 * mange jamais un essai.
 */
export const MODELE_RECADRAGE = "recadrage";

function filtreDuPerimetre(perimetre: PerimetreDepense): SQL | undefined {
  // Les affiches des clients, sans leurs ciels étoilés (27/11) ni leurs murs
  // de photos (30/11). « is distinct from » : une ligne sans modèle reste une
  // affiche.
  if (perimetre === "affiches")
    return and(
      isNull(schema.aiGenerations.fondId),
      raw`${schema.aiGenerations.model} is distinct from ${MODELE_CIEL}`,
      raw`${schema.aiGenerations.model} is distinct from ${MODELE_MUR}`,
      // 06/12 : ni leurs affiches recadrées à l'étape 2 (MODELE_RECADRAGE).
      raw`${schema.aiGenerations.model} is distinct from ${MODELE_RECADRAGE}`,
    );
  if (perimetre === "fonds") return isNotNull(schema.aiGenerations.fondId);
  return undefined;
}

/**
 * Le mur redessiné photo par photo (06/12) : chaque photo est une ligne
 * « tuile » (REPERE_TUILE_MUR dans sa consigne), payée et comptée au plafond
 * comme une affiche ; l'affiche assemblée à partir d'elles est une ligne
 * MODELE_MUR, gratuite, dont la composition JSON porte `tuiles`. Le BO montre
 * l'affiche assemblée et cache les tuiles, qui restent dans les chiffres.
 * `strpos` plutôt que `like` : le texte cherché est passé en paramètre, sans
 * joker à échapper.
 */
const ligneNEstPasUneTuile = (): SQL =>
  raw`strpos(coalesce(${schema.aiGenerations.prompt}, ''), ${REPERE_TUILE_MUR}) = 0`;
const ligneEstUnMurDeTuiles = (): SQL =>
  and(
    eq(schema.aiGenerations.model, MODELE_MUR),
    raw`strpos(coalesce(${schema.aiGenerations.prompt}, ''), ${'"tuiles"'}) > 0`,
  )!;

/** Les publicIds des tuiles d'une affiche assemblée, lus dans sa composition (06/12). */
export function tuilesDeLAffiche(prompt: string | null | undefined): string[] {
  try {
    const lu = JSON.parse(prompt ?? "") as { tuiles?: unknown };
    return Array.isArray(lu?.tuiles) ? lu.tuiles.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

/**
 * La base, ou une transaction en cours : la dépense des fonds se relit sous
 * verrou, dans la transaction même qui réserve le coût des versions lancées.
 */
export type LecteurDepense = Pick<typeof db, "select">;

/**
 * Dépense estimée depuis le 1er du mois, en centimes, pour un périmètre.
 * Une version de fond en cours de dessin y figure déjà : son coût est
 * réservé dès le lancement (fonds-ia.ts).
 */
export async function depenseDuMoisCents(
  perimetre: PerimetreDepense,
  lecteur: LecteurDepense = db,
): Promise<number> {
  const [row] = await lecteur
    .select({ total: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int` })
    .from(schema.aiGenerations)
    .where(and(gte(schema.aiGenerations.createdAt, debutDuMois()), filtreDuPerimetre(perimetre)));
  return Number(row?.total ?? 0);
}

/**
 * Les essais d'un visiteur du SITE, par jour de Paris (27/11, Alexandra :
 * « bloquer à 3 essais par jour uniquement en mode site pas en mode stand »,
 * « je parle de vos photos en affiche, le truc ia pour les clients »). La
 * tablette du stand n'a pas de limite. Plus appliqué depuis le 03/12 ;
 * depuis le 08/12, c'est la limite de l'heure (ESSAIS_PAR_HEURE_SITE).
 */
export const ESSAIS_PAR_JOUR_SITE = 3;

/**
 * Les créations d'un visiteur du SITE sur la dernière heure, glissante (08/12,
 * Alexandra : « bloquer à 3 essais par heure en mode site (pas stand) »,
 * « uniquement pour les affiches à partir de vos photos ») : la 4e demande
 * de l'heure est refusée par POST /ia/generer (429, `limiteDeLHeure`), sans
 * rien écrire ni appeler OpenAI. La tablette du stand n'a pas de limite ; ni
 * le ciel étoilé, ni les photos du mur passées une à une, ni le recadrage n'y
 * passent. Les textes du site disent « 3 » (ia.err.quota,
 * apps/web/src/i18n/ui.ts) : à changer avec eux.
 */
export const ESSAIS_PAR_HEURE_SITE = 3;

/** D'où vient une demande d'affiche, telle que l'API la retient. */
export interface OrigineDemande {
  /** « stand » : la tablette d'un stand, reconnue ; « site » : tout le reste. */
  origine: "stand" | "site";
  /** Le stand, quand il est connu : celui du numéro de la tablette (en-tête X-Stand). */
  standId: number | null;
}

/**
 * D'où vient cette demande d'affiche (27/11) : « stand » ou « site », et quel
 * stand. Écrit sur l'affiche (BO › Affiches IA le montre) ; « stand » la
 * soustrait à la limite d'essais du jour.
 *
 * Depuis le 30/11 (Alexandra : « enlever le système de code de stand, c'est
 * chiant et inutile ! », puis « non laisse l'url comme elle est en fait »),
 * plus de code : la tablette envoie le numéro de son stand (en-tête X-Stand,
 * comme au relais photo et à la validation d'une vente). « stand » seulement
 * si ce stand existe, n'est pas archivé et est OUVERT — comme avant pour une
 * tablette sans code : n'importe qui peut ajouter « ?stand=1 » à l'adresse,
 * et cela lèverait sinon la limite des 3 essais du jour à toute heure.
 */
export async function origineDeLaDemande(c: Context): Promise<OrigineDemande> {
  const stand = await standDuNumero(numeroFourni(c));
  if (stand?.ouvert) return { origine: "stand", standId: stand.id };
  return { origine: "site", standId: null };
}

/**
 * Les affiches qu'un visiteur du site a déjà lancées aujourd'hui, jour de
 * Paris : même panier, même compte, ou même adresse — une fenêtre privée ne
 * remet pas le compteur à zéro. Ni ses échecs (la faute n'en est pas à lui),
 * ni les affiches du stand, ni les ciels étoilés.
 */
export async function essaisDuJourSurLeSite(
  v: {
    cartId: string | null;
    customerId: number | null;
    ip: string | null;
  },
  lecteur: LecteurDepense = db,
): Promise<number> {
  const g = schema.aiGenerations;
  const qui: SQL[] = [];
  if (v.cartId) qui.push(eq(g.cartId, v.cartId));
  if (v.customerId) qui.push(eq(g.customerId, v.customerId));
  // « local » : aucune adresse transmise (développement) ; elle ne désigne personne.
  if (v.ip && v.ip !== "local") qui.push(eq(g.ip, v.ip));
  if (!qui.length) return 0;
  const [r] = await lecteur
    .select({ n: raw<number>`count(*)::int` })
    .from(g)
    .where(
      and(
        filtreDuPerimetre("affiches"),
        ne(g.status, "echec"),
        raw`${g.origine} is distinct from 'stand'`,
        raw`${g.createdAt} >= (date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')`,
        or(...qui),
      ),
    );
  return Number(r?.n ?? 0);
}

/**
 * Les affiches qu'un visiteur du site a lancées dans la dernière heure
 * (08/12, ESSAIS_PAR_HEURE_SITE) : même panier, même compte, ou même adresse
 * — une fenêtre privée ne remet pas le compteur à zéro. Ni ses échecs (la
 * faute n'en est pas à lui), ni les affiches du stand, ni les ciels étoilés,
 * ni les photos du mur redessinées une à une (POST /ia/mur/photo, ses
 * tuiles) : seules les créations de POST /ia/generer, montage compris.
 */
export async function essaisDeLHeureSurLeSite(
  v: {
    cartId: string | null;
    customerId: number | null;
    ip: string | null;
  },
  lecteur: LecteurDepense = db,
): Promise<number> {
  const g = schema.aiGenerations;
  const qui: SQL[] = [];
  if (v.cartId) qui.push(eq(g.cartId, v.cartId));
  if (v.customerId) qui.push(eq(g.customerId, v.customerId));
  // « local » : aucune adresse transmise (développement) ; elle ne désigne personne.
  if (v.ip && v.ip !== "local") qui.push(eq(g.ip, v.ip));
  if (!qui.length) return 0;
  const [r] = await lecteur
    .select({ n: raw<number>`count(*)::int` })
    .from(g)
    .where(
      and(
        filtreDuPerimetre("affiches"),
        ligneNEstPasUneTuile(),
        ne(g.status, "echec"),
        raw`${g.origine} is distinct from 'stand'`,
        raw`${g.createdAt} > now() - interval '1 hour'`,
        or(...qui),
      ),
    );
  return Number(r?.n ?? 0);
}

/**
 * Le plafond des fonds ce mois-ci (réglage « ia.fondPlafondMensuelCents »,
 * sinon la moitié de celui des affiches), pour les écrans qui le montrent à
 * côté de celui des affiches. Les fonds le relisent avec leurs réglages.
 */
export async function plafondDesFondsDuMois(
  plafondAffichesCents: number,
): Promise<ReturnType<typeof plafondDesFonds>> {
  const [ligne] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(eq(schema.settings.key, CLE_PLAFOND_FONDS));
  return plafondDesFonds(ligne?.value, plafondAffichesCents);
}

/* -------------------------------------------------------------------------- */
/*  Fichiers                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Résout un chemin stocké en base (« ia/xxx.jpg ») en chemin disque.
 * Renvoie null si la valeur essaie de sortir du dossier des assets : les
 * chemins viennent de la base, mais un jour l'un d'eux viendra d'ailleurs.
 */
export function cheminDisque(relatif: string | null | undefined): string | null {
  if (!relatif) return null;
  const chemin = resolve(ASSETS_DIR, relatif);
  return chemin.startsWith(IA_DIR) ? chemin : null;
}

const MIME_SORTIE: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/**
 * Filigrane brûlé dans les pixels de l'aperçu : un cercle fin au centre et le
 * logo de la boutique à l'intérieur, en blanc presque transparent.
 *
 * Un calque CSS se retire depuis l'inspecteur du navigateur en trois clics ;
 * une image marquée, non. Densité réglée pour gêner la réutilisation sans
 * empêcher de juger l'affiche.
 *
 * C'est le MÊME fichier que celui du navigateur (apps/web/public), pour que
 * l'aperçu IA et l'aperçu du configurateur portent la même marque.
 */
const LOGO_FILIGRANE = resolve(
  fileURLToPath(import.meta.url),
  "../../marque/logo-filigrane.png",
);

/**
 * Le logo blanc ramené à une opacité donnée : on multiplie son canal alpha.
 *
 * En DEUX passes, comme la signature de pdf.ts : le logo mis à sa taille,
 * puis un pixel d'opacité posé en « dest-in » sur toute l'image, qui
 * multiplie la transparence de chaque pixel sans toucher à sa couleur.
 * L'ancienne chaîne (extractChannel puis linear) n'atténuait rien — sharp
 * range lui-même l'ordre des opérations d'une chaîne, et la couche sortait
 * intacte : le logo des aperçus était blanc OPAQUE, quand celui du module
 * est à 40 %. Agrandi à la demande de la boutique, il couvrait l'affiche.
 */
async function logoAttenue(largeur: number, opacite: number, sombre: boolean): Promise<Buffer> {
  const base = sharp(LOGO_FILIGRANE).resize({ width: largeur });
  // negate() sans toucher à l'alpha : la silhouette blanche devient noire,
  // ses bords transparents restent transparents.
  const logo = await (sombre ? base.negate({ alpha: false }) : base).png().toBuffer();
  return sharp(logo)
    .composite([
      {
        input: Buffer.from([255, 255, 255, Math.round(255 * Math.min(1, Math.max(0, opacite)))]),
        raw: { width: 1, height: 1, channels: 4 },
        tile: true,
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer();
}

/**
 * Calques à composer sur l'aperçu : un cercle fin au centre, et le logo à
 * l'intérieur, en blanc presque transparent — le MÊME dessin que le filigrane
 * du configurateur (packages/configurator/src/components/Filigrane.tsx), lu
 * dans les MÊMES nombres (`FILIGRANE`, packages/types) : un panier qui mêle
 * une affiche composée et une affiche tirée d'une photo porte deux fois la
 * même marque.
 *
 * Il remplace une grille de logos en diagonale, doublée d'une ombre sombre,
 * qui couvrait toute l'image. La boutique la voulait plus discrète. Le cercle
 * reste AU CENTRE, là où un recadrage ne peut pas l'ôter sans emporter le
 * sujet de l'affiche.
 *
 * Tout se mesure sur le PETIT côté de l'image, comme dans le module (dont
 * l'aperçu, toujours en portrait, a sa largeur pour petit côté). Mesuré sur
 * la largeur, le cercle d'un aperçu en paysage débordait en haut et en bas.
 *
 * Le cercle est un SVG rendu par sharp, à la taille exacte de l'image : un
 * trait vectoriel reste net, là où un anneau dessiné en pixels se crénelle.
 *
 * Seuls les aperçus fabriqués APRÈS un réglage le portent : ceux qui dorment
 * déjà sur le disque ont leur filigrane cuit dedans.
 */
async function calquesFiligrane(
  largeur: number,
  hauteur: number,
  /** Centre du filigrane en fractions de l'image ; absent = le milieu. */
  centre?: { x: number; y: number },
  /** Sans l'anneau : le logo seul (ciel d'un couple, signe sans cercle, 27/11). */
  anneau = true,
): Promise<{ input: Buffer; left: number; top: number }[]> {
  const cx = largeur * (centre?.x ?? 0.5);
  const cy = hauteur * (centre?.y ?? 0.5);
  const petitCote = Math.min(largeur, hauteur);
  const rayon = Math.round(petitCote * FILIGRANE.rayonCercle);
  // Le trait suit la taille de l'image : `traitCercle` est l'épaisseur VUE
  // sur un aperçu d'environ 600 px de large, celle que garde le module.
  const epaisseur = Math.max(1, (petitCote * FILIGRANE.traitCercle) / 600);

  const cercle = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${largeur}" height="${hauteur}">` +
      `<circle cx="${cx}" cy="${cy}" r="${rayon}" fill="none" ` +
      `stroke="#ffffff" stroke-opacity="${FILIGRANE.opaciteCercle}" stroke-width="${epaisseur}"/>` +
      `</svg>`,
  );

  const logoLargeur = Math.max(80, Math.round(petitCote * FILIGRANE.largeurLogo));
  const logo = await logoAttenue(logoLargeur, FILIGRANE.opaciteLogo, false);
  const { width: lw = logoLargeur, height: lh = Math.round(logoLargeur * 0.444) } =
    await sharp(logo).metadata();

  return [
    ...(anneau ? [{ input: cercle, left: 0, top: 0 }] : []),
    {
      input: logo,
      left: Math.round(cx - lw / 2),
      top: Math.round(cy - lh / 2),
    },
  ];
}

/** Aperçu filigrané : 1024 px au plus grand côté, JPEG (léger à servir). */
export async function fabriquerApercu(
  pleine: Buffer,
  nom: string,
  /**
   * Où centrer le filigrane (fractions). Le ciel étoilé (26/11) le pose sur
   * sa carte, plus basse que le milieu : centré sur l'image, son cercle
   * tombait à côté de celui du ciel et se voyait comme une erreur.
   */
  centre?: { x: number; y: number },
  /**
   * L'anneau du filigrane (27/11, relecture : « on voit un troisième grand
   * cercle gris qui entoure les deux cercles dorés ») : il a la taille du
   * cercle du ciel de cette nuit ; un couple ou un signe sans cercle s'en
   * passe. Les autres affiches ne changent pas.
   */
  anneau = true,
): Promise<string> {
  const reduite = await sharp(pleine)
    .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
    .toBuffer();
  const meta = await sharp(reduite).metadata();
  const marquee = await sharp(reduite)
    .composite(await calquesFiligrane(meta.width ?? 1024, meta.height ?? 1024, centre, anneau))
    .jpeg({ quality: 82 })
    .toBuffer();
  await writeFile(resolve(IA_DIR, nom), marquee);
  return `ia/${nom}`;
}

/**
 * Le fichier prêt pour l'imprimeur : A3 vertical, 300 points par pouce.
 *
 * 3508 x 4961 pixels, c'est un A3 à 300 points par pouce. La génération sort
 * en 1584 x 2240, même rapport exactement : l'agrandissement ne déforme donc
 * rien, il ajoute seulement des pixels.
 *
 * `lanczos3` est le rééchantillonnage qui garde les bords nets — sur des
 * aplats de couleur, un agrandissement mou se verrait tout de suite. Et la
 * résolution est ÉCRITE dans le fichier : sans elle, un logiciel de mise en
 * page suppose 72 points par pouce et propose d'imprimer l'affiche en A1.
 *
 * L'original généré n'est jamais remplacé : un agrandissement se refait, une
 * génération non.
 *
 * Plus appelée depuis le 26/11 : le PDF d'impression part de la pleine
 * définition, et ce fichier n'était relu nulle part (voir /ia/generer).
 */
const IMPRESSION_A3 = { largeur: 3508, hauteur: 4961, dpi: 300 } as const;

export async function fabriquerFichierImpression(
  pleine: Buffer,
  nom: string,
  /** En paysage, la même feuille couchée : sinon « cover » en couperait les côtés. */
  paysage = false,
): Promise<string> {
  const fichier = await sharp(pleine)
    .resize({
      width: paysage ? IMPRESSION_A3.hauteur : IMPRESSION_A3.largeur,
      height: paysage ? IMPRESSION_A3.largeur : IMPRESSION_A3.hauteur,
      fit: "cover",
      kernel: "lanczos3",
    })
    .withMetadata({ density: IMPRESSION_A3.dpi })
    .png({ compressionLevel: 9 })
    .toBuffer();
  await writeFile(resolve(IA_DIR, nom), fichier);
  return `ia/${nom}`;
}

/* -------------------------------------------------------------------------- */
/*  Appel du modèle                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Édite la photo du client avec le modèle d'images d'OpenAI et renvoie
 * l'image produite.
 *
 * ÉDITION et non génération : la photo est l'entrée, c'est elle qui porte le
 * lieu et les visages. Une génération à partir du seul texte donnerait une
 * jolie affiche qui n'aurait rien à voir avec le souvenir du client.
 */
async function editerImage(
  photo: Buffer,
  nomPhoto: string,
  consigne: string,
  modele: string,
  taille: string,
  qualite: string,
  fidelite: string,
  /**
   * Les affiches de référence, dans l'ordre. Elles deviennent IMAGE 2, 3 et 4
   * de la consigne ; la photo du client reste IMAGE 1.
   */
  references: { nom: string; donnees: Buffer }[] = [],
  surUsage?: (usage: UsageOpenAI | null) => void,
  surEnvoi?: (envoi: EnvoiAuModele) => void,
): Promise<Buffer> {
  // L'ORDRE fait le sens : la photo d'abord, c'est elle qui porte la scène.
  // Une référence en premier ferait recopier son contenu, et le client
  // recevrait une affiche qui n'est pas la sienne.
  return editerImages(
    [
      { nom: nomPhoto, donnees: photo, type: "image/jpeg" },
      ...references.map((r) => ({ nom: r.nom, donnees: r.donnees, type: "image/png" })),
    ],
    consigne,
    modele,
    taille,
    qualite,
    fidelite,
    surUsage,
    surEnvoi,
  );
}

/** Une image envoyée au modèle : son nom, ses octets, son type. */
export interface ImageEnvoyee {
  nom: string;
  donnees: Buffer;
  type: string;
}

/* -------------------------------------------------------------------------- */
/*  Le vrai coût d'une image (25/11)                                           */
/* -------------------------------------------------------------------------- */

/**
 * Ce qu'OpenAI dit avoir consommé pour une image : il le renvoie avec elle
 * (`usage`). Le BO comptait 8 c par image, un chiffre fixe jamais recalé ;
 * une affiche en haute qualité, avec la photo en haute fidélité, coûte
 * plusieurs fois plus — et le plafond du mois, calculé sur ces 8 c, ne
 * protégeait plus rien (le crédit s'est vidé le 25/11 au soir).
 */
export interface UsageOpenAI {
  input_tokens?: number;
  output_tokens?: number;
  input_tokens_details?: { text_tokens?: number; image_tokens?: number };
}

/**
 * Prix en dollars par MILLION de tokens, tels qu'OpenAI les publie (relevés
 * le 25/11 pour gpt-image-2 : texte envoyé 5 $, image envoyée 8 $, image
 * produite 30 $). Un modèle absent d'ici garde l'estimation du réglage.
 */
const PRIX_PAR_MILLION: Record<string, { texte: number; imageEntree: number; sortie: number }> = {
  "gpt-image-2": { texte: 5, imageEntree: 8, sortie: 30 },
  "gpt-image-1": { texte: 5, imageEntree: 10, sortie: 40 },
};
/** Dollars → euros, arrondi prudent (le BO compte en euros). */
const EUROS_PAR_DOLLAR = 0.9;

/**
 * Le coût réel d'une image, en centimes d'euro, d'après sa consommation ;
 * null si on ne sait pas le calculer (modèle inconnu, réponse sans `usage`).
 */
export function coutReelCents(modele: string, usage: UsageOpenAI | null | undefined): number | null {
  const prix = PRIX_PAR_MILLION[modele.replace(/-\d{4}-\d{2}-\d{2}$/, "")];
  if (!prix || !usage) return null;
  const entree = Number(usage.input_tokens ?? 0);
  const sortie = Number(usage.output_tokens ?? 0);
  if (!Number.isFinite(entree) || !Number.isFinite(sortie) || entree + sortie <= 0) return null;
  const images = Number(usage.input_tokens_details?.image_tokens ?? 0);
  const texte = Number(usage.input_tokens_details?.text_tokens ?? Math.max(0, entree - images));
  const dollars = (texte * prix.texte + images * prix.imageEntree + sortie * prix.sortie) / 1_000_000;
  return Math.max(1, Math.round(dollars * EUROS_PAR_DOLLAR * 100));
}

/**
 * Les jetons qu'une image de gpt-image-2 coûte à PRODUIRE, d'après sa taille
 * et sa qualité (26/11) : la règle du calculateur d'OpenAI (« Select a model,
 * quality, and size to estimate output tokens »), relevée par un développeur
 * sur le forum d'OpenAI et vérifiée par un essai sur les six prix qu'OpenAI
 * publie pour ce modèle (1024 × 1024 et 1024 × 1536, en low, medium et
 * high). Plus grande, l'image coûte plus, mais pas en proportion des pixels :
 * 9 055 jetons en 1584 × 2240, 16 765 en 2416 × 3424, contre 5 488 en
 * 1024 × 1536. null quand la règle ne dit rien (« auto », xhigh…).
 */
export function jetonsDeSortie(taille: string, qualite: string): number | null {
  const facteur = ({ low: 16, medium: 48, high: 96 } as Record<string, number>)[qualite];
  const [l = 0, h = 0] = taille.split("x").map(Number);
  if (!facteur || !l || !h) return null;
  const grille = facteur * Math.round((facteur * Math.min(l, h)) / Math.max(l, h));
  return Math.ceil((grille * (2_000_000 + l * h)) / 4_000_000);
}

/**
 * Ce que coûtera une affiche AVANT de la créer, en centimes d'euro (26/11) :
 * la sortie (ci-dessus) au tarif publié, plus l'entrée — la photo, au plus
 * 1 536 jetons d'image (1,2 c), et la consigne, 5 000 à 8 000 caractères
 * (moins d'un centime) —, comptée pour 2 c. Pour gpt-image-2 seulement : la
 * règle des jetons n'est vérifiée que pour lui. Le BO l'affiche ; le plafond,
 * lui, compte le vrai coût de chaque image (`coutReelCents`).
 */
export function coutAttenduCents(modele: string, taille: string, qualite: string): number | null {
  if (!/^gpt-image-2(-\d{4}-\d{2}-\d{2})?$/.test(modele)) return null;
  const jetons = jetonsDeSortie(taille, qualite);
  if (jetons === null) return null;
  const dollars = (jetons * PRIX_PAR_MILLION["gpt-image-2"]!.sortie) / 1_000_000 + 0.02;
  return Math.round(dollars * EUROS_PAR_DOLLAR * 100);
}

/**
 * Ce qui part au modèle à chaque essai (26/11) : la taille, et la qualité —
 * null quand elle ne part pas (le repli « sans option » : OpenAI choisit).
 */
export interface EnvoiAuModele {
  taille: string;
  qualite: string | null;
}

/**
 * Le coût ATTENDU d'une image de ce modèle, ou null s'il ne se calcule pas
 * (relecture du 26/11). gpt-image-2 a son tarif et sa règle des jetons. Ses
 * suites sans tarif connu ici (gpt-image-2.5-sunburst, le modèle par défaut,
 * gpt-image-2.5-flare…) font les mêmes tailles, jusqu'à 2416 × 3424 : elles
 * comptent AU MOINS comme gpt-image-2 — sans cela, chacune de leurs images
 * comptait 8 c au plafond, quelle que soit sa taille, pour 26 à 47 c
 * attendus. Une qualité inconnue (« auto », pas envoyée) compte comme
 * « high », la plus chère : un plafond doit compter large.
 *
 * La taille « auto » (le modèle décide) compte comme la plus grande des
 * tailles standard, 1024 × 1536, marquée « estimé » (relecture finale du
 * 26/11) : la règle des jetons ne dit rien d'« auto », et ces affiches
 * retombaient sur les 8 c du réglage, pour 17 c attendus — au plafond comme
 * dans la tuile du BO.
 */
export function coutAttenduDuModele(
  modele: string,
  taille: string,
  qualite: string | null,
): { cents: number; estime: boolean } | null {
  if (!modele.startsWith("gpt-image-2")) return null;
  const q = qualite && ["low", "medium", "high"].includes(qualite) ? qualite : "high";
  const auto = taille === "auto";
  const t = auto ? "1024x1536" : taille;
  const exact = coutAttenduCents(modele, t, q);
  if (exact !== null) return { cents: exact, estime: auto };
  const comme2 = coutAttenduCents("gpt-image-2", t, q);
  return comme2 === null ? null : { cents: comme2, estime: true };
}

/**
 * Le coût à ranger pour une image créée (relecture du 26/11) : le vrai,
 * d'après ce qu'OpenAI dit avoir consommé ; à défaut — modèle sans tarif
 * ici, réponse sans `usage`, image coupée au délai —, l'estimation du
 * réglage, mais jamais moins que le coût attendu pour sa taille et sa
 * qualité (`coutAttenduDuModele`).
 *
 * Une suite de gpt-image-2 sans tarif ici (gpt-image-2.5…) dont OpenAI a
 * dit la consommation compte aussi AU MOINS ce qu'elle coûterait au tarif
 * de gpt-image-2 (relecture finale du 26/11) : une image plus grande que
 * prévu (« auto ») se paie comme telle, au lieu des 8 c du réglage.
 */
export function coutDeLImage(
  modele: string,
  usage: UsageOpenAI | null,
  envoi: EnvoiAuModele,
  coutParImageCents: number,
): number {
  const reel = coutReelCents(modele, usage);
  if (reel !== null) return reel;
  const comme2 = modele.startsWith("gpt-image-2") ? coutReelCents("gpt-image-2", usage) : null;
  return Math.max(
    coutParImageCents,
    coutAttenduDuModele(modele, envoi.taille, envoi.qualite)?.cents ?? 0,
    comme2 ?? 0,
  );
}

/** Le délai dépassé : le nôtre (AbortSignal.timeout), ou celui de Node. */
export function delaiDepasse(e: unknown): boolean {
  const nom = (e as { name?: unknown } | null)?.name;
  if (nom === "TimeoutError" || nom === "AbortError") return true;
  const cause = (e as { cause?: { code?: unknown; name?: unknown } } | null)?.cause;
  return (
    cause?.name === "TimeoutError" ||
    cause?.code === "UND_ERR_HEADERS_TIMEOUT" ||
    cause?.code === "UND_ERR_BODY_TIMEOUT"
  );
}

/**
 * Une erreur levée APRÈS la réponse 200 d'OpenAI (relecture finale du
 * 26/11) : l'image a été dessinée, donc payée, même si sa réponse s'est
 * perdue en route. L'erreur garde son message ; elle est seulement marquée.
 */
function marquerFacturee(e: unknown): Error {
  const erreur = e instanceof Error ? e : new Error(String(e));
  return Object.assign(erreur, { facturee: true });
}

/** Vrai pour une erreur marquée par `marquerFacturee`. */
export function erreurFacturee(e: unknown): boolean {
  return (e as { facturee?: unknown } | null)?.facturee === true;
}

/**
 * Ce que coûte une création ÉCHOUÉE (relecture du 26/11). Un refus d'OpenAI
 * (400, modération, 500, crédit épuisé) n'est pas facturé : 0, comme avant.
 * Mais une image coupée au délai a été dessinée, et payée : sans compte, le
 * plafond ne la voyait pas, et une taille trop lente pour le délai faisait
 * payer chaque nouvel essai de la cliente. Et une image reçue, puis perdue
 * plus loin (disque, aperçu), a son vrai coût. Une réponse 200 coupée en
 * route (`erreurFacturee`) compte comme une création coupée au délai.
 */
export function coutDUnEchec(
  erreur: unknown,
  o: { modele: string; envoi: EnvoiAuModele; usage: UsageOpenAI | null; coutParImageCents: number },
): number {
  if (o.usage) return coutDeLImage(o.modele, o.usage, o.envoi, o.coutParImageCents);
  return delaiDepasse(erreur) || erreurFacturee(erreur)
    ? coutDeLImage(o.modele, null, o.envoi, o.coutParImageCents)
    : 0;
}

/** Le vrai coût est en ligne depuis le 25/11 à 20 h 15 (00b2d69) ; avant, 8 c fixes. */
const VRAI_COUT_DEPUIS = Date.parse("2026-11-25T19:15:00Z");

/**
 * Le coût rangé pour cette image est-il une ESTIMATION (le réglage, 8 c) ?
 * Oui pour un modèle sans tarif ci-dessus (gpt-image-2.5-sunburst…) et pour
 * les images d'avant le vrai coût. La galerie du BO le dit (26/11) : sans ça,
 * 8 c en 1024 × 1536 comme en 1584 × 2240 laissaient croire que la taille ne
 * coûtait rien de plus (relecture de « qualité affiches IA pas top »).
 */
export function coutEstime(modele: string | null, creeLe: Date | string | null): boolean {
  if (!modele || !PRIX_PAR_MILLION[modele.replace(/-\d{4}-\d{2}-\d{2}$/, "")]) return true;
  const le = creeLe ? new Date(creeLe).getTime() : Number.NaN;
  return !(le >= VRAI_COUT_DEPUIS);
}

/**
 * Ce qu'une réponse 400 d'OpenAI refuse (26/11) : la taille, la fidélité
 * d'entrée, la qualité (ou une option inconnue) — ou autre chose, qu'aucun
 * nouvel essai ne réparerait (la modération, une photo illisible…).
 *
 * Le champ `param` de l'erreur d'abord, quand OpenAI le donne : une erreur
 * sur un AUTRE champ (la photo trop lourde, la consigne trop longue) n'est
 * réparée par aucun repli. Sinon les mots du message — la taille avant
 * « unknown / unsupported » : « Unsupported size » ne doit pas faire retirer
 * la qualité.
 */
export function optionRefusee(detail: string): "taille" | "fidelite" | "qualite" | null {
  let message = detail;
  let param = "";
  try {
    const erreur = (JSON.parse(detail) as { error?: { message?: unknown; param?: unknown } }).error;
    if (erreur) {
      message = String(erreur.message ?? detail);
      param = String(erreur.param ?? "");
    }
  } catch {
    // Pas du JSON : on lit le texte tel quel.
  }
  if (param)
    return param === "size"
      ? "taille"
      : param === "input_fidelity"
        ? "fidelite"
        : param === "quality"
          ? "qualite"
          : null;
  if (/input_fidelity/i.test(message) && !/quality/i.test(message)) return "fidelite";
  if (/quality/i.test(message)) return "qualite";
  if (/\bsize\b|resolution|dimension|pixel/i.test(message)) return "taille";
  if (/unknown|unsupported/i.test(message)) return "qualite";
  return null;
}

/**
 * La taille où repartir quand OpenAI refuse celle demandée (26/11) : la
 * taille sûre du même sens — 1584 × 2240 en portrait, 2240 × 1584 en
 * paysage —, et seulement en DESCENDANT. Une taille déjà sûre ou plus petite
 * (1024 × 1536, celle des fonds), un carré, « auto », ou un modèle qui ne
 * fait que les tailles standard : rien, l'erreur reste une erreur.
 */
export function tailleDeRepli(modele: string, taille: string): string | null {
  if (!modele.startsWith("gpt-image-2")) return null;
  const [l = 0, h = 0] = taille.split("x").map(Number);
  if (!l || !h || l === h) return null;
  const sure = l < h ? TAILLE_SURE : TAILLE_PAYSAGE;
  const [sl = 0, sh = 0] = sure.split("x").map(Number);
  return l * h > sl * sh ? sure : null;
}

/**
 * L'appel au modèle d'images, pour une ou plusieurs images d'entrée, dans
 * l'ordre où la consigne les nomme (IMAGE 1, IMAGE 2…).
 *
 * Sorti d'`editerImage` le 20/11 pour « Créer un fond » (fonds-ia.ts), qui
 * envoie la photo d'un lieu et deux décors d'exemple, ou, dans la discussion
 * d'un fond, la version courante et la photo : Margaux
 * (« un programme où j'ai juste à mettre des photos et qu'il me génère des
 * fonds automatiquement ») passe par le MÊME appel que les affiches tirées
 * d'une photo — même clé, même passerelle, même repli sans options.
 */
export async function editerImages(
  images: ImageEnvoyee[],
  consigne: string,
  modele: string,
  taille: string,
  qualite: string,
  fidelite: string,
  /** Reçoit ce qu'OpenAI dit avoir consommé (25/11), pour le vrai coût. */
  surUsage?: (usage: UsageOpenAI | null) => void,
  /**
   * Reçoit, AVANT chaque essai, ce qui part au modèle : la taille, et la
   * qualité (null : pas envoyée). Le dernier appel est donc la requête
   * acceptée — sa taille est celle de l'image rendue, qui diffère de
   * `taille` quand le filet de la taille est passé (26/11) —, ou celle qui a
   * échoué : coupée au délai, c'est elle qui est payée (relecture du 26/11 :
   * le journal et le coût disent ce qui est vraiment parti, pas le réglage).
   */
  surEnvoi?: (envoi: EnvoiAuModele) => void,
): Promise<Buffer> {
  if (!images.length) throw new Error("Aucune image à envoyer au modèle");
  // En développement sans clé : aucune vraie image, une simulation filigranée.
  if (simulationDev || pasDAppelOpenAIReel()) return imageDeSimulation(images[0]!.donnees, taille);
  // Le compte qui sert, puis l'autre s'il est refusé (06/12, « prévoir un
  // compte de sauvetage ») : openai-comptes.ts.
  const comptes = await comptesAEssayer();
  if (!comptes.length) throw new Error("OpenAI : aucune clé posée (BO › Affiches IA › Comptes OpenAI)");
  let rang = 0;
  // gpt-image-2 lit TOUJOURS la photo en haute fidélité et refuse
  // « input_fidelity » (OpenAI : « For gpt-image-2, omit this parameter ») :
  // envoyé quand même, il faisait échouer le premier essai, et le repli
  // retirait AUSSI la qualité — l'affiche partait en « auto » au lieu de la
  // qualité réglée (26/11, Margaux : « qualité affiches IA pas top »).
  const fideliteRefusee = /^gpt-image-2(-\d{4}-\d{2}-\d{2})?$/.test(modele);
  const envoyer = async (
    tailleEnvoyee: string,
    avecQualite: boolean,
    avecFidelite: boolean,
  ): Promise<Response> => {
    const form = new FormData();
    // Une image seule part sous « image », plusieurs sous « image[] » : c'est
    // ce que faisait l'appel des affiches, à l'identique.
    const champ = images.length > 1 ? "image[]" : "image";
    for (const im of images)
      form.append(champ, new Blob([new Uint8Array(im.donnees)], { type: im.type }), im.nom);
    form.append("prompt", consigne);
    form.append("model", modele);
    form.append("size", tailleEnvoyee);
    form.append("n", "1");
    if (avecQualite && qualite) form.append("quality", qualite);
    if (avecFidelite && fidelite && !fideliteRefusee) form.append("input_fidelity", fidelite);
    return fetch(OPENAI_IMAGES_EDITS, {
      method: "POST",
      headers: { Authorization: `Bearer ${comptes[rang]!.cle}` },
      body: form,
      signal: AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });
  };

  // Les replis, chacun une fois au plus, dans l'ordre où OpenAI refuse.
  //  - La TAILLE (26/11) : 2416 × 3424 est permise par la documentation de
  //    gpt-image-2, mais pas « garantie » partout (gpt-image-2.5 la dit
  //    expérimentale). Refusée, l'affiche repart à la taille sûre du même
  //    sens, AVEC sa qualité : mieux vaut 1584 × 2240 que rien.
  //  - Les options fines (qualité, fidélité d'entrée) n'existent pas sur tous
  //    les modèles : plutôt que de perdre la génération, on réessaie sans
  //    celle qui est refusée. La fidélité seule refusée ne retire plus la
  //    qualité (26/11).
  // Le journal dit chaque repli, avec la raison. Une réponse 400 arrive en
  // une seconde : les replis ne rallongent pas l'attente de la cliente.
  let tailleEnvoyee = taille;
  let avecQualite = true;
  let avecFidelite = true;
  let tailleRepliee = false;
  let res: Response;
  for (;;) {
    surEnvoi?.({ taille: tailleEnvoyee, qualite: avecQualite && qualite ? qualite : null });
    res = await envoyer(tailleEnvoyee, avecQualite, avecFidelite);
    if (res.ok) break;
    const detail = await res.text();
    const refus = res.status === 400 ? optionRefusee(detail) : null;
    const raison = detail.replace(/\s+/g, " ").slice(0, 300);
    const repli = tailleRepliee ? null : tailleDeRepli(modele, tailleEnvoyee);
    if (refus === "taille" && repli) {
      console.warn(
        `[ia] ${modele} refuse la taille ${tailleEnvoyee} : nouvel essai en ${repli} ` +
          `(taille sûre, mêmes options) — ${raison}`,
      );
      tailleEnvoyee = repli;
      tailleRepliee = true;
    } else if (refus === "fidelite" && avecFidelite && fidelite && !fideliteRefusee) {
      console.warn(
        `[ia] ${modele} refuse la fidélité « ${fidelite} » : nouvel essai avec la qualité ` +
          `« ${qualite} », sans la fidélité — ${raison}`,
      );
      avecFidelite = false;
    } else if (
      refus === "qualite" &&
      ((avecQualite && qualite) || (avecFidelite && fidelite && !fideliteRefusee))
    ) {
      console.warn(
        `[ia] ${modele} refuse une option (qualité « ${qualite} », fidélité « ${fidelite} ») : ` +
          `nouvel essai SANS qualité ni fidélité — ${raison}`,
      );
      avecQualite = false;
      avecFidelite = false;
    } else if (refusDuCompte(res.status, detail)) {
      // LE SAUVETAGE (06/12) : ce compte n'a plus de crédit, ou sa clé est
      // refusée — rien n'a été dessiné ni payé. L'autre compte reprend la
      // même demande, avec les mêmes options ; sans autre compte, l'échec
      // remonte comme avant (402 « momentanément suspendue », courrier).
      const refuse = comptes[rang]!.id;
      noterRefusDuCompte(refuse);
      const suivant = comptes[rang + 1]?.id;
      if (!suivant) throw new Error(`OpenAI HTTP ${res.status} ${detail.slice(0, 500)}`);
      console.warn(
        `[ia] compte OpenAI n° ${refuse} refusé (HTTP ${res.status}) : nouvel essai avec le compte ` +
          `n° ${suivant} — ${raison}`,
      );
      rang++;
      void alerterBasculeDeCompte(refuse, suivant);
    } else throw new Error(`OpenAI HTTP ${res.status} ${detail.slice(0, 500)}`);
  }

  let json: { data?: { b64_json?: string; url?: string }[]; usage?: UsageOpenAI };
  try {
    json = (await res.json()) as typeof json;
  } catch (e) {
    // OpenAI a répondu 200 : l'image est dessinée, et payée. Une réponse
    // coupée en route (« terminated ») ou illisible compte donc au plafond
    // comme une création coupée au délai (`coutDUnEchec`, relecture finale
    // du 26/11) — elle comptait 0, comme un refus.
    throw marquerFacturee(e);
  }
  surUsage?.(json.usage ?? null);
  const premiere = json.data?.[0];
  if (premiere?.b64_json) return Buffer.from(premiere.b64_json, "base64");
  if (premiere?.url) {
    const img = await fetch(premiere.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`Téléchargement image HTTP ${img.status}`);
    return Buffer.from(await img.arrayBuffer());
  }
  throw new Error("Réponse OpenAI sans image");
}

/* -------------------------------------------------------------------------- */
/*  Rattachement au paiement                                                  */
/* -------------------------------------------------------------------------- */

/** Ce que le rattachement lit d'une génération pour choisir celle d'une ligne. */
export interface GenerationARattacher {
  id: number;
  publicId: string;
  productId: number | null;
  orderItemId: number | null;
}

/**
 * La génération à rattacher à une ligne de la commande payée, ou null.
 *
 * Du plus sûr au plus approximatif : l'identifiant que la ligne annonce
 * (`config.aiPublicId`), puis une liaison déjà posée (POST /ia/lier), puis la
 * plus récente du même produit — `generations` arrive de la plus récente à la
 * plus ancienne. Une génération déjà `retenues` pour une autre ligne n'est
 * jamais reprise.
 *
 * Le dernier repli est réservé aux lignes qui n'annoncent RIEN (20/11) : c'est
 * le filet des paniers construits par une version plus ancienne de la
 * boutique. Une ligne qui annonce sa génération s'imprime avec CELLE-LÀ
 * (configAImprimer, fichiers-impression.ts) ; lui en rattacher une autre
 * marquait payée — et effaçait la photo d'origine de — une affiche que
 * personne n'avait achetée. C'est ce qui arrivait à la seconde de deux lignes
 * qui annoncent la même génération (la création seule, puis la même avec des
 * personnages) : la première prend la génération, la seconde n'en emprunte
 * plus aucune autre.
 */
export function candidatDeLaLigne<G extends GenerationARattacher>(
  ligne: { id: number; productId: number | null; config: unknown },
  generations: readonly G[],
  retenues: ReadonlySet<number>,
): G | null {
  const libre = (g: G) => !retenues.has(g.id);
  const annonce = (ligne.config as { aiPublicId?: unknown } | null)?.aiPublicId;
  // Une annonce vide n'annonce rien : elle sautait déjà la première recherche.
  const publicId = typeof annonce === "string" && annonce !== "" ? annonce : null;
  return (
    (publicId !== null
      ? generations.find((g) => g.publicId === publicId && libre(g))
      : undefined) ??
    generations.find((g) => g.orderItemId === ligne.id && libre(g)) ??
    (publicId === null
      ? generations.find(
          (g) =>
            g.orderItemId == null &&
            libre(g) &&
            ligne.productId != null &&
            g.productId === ligne.productId,
        )
      : undefined) ??
    null
  );
}

/**
 * Rattache les générations d'un panier aux lignes de la commande payée et
 * pose `paidAt`. C'est cette date qui les sort de la purge : une affiche
 * achetée doit être réimprimable dans six mois.
 *
 * Ligne par ligne, du plus sûr au plus approximatif (candidatDeLaLigne) :
 * l'identifiant que la boutique a rangé dans `order_item.config.aiPublicId`,
 * puis une liaison déjà posée (POST /ia/lier), puis à défaut — pour une ligne
 * qui n'annonce aucune génération — la plus récente du même produit. Ce
 * dernier repli n'est qu'un filet : sans lui, un panier construit par une
 * version plus ancienne de la boutique perdrait son affiche.
 *
 * `config` vient du navigateur du client : on ne cherche l'identifiant qu'il
 * annonce que parmi les générations de SON panier, jamais dans toute la table.
 * Réclamer l'affiche d'un autre reviendrait sinon à la lui offrir.
 *
 * Ne lève jamais : une commande payée reste payée même si le rattachement
 * échoue. On perdrait l'image, pas l'argent.
 */
export async function rattacherGenerationsAuPanier(
  orderId: number,
  cartId: string | null,
  customerId: number | null,
): Promise<number> {
  if (!cartId) return 0;
  try {
    const generations = await db
      .select()
      .from(schema.aiGenerations)
      .where(
        and(
          eq(schema.aiGenerations.cartId, cartId),
          eq(schema.aiGenerations.status, "prete"),
          isNull(schema.aiGenerations.paidAt),
        ),
      )
      .orderBy(desc(schema.aiGenerations.createdAt));

    if (!generations.length) return 0;

    const lignes = await db
      .select()
      .from(schema.orderItems)
      .where(eq(schema.orderItems.orderId, orderId))
      .orderBy(asc(schema.orderItems.id));
    const maintenant = new Date();
    const retenues = new Set<number>();
    let rattachees = 0;

    for (const ligne of lignes) {
      const candidate = candidatDeLaLigne(ligne, generations, retenues);
      if (!candidate) continue;
      await db
        .update(schema.aiGenerations)
        .set({
          orderItemId: ligne.id,
          paidAt: maintenant,
          customerId: customerId ?? candidate.customerId,
        })
        .where(eq(schema.aiGenerations.id, candidate.id));
      retenues.add(candidate.id);
      rattachees++;
    }
    // La photo d'origine des affiches vendues part tout de suite (20/11) : à
    // part, pour qu'un disque récalcitrant ne fasse pas croire le
    // rattachement manqué. La purge horaire rattrape ce qui reste.
    try {
      await effacerPhotosDOrigine(
        generations.filter((g) => retenues.has(g.id)).map((g) => nomDansIa(g.sourcePath)),
      );
    } catch (e) {
      console.error("Photos d'origine non effacées (commande " + orderId + ") :", e);
    }
    return rattachees;
  } catch (e) {
    console.error("Rattachement des générations IA échoué (commande " + orderId + ") :", e);
    return 0;
  }
}

/**
 * Efface la photo d'origine d'affiches VENDUES (20/11, Alexandra : « une fois
 * la commande validée elle doit être supprimée du server (celle d'origine)
 * […] on va pas tout stocker »).
 *
 * Elle n'a servi qu'à fabriquer l'affiche : l'impression part de la pleine
 * définition (configAImprimer), et rien d'autre ne la relit — son
 * chemin ne vit que dans la page ouverte (AfficheIA.tsx), que la vente
 * referme. Elle quitte donc toutes les générations qui la partagent (les
 * autres styles essayés avec elle) ; leurs aperçus, pleines définitions et
 * fichiers d'impression restent. La base d'abord, le disque ensuite : un
 * fichier qui résisterait finit en photo orpheline, que la purge efface.
 * Rend le nombre de photos effacées (ou, en simulation, qui le seraient).
 */
async function effacerPhotosDOrigine(
  noms: Iterable<string | null>,
  simulation = false,
): Promise<number> {
  let effacees = 0;
  for (const nom of new Set(noms)) {
    if (!nom) continue;
    if (!simulation)
      await db
        .update(schema.aiGenerations)
        .set({ sourcePath: null })
        .where(eq(schema.aiGenerations.sourcePath, `ia/${nom}`));
    if (await effacerDansIa(nom, simulation)) effacees++;
  }
  return effacees;
}

/* -------------------------------------------------------------------------- */
/*  Purge                                                                     */
/* -------------------------------------------------------------------------- */

/*
 * La photo d'un visiteur est une donnée personnelle, et c'est souvent un
 * visage : on ne la garde pas « au cas où ». La purge tourne donc TOUTE
 * SEULE, dans l'API, une fois au démarrage puis toutes les heures
 * (`demarrerPurgeIa`). Le bouton du back-office lance exactement la même
 * fonction, avec les mêmes règles : il ne fait que ne pas attendre l'heure.
 *
 * Elle efface trois sortes de restes :
 *   - les générations jamais achetées, passé le délai réglé au back-office
 *     (« ia.purgeJours ») : la photo, l'aperçu, la pleine définition et le
 *     fichier d'impression. La LIGNE reste, vidée de ses chemins : c'est ce
 *     qui permet de répondre « combien a coûté le mois de mars » un an plus
 *     tard, sans conserver le moindre visage ;
 *   - les photos envoyées qui n'ont jamais servi à une génération — le
 *     visiteur a changé d'avis, fermé la page. Aucune ligne ne les désigne :
 *     sans ce balayage, rien ne les effaçait jamais ;
 *   - les photos du relais téléphone → tablette que son propre ménage
 *     (ia-relais.ts, toutes les minutes) aurait laissées passer.
 */

/**
 * Six heures : l'âge à partir duquel une photo qui n'a servi à aucune
 * génération est effacée.
 *
 * Le chemin de la photo ne vit que dans la page ouverte (AfficheIA.tsx) : il
 * ne survit ni à un rechargement, ni au lendemain. Six heures couvrent donc
 * largement le visiteur qui hésite entre deux styles, l'onglet resté ouvert
 * pendant le déjeuner, la tablette du stand dont le client revient dans
 * l'après-midi — sans qu'aucun visage passe la nuit sur le serveur.
 *
 * C'est aussi un PLANCHER pour les générations : un délai de conservation
 * réglé à 0 jour ne doit pas effacer, au passage automatique suivant,
 * l'aperçu qu'un visiteur est en train de regarder — ni l'affiche d'un panier
 * payé dans l'heure, qui perdrait son image.
 */
const DELAI_PHOTO_INUTILISEE_MS = 6 * 60 * 60_000;

/**
 * Une heure pour les restes du relais : une photo relayée ne vit jamais plus
 * d'un quart d'heure, et le ménage du relais passe toutes les minutes. Ce
 * délai ne rattrape que ce qu'il aurait manqué — une API arrêtée pendant une
 * session, un stand supprimé entre-temps.
 */
const DELAI_RESTES_RELAIS_MS = 60 * 60_000;

/** Un passage par heure : bien en deçà de tous les délais ci-dessus. */
const PERIODE_PURGE_MS = 60 * 60_000;

/**
 * Les fichiers de data/assets/ia que la purge sait reconnaître : la photo
 * d'un visiteur (« <uuid>.jpg », /ia/photo) et ce qu'une génération en tire
 * (« <publicId>-apercu.jpg », « -pleine.png », « -impression.png »). Tout
 * autre nom n'est jamais touché ; les photos relayées ont leur propre
 * balayage (`balayerPhotosRelayees`).
 */
const FICHIER_VISITEUR =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.jpg|-apercu\.jpg|-pleine\.png|-impression\.png)$/;

/**
 * Ce qu'une génération laisse sur le disque, que la base en garde le chemin
 * ou non. Le fichier d'impression n'est rangé dans aucune colonne, et une
 * génération tombée en échec après avoir écrit sa pleine définition n'en
 * garde pas non plus le chemin : les retrouver par leur nom est la seule
 * façon de ne pas les oublier.
 */
const FICHIERS_D_UNE_GENERATION = ["-apercu.jpg", "-pleine.png", "-impression.png"];

/** Ce qu'une purge a effacé — ou, en simulation, effacerait. */
export interface BilanPurgeIa {
  jours: number;
  simulation: boolean;
  /** Générations jamais achetées vidées de leurs fichiers. */
  lignes: number;
  /** Fichiers de ces générations : photo, aperçu, pleine définition, impression. */
  fichiers: number;
  /** Photos qui n'ont servi à aucune génération (et fichiers sans génération). */
  orphelins: number;
  /** Photos du relais téléphone → tablette restées sur le disque. */
  relais: number;
  /** Photos d'origine d'affiches vendues encore là (20/11 : elles partent à la vente). */
  originalesVendues: number;
  /** L'âge, en heures, à partir duquel une photo inutilisée est effacée. */
  heuresPhotosInutilisees: number;
  /** Pourquoi la purge n'a rien fait, quand elle n'a rien fait exprès. */
  motif: string | null;
}

/** Vrai pendant une purge réelle : deux purges ne se chevauchent jamais. */
let purgeEnCours = false;

/**
 * Les commandes qui mettent leurs générations à l'abri de la purge.
 *
 * Une VENTE d'abord (statuts-vente.ts) : ni un panier, ni une commande
 * annulée ou avortée. Mais pas toute commande « en attente » : sur le site,
 * c'est le passage en caisse qui la pose, AVANT le paiement — et le client
 * qui s'en va sans payer la laisse ainsi pour toujours, rien ne la fait
 * jamais passer « annulée ». La compter comme une vente gardait sans limite
 * sa photo, son aperçu, sa pleine définition et son fichier d'impression,
 * alors que rien n'avait été payé.
 *
 * Une commande du site en attente ne protège donc que tant qu'elle a bougé
 * depuis moins que le délai de conservation (`limite`) : de quoi laisser
 * aboutir un paiement qui traîne, ou le virement annoncé à la propriétaire.
 * Passé ce délai, ses photos partent comme celles d'un panier abandonné.
 *
 * Au STAND, « en attente » reste une vente : c'est ainsi que naissaient les
 * ventes du stand avant de naître payées (salon.ts), réglées de la main à la
 * main — aucune ne passera jamais « payée ».
 */
function commandeProtectrice(limite: Date): SQL {
  const o = schema.orders;
  return and(
    notInArray(o.status, HORS_VENTES),
    or(
      ne(o.status, "pending"),
      eq(o.channel, "salon"),
      gte(o.lastActivityAt, limite),
      // Les commandes d'avant l'horloge d'inactivité : leur date de
      // création en tient lieu, comme le prévoit le schéma.
      and(isNull(o.lastActivityAt), gte(o.createdAt, limite)),
    ),
  )!;
}

/**
 * Les générations qu'aucune purge ne touche : payées, ou rattachées à une
 * commande protectrice — par leur ligne de commande, ou parce qu'une ligne
 * de commande annonce leur identifiant (`config.aiPublicId`).
 *
 * `paidAt` suffit d'ordinaire : c'est lui que pose le paiement
 * (`rattacherGenerationsAuPanier`). Mais ce rattachement « ne lève jamais » :
 * s'il échoue, la commande est payée et la génération ne le sait pas. Et les
 * ventes du stand d'avant le rattachement au stand n'ont jamais reçu de date.
 * Une purge, elle, ne se rattrape pas : dans le doute, on garde.
 *
 * Les lignes protectrices se lisent par des sous-requêtes qui ne dépendent
 * pas de la génération (IN) : Postgres les lit une fois et les range dans
 * une table de hachage. Une sous-requête liée à chaque génération
 * reparcourait toutes les lignes de commande pour chacune d'elles — un coût
 * qui grandit comme le produit des deux tables, à chaque passage horaire et
 * à chaque ouverture de la page IA du back-office.
 */
function generationProtegee(limite: Date): SQL {
  const g = schema.aiGenerations;
  const oi = schema.orderItems;
  const annonce = raw<string>`${oi.config} ->> 'aiPublicId'`;
  return or(
    isNotNull(g.paidAt),
    // « x IN (…) » vaut NULL, et non faux, quand x est NULL : sans cette
    // garde, NOT(…) vaudrait NULL aussi, et une génération sans ligne de
    // commande ne serait ni gardée ni purgée — absente des deux listes.
    and(
      isNotNull(g.orderItemId),
      inArray(
        g.orderItemId,
        db
          .select({ id: oi.id })
          .from(oi)
          .innerJoin(schema.orders, eq(oi.orderId, schema.orders.id))
          .where(commandeProtectrice(limite)),
      ),
    ),
    // Pour la même raison, la liste ne contient jamais NULL : une seule
    // ligne sans annonce rendrait NULL toute génération qu'elle ne cite pas.
    inArray(
      g.publicId,
      db
        .select({ publicId: annonce })
        .from(oi)
        .innerJoin(schema.orders, eq(oi.orderId, schema.orders.id))
        .where(and(commandeProtectrice(limite), isNotNull(annonce))),
    ),
  )!;
}

/** Une génération que la purge doit vider : ni protégée, ni trop récente. */
function generationPerimee(limite: Date): SQL {
  return and(
    lt(schema.aiGenerations.createdAt, limite),
    not(generationProtegee(limite)),
    // Les versions d'un fond (« Créer un fond », 20/11) ne sont pas des
    // photos de visiteurs : les photos d'un lieu prises par la boutique, et
    // des décors qu'elle peut vouloir revoir. Elles ont leur dossier à elles
    // (ia/fonds) ; la purge ne les vide pas, la ligne garde son coût.
    isNull(schema.aiGenerations.fondId),
  )!;
}

/** Le nom, dans data/assets/ia, d'un fichier désigné par un chemin en base. */
function nomDansIa(relatif: string | null | undefined): string | null {
  const chemin = cheminDisque(relatif);
  if (!chemin) return null;
  const nom = basename(chemin);
  return resolve(IA_DIR, nom) === chemin ? nom : null;
}

/**
 * Efface un fichier de data/assets/ia dont on sait qu'il est là (il sort
 * d'un `readdir`). Vrai s'il est parti — ou, en simulation, s'il partirait.
 */
async function effacerDansIa(nom: string, simulation: boolean): Promise<boolean> {
  if (simulation) return true;
  try {
    await rm(resolve(IA_DIR, nom));
    return true;
  } catch (e) {
    // Effacé entre-temps (le relais, une autre purge) : rien à compter.
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      console.error("Purge IA : suppression impossible de ia/" + nom + " :", e);
    return false;
  }
}

/**
 * La purge des photos de visiteurs : générations jamais achetées de plus de
 * `jours` jours, photos jamais utilisées, restes du relais. `simulation`
 * compte sans rien effacer.
 *
 * Le disque fait foi pour savoir ce qui existe, la base pour savoir ce qui
 * doit rester : on liste le dossier une fois, et chaque fichier est gardé
 * dès qu'une génération GARDÉE le désigne. Une photo partagée par plusieurs
 * essais reste donc tant qu'un seul d'entre eux est gardé — l'ancienne purge
 * l'effaçait avec le premier essai périmé, sous une affiche payée.
 */
export async function purgerPhotosVisiteurs(
  jours: number,
  simulation = false,
): Promise<BilanPurgeIa> {
  const bilan: BilanPurgeIa = {
    jours,
    simulation,
    lignes: 0,
    fichiers: 0,
    orphelins: 0,
    relais: 0,
    originalesVendues: 0,
    heuresPhotosInutilisees: DELAI_PHOTO_INUTILISEE_MS / 3_600_000,
    motif: null,
  };
  // Une simulation ne fait que lire : elle peut tourner à côté d'une purge.
  if (!simulation) {
    if (purgeEnCours) {
      bilan.motif = "Une purge est déjà en cours : celle-ci n'a rien fait.";
      return bilan;
    }
    purgeEnCours = true;
  }
  try {
    const maintenant = Date.now();
    const limite = new Date(
      Math.min(
        maintenant - Math.max(0, jours) * 86_400_000,
        maintenant - DELAI_PHOTO_INUTILISEE_MS,
      ),
    );
    const g = schema.aiGenerations;

    // 0. La photo d'origine des affiches vendues (20/11) : elle part à la
    // vente (rattacherGenerationsAuPanier) ; ici, celles d'avant cette règle
    // et celles qu'une erreur aurait laissées. AVANT de lire les listes
    // ci-dessous, pour qu'elles ne la désignent plus.
    const vendues = await db
      .select({ sourcePath: g.sourcePath })
      .from(g)
      .where(and(isNotNull(g.paidAt), isNotNull(g.sourcePath)));
    bilan.originalesVendues = await effacerPhotosDOrigine(
      vendues.map((l) => nomDansIa(l.sourcePath)),
      simulation,
    );

    const [perimees, gardees] = await Promise.all([
      db
        .select({
          id: g.id,
          publicId: g.publicId,
          sourcePath: g.sourcePath,
          previewPath: g.previewPath,
          fullPath: g.fullPath,
        })
        .from(g)
        .where(generationPerimee(limite)),
      db
        .select({ publicId: g.publicId, sourcePath: g.sourcePath })
        .from(g)
        .where(not(generationPerimee(limite))),
    ]);

    let presents: string[];
    try {
      presents = await readdir(IA_DIR);
    } catch {
      presents = [];
    }
    const surLeDisque = new Set(presents);

    const photosGardees = new Set(gardees.map((l) => nomDansIa(l.sourcePath)));
    const photosConnues = new Set([
      ...photosGardees,
      ...perimees.map((l) => nomDansIa(l.sourcePath)),
    ]);
    const generationsConnues = new Set([
      ...gardees.map((l) => l.publicId),
      ...perimees.map((l) => l.publicId),
    ]);

    // 1. Les générations jamais achetées, passé le délai.
    for (const ligne of perimees) {
      const noms = new Set<string>();
      for (const relatif of [ligne.previewPath, ligne.fullPath]) {
        const nom = nomDansIa(relatif);
        if (nom) noms.add(nom);
      }
      const photo = nomDansIa(ligne.sourcePath);
      if (photo && !photosGardees.has(photo)) noms.add(photo);
      for (const suffixe of FICHIERS_D_UNE_GENERATION) noms.add(ligne.publicId + suffixe);
      const presentes = [...noms].filter((n) => surLeDisque.has(n));
      const aDesChemins = !!(ligne.sourcePath || ligne.previewPath || ligne.fullPath);
      // Déjà vidée par un passage précédent : rien à refaire, rien à compter.
      if (!presentes.length && !aDesChemins) continue;

      if (!simulation && aDesChemins) {
        // Revérifiée AU MOMENT D'ÉCRIRE : payée depuis la lecture, elle est
        // gardée, fichiers compris.
        const [videe] = await db
          .update(g)
          .set({ sourcePath: null, previewPath: null, fullPath: null })
          .where(and(eq(g.id, ligne.id), generationPerimee(limite)))
          .returning({ id: g.id });
        if (!videe) continue;
      }
      bilan.lignes++;
      for (const nom of presentes) {
        if (await effacerDansIa(nom, simulation)) bilan.fichiers++;
        surLeDisque.delete(nom);
      }
    }

    // 2. Les photos qui n'ont servi à aucune génération — et, par la même
    // règle, les fichiers d'une génération dont la ligne n'existe pas.
    const seuil = maintenant - DELAI_PHOTO_INUTILISEE_MS;
    for (const nom of surLeDisque) {
      const reconnu = FICHIER_VISITEUR.exec(nom);
      if (!reconnu) continue;
      const connu =
        reconnu[2] === ".jpg" ? photosConnues.has(nom) : generationsConnues.has(reconnu[1]!);
      if (connu) continue;
      try {
        if ((await stat(resolve(IA_DIR, nom))).mtimeMs >= seuil) continue;
      } catch {
        continue;
      }
      if (await effacerDansIa(nom, simulation)) bilan.orphelins++;
    }

    // 3. Les restes du relais téléphone → tablette.
    bilan.relais = await balayerPhotosRelayees(DELAI_RESTES_RELAIS_MS, simulation);
    return bilan;
  } finally {
    if (!simulation) purgeEnCours = false;
  }
}

/**
 * Le nom des photos relayées depuis un téléphone (ia-relais.ts) commence par
 * ce préfixe. C'est ce qui permet de les retrouver sans la base : elles ne
 * figurent dans aucune génération, la purge ci-dessus ne les verrait jamais.
 */
export const PREFIXE_RELAIS = "relais-";

/**
 * Efface les photos relayées plus vieilles que `ageMs`.
 *
 * Une photo relayée ne vit que le temps de sa session — un quart d'heure au
 * plus, puis la tablette a confirmé l'avoir reçue ou le code a expiré. Passé
 * ce délai, un fichier « relais-* » encore sur le disque est un reste, par
 * définition : on n'a donc pas besoin de la base pour décider de l'effacer.
 * C'est ce qui rend ce balayage sûr même quand la base et le disque ne sont
 * plus d'accord.
 */
export async function balayerPhotosRelayees(
  ageMs: number,
  simulation = false,
): Promise<number> {
  const limite = Date.now() - ageMs;
  let effacees = 0;
  let noms: string[];
  try {
    noms = await readdir(IA_DIR);
  } catch {
    return 0;
  }
  for (const nom of noms) {
    if (!nom.startsWith(PREFIXE_RELAIS) || !nom.endsWith(".jpg")) continue;
    const chemin = resolve(IA_DIR, nom);
    try {
      if ((await stat(chemin)).mtimeMs >= limite) continue;
      if (!simulation) await rm(chemin, { force: true });
      effacees++;
    } catch {
      // Effacé entre-temps par la tablette ou par le ménage : rien à faire.
    }
  }
  return effacees;
}

let minuteriePurge: ReturnType<typeof setInterval> | null = null;

/**
 * Un passage de la purge automatique, avec le délai réglé au back-office.
 *
 * Une ligne au journal à CHAQUE passage, même quand rien n'est parti : c'est
 * ce qui permet de vérifier, sur le serveur, que la purge tourne vraiment.
 * Ne lève jamais : une erreur ici emporterait la minuterie, et avec elle
 * toutes les purges suivantes.
 */
export async function passageDePurgeIa(): Promise<void> {
  try {
    const jours = (await reglages())["ia.purgeJours"];
    const b = await purgerPhotosVisiteurs(jours);
    console.log(
      `[purge ia] ${b.lignes} génération(s) non achetée(s) de plus de ${jours} j vidée(s) ` +
        `(${b.fichiers} fichier(s)), ${b.orphelins} photo(s) inutilisée(s) de plus de ` +
        `${b.heuresPhotosInutilisees} h, ${b.relais} reste(s) du relais, ` +
        `${b.originalesVendues} photo(s) d'origine d'affiche(s) vendue(s)` +
        (b.motif ? ` — ${b.motif}` : ""),
    );
  } catch (e) {
    console.error("[purge ia] passage interrompu :", e);
  }
}

/**
 * Démarre la purge automatique : un passage dès que l'API écoute — ce
 * qu'un arrêt a laissé en plan —, puis un par heure, dans le processus de
 * l'API, comme la relance des paniers (relance-panier.ts). `purgeEnCours`
 * empêche deux passages de se chevaucher, bouton du back-office compris.
 * `unref()` évite que la minuterie retienne le processus à l'arrêt.
 */
export function demarrerPurgeIa(): void {
  if (minuteriePurge) return;
  void passageDePurgeIa();
  minuteriePurge = setInterval(() => void passageDePurgeIa(), PERIODE_PURGE_MS);
  minuteriePurge.unref?.();
}

/** Le démarrage de ce processus : une affiche « en_cours » d'avant lui a perdu le sien. */
const DEMARRAGE_DU_PROCESSUS = new Date();

/** Jusqu'où, avant le démarrage, une affiche « en_cours » a été coupée par lui. */
const FENETRE_DES_INTERROMPUES_MS = 2 * 60 * 60 * 1000;

const MESSAGE_AFFICHE_INTERROMPUE =
  "Interrompue : l'API a redémarré pendant la création (mise en ligne ou redémarrage du serveur). " +
  "Comptée au plafond, comme une création coupée au délai.";

/**
 * Les affiches des clientes restées « en_cours » au démarrage de l'API
 * (relecture finale du 26/11). Une mise en ligne ou un redémarrage coupe la
 * création en cours (jusqu'à 280 s en « high ») : rien ne soldait jamais sa
 * ligne — « En fabrication… » pour toujours dans la galerie du BO, 0 c au
 * plafond alors qu'OpenAI l'a dessinée et facturée, hors des échecs. Elle
 * passe en échec, au coût attendu pour sa taille (`coutDeLImage`), comme une
 * création coupée au délai ; les fonds ont leur propre solde
 * (solderLesInterrompues, fonds-ia.ts).
 *
 * Seules les lignes créées AVANT ce processus : une affiche lancée depuis
 * son démarrage est la sienne, en cours. Et seulement celles des deux
 * heures d'avant (`FENETRE_DES_INTERROMPUES_MS`) : celles que CE redémarrage
 * a coupées — une création dure quelques minutes, une mise en ligne coupe
 * l'API quelques secondes. Les plus anciennes, d'avant ce solde, ne sont
 * pas réécrites après coup : la dépense des mois passés, et celle du mois
 * en cours, ne bougent pas d'elles-mêmes à la mise en ligne. Ne lève
 * jamais : l'API démarre quand même. Rend le nombre d'affiches soldées.
 */
export async function solderLesAffichesInterrompues(avant: Date = DEMARRAGE_DU_PROCESSUS): Promise<number> {
  try {
    const g = schema.aiGenerations;
    const depuis = new Date(avant.getTime() - FENETRE_DES_INTERROMPUES_MS);
    const lignes = await db
      .select({ id: g.id, model: g.model, size: g.size, prompt: g.prompt })
      .from(g)
      .where(
        and(isNull(g.fondId), eq(g.status, "en_cours"), gte(g.createdAt, depuis), lt(g.createdAt, avant)),
      );
    if (!lignes.length) return 0;
    const reg = await reglages();
    let soldees = 0;
    for (const l of lignes) {
      const modele = l.model || reg["ia.modele"];
      // Une photo de mur redessinée seule (06/12) part à la qualité des photos
      // du mur, pas à celle des affiches : sinon une tuile « low » coupée
      // compterait le prix d'une « high ». Son plancher est son coût attendu,
      // pas les 8 c du réglage (comme à sa création, mur-photos.ts).
      const tuile = (l.prompt ?? "").includes(REPERE_TUILE_MUR);
      // La taille demandée (un repli l'aurait faite plus petite : on
      // compte large) ; la qualité du réglage, que la ligne ne garde pas.
      const envoi = {
        taille: l.size || reg["ia.taille"],
        qualite: (tuile ? reg["ia.murQualitePhoto"] : reg["ia.qualite"]) || null,
      };
      const plancher = tuile
        ? (coutAttenduDuModele(modele, envoi.taille, envoi.qualite)?.cents ?? reg["ia.coutParImageCents"])
        : reg["ia.coutParImageCents"];
      const costCents = coutDeLImage(modele, null, envoi, plancher);
      const faites = await db
        .update(g)
        .set({ status: "echec", erreur: MESSAGE_AFFICHE_INTERROMPUE, costCents })
        .where(and(eq(g.id, l.id), eq(g.status, "en_cours")))
        .returning({ id: g.id });
      soldees += faites.length;
    }
    if (soldees)
      console.warn(
        `[ia] ${soldees} affiche${soldees > 1 ? "s" : ""} interrompue${soldees > 1 ? "s" : ""} par l'arrêt de l'API ` +
          `passée${soldees > 1 ? "s" : ""} en échec, au coût attendu (plafond).`,
      );
    return soldees;
  } catch (e) {
    console.error("[ia] affiches interrompues non soldées au démarrage :", e);
    return 0;
  }
}

/* -------------------------------------------------------------------------- */
/*  Routes                                                                    */
/* -------------------------------------------------------------------------- */

export const PHOTO_MAX_OCTETS = 12 * 1024 * 1024;
const PHOTO_FORMATS = new Set(["jpeg", "png", "webp"]);
/** Au-delà, on paierait des pixels que le modèle n'utilise pas. */
const PHOTO_COTE_MAX = 2048;
/** La précision du client est reprise telle quelle dans la consigne : on la borne. */
const PRECISION_MAX = 400;

export type PhotoNormalisee =
  | { ok: true; donnees: Buffer; largeur: number; hauteur: number }
  | { ok: false; erreur: string };

/**
 * Remet d'aplomb une photo reçue d'un client : c'est sharp qui dit ce qu'est
 * le fichier, jamais le type annoncé par le navigateur.
 *
 * L'image est réduite à 2048 px au grand côté et RÉ-ENCODÉE en JPEG, ce qui a
 * un effet de bord voulu — les métadonnées EXIF disparaissent, dont la
 * position GPS que porte toute photo de vacances prise au téléphone. Sharp ne
 * recopie aucune métadonnée tant qu'on ne le lui demande pas.
 *
 * Partagée par l'envoi depuis la boutique (/ia/photo) et par le relais du
 * téléphone vers la tablette (ia-relais.ts) : une photo qui arrive par le
 * téléphone ne doit pas échapper au moindre de ces contrôles.
 */
export async function normaliserPhoto(brut: Buffer): Promise<PhotoNormalisee> {
  try {
    const meta = await sharp(brut).metadata();
    if (!meta.format || !PHOTO_FORMATS.has(meta.format))
      return { ok: false, erreur: "Format refusé : envoyez un JPEG, un PNG ou un WebP" };
    const donnees = await sharp(brut)
      // .rotate() applique l'orientation EXIF AVANT qu'on la jette, sinon
      // les photos prises à la verticale arriveraient couchées.
      .rotate()
      .resize({
        width: PHOTO_COTE_MAX,
        height: PHOTO_COTE_MAX,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 90 })
      .toBuffer();
    const apres = await sharp(donnees).metadata();
    return { ok: true, donnees, largeur: apres.width ?? 0, hauteur: apres.height ?? 0 };
  } catch {
    return { ok: false, erreur: "Fichier illisible : ce n'est pas une image valide" };
  }
}

export function mountIaRoutes(app: Hono): void {
  // Les comptes OpenAI du BO (06/12) : choix, clés collées, « Tester la connexion ».
  mountComptesOpenAI(app, async () => String((await reglages())["ia.modele"]));

  /* ---------------------------------------------------------------------- */
  /*  Boutique                                                              */
  /* ---------------------------------------------------------------------- */

  /**
   * Reçoit la photo du client.
   *
   * MULTIPART (`multipart/form-data`, champ « photo », alias « file ») plutôt
   * que base64 : une photo de 12 Mo pèse 16 Mo une fois encodée, et il faudrait
   * la garder entière en mémoire des deux côtés. Le navigateur, lui, sait
   * envoyer un File sans rien encoder.
   *
   * Le type DÉCLARÉ n'est pas cru : c'est sharp qui dit ce qu'est le fichier,
   * et la photo est réduite puis ré-encodée, métadonnées GPS comprises
   * effacées (voir `normaliserPhoto`).
   *
   * Renvoie { photo } : le chemin à repasser à /ia/generer.
   */
  app.post("/ia/photo", async (c) => {
    // PAS de garde anti-rafale ici : envoyer une photo ne dépense rien chez le
    // prestataire. Le garde protège la facture, il vit donc sur /ia/generer et
    // nulle part ailleurs — posé ici, il refusait au client de changer d'avis
    // sur sa photo, ce qui est exactement ce qu'on veut qu'il puisse faire.
    // Le poids du fichier et son format restent contrôlés, eux, juste après.

    // On refuse sur l'en-tête avant de mettre le corps en mémoire.
    const annonce = Number(c.req.header("content-length") ?? 0);
    if (annonce > PHOTO_MAX_OCTETS + 1024)
      return c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413);

    const form = await c.req.formData().catch(() => null);
    const fichier = form?.get("photo") ?? form?.get("file");
    if (!(fichier instanceof File) || !fichier.size)
      return c.json({ error: "Aucune photo reçue (champ « photo »)" }, 400);
    if (fichier.size > PHOTO_MAX_OCTETS)
      return c.json({ error: "Photo trop lourde (12 Mo maximum)" }, 413);

    const photo = await normaliserPhoto(Buffer.from(await fichier.arrayBuffer()));
    if (!photo.ok) return c.json({ error: photo.erreur }, 415);

    const nom = `${randomUUID()}.jpg`;
    await writeFile(resolve(IA_DIR, nom), photo.donnees);
    return c.json({
      photo: `ia/${nom}`,
      largeur: photo.largeur,
      hauteur: photo.hauteur,
      octets: photo.donnees.byteLength,
    });
  });

  /**
   * Génère l'affiche à partir de la photo envoyée.
   *
   * Corps JSON : { productId, photo, cartId, precision? }, ou, pour un
   * montage passé en style Memory Line (02/12), { productId, mur, cartId } :
   * `mur`, le publicId de sa composition (POST /ia/mur).
   *
   * La ligne `ai_generation` est écrite AVANT l'appel au modèle et mise à jour
   * après. Un échec laisse donc une ligne « echec » avec son message : sans
   * ça, une génération qui ne rend rien reste un mystère définitif.
   *
   * Ne renvoie QUE l'URL de l'aperçu filigrané.
   */
  app.post("/ia/generer", async (c) => {
    if (!simulationDev && !(await iaBranchee()))
      return c.json({ error: "Génération IA non configurée" }, 503);

    const reg = await reglages();
    const ip = ipDeLaRequete(c);
    if (rafaleDepassee(ip, reg["ia.rafaleParMinute"]))
      return c.json({ error: "Trop de demandes d'affilée, réessayez dans une minute" }, 429);

    // Plafond de DÉPENSE, pas quota client : il protège le porte-monnaie de la
    // boutique d'un script qui bouclerait la nuit. Contrôlé avant l'appel ; la
    // dépense n'est donc jamais dépassée que du coût d'une image lancée en même
    // temps qu'une autre, ce qu'aucun verrou ne vaudrait la peine d'éviter.
    //
    // Seules les affiches des clients y comptent : les fonds de la boutique
    // (Créer un fond) ont leur propre plafond, et un lot de fonds ne doit
    // jamais couper les affiches des clients (relecture du 20/11).
    const depense = await depenseDuMoisCents("affiches");
    if (depense >= reg["ia.plafondMensuelCents"])
      return c.json(
        {
          error:
            "La création d'affiches par IA est momentanément suspendue. " +
            "Réessayez plus tard ou contactez-nous.",
          plafondAtteint: true,
        },
        503,
      );

    // Plus de crédit chez OpenAI il y a moins de cinq minutes : on le dit
    // tout de suite, plutôt que de faire attendre une génération vouée à
    // l'échec (25/11).
    if (await creditEpuiseRecemment())
      return c.json({ error: MESSAGE_SUSPENDU, creditEpuise: true }, 402);

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const productId = Number(body.productId);
    const cartId = body.cartId ? String(body.cartId) : null;
    const precision = String(body.precision ?? "")
      .replace(/[\u0000-\u001f\u007f]+/g, " ")
      .trim()
      .slice(0, PRECISION_MAX);
    /**
     * Le sens de l'affiche, au choix du client. Tout autre mot vaut portrait.
     * Pour un montage (02/12), c'est la page du montage qui le dit.
     */
    let paysage = body.orientation === "paysage";
    /**
     * Le montage à passer en style Memory Line (02/12, « Montage, puis IA sur
     * le tout ») : le publicId de sa composition (POST /ia/mur, gratuite) ;
     * l'image ENTIÈRE part ici une seule fois au modèle, à la place d'une
     * photo, avec toutes les protections d'une affiche — plafond, rafale,
     * essais de l'heure sur le site — et compte pour UN essai.
     */
    const murId = typeof body.mur === "string" ? body.mur.trim().slice(0, 100) : "";

    /*
     * Le style choisi par la cliente — « Couple », « Paysage ».
     *
     * Facultatif, et il doit le rester : une affiche créée avant que les
     * styles existent, ou depuis un écran qui n'en propose pas, part avec la
     * seule consigne générale de la boutique, comme avant. Un style éteint ou
     * archivé au back-office est traité comme absent — on ne refuse pas la
     * génération, on retombe sur le général.
     */
    const idStyle = Number(body.promptId);
    // Un montage n'a pas de style de la boutique : sa consigne est la sienne.
    const [style] = !murId && Number.isFinite(idStyle)
      ? await db
          .select()
          .from(schema.aiPrompts)
          .where(
            and(
              eq(schema.aiPrompts.id, idStyle),
              eq(schema.aiPrompts.active, true),
              isNull(schema.aiPrompts.archivedAt),
            ),
          )
      : [];

    const [produit] = Number.isFinite(productId)
      ? await db.select().from(schema.products).where(eq(schema.products.id, productId))
      : [];
    if (!produit) return c.json({ error: "Affiche introuvable" }, 404);
    if (!produit.aiEnabled)
      return c.json({ error: "Cette affiche ne se crée pas à partir d'une photo" }, 400);
    // Le mur de photos (30/11) est devenu le 01/12 le MONTAGE de l'affiche
    // « à partir de votre photo » (migration 0134, `photoWallEnabled` sur
    // elle) : une photo seule passe ici, plusieurs passent par /ia/mur, sans
    // IA — puis, depuis le 02/12, la plaque entière composée repasse ici
    // (`mur`) pour le style Memory Line. L'ancien produit « Mur de photos »,
    // archivé, ne crée plus rien.
    if (produit.status === "archived")
      return c.json({ error: "Affiche introuvable" }, 404);

    let nomPhoto: string;
    let photo: Buffer;
    /** L'image du montage, réduite comme une photo : écrite seulement si l'essai est accordé. */
    let photoDuMur: Buffer | null = null;
    if (murId) {
      // Le montage de CETTE affiche et de CE panier, composé et prêt : un
      // publicId d'un autre panier ne se fait pas redessiner aux frais de la
      // boutique, ni une affiche IA repasser pour rien.
      if (!produit.photoWallEnabled)
        return c.json({ error: "Cette affiche n'est pas un montage de photos" }, 400);
      const [mur] = await db
        .select()
        .from(schema.aiGenerations)
        .where(eq(schema.aiGenerations.publicId, murId));
      const cheminMur = cheminDisque(mur?.fullPath);
      if (
        !mur ||
        !cheminMur ||
        mur.model !== MODELE_MUR ||
        mur.status !== "prete" ||
        mur.productId !== produit.id ||
        !cartId ||
        mur.cartId !== cartId
      )
        return c.json({ error: "Montage introuvable : composez-le de nouveau" }, 404);
      // Une affiche assemblée à partir des photos déjà redessinées (06/12,
      // POST /ia/mur/tuiles) est finie : elle ne repart jamais entière au
      // modèle, qui la ferait payer une seconde fois.
      if ((mur.prompt ?? "").includes('"tuiles"'))
        return c.json({ error: "Cette affiche est déjà créée : ajoutez-la au panier." }, 400);
      // Le maximum de photos par mur réglé au BO (02/12, « bloquer ») : un
      // montage composé avant que Margaux l'abaisse ne repasse pas à l'IA.
      const maxMur = reg["ia.murPhotosMax"];
      let nombreDuMur = 0;
      try {
        const lu = JSON.parse(mur.prompt ?? "") as { photos?: unknown };
        nombreDuMur = Array.isArray(lu?.photos) ? lu.photos.length : 0;
      } catch {
        nombreDuMur = 0;
      }
      if (nombreDuMur > maxMur)
        return c.json({ error: `Un mur de photos en prend ${maxMur} au plus : retirez-en, puis composez-le de nouveau` }, 400);
      let brut: Buffer;
      try {
        brut = await readFile(cheminMur);
      } catch {
        return c.json({ error: "Montage introuvable : composez-le de nouveau" }, 404);
      }
      // Ramenée à 2048 px en JPEG, comme toute photo envoyée (normaliserPhoto) :
      // la pleine définition du montage (A3 à 300 ppp) n'apporterait rien au
      // modèle, qui rend au plus 2416 × 3424, et pèserait des dizaines de Mo.
      const reduite = await normaliserPhoto(brut);
      if (!reduite.ok) return c.json({ error: "Montage illisible : composez-le de nouveau" }, 500);
      photoDuMur = reduite.donnees;
      photo = reduite.donnees;
      // Le sens est celui de la page du montage, pas un choix à part.
      paysage = reduite.largeur > reduite.hauteur;
      // Une photo de visiteur comme une autre (« <uuid>.jpg ») : la purge la
      // reconnaît et la traite avec sa génération.
      nomPhoto = `${randomUUID()}.jpg`;
    } else {
      // basename() : le chemin vient du client, il ne désignera rien d'autre
      // qu'un fichier de data/assets/ia.
      nomPhoto = basename(String(body.photo ?? "").split("?")[0] ?? "");
      const cheminPhoto = nomPhoto ? resolve(IA_DIR, nomPhoto) : null;
      if (!cheminPhoto || !cheminPhoto.startsWith(IA_DIR) || extname(nomPhoto) !== ".jpg")
        return c.json({ error: "Photo invalide : renvoyez-la d'abord à /ia/photo" }, 400);
      try {
        photo = await readFile(cheminPhoto);
      } catch {
        return c.json({ error: "Photo introuvable : renvoyez-la d'abord à /ia/photo" }, 404);
      }
    }

    // La consigne officielle décrit le style ; ce que le client demande vient
    // s'ajouter À LA FIN, clairement annoncé — le modèle retient mieux ce qui
    // vient en dernier, et la consigne rappelle elle-même que la fidélité à la
    // photo passe avant toute demande particulière.
    //
    // `appliquerVariables` reste appelée : le texte est modifiable au
    // back-office, et un marqueur {{...}} qui y serait remis partirait sinon
    // tel quel au modèle, qui le lirait comme une consigne.
    // « adapté au format A3, vertical ou horizontal, cela dépendra de la photo »
    // (consigne de la boutique) : une photo de plage en largeur rendue en
    // portrait perdrait la moitié de la scène, ou serait complétée par du
    // décor inventé — ce que la consigne interdit par ailleurs.
    // Le CLIENT choisit le sens. Par défaut l'A3 vertical, comme avant : la
    // consigne dit au modèle comment y adapter une photo en largeur. En
    // paysage, l'A3 couché — 2240 × 1584, le même rapport 420:297 et deux
    // multiples de 16, comme le modèle l'exige ; 3424 × 2416 quand la taille
    // maximale est réglée (26/11, « la même taille que les autres
    // affiches ») : une affiche couchée ne doit pas sortir moins nette.
    //
    // Le paysage passe lui aussi par `tailleDuModele` (relecture du 26/11) :
    // gpt-image-1.5 et 1-mini ne font que les tailles standard, et
    // recevaient 2240 × 1584 — OpenAI répondait 400, et chaque affiche en
    // paysage échouait. Ils la font désormais en 1536 × 1024 ; gpt-image-2
    // et ses suites ne changent pas.
    const taillePortrait = tailleDuModele(
      reg["ia.modele"],
      TAILLES.has(reg["ia.taille"]) ? reg["ia.taille"] : DEFAUTS["ia.taille"],
    );
    const tailleChoisie = paysage
      ? tailleDuModele(
          reg["ia.modele"],
          taillePortrait === TAILLE_MAX ? TAILLE_PAYSAGE_MAX : TAILLE_PAYSAGE,
        )
      : taillePortrait;

    // LE BON PROMPT (25/11, Alexandra : « il faut que ça prenne le bon
    // prompt ») : un style qui a sa consigne part avec ELLE SEULE. La consigne
    // générale (« Prompt universel », BO › Affiches IA) passait avant elle à
    // chaque création — 12 800 caractères, puis ceux du style : deux
    // consignes mêlées, que le modèle mélangeait. Elle ne sert plus que de
    // repli, pour une affiche sans style (ou un style sans consigne).
    //
    // En TEXTE (26/11) : les consignes s'écrivent au BO dans l'éditeur mis en
    // forme, qui les range en HTML ; le modèle lisait les balises au milieu
    // des phrases (consigneEnTexte). Un éditeur vidé (« <p><br></p> ») n'est
    // plus une consigne : l'affiche repart sur la consigne générale. La
    // conversion passe AVANT les marqueurs {{…}}, qui reçoivent la demande du
    // client telle qu'il l'a tapée.
    const consigneDuStyle = consigneEnTexte(style?.prompt);
    // Le montage (02/12) : la consigne Memory Line de la boutique (« Prompt
    // universel », BO › Affiches IA), puis celle du montage, en dernier — ni
    // style choisi, ni demande libre, ni consigne propre à l'affiche.
    const consigne = murId
      ? [
          appliquerVariables(consigneEnTexte(reg["ia.stylePrompt"]), {
            OUTPUT_FORMAT: paysage ? "A3 horizontal (landscape) photo collage poster" : "A3 vertical photo collage poster",
            CUSTOMER_REQUEST: "",
          }),
          consigneDuMur(paysage),
        ]
          .map((s) => s.trim())
          .filter(Boolean)
          .join("\n\n")
      : ajouterDemandeClient(
      [
        consigneDuStyle
          ? ""
          : appliquerVariables(consigneEnTexte(reg["ia.stylePrompt"]), {
              OUTPUT_FORMAT: paysage ? "A3 horizontal (landscape) poster" : "A3 vertical poster",
              CUSTOMER_REQUEST: precision,
            }),
        consigneEnTexte(produit.aiStylePrompt),
        // Le style choisi vient APRÈS celui de l'affiche : de deux consignes
        // qui se contrediraient, c'est celle que la cliente a choisie qui doit
        // l'emporter, et le modèle retient mieux ce qui vient en dernier.
        consigneDuStyle,
        // La consigne officielle impose « A3 VERTICAL — MANDATORY » en toutes
        // lettres. Plutôt que de la réécrire (elle est à la boutique, et se
        // règle au back-office), le paysage la contredit EN DERNIER,
        // explicitement : c'est ce que le modèle retient.
        paysage ? CONSIGNE_PAYSAGE : "",
      ]
        .map((s) => s.trim())
        .filter(Boolean)
        .join("\n\n"),
      precision,
    );

    const client = await clientDeLaRequete(c);

    // Stand ou site, et quel stand (27/11) : écrit sur l'affiche. Le numéro
    // de la tablette, en en-tête (30/11 : plus de code du stand).
    //
    // Plus de limite d'essais par jour sur le site (03/12, Alexandra : « Vous
    // avez fait vos 3 essais du jour… ça dégage », « il faut pas de garde fou
    // là dessus ») : ni le site ni le stand ne disent plus « revenez demain ».
    //
    // Depuis le 08/12 (« bloquer à 3 essais par heure en mode site (pas
    // stand) ») : 3 créations par heure glissante sur le site, la tablette
    // du stand sans limite. Le compte et l'écriture se font sous un même
    // verrou : deux demandes lancées ensemble ne passent pas toutes deux la
    // 3e place. Un refus n'écrit rien et n'appelle pas OpenAI.
    const provenance = await origineDeLaDemande(c);
    const publicId = randomUUID();
    const ligne = await db.transaction(async (tx) => {
      if (provenance.origine === "site") {
        await tx.execute(raw`select pg_advisory_xact_lock(hashtext(${"ia-essais-du-site"}))`);
        const deja = await essaisDeLHeureSurLeSite({ cartId, customerId: client?.id ?? null, ip }, tx);
        if (deja >= ESSAIS_PAR_HEURE_SITE) return "limite" as const;
      }
      const [l] = await tx
        .insert(schema.aiGenerations)
        .values({
          publicId,
          productId: produit.id,
          cartId,
          customerId: client?.id ?? null,
          sourcePath: `ia/${nomPhoto}`,
          prompt: consigne,
          model: reg["ia.modele"],
          size: tailleChoisie,
          status: "en_cours",
          ip,
          origine: provenance.origine,
          standId: provenance.standId,
        })
        .returning();
      return l ?? null;
    });
    if (ligne === "limite")
      return c.json(
        {
          error: `Vous avez fait vos ${ESSAIS_PAR_HEURE_SITE} essais de l'heure. Revenez un peu plus tard pour créer d'autres affiches.`,
          limiteDeLHeure: true,
          limite: ESSAIS_PAR_HEURE_SITE,
        },
        429,
      );
    if (!ligne) return c.json({ error: "La création de l'affiche a échoué, réessayez." }, 500);

    // L'image du montage, posée comme la photo d'une affiche (sourcePath) une
    // fois l'essai accordé : un refus de l'heure ne laisse rien sur le disque.
    if (photoDuMur) {
      try {
        await writeFile(resolve(IA_DIR, nomPhoto), photoDuMur);
      } catch (e) {
        console.error(`Montage ${murId} : image non écrite (${publicId}) :`, e instanceof Error ? e.message : e);
      }
    }

    // La durée de chaque création, au journal (26/11) : c'est ce qui dira, en
    // ligne, si « Comptez une à trois minutes » (site) et OPENAI_TIMEOUT_MS
    // sont justes pour la taille et la qualité réglées.
    const debut = Date.now();
    const duree = () => `${Math.round((Date.now() - debut) / 1000)} s`;
    // Ce qu'OpenAI dira avoir consommé, pour le vrai coût (25/11).
    let usageOpenAI: UsageOpenAI | null = null;
    // Ce qui est VRAIMENT parti au modèle, au dernier essai (relecture du
    // 26/11) : la taille — celle demandée, sauf si OpenAI l'a refusée — et la
    // qualité — celle du réglage, sauf après le repli « sans option ». Le
    // journal, la ligne et le coût le disent, pas le réglage.
    let envoi: EnvoiAuModele = { taille: tailleChoisie, qualite: reg["ia.qualite"] || null };
    try {
      const pleine = await editerImage(
        photo,
        nomPhoto,
        consigne,
        reg["ia.modele"],
        tailleChoisie,
        reg["ia.qualite"],
        reg["ia.fidelite"],
        // Les images du style choisi ; à défaut, celles du dossier du
        // serveur, qui restent le repli des affiches sans style.
        //
        // PLUS ENVOYÉES au modèle (25/11, Alexandra : « il faudrait que les
        // prompts ne reprennent pas les images d'avant… je retrouve des
        // similitudes sur les résultats ») : ces images d'exemple sont
        // d'anciennes créations, et le modèle en recopiait les scènes. Elles
        // restent sur les cartes des styles, au site. Seule la photo de la
        // cliente part avec la consigne — que les consignes appellent déjà
        // « la référence ».
        ENVOYER_LES_EXEMPLES_DE_STYLE
          ? ((await imagesDuStyle(style?.images)) ?? (await referencesDeStyle()))
          : [],
        (u) => {
          usageOpenAI = u;
        },
        (e) => {
          envoi = e;
        },
      );
      const nomPleine = `${publicId}-pleine.png`;
      await writeFile(resolve(IA_DIR, nomPleine), pleine);
      // Plus de « -impression.png » ici (26/11, relecture de « qualité
      // affiches IA pas top ») : rien ne le relisait — le PDF part de la
      // pleine définition (configAImprimer, fichiers-impression.ts) — et il
      // faisait attendre la cliente 2 à 4 s de plus à chaque création (plus
      // de 4 s de processeur), pour 25 Mo de disque. La purge efface
      // toujours ceux déjà faits.
      const apercu = await fabriquerApercu(pleine, `${publicId}-apercu.jpg`);

      // Le vrai coût, d'après ce qu'OpenAI a consommé (25/11) ; à défaut,
      // l'estimation du réglage — jamais moins que le coût attendu pour la
      // taille et la qualité parties (relecture du 26/11 : gpt-image-2.5
      // comptait 8 c en 2416 × 3424).
      const coutCents = coutDeLImage(reg["ia.modele"], usageOpenAI, envoi, reg["ia.coutParImageCents"]);
      await db
        .update(schema.aiGenerations)
        .set({
          status: "prete",
          previewPath: apercu,
          fullPath: `ia/${nomPleine}`,
          // La taille de l'image rendue (26/11) : après un refus de la taille
          // maximale, c'est la taille sûre — et c'est elle que relisent la
          // galerie du BO, ses chiffres (« repli de la taille ») et
          // ia-composition.ts (paysage ou non).
          size: envoi.taille,
          costCents: coutCents,
        })
        .where(eq(schema.aiGenerations.id, ligne!.id));
      console.log(
        `[ia] affiche ${publicId} prête en ${duree()} (${reg["ia.modele"]}, ${envoi.taille}, ` +
          `qualité « ${envoi.qualite ?? "non envoyée"} », ${coutCents} c)`,
      );

      // Jamais fullPath ici : l'affiche sans filigrane n'est pas encore payée.
      return c.json({ publicId, status: "prete", apercu: `/ia/apercu/${publicId}` });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Ce que l'échec a coûté (relecture du 26/11) : rien pour un refus
      // d'OpenAI, mais une image coupée au délai est payée — elle compte au
      // plafond (`coutDUnEchec`).
      const coutCents = coutDUnEchec(e, {
        modele: reg["ia.modele"],
        envoi,
        usage: usageOpenAI,
        coutParImageCents: reg["ia.coutParImageCents"],
      });
      await db
        .update(schema.aiGenerations)
        .set({ status: "echec", erreur: message.slice(0, 1000), size: envoi.taille, costCents: coutCents })
        .where(eq(schema.aiGenerations.id, ligne!.id));
      console.error(
        `Génération IA échouée (${publicId}, après ${duree()}, ${envoi.taille}, qualité « ${envoi.qualite ?? "non envoyée"} »` +
          `${coutCents ? `, ${coutCents} c comptés au plafond` : ""}) :`,
        message,
      );
      // Plus de crédit : un message clair (402, « momentanément suspendue »
      // sur le site) et la boutique prévenue par courrier (25/11).
      if (CREDIT_EPUISE.test(message)) {
        void alerterCreditEpuise();
        return c.json({ publicId, status: "echec", error: MESSAGE_SUSPENDU, creditEpuise: true }, 402);
      }
      return c.json(
        { publicId, status: "echec", error: "La création de l'affiche a échoué, réessayez." },
        502,
      );
    }
  });

  /** État d'une génération — pour un aperçu qui arrive après coup. */
  app.get("/ia/generations/:publicId", async (c) => {
    const [g] = await db
      .select()
      .from(schema.aiGenerations)
      .where(eq(schema.aiGenerations.publicId, c.req.param("publicId")));
    if (!g) return c.notFound();
    return c.json({
      publicId: g.publicId,
      status: g.status,
      productId: g.productId,
      apercu: g.previewPath ? `/ia/apercu/${g.publicId}` : null,
      createdAt: g.createdAt,
      // Un montage de photos (01/12) : la fiche de l'affiche photo, rouverte
      // depuis le panier, l'ouvre dans la fenêtre du montage (AffichePhoto.tsx).
      // Depuis le 02/12, le montage passé en style Memory Line aussi : sa
      // consigne porte le repère du montage.
      mur: g.model === MODELE_MUR || (g.prompt ?? "").includes(REPERE_MUR_STYLISE),
    });
  });

  /**
   * Aperçu FILIGRANÉ. Publique, et c'est la seule image que la boutique voit.
   */
  app.get("/ia/apercu/:publicId", async (c) => {
    const [g] = await db
      .select()
      .from(schema.aiGenerations)
      .where(eq(schema.aiGenerations.publicId, c.req.param("publicId")));
    const chemin = cheminDisque(g?.previewPath);
    if (!chemin) return c.notFound();
    try {
      const buf = await readFile(chemin);
      return c.body(buf, 200, {
        "Content-Type": MIME_SORTIE[extname(chemin)] ?? "image/jpeg",
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      });
    } catch {
      return c.notFound();
    }
  });

  /**
   * Pleine définition côté client — UNIQUEMENT si la commande est réellement
   * payée.
   *
   * Trois conditions vérifiées en base, jamais sur la foi de la requête : la
   * génération porte une date de paiement, elle est rattachée à une ligne de
   * commande, et cette commande est au statut « paid ».
   */
  app.get("/ia/pleine/:publicId", async (c) => {
    const [g] = await db
      .select()
      .from(schema.aiGenerations)
      .where(eq(schema.aiGenerations.publicId, c.req.param("publicId")));
    if (!g || !g.paidAt || g.orderItemId == null)
      return c.json({ error: "Affiche non payée" }, 403);
    const [ligne] = await db
      .select({ statut: schema.orders.status })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orderItems.orderId, schema.orders.id))
      .where(eq(schema.orderItems.id, g.orderItemId));
    if (ligne?.statut !== "paid") return c.json({ error: "Affiche non payée" }, 403);
    return servirPleine(c, g.fullPath);
  });

  /**
   * Lie une génération à la ligne de panier que le client a retenue.
   *
   * Facultative : une ligne dont la `config` porte déjà `aiPublicId` se
   * rattache toute seule au paiement. Elle sert quand la liaison doit exister
   * AVANT — un panier repris six semaines plus tard, un export du back-office.
   */
  app.post("/ia/lier", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const cartId = String(b.cartId ?? "");
    const orderItemId = Number(b.orderItemId);
    const publicId = String(b.publicId ?? "");
    if (!cartId || !publicId || !Number.isFinite(orderItemId))
      return c.json({ error: "cartId, orderItemId et publicId requis" }, 400);

    // La ligne doit appartenir AU panier annoncé : l'identifiant d'une ligne
    // est un entier séquentiel, il ne prouve rien à lui seul.
    const [ligne] = await db
      .select({ id: schema.orderItems.id })
      .from(schema.orderItems)
      .innerJoin(schema.orders, eq(schema.orderItems.orderId, schema.orders.id))
      .where(
        and(
          eq(schema.orderItems.id, orderItemId),
          eq(schema.orders.clientOrderId, cartId),
        ),
      );
    if (!ligne) return c.json({ error: "Ligne de panier introuvable" }, 404);

    const [maj] = await db
      .update(schema.aiGenerations)
      .set({ orderItemId: ligne.id })
      .where(
        and(
          eq(schema.aiGenerations.publicId, publicId),
          eq(schema.aiGenerations.cartId, cartId),
        ),
      )
      .returning({ publicId: schema.aiGenerations.publicId });
    if (!maj) return c.json({ error: "Génération introuvable pour ce panier" }, 404);
    return c.json({ ok: true, publicId: maj.publicId, orderItemId: ligne.id });
  });

  /* ---------------------------------------------------------------------- */
  /*  Back-office — protégé par le garde /admin/* déclaré dans index.ts      */
  /* ---------------------------------------------------------------------- */

  /**
   * Liste filtrable : statut, produit, panier, période, payées ou non.
   *
   * Les affiches des CLIENTS seulement : les versions des fonds (Créer un
   * fond, lignes à `fond_id`) n'en sont pas — ni aperçu, ni produit, ni
   * panier. Elles se voient dans leur fond, et leur coût dans leur plafond.
   * Les ciels étoilés non plus (MODELE_CIEL, 27/11) : ce ne sont pas des
   * affiches IA.
   */
  app.get("/admin/ia/generations", async (c) => {
    const q = c.req.query();
    // Les filtres choisis au BO, à part du périmètre (06/12) : la liste et le
    // total de coût n'ont plus le même.
    const conditions: SQL[] = [];
    if (q.statut) conditions.push(eq(schema.aiGenerations.status, q.statut));
    if (q.productId) conditions.push(eq(schema.aiGenerations.productId, Number(q.productId)));
    if (q.cartId) conditions.push(eq(schema.aiGenerations.cartId, q.cartId));
    // Une date illisible filtrerait sur « Invalid Date » et ne rendrait rien :
    // on préfère ignorer le filtre.
    const depuis = q.depuis ? new Date(q.depuis) : null;
    const jusqua = q.jusqua ? new Date(q.jusqua) : null;
    if (depuis && !Number.isNaN(depuis.getTime()))
      conditions.push(gte(schema.aiGenerations.createdAt, depuis));
    if (jusqua && !Number.isNaN(jusqua.getTime()))
      conditions.push(lt(schema.aiGenerations.createdAt, jusqua));
    if (q.payees === "1") conditions.push(isNotNull(schema.aiGenerations.paidAt));
    if (q.payees === "0") conditions.push(isNull(schema.aiGenerations.paidAt));
    // Le mur redessiné photo par photo (06/12) : la liste montre l'affiche
    // assemblée (MODELE_MUR à `tuiles`) et cache chaque photo redessinée ; le
    // total de coût, lui, compte les tuiles (ce sont elles qui sont payées).
    const filtre = and(
      or(and(filtreDuPerimetre("affiches"), ligneNEstPasUneTuile()), ligneEstUnMurDeTuiles()),
      ...conditions,
    );
    const filtreDuCout = and(filtreDuPerimetre("affiches"), ...conditions);

    const limite = Math.min(200, Math.max(1, Number(q.limite ?? 50)));
    const page = Math.max(0, Number(q.page ?? 0));

    const lignes = await db
      .select({
        id: schema.aiGenerations.id,
        publicId: schema.aiGenerations.publicId,
        productId: schema.aiGenerations.productId,
        produit: schema.products.name,
        cartId: schema.aiGenerations.cartId,
        orderItemId: schema.aiGenerations.orderItemId,
        customerId: schema.aiGenerations.customerId,
        status: schema.aiGenerations.status,
        model: schema.aiGenerations.model,
        size: schema.aiGenerations.size,
        costCents: schema.aiGenerations.costCents,
        erreur: schema.aiGenerations.erreur,
        prompt: schema.aiGenerations.prompt,
        ip: schema.aiGenerations.ip,
        createdAt: schema.aiGenerations.createdAt,
        paidAt: schema.aiGenerations.paidAt,
        // Stand ou site, et le nom du stand (27/11, migration 0118).
        origine: schema.aiGenerations.origine,
        standId: schema.aiGenerations.standId,
        stand: schema.stands.nom,
        // Les chemins disque ne sortent pas : le BO passe par les routes.
        aApercu: raw<boolean>`${schema.aiGenerations.previewPath} is not null`,
        aPleine: raw<boolean>`${schema.aiGenerations.fullPath} is not null`,
      })
      .from(schema.aiGenerations)
      .leftJoin(schema.products, eq(schema.aiGenerations.productId, schema.products.id))
      .leftJoin(schema.stands, eq(schema.aiGenerations.standId, schema.stands.id))
      .where(filtre)
      .orderBy(desc(schema.aiGenerations.createdAt))
      .limit(limite)
      .offset(page * limite);

    const [total] = await db
      .select({ n: raw<number>`count(*)::int` })
      .from(schema.aiGenerations)
      .where(filtre);
    const [cout] = await db
      .select({ coutCents: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int` })
      .from(schema.aiGenerations)
      .where(filtreDuCout);

    // Le coût d'une affiche assemblée (06/12) : la somme de ses tuiles,
    // celles listées dans sa composition. Une tuile remplacée par « Refaire
    // cette photo » n'y est plus, mais reste comptée dans les chiffres.
    const tuilesParAffiche = new Map<string, string[]>();
    for (const l of lignes)
      if (l.model === MODELE_MUR) {
        const t = tuilesDeLAffiche(l.prompt);
        if (t.length) tuilesParAffiche.set(l.publicId, t);
      }
    const toutesLesTuiles = [...new Set([...tuilesParAffiche.values()].flat())];
    const coutDesTuiles = new Map<string, number>();
    if (toutesLesTuiles.length)
      for (const t of await db
        .select({ publicId: schema.aiGenerations.publicId, costCents: schema.aiGenerations.costCents })
        .from(schema.aiGenerations)
        .where(inArray(schema.aiGenerations.publicId, toutesLesTuiles)))
        coutDesTuiles.set(t.publicId, Number(t.costCents ?? 0));

    return c.json({
      lignes: lignes.map((l) => ({
        ...l,
        ...(tuilesParAffiche.has(l.publicId)
          ? {
              costCents: tuilesParAffiche
                .get(l.publicId)!
                .reduce((s, t) => s + (coutDesTuiles.get(t) ?? 0), 0),
            }
          : {}),
        apercu: l.aApercu ? `/ia/apercu/${l.publicId}` : null,
        pleine: l.aPleine ? `/admin/ia/full/${l.publicId}` : null,
        // Un échec qui coûte (coupé au délai, relecture du 26/11) compte son
        // coût ATTENDU, jamais une consommation lue : estimé, toujours.
        coutEstime: coutEstime(l.model, l.createdAt) || l.status === "echec",
      })),
      total: Number(total?.n ?? 0),
      coutCents: Number(cout?.coutCents ?? 0),
      page,
      limite,
    });
  });

  /**
   * De quoi répondre « combien ça nous coûte » d'un coup d'œil : dépense du
   * mois face au plafond, essais, échecs.
   *
   * Les chiffres sont ceux des affiches des CLIENTS, face à LEUR plafond : les
   * versions des fonds (Créer un fond) n'y sont ni des aperçus, ni des essais.
   * Elles ont leur ligne à part, `fonds`, face au plafond des fonds. Les ciels
   * étoilés n'y sont pas non plus (MODELE_CIEL, 27/11).
   */
  app.get("/admin/ia/stats", async (c) => {
    const reg = await reglages();
    const debut = debutDuMois();
    const clients = filtreDuPerimetre("affiches");

    const [mois] = await db
      .select({
        essais: raw<number>`count(*)::int`,
        echecs: raw<number>`count(*) filter (where ${schema.aiGenerations.status} = 'echec')::int`,
        pretes: raw<number>`count(*) filter (where ${schema.aiGenerations.status} = 'prete')::int`,
        payees: raw<number>`count(*) filter (where ${schema.aiGenerations.paidAt} is not null)::int`,
        coutCents: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int`,
      })
      .from(schema.aiGenerations)
      .where(and(gte(schema.aiGenerations.createdAt, debut), clients));
    // Les affiches assemblées à partir des photos redessinées (06/12) sont
    // hors du périmètre (MODELE_MUR, gratuites) : c'est pourtant elles qui
    // se vendent, leurs tuiles jamais. Comptées à part dans les payées.
    const [mursPayes] = await db
      .select({ n: raw<number>`count(*)::int` })
      .from(schema.aiGenerations)
      .where(
        and(
          gte(schema.aiGenerations.createdAt, debut),
          ligneEstUnMurDeTuiles(),
          isNotNull(schema.aiGenerations.paidAt),
        ),
      );

    // 06/12, « l'ajustement doit se faire à l'étape 2 pour IA » : une
    // affiche recadrée à l'étape 2 est une ligne à part (MODELE_RECADRAGE,
    // hors du périmètre) ; c'est elle qui est payée, la ligne IA d'origine
    // reste non payée. Comptées à part dans les payées, comme les murs.
    const [recadragesPayes] = await db
      .select({ n: raw<number>`count(*)::int` })
      .from(schema.aiGenerations)
      .where(
        and(
          gte(schema.aiGenerations.createdAt, debut),
          eq(schema.aiGenerations.model, MODELE_RECADRAGE),
          isNotNull(schema.aiGenerations.paidAt),
        ),
      );

    const [tout] = await db
      .select({
        essais: raw<number>`count(*)::int`,
        coutCents: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int`,
      })
      .from(schema.aiGenerations)
      .where(clients);

    // Les fonds du mois : leurs versions dessinées ou en cours, et ce qu'elles
    // engagent (le coût d'une version en cours est déjà réservé).
    const [fondsDuMois] = await db
      .select({
        versions: raw<number>`count(*) filter (where ${schema.aiGenerations.status} <> 'echec')::int`,
        coutCents: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int`,
      })
      .from(schema.aiGenerations)
      .where(and(gte(schema.aiGenerations.createdAt, debut), filtreDuPerimetre("fonds")));
    // Tous les fonds depuis le début (02/12, Alexandra : « afficher les dépenses totales en IA »).
    const [fondsTout] = await db
      .select({ coutCents: raw<number>`coalesce(sum(${schema.aiGenerations.costCents}), 0)::int` })
      .from(schema.aiGenerations)
      .where(filtreDuPerimetre("fonds"));
    const plafondFonds = await plafondDesFondsDuMois(reg["ia.plafondMensuelCents"]);
    const depenseFondsCents = Number(fondsDuMois?.coutCents ?? 0);

    const essais = Number(mois?.essais ?? 0);
    const echecs = Number(mois?.echecs ?? 0);
    const depenseCents = Number(mois?.coutCents ?? 0);
    const plafondCents = reg["ia.plafondMensuelCents"];

    // Pourquoi ça échoue, en une phrase utilisable.
    //
    // « 6 échecs » ne dit rien : la cliente ne peut ni le comprendre ni le
    // corriger. Les deux causes réelles — plus de crédit, clé refusée — se
    // lisent dans le message d'OpenAI, et appellent une action précise. On les
    // remonte donc telles quelles, sans jamais laisser passer le message brut
    // du prestataire dans une interface.
    // Le dernier échec d'une affiche de client : celui d'une version de fond
    // (photo du lieu introuvable, serveur redémarré…) ne dit rien d'elles.
    const [dernierEchec] = await db
      .select({ erreur: schema.aiGenerations.erreur })
      .from(schema.aiGenerations)
      .where(and(eq(schema.aiGenerations.status, "echec"), clients))
      .orderBy(desc(schema.aiGenerations.createdAt))
      .limit(1);
    const brut = String(dernierEchec?.erreur ?? "");
    const probleme = !brut
      ? null
      : /insufficient_quota|credit_balance_exhausted|no credits/i.test(brut)
        ? {
            code: "credit",
            titre: "Solde OpenAI épuisé",
            detail:
              "Le compte OpenAI n'a plus de crédit : aucune affiche ne peut " +
              "être générée. Rechargez-le dans Settings → Billing sur " +
              "platform.openai.com — la génération repart ensuite toute seule.",
          }
        : /invalid_api_key|incorrect api key|401/i.test(brut)
          ? {
              code: "cle",
              titre: "Clé OpenAI refusée",
              detail:
                "La clé n'est plus acceptée : elle a sans doute été révoquée. " +
                "Remplacez OPENAI_API_KEY dans le fichier .env du serveur.",
            }
          : {
              code: "autre",
              titre: "Dernière génération en échec",
              detail: "Le prestataire a refusé la demande. Réessayez ; si cela persiste, prévenez-nous.",
            };

    // Ce que coûtera une affiche avec les réglages du moment (26/11), taille
    // et qualité comptées. Pour une suite de gpt-image-2 sans tarif connu
    // (gpt-image-2.5…), sur les tarifs de gpt-image-2, marqué « estimé »
    // (relecture du 26/11 : la tuile du BO promettait 625 aperçus sur les 8 c
    // du réglage, pour environ 105 en 2416 × 3424).
    const taillePortrait = tailleDuModele(reg["ia.modele"], reg["ia.taille"]);
    const attendu = coutAttenduDuModele(reg["ia.modele"], taillePortrait, reg["ia.qualite"] || null);

    // Le filet de la taille vu du BO (relecture du 26/11) : OpenAI refuse la
    // taille maximale, et chaque affiche repart en 1584 × 2240 — payée et
    // attendue comme telle, pendant que les réglages annoncent 2416 × 3424.
    // Les affiches prêtes de ce modèle depuis le dernier enregistrement de la
    // taille ou du modèle (et ce mois-ci) : combien, et combien à la taille
    // sûre. Rien quand la taille réglée n'a pas de repli.
    const sure = tailleDeRepli(reg["ia.modele"], taillePortrait);
    let repliDeTaille: { depuis: Date; affiches: number; repliees: number; tailleSure: string } | null = null;
    if (sure) {
      // En millisecondes : une date lue par `raw` arrive en texte.
      const [reglee] = await db
        .select({ ms: raw<number | null>`(extract(epoch from max(${schema.settings.updatedAt})) * 1000)::float8` })
        .from(schema.settings)
        .where(inArray(schema.settings.key, ["ia.taille", "ia.modele"]));
      const ms = Number(reglee?.ms ?? 0);
      const depuis = ms > debut.getTime() ? new Date(ms) : debut;
      const replis = [TAILLE_SURE, TAILLE_PAYSAGE];
      const [n] = await db
        .select({
          affiches: raw<number>`count(*)::int`,
          repliees: raw<number>`count(*) filter (where ${inArray(schema.aiGenerations.size, replis)})::int`,
        })
        .from(schema.aiGenerations)
        .where(
          and(
            gte(schema.aiGenerations.createdAt, depuis),
            eq(schema.aiGenerations.status, "prete"),
            eq(schema.aiGenerations.model, reg["ia.modele"]),
            clients,
            // Les photos de mur redessinées seules (06/12) ne sont pas des
            // affiches : leur petite taille n'est pas un repli.
            ligneNEstPasUneTuile(),
          ),
        );
      repliDeTaille = {
        depuis,
        affiches: Number(n?.affiches ?? 0),
        repliees: Number(n?.repliees ?? 0),
        tailleSure: sure,
      };
    }

    return c.json({
      // La clé elle-même ne sort jamais d'ici — seulement le fait qu'elle existe.
      configuree: await iaBranchee(),
      probleme,
      modele: reg["ia.modele"],
      taille: reg["ia.taille"],
      mois: {
        debut,
        essais,
        pretes: Number(mois?.pretes ?? 0),
        echecs,
        payees: Number(mois?.payees ?? 0) + Number(mursPayes?.n ?? 0) + Number(recadragesPayes?.n ?? 0),
        tauxEchec: essais ? Number((echecs / essais).toFixed(3)) : 0,
        depenseCents,
      },
      plafondCents,
      resteCents: Math.max(0, plafondCents - depenseCents),
      plafondAtteint: depenseCents >= plafondCents,
      // Estimation : le coût par image est un réglage, pas une facture OpenAI.
      coutParImageCents: reg["ia.coutParImageCents"],
      // Ce que coûtera une affiche avec les réglages du moment (26/11) — la
      // taille et la qualité comptées, pour gpt-image-2 et ses suites ; null
      // ailleurs. Le BO le montre au lieu des 8 c du réglage, faux d'un
      // facteur 2 à 6. `coutAttenduEstime` : calculé sur les tarifs de
      // gpt-image-2, faute de ceux du modèle réglé.
      coutAttenduCents: attendu?.cents ?? null,
      coutAttenduEstime: attendu?.estime ?? false,
      repliDeTaille,
      // Ce que coûte une photo de mur redessinée seule (06/12), selon la
      // qualité choisie au BO (« Qualité des photos du mur ») : en
      // 1024 × 1536, la plus chère des trois tailles de tuile. null sans tarif.
      coutParPhotoMur: Object.fromEntries(
        QUALITES_PHOTO_MUR.map((q) => [q, coutAttenduDuModele(reg["ia.modele"], "1024x1536", q)?.cents ?? null]),
      ) as Record<(typeof QUALITES_PHOTO_MUR)[number], number | null>,
      murQualitePhoto: reg["ia.murQualitePhoto"],
      purgeJours: reg["ia.purgeJours"],
      total: { essais: Number(tout?.essais ?? 0), coutCents: Number(tout?.coutCents ?? 0) },
      // Les fonds (Créer un fond), à part : leur dépense ne touche pas au
      // plafond des affiches, et le leur ne coupe que les fonds.
      fonds: {
        versions: Number(fondsDuMois?.versions ?? 0),
        depenseCents: depenseFondsCents,
        totalCents: Number(fondsTout?.coutCents ?? 0),
        plafondCents: plafondFonds.cents,
        plafondParDefaut: plafondFonds.parDefaut,
        resteCents: Math.max(0, plafondFonds.cents - depenseFondsCents),
      },
    });
  });

  /** Image SANS filigrane — réservée au back-office (garde /admin/*). */
  app.get("/admin/ia/full/:publicId", async (c) => {
    const [g] = await db
      .select()
      .from(schema.aiGenerations)
      .where(eq(schema.aiGenerations.publicId, c.req.param("publicId")));
    if (!g) return c.notFound();
    return servirPleine(c, g.fullPath);
  });

  /**
   * Lance tout de suite la purge qui passe d'elle-même toutes les heures
   * (`purgerPhotosVisiteurs`) : mêmes règles, même délai par défaut.
   * `simulation: true` compte sans rien effacer — c'est ce que le
   * back-office affiche sous « Ce qui partira ».
   */
  app.post("/admin/ia/purger", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const reg = await reglages();
    const jours = b.jours != null ? Number(b.jours) : reg["ia.purgeJours"];
    if (!Number.isFinite(jours) || jours < 0)
      return c.json({ error: "jours invalide" }, 400);
    return c.json(await purgerPhotosVisiteurs(jours, b.simulation === true));
  });

  /** Active la création par IA sur une affiche et règle son style. */
  app.post("/admin/products/:id/ia", async (c) => {
    const id = Number(c.req.param("id"));
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const [produit] = await db
      .select()
      .from(schema.products)
      .where(eq(schema.products.id, id));
    if (!produit) return c.notFound();

    const stylePrompt =
      b.aiStylePrompt === undefined
        ? produit.aiStylePrompt
        : String(b.aiStylePrompt ?? "").trim() || null;
    const [maj] = await db
      .update(schema.products)
      .set({
        aiEnabled:
          b.aiEnabled === undefined ? produit.aiEnabled : Boolean(b.aiEnabled),
        aiStylePrompt: stylePrompt,
        skyEnabled:
          b.skyEnabled === undefined ? produit.skyEnabled : Boolean(b.skyEnabled),
        updatedAt: new Date(),
      })
      .where(eq(schema.products.id, id))
      .returning({
        id: schema.products.id,
        aiEnabled: schema.products.aiEnabled,
        aiStylePrompt: schema.products.aiStylePrompt,
        skyEnabled: schema.products.skyEnabled,
      });
    return c.json(maj);
  });

  /* ----------------------------- les styles ------------------------------
   *
   * Un style = un titre montré à la cliente, une consigne qui part au modèle,
   * et jusqu'à cinq images qui font les deux : exemples à l'écran, références
   * de style à la génération.
   */

  /** Le titre dans la langue demandée ; le français en repli, jamais un blanc. */
  function titreDuStyle(
    ligne: { title: string; translations: unknown },
    langue: string,
  ): string {
    const t = ligne.translations as
      | Record<string, { title?: string } | undefined>
      | null
      | undefined;
    const traduit = traductionDe(t, langue)?.title;
    return typeof traduit === "string" && traduit.trim()
      ? traduit.trim()
      : ligne.title;
  }

  /**
   * Ce que le site a le droit de savoir d'un style.
   *
   * La consigne N'EN FAIT PAS PARTIE, et c'est délibéré : c'est la recette de
   * la boutique, ce qui distingue ses affiches de celles qu'on obtiendrait en
   * tapant la même demande ailleurs. Elle ne sort jamais de /admin.
   */
  app.get("/ia/prompts", async (c) => {
    const langue = String(c.req.query("lang") ?? "fr").slice(0, 5);
    const lignes = await db
      .select()
      .from(schema.aiPrompts)
      // Archivé = rangé : le style quitte le site, comme un style éteint.
      .where(
        and(
          eq(schema.aiPrompts.active, true),
          isNull(schema.aiPrompts.archivedAt),
        ),
      )
      .orderBy(asc(schema.aiPrompts.position), asc(schema.aiPrompts.id));
    return c.json(
      lignes.map((l) => ({
        id: l.id,
        titre: titreDuStyle(l, langue),
        images: Array.isArray(l.images) ? l.images : [],
      })),
    );
  });

  /**
   * Tous les styles pour le back-office, archivés compris : ils arrivent
   * marqués par leur `archivedAt`, et c'est l'écran qui les range dans sa
   * section « Styles archivés ».
   */
  app.get("/admin/ia/prompts", async (c) => {
    const lignes = await db
      .select()
      .from(schema.aiPrompts)
      .orderBy(asc(schema.aiPrompts.position), asc(schema.aiPrompts.id));
    return c.json(lignes);
  });

  /**
   * Ce qu'un formulaire envoie, remis d'aplomb.
   *
   * Les cinq images sont tenues ICI et non par la base : un tableau JSON ne
   * sait pas se limiter tout seul. On coupe plutôt que de refuser — une
   * sixième image glissée par erreur ne doit pas faire perdre la saisie.
   */
  function styleDepuisLeCorps(b: Record<string, unknown>) {
    const images = (Array.isArray(b.images) ? b.images : [])
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .slice(0, STYLE_IMAGES_MAX);
    return {
      title: String(b.title ?? "").trim().slice(0, 80),
      // Plus coupée ici (26/11) : trop longue, elle est REFUSÉE (consigneTropLongue).
      prompt: String(b.prompt ?? "").trim(),
      images,
      position: Number.isFinite(Number(b.position)) ? Number(b.position) : 0,
      active: b.active !== false,
      // Seulement si le corps les porte (26/11) : le formulaire du BO ne les
      // envoie jamais (elles ont leur route, …/translations), et chaque
      // enregistrement d'un style remettait ses titres traduits à rien —
      // or la relecture du 26/11 demande de reprendre la consigne de chaque
      // style.
      ...(b.translations && typeof b.translations === "object"
        ? { translations: b.translations as Record<string, { title?: string }> }
        : {}),
    };
  }

  /**
   * La consigne d'un style, 20 000 caractères au plus, balises de l'éditeur
   * comprises (un saut de ligne y vaut « <br> »). Jusqu'au 26/11 : 8 000,
   * coupés SANS PRÉVENIR. Or depuis le 25/11 la consigne d'un style part
   * seule et doit tout dire : la consigne générale (12 835 caractères)
   * recopiée dans un style y perdait sa fin — « aucun texte dans l'image »,
   * les bordures… (relecture de « qualité affiches IA pas top »). OpenAI en
   * prend 32 000 en tout : il reste la place de la consigne de l'affiche, du
   * paysage et de la demande du client. Au-delà, refus en clair, rien
   * d'enregistré.
   */
  const CONSIGNE_STYLE_MAX = 20_000;
  const consigneTropLongue = (n: number): string | null =>
    n > CONSIGNE_STYLE_MAX
      ? `La consigne fait ${n.toLocaleString("fr-FR")} caractères, mise en forme comprise : ` +
        `${CONSIGNE_STYLE_MAX.toLocaleString("fr-FR")} au plus. Raccourcissez-la (gardez ce qui ` +
        "décrit le rendu, et ce qui compte pour ce genre de photo) : rien n'a été enregistré."
      : null;

  app.post("/admin/ia/prompts", async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const valeurs = styleDepuisLeCorps(b);
    if (!valeurs.title)
      return c.json({ error: "Donnez un titre à ce style." }, 400);
    const tropLongue = consigneTropLongue(valeurs.prompt.length);
    if (tropLongue) return c.json({ error: tropLongue }, 400);
    const [ligne] = await db.insert(schema.aiPrompts).values(valeurs).returning();
    return c.json(ligne, 201);
  });

  app.put("/admin/ia/prompts/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) return c.json({ error: "identifiant invalide" }, 400);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const valeurs = styleDepuisLeCorps(b);
    if (!valeurs.title)
      return c.json({ error: "Donnez un titre à ce style." }, 400);
    const tropLongue = consigneTropLongue(valeurs.prompt.length);
    if (tropLongue) return c.json({ error: tropLongue }, 400);
    const [ligne] = await db
      .update(schema.aiPrompts)
      .set({ ...valeurs, updatedAt: new Date() })
      .where(eq(schema.aiPrompts.id, id))
      .returning();
    if (!ligne) return c.json({ error: "Style introuvable" }, 404);
    return c.json(ligne);
  });

  /**
   * Archive un style, ou le restaure.
   *
   * La suppression définitive a été RETIRÉE. Un style, c'est une consigne
   * réécrite essai après essai et jusqu'à cinq images choisies pour aller
   * avec : rien de tout cela ne vit ailleurs, et l'effacer emportait le
   * travail d'une après-midi sur un clic. Les images, elles, restaient dans
   * data/assets — mais orphelines, sans rien pour dire de quel style elles
   * venaient ni dans quel ordre.
   *
   * Archivé, le style quitte le site et la liste ordinaire, et « Restaurer »
   * le rend entier, consigne et images comprises.
   */
  app.post("/admin/ia/prompts/:id/archive", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isFinite(id)) return c.json({ error: "identifiant invalide" }, 400);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    // Défaut : on archive. Seul un « archived: false » explicite restaure.
    const archiver = b.archived !== false;
    const [ligne] = await db
      .update(schema.aiPrompts)
      .set({ archivedAt: archiver ? new Date() : null, updatedAt: new Date() })
      .where(eq(schema.aiPrompts.id, id))
      .returning({ archivedAt: schema.aiPrompts.archivedAt });
    if (!ligne) return c.json({ error: "Style introuvable" }, 404);
    return c.json({ ok: true, archived: ligne.archivedAt != null });
  });

  /**
   * Supprime DÉFINITIVEMENT un style archivé (règles : suppression.ts).
   *
   * Rien ne le retient : aucune table ne pointe vers lui, et une affiche déjà
   * générée garde la consigne réellement envoyée (`ai_generation.prompt`) —
   * elle n'a pas besoin du style pour se réimprimer. Sa consigne et ses
   * traductions sont dans sa ligne et partent avec elle ; ses images restent
   * dans data/assets : seule la ligne part.
   */
  app.delete("/admin/ia/prompts/:id", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.notFound();
    return supprimerPourToujours(c, {
      lire: async () =>
        (
          await db
            .select({ id: schema.aiPrompts.id, archivedAt: schema.aiPrompts.archivedAt })
            .from(schema.aiPrompts)
            .where(eq(schema.aiPrompts.id, id))
        )[0] ?? null,
      estArchive: (s) => s.archivedAt != null,
      supprimer: async () => {
        await db
          .delete(schema.aiPrompts)
          .where(and(eq(schema.aiPrompts.id, id), isNotNull(schema.aiPrompts.archivedAt)));
      },
    });
  });
}

/**
 * Sert une image sans filigrane. `no-store` : cette réponse ne doit dormir ni
 * dans le cache du proxy, ni dans celui du navigateur d'un poste partagé.
 */
async function servirPleine(c: Context, relatif: string | null) {
  const chemin = cheminDisque(relatif);
  if (!chemin) return c.notFound();
  try {
    await stat(chemin);
    const buf = await readFile(chemin);
    return c.body(buf, 200, {
      "Content-Type": MIME_SORTIE[extname(chemin)] ?? "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  } catch {
    return c.notFound();
  }
}
