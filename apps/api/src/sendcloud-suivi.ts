/**
 * Les états du colis, renvoyés par SendCloud (01/12).
 *
 * Alexandra, 01/12 : « c possible que sendcloud renvoie les états de la
 * commande ? », puis « oui », avec ses choix : la commande change de statut
 * TOUTE SEULE (« Oui, Expédiée puis Livrée »), et la cliente reçoit « Colis
 * expédié (avec suivi) », « Disponible au point relais » et « Livré ».
 *
 * SendCloud appelle `POST /webhooks/sendcloud` (en ligne :
 * https://memoryline.fr/api/webhooks/sendcloud) à chaque changement d'état
 * d'un colis, action « parcel_status_changed ». Ce qui se passe ici :
 *
 *   1. RIEN sans signature valide. L'en-tête `Sendcloud-Signature` est le
 *      HMAC-SHA256, en hexadécimal, du corps BRUT, avec la clé secrète de
 *      l'intégration API (SENDCLOUD_SECRET_KEY, la même que pour acheter les
 *      bordereaux ; SENDCLOUD_WEBHOOK_KEY si un jour l'intégration a sa clé
 *      de signature à elle). Comparaison en temps constant ; 401 sinon — un
 *      4xx arrête SendCloud, qui ne réessaie pas un faux.
 *   2. Le bordereau du colis : par le numéro du colis, sinon par notre
 *      référence externe (memoryline-bordereau-<id>-<empreinte>), sinon par le
 *      numéro de suivi. Un colis qui n'est pas à nous (envoyé à la main depuis
 *      le panel) : 200, sans rien faire.
 *   3. L'état, gardé sur le bordereau (dernier état + 20 derniers), pour la
 *      fiche commande. Le même état reçu deux fois n'écrit rien de neuf ; un
 *      avis plus ancien que le dernier appliqué (SendCloud ne garantit pas
 *      l'ordre) n'écrase rien et ne déclenche rien.
 *   4. La commande avance, jamais ne recule : colis pris en charge par le
 *      transporteur → « Envoyée » (l'expédition s'enregistre avec le
 *      transporteur et le suivi du bordereau, et l'avis d'expédition part,
 *      exactement comme quand Margaux clique — c'est la même fonction,
 *      commandes.ts `changerEtape`) ; livré ou retiré au point relais →
 *      « Livrée ». Jamais sur une commande annulée ou remboursée en entier,
 *      jamais sur un bordereau d'essai, jamais au stand.
 *   5. Les courriers : « Disponible au point relais » et « Livré », un par
 *      étape et par commande au plus (`suivi_courriers`, réservé AVANT
 *      l'envoi, rendu si l'envoi échoue). Le mode essai/réel de mail.ts
 *      s'applique comme partout.
 *   6. Une alerte à la boutique si le colis repart à l'expéditeur, est refusé,
 *      ou si l'adresse est en erreur : une fois par colis.
 *
 * Le journal du serveur ne porte jamais de donnée personnelle : numéros de
 * commande, de bordereau et d'état seulement.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";
import { and, desc, eq, sql } from "drizzle-orm";
import { rangEtape, type EtapeTraitement, type ParcoursTraitement } from "@memoryline/types";
import { db, schema } from "./db/client.js";
import { referenceExterne, type Bordereau } from "./sendcloud-colis.js";
import { passageAutomatique, resumeCommandes, statutFinancier } from "./commandes.js";
import {
  courrierLivre,
  courrierPointRelais,
  envoyer as envoyerCourrier,
  estConfigure as mailConfigure,
  gabarit,
  type LieuDuCourriel,
} from "./mail.js";
import { langueDuDestinataire, tc } from "./courriels/index.js";
import { prenomPourCourrier } from "./prenom.js";

/* -------------------------------------------------------------------------- */
/*  Signature                                                                 */
/* -------------------------------------------------------------------------- */

/** Les clés qui peuvent signer un avis. Lues à chaque avis : rien à redémarrer pour un essai. */
function clesDeSignature(): string[] {
  return [process.env.SENDCLOUD_WEBHOOK_KEY, process.env.SENDCLOUD_SECRET_KEY]
    .map((v) => (v ?? "").trim())
    .filter(Boolean);
}

/**
 * Vrai si `signature` est le HMAC-SHA256 hexadécimal de `corpsBrut` avec
 * l'une des clés. Temps constant ; une signature absente, vide ou d'une
 * autre longueur est fausse.
 */
export function signatureValide(
  corpsBrut: string,
  signature: string | null | undefined,
  cles: string[] = clesDeSignature(),
): boolean {
  const recue = (signature ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(recue)) return false;
  const attendue = Buffer.from(recue, "hex");
  let ok = false;
  for (const cle of cles) {
    const calc = createHmac("sha256", cle).update(corpsBrut, "utf8").digest();
    // Toutes les clés sont essayées, même après un succès : même durée.
    if (calc.length === attendue.length && timingSafeEqual(calc, attendue)) ok = true;
  }
  return ok;
}

/* -------------------------------------------------------------------------- */
/*  Les états SendCloud, en clair                                             */
/* -------------------------------------------------------------------------- */

/**
 * Ce qu'un état veut dire pour la boutique.
 *   annonce      : étiquette prête, colis pas encore chez le transporteur
 *   en_transit   : le transporteur l'a (trié, en route, en douane, retardé…)
 *   point_relais : il attend la cliente au point relais
 *   livre        : livré, ou retiré au point relais
 *   incident     : chez le transporteur, mais la livraison a coincé
 *   retour       : il repart chez nous (refusé, retourné à l'expéditeur)
 *   adresse      : l'adresse est en erreur
 *   annule       : l'étiquette est annulée
 *   inconnu      : tout le reste
 */
export type EtapeColis =
  | "annonce"
  | "en_transit"
  | "point_relais"
  | "livre"
  | "incident"
  | "retour"
  | "adresse"
  | "annule"
  | "inconnu";

/*
 * Par le MESSAGE d'abord : ce sont les « parent statuses » de la
 * documentation SendCloud (docs/archive/tracking/tracking-statuses), stables
 * et en anglais. Le numéro ne sert que de repli : la documentation ne publie
 * pas la table des numéros, seuls les plus connus sont repris ici.
 */
const PAR_MESSAGE: Record<string, [EtapeColis, string]> = {
  "no label": ["annonce", "Sans étiquette"],
  "ready to send": ["annonce", "Étiquette prête, colis pas encore remis"],
  "being announced": ["annonce", "Annonce au transporteur en cours"],
  announced: ["annonce", "Annoncé au transporteur"],
  "announced: not collected": ["annonce", "Annoncé, pas encore collecté"],
  "error collecting": ["annonce", "Collecte manquée par le transporteur"],
  "announcement failed": ["incident", "Annonce refusée par le transporteur"],
  "shipment picked up by driver": ["en_transit", "Pris en charge par le transporteur"],
  "en route to sorting center": ["en_transit", "En route vers le centre de tri"],
  "at sorting centre": ["en_transit", "Au centre de tri"],
  "at sorting center": ["en_transit", "Au centre de tri"],
  "being sorted": ["en_transit", "En cours de tri"],
  sorted: ["en_transit", "Trié"],
  "not sorted": ["en_transit", "En transit (pas encore trié)"],
  "parcel en route": ["en_transit", "En transit"],
  "driver en route": ["en_transit", "En cours de livraison"],
  "at customs": ["en_transit", "En douane"],
  "delivery delayed": ["en_transit", "En transit, livraison retardée"],
  "delivery date changed": ["en_transit", "En transit, date de livraison modifiée"],
  "delivery method changed": ["en_transit", "En transit, mode de livraison modifié"],
  "delivery address changed": ["en_transit", "En transit, adresse de livraison modifiée"],
  "delivery attempt failed": ["incident", "Tentative de livraison échouée"],
  "unable to deliver": ["incident", "Livraison impossible"],
  exception: ["incident", "Incident chez le transporteur"],
  "awaiting customer pickup": ["point_relais", "Disponible au point relais"],
  "shipment collected by customer": ["livre", "Retiré au point relais"],
  delivered: ["livre", "Livré"],
  "refused by recipient": ["retour", "Refusé par la destinataire"],
  "returned to sender": ["retour", "Retourné à l'expéditeur"],
  "address invalid": ["adresse", "Adresse invalide"],
  "cancellation request": ["annule", "Annulation demandée"],
  "cancellation requested": ["annule", "Annulation demandée"],
  "submitting cancellation request": ["annule", "Annulation en cours"],
  "cancelled upstream": ["annule", "Annulé"],
  cancelled: ["annule", "Annulé"],
};

const PAR_NUMERO: Record<number, [EtapeColis, string]> = {
  999: ["annonce", "Sans étiquette"],
  1000: ["annonce", "Étiquette prête, colis pas encore remis"],
  1001: ["annonce", "Annonce au transporteur en cours"],
  1002: ["incident", "Annonce refusée par le transporteur"],
  13: ["annonce", "Annoncé, pas encore collecté"],
  3: ["en_transit", "En route vers le centre de tri"],
  4: ["en_transit", "En transit, livraison retardée"],
  5: ["en_transit", "Trié"],
  6: ["en_transit", "En transit (pas encore trié)"],
  7: ["en_transit", "En cours de tri"],
  22: ["en_transit", "Pris en charge par le transporteur"],
  91: ["en_transit", "En transit"],
  92: ["en_transit", "En cours de livraison"],
  8: ["incident", "Tentative de livraison échouée"],
  80: ["incident", "Livraison impossible"],
  12: ["point_relais", "Disponible au point relais"],
  11: ["livre", "Livré"],
  93: ["livre", "Retiré au point relais"],
  1999: ["annule", "Annulation demandée"],
  2000: ["annule", "Annulé"],
  2001: ["annule", "Annulation en cours"],
};

/** L'étape et son libellé français, pour un état SendCloud. */
export function lireEtat(statutId: number | null, message: string): { etape: EtapeColis; libelle: string } {
  const cle = message.trim().toLowerCase().replace(/\s+/g, " ");
  const trouve = PAR_MESSAGE[cle] ?? (statutId !== null ? PAR_NUMERO[statutId] : undefined);
  if (trouve) return { etape: trouve[0], libelle: trouve[1] };
  return { etape: "inconnu", libelle: message.trim().slice(0, 120) || `État SendCloud ${statutId ?? "?"}` };
}

/** Le transporteur a le colis : la commande est « Envoyée ». */
const PRIS_EN_CHARGE = new Set<EtapeColis>(["en_transit", "point_relais", "incident"]);

/* -------------------------------------------------------------------------- */
/*  Le bordereau d'un avis                                                    */
/* -------------------------------------------------------------------------- */

interface ColisAvis {
  id?: unknown;
  tracking_number?: unknown;
  external_reference?: unknown;
  external_reference_id?: unknown;
  status?: { id?: unknown; message?: unknown } | null;
}

/** Le bordereau acheté d'abord, puis le plus récent. */
function lePlusVivant(lignes: Bordereau[]): Bordereau | null {
  return lignes.find((b) => b.statut === "achete") ?? lignes[0] ?? null;
}

async function bordereauDuColis(colis: ColisAvis): Promise<Bordereau | null> {
  const parcelId = Number(colis.id);
  if (Number.isSafeInteger(parcelId) && parcelId > 0) {
    const b = lePlusVivant(
      await db
        .select()
        .from(schema.bordereaux)
        .where(eq(schema.bordereaux.parcelId, parcelId))
        .orderBy(desc(schema.bordereaux.id)),
    );
    if (b) return b;
  }
  for (const brut of [colis.external_reference, colis.external_reference_id]) {
    const ref = typeof brut === "string" ? brut.trim() : "";
    const m = /^memoryline-bordereau-(\d+)-[0-9a-f]{10}$/.exec(ref);
    if (!m) continue;
    const [b] = await db
      .select()
      .from(schema.bordereaux)
      .where(eq(schema.bordereaux.id, Number(m[1])));
    // L'empreinte doit correspondre : un numéro de ligne seul a déjà
    // désigné deux bordereaux différents (29/09, base vidée depuis).
    if (b && referenceExterne(b) === ref) return b;
  }
  const suivi = typeof colis.tracking_number === "string" ? colis.tracking_number.trim() : "";
  if (suivi) {
    const b = lePlusVivant(
      await db
        .select()
        .from(schema.bordereaux)
        .where(eq(schema.bordereaux.trackingNumber, suivi))
        .orderBy(desc(schema.bordereaux.id)),
    );
    if (b) return b;
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  L'état, gardé                                                             */
/* -------------------------------------------------------------------------- */

type Historique = Bordereau["suiviHistorique"];

/**
 * Écrit l'état sur le bordereau, s'il est neuf et pas plus ancien que le
 * dernier. « nouveau » : il vient d'être écrit ; « meme » : c'est déjà l'état
 * courant (avis répété) ; « ancien » : un avis dépassé, ignoré.
 *
 * Optimiste : l'écriture ne vaut que si l'état n'a pas bougé depuis la
 * lecture ; deux avis simultanés ne s'écrasent pas, le second relit.
 */
async function garderEtat(
  b: Bordereau,
  e: { statutId: number | null; message: string; etape: EtapeColis; libelle: string; le: Date },
  essais = 3,
): Promise<{ quoi: "nouveau" | "meme" | "ancien"; bordereau: Bordereau }> {
  if (b.suiviStatutId === e.statutId && (b.suiviMessage ?? "") === e.message)
    return { quoi: "meme", bordereau: b };
  if (b.suiviAt && b.suiviAt.getTime() > e.le.getTime()) return { quoi: "ancien", bordereau: b };
  const historique: Historique = [
    { etape: e.etape, libelle: e.libelle, statutId: e.statutId, le: e.le.toISOString() },
    ...(b.suiviHistorique ?? []),
  ].slice(0, 20);
  const [maj] = await db
    .update(schema.bordereaux)
    .set({
      suiviEtape: e.etape,
      suiviLibelle: e.libelle,
      suiviStatutId: e.statutId,
      suiviMessage: e.message,
      suiviAt: e.le,
      suiviHistorique: historique,
    })
    .where(
      and(
        eq(schema.bordereaux.id, b.id),
        sql`${schema.bordereaux.suiviStatutId} is not distinct from ${b.suiviStatutId}`,
        sql`${schema.bordereaux.suiviMessage} is not distinct from ${b.suiviMessage}`,
        // En texte : un Date brut dans un `sql` n'est pas converti par le pilote.
        sql`${schema.bordereaux.suiviAt} is not distinct from ${b.suiviAt?.toISOString() ?? null}::timestamptz`,
      ),
    )
    .returning();
  if (maj) return { quoi: "nouveau", bordereau: maj };
  // Un autre avis est passé entre-temps : on relit et on recommence.
  const [relu] = await db.select().from(schema.bordereaux).where(eq(schema.bordereaux.id, b.id));
  if (!relu || essais <= 1) return { quoi: "ancien", bordereau: relu ?? b };
  return garderEtat(relu, e, essais - 1);
}

/**
 * Réserve un courrier pour la commande : vrai si personne ne l'a encore
 * envoyé, pour aucun de ses bordereaux. La réserve se prend AVANT l'envoi.
 */
async function reserverCourrier(b: Bordereau, cle: string): Promise<boolean> {
  const [pris] = await db
    .update(schema.bordereaux)
    .set({ suiviCourriers: sql`${schema.bordereaux.suiviCourriers} || jsonb_build_array(${cle}::text)` })
    .where(
      and(
        eq(schema.bordereaux.id, b.id),
        sql`not (${schema.bordereaux.suiviCourriers} @> jsonb_build_array(${cle}::text))`,
        sql`not exists (select 1 from ${schema.bordereaux} as autre where autre.order_id = ${b.orderId} and autre.suivi_courriers @> jsonb_build_array(${cle}::text))`,
      ),
    )
    .returning({ id: schema.bordereaux.id });
  return Boolean(pris);
}

/** Rend la réserve d'un courrier qui n'est pas parti : un prochain avis réessaiera. */
async function rendreCourrier(b: Bordereau, cle: string): Promise<void> {
  await db
    .update(schema.bordereaux)
    .set({ suiviCourriers: sql`${schema.bordereaux.suiviCourriers} - ${cle}::text` })
    .where(eq(schema.bordereaux.id, b.id));
}

async function journal(orderId: number, message: string): Promise<void> {
  await db.insert(schema.orderEvents).values({ orderId, kind: "event", author: "SendCloud", message });
}

/* -------------------------------------------------------------------------- */
/*  Les courriers                                                             */
/* -------------------------------------------------------------------------- */

/** Le point relais de la commande, découpé pour le courrier : « Nom, adresse, CP Ville (n° 123) ». */
export function pointDuLibelle(libelle: string | null | undefined): LieuDuCourriel | null {
  const morceaux = (libelle ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!morceaux.length) return null;
  return { nom: morceaux[0]!, adresse: morceaux.slice(1), description: [] };
}

/**
 * Un courrier à la cliente (« point_relais » ou « livre »), une fois par
 * commande. Rien pour le stand (règle du 17/11 : la personne est là), rien
 * sans e-mail. Ne lève pas : un courrier raté ne défait pas l'état gardé.
 */
async function ecrireALaCliente(b: Bordereau, quoi: "point_relais" | "livre"): Promise<boolean> {
  if (!mailConfigure()) return false;
  const [commande] = await db
    .select({
      number: schema.orders.number,
      channel: schema.orders.channel,
      customerId: schema.orders.customerId,
      langue: schema.orders.langue,
      relayPointLabel: schema.orders.relayPointLabel,
    })
    .from(schema.orders)
    .where(eq(schema.orders.id, b.orderId));
  if (!commande?.customerId || commande.channel === "salon") return false;
  const [client] = await db
    .select({
      name: schema.customers.name,
      firstName: schema.customers.firstName,
      email: schema.customers.email,
      langue: schema.customers.langue,
    })
    .from(schema.customers)
    .where(eq(schema.customers.id, commande.customerId));
  if (!client?.email) return false;
  if (!(await reserverCourrier(b, quoi))) return false;
  try {
    const langue = langueDuDestinataire({ compte: client.langue, commande: commande.langue });
    const prenom = prenomPourCourrier(client) || tc(langue)("commun.prenomParDefaut");
    const courrier =
      quoi === "point_relais"
        ? courrierPointRelais({
            langue,
            prenomClient: prenom,
            numero: commande.number,
            point: pointDuLibelle(commande.relayPointLabel),
            lienSuivi: b.trackingUrl,
          })
        : courrierLivre({ langue, prenomClient: prenom, numero: commande.number });
    const parti = await envoyerCourrier({ ...courrier, to: client.email });
    if (!parti) await rendreCourrier(b, quoi);
    await journal(
      b.orderId,
      parti
        ? `Courrier envoyé à ${client.email} : ${courrier.subject}.`
        : `Le courrier « ${courrier.subject} » n'a pas pu partir vers ${client.email}.`,
    );
    return parti;
  } catch (e) {
    await rendreCourrier(b, quoi).catch(() => {});
    console.error(`[sendcloud] courrier « ${quoi} » non envoyé (commande ${b.orderId}) :`, String(e).slice(0, 200));
    return false;
  }
}

/** L'adresse des alertes de la boutique : la même règle que ia.ts (adresseDesAlertes). */
function adresseDesAlertes(): string {
  for (const brut of [process.env.MAIL_BOUTIQUE, process.env.CONTACT_TO, process.env.MAIL_BCC, process.env.MAIL_FROM]) {
    const valeur = (brut ?? "").trim();
    if (!valeur) continue;
    const adresse = (valeur.match(/<([^>]+)>/)?.[1] ?? valeur).trim();
    if (adresse.includes("@")) return adresse;
  }
  return process.env.MAIL_TEST_URL ? "boutique@memoryline.test" : "";
}

function hHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Prévient la boutique : colis qui revient, ou adresse en erreur. Une fois par colis. */
async function alerterLaBoutique(b: Bordereau, etape: "retour" | "adresse", libelle: string): Promise<boolean> {
  const a = adresseDesAlertes();
  if (!a || !mailConfigure()) return false;
  const cle = etape === "retour" ? "alerte_retour" : "alerte_adresse";
  if (!(await reserverCourrier(b, cle))) return false;
  const [commande] = await db
    .select({ number: schema.orders.number })
    .from(schema.orders)
    .where(eq(schema.orders.id, b.orderId));
  const numero = commande?.number ?? `#${b.orderId}`;
  const quoi =
    etape === "retour"
      ? "le colis revient à l'expéditeur : la cliente ne l'aura pas sans une nouvelle expédition."
      : "le transporteur signale une adresse en erreur : le colis ne partira pas tant qu'elle n'est pas corrigée chez SendCloud.";
  const conseil =
    etape === "retour"
      ? "Contacte la cliente pour convenir d'un nouvel envoi (ou d'un remboursement)."
      : "Vérifie l'adresse sur la fiche commande et dans le panel SendCloud, puis contacte la cliente si besoin.";
  const ok = await envoyerCourrier({
    to: a,
    subject: `⚠️ Colis de la commande ${numero} : ${libelle}`,
    text: [
      `Commande ${numero} : ${quoi}`,
      `État SendCloud : ${libelle}${b.trackingNumber ? ` (suivi ${b.trackingNumber})` : ""}.`,
      conseil,
      "La fiche est au BO › Commandes, bloc « Bordereau transporteur ».",
    ].join("\n\n"),
    html: gabarit(
      `Commande ${hHtml(numero)}`,
      `<p style="margin:0"><strong style="font-weight:500">${hHtml(quoi.charAt(0).toUpperCase() + quoi.slice(1))}</strong></p>
       <p style="margin:12px 0 0">État SendCloud : ${hHtml(libelle)}${b.trackingNumber ? ` (suivi ${hHtml(b.trackingNumber)})` : ""}.</p>
       <p style="margin:12px 0 0">${hHtml(conseil)}</p>
       <p style="margin:12px 0 0;color:#5b5b54;font-size:14px">La fiche est au BO › Commandes, bloc « Bordereau transporteur ».</p>`,
    ),
  });
  if (!ok) await rendreCourrier(b, cle);
  return ok;
}

/* -------------------------------------------------------------------------- */
/*  L'avis                                                                    */
/* -------------------------------------------------------------------------- */

/** Le dernier avis signé reçu (depuis le démarrage), pour l'aide du BO. */
let dernierAvis: Date | null = null;
export function dernierAvisSendcloud(): Date | null {
  return dernierAvis;
}

/** L'adresse du webhook à coller dans SendCloud. */
export function adresseDuWebhookSendcloud(): { adresse: string; local: boolean } {
  const origine =
    (process.env.PUBLIC_ORIGIN ?? "").trim().replace(/\/+$/, "") || "http://localhost:8080";
  let local = true;
  try {
    const h = new URL(origine).hostname;
    local = h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost");
  } catch {
    local = true;
  }
  return { adresse: `${origine}/api/webhooks/sendcloud`, local };
}

export interface ResultatAvis {
  code: 200 | 400 | 401;
  corps: Record<string, unknown>;
}

/** L'heure d'un avis : `timestamp` en millisecondes (en secondes, on corrige), sinon maintenant. */
function heureDeLAvis(v: unknown): Date {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return new Date();
  return new Date(n < 1e12 ? n * 1000 : n);
}

/** Avance la commande (« envoyee » ou « livree »), jamais en arrière. Rend l'étape où elle est. */
async function avancer(
  orderId: number,
  vers: "envoyee" | "livree",
): Promise<{ parcours: ParcoursTraitement; etape: EtapeTraitement; courrier: boolean } | null> {
  const changer = passageAutomatique.changerEtape;
  if (!changer) {
    console.error("[sendcloud] routes des commandes non montées : étape non changée");
    return null;
  }
  const cible = rangEtape("livraison", vers)!;
  const r = await changer(
    orderId,
    (parcours, de) => {
      if (parcours !== "livraison") return null;
      const rang = rangEtape(parcours, de);
      return rang !== null && rang < cible ? vers : null;
    },
    { auteur: "SendCloud" },
  );
  if ("erreur" in r) {
    console.warn(`[sendcloud] commande ${orderId} : étape « ${vers} » refusée (${r.erreur.slice(0, 120)})`);
    return null;
  }
  return { parcours: r.parcours, etape: r.etape, courrier: Boolean(r.courrier?.parti) };
}

/**
 * Traite un avis de SendCloud. Ne lève pas pour un avis douteux : 401 pour
 * une signature fausse, 400 pour un corps illisible, 200 pour le reste (même
 * ignoré), pour que SendCloud ne réessaie pas en boucle.
 */
export async function traiterAvisSendcloud(
  corpsBrut: string,
  signature: string | null | undefined,
): Promise<ResultatAvis> {
  const cles = clesDeSignature();
  if (!cles.length) {
    console.warn("[sendcloud] avis refusé : aucune clé pour vérifier la signature (SENDCLOUD_SECRET_KEY)");
    return { code: 401, corps: { error: "signature invalide" } };
  }
  if (!signatureValide(corpsBrut, signature, cles)) {
    console.warn("[sendcloud] avis refusé : signature invalide");
    return { code: 401, corps: { error: "signature invalide" } };
  }
  dernierAvis = new Date();

  let avis: { action?: unknown; timestamp?: unknown; parcel?: ColisAvis | null };
  try {
    avis = JSON.parse(corpsBrut);
  } catch {
    return { code: 400, corps: { error: "corps illisible" } };
  }
  if (!avis || typeof avis !== "object") return { code: 400, corps: { error: "corps illisible" } };
  // « Test API webhook » du panel, intégration connectée… : rien à faire.
  if (avis.action !== "parcel_status_changed" || !avis.parcel || typeof avis.parcel !== "object")
    return { code: 200, corps: { ok: true, ignore: "action" } };

  const colis = avis.parcel;
  const b = await bordereauDuColis(colis);
  if (!b) {
    console.log("[sendcloud] avis ignoré : colis inconnu de la boutique");
    return { code: 200, corps: { ok: true, ignore: "colis inconnu" } };
  }
  const idBrut = Number(colis.status?.id);
  const statutId = Number.isSafeInteger(idBrut) ? idBrut : null;
  const message = typeof colis.status?.message === "string" ? colis.status.message.trim().slice(0, 200) : "";
  const { etape, libelle } = lireEtat(statutId, message);
  const le = heureDeLAvis(avis.timestamp);

  const garde = await garderEtat(b, { statutId, message, etape, libelle, le });
  if (garde.quoi === "ancien") {
    console.log(`[sendcloud] bordereau ${b.id} : avis plus ancien que le dernier, ignoré`);
    return { code: 200, corps: { ok: true, ignore: "ancien" } };
  }
  const bord = garde.bordereau;
  if (garde.quoi === "nouveau") {
    console.log(`[sendcloud] bordereau ${b.id} (commande ${b.orderId}) : état ${statutId ?? "?"} → ${etape}`);
    await journal(b.orderId, `Colis : ${libelle} (SendCloud).`);
  }

  // Rien d'automatique pour un bordereau d'essai (lettre non affranchie) ni
  // pour un bordereau annulé : la fiche montre l'état, c'est tout.
  if (bord.essai || bord.statut !== "achete")
    return { code: 200, corps: { ok: true, etape, actions: [] } };

  const actions: string[] = [];
  // Le colis revient, ou l'adresse est fausse : la boutique doit le savoir,
  // quel que soit l'état de la commande.
  if (etape === "retour" || etape === "adresse") {
    if (await alerterLaBoutique(bord, etape, libelle)) actions.push("alerte");
    return { code: 200, corps: { ok: true, etape, actions } };
  }
  if (!PRIS_EN_CHARGE.has(etape) && etape !== "livre")
    return { code: 200, corps: { ok: true, etape, actions } };

  // Jamais sur une commande annulée ou remboursée en entier.
  const [order] = await db
    .select({ status: schema.orders.status, totalCents: schema.orders.totalCents })
    .from(schema.orders)
    .where(eq(schema.orders.id, bord.orderId));
  if (!order) return { code: 200, corps: { ok: true, etape, actions } };
  const rembourse = (await resumeCommandes([bord.orderId])).get(bord.orderId)?.rembourseCents ?? 0;
  const financier = statutFinancier(order, rembourse);
  if (financier !== "paid" && financier !== "partially_refunded") {
    console.log(`[sendcloud] commande ${bord.orderId} : ${financier}, étape inchangée`);
    return { code: 200, corps: { ok: true, etape, actions } };
  }

  const passage = await avancer(bord.orderId, etape === "livre" ? "livree" : "envoyee");
  if (passage?.courrier) actions.push("courrier_expediee");
  if (!passage || passage.parcours !== "livraison") return { code: 200, corps: { ok: true, etape, actions } };
  const rang = rangEtape("livraison", passage.etape) ?? -1;
  if (etape === "livre" && passage.etape === "livree") {
    actions.push("livree");
    if (await ecrireALaCliente(bord, "livre")) actions.push("courrier_livre");
  } else if (rang >= rangEtape("livraison", "envoyee")!) {
    if (passage.etape === "envoyee") actions.push("envoyee");
    // « Disponible au point relais » : pas après « Livré ».
    if (etape === "point_relais" && !(bord.suiviCourriers ?? []).includes("livre"))
      if (await ecrireALaCliente(bord, "point_relais")) actions.push("courrier_point_relais");
  }
  return { code: 200, corps: { ok: true, etape, actions } };
}

/**
 * `POST /webhooks/sendcloud` : route PUBLIQUE (hors /admin), protégée par la
 * signature seule. Le corps est lu BRUT : la signature porte sur les octets
 * reçus, pas sur un JSON relu.
 */
export function mountSuiviSendcloud(app: Hono): void {
  app.post("/webhooks/sendcloud", async (c) => {
    const brut = await c.req.text();
    try {
      const r = await traiterAvisSendcloud(brut, c.req.header("sendcloud-signature"));
      return c.json(r.corps, r.code);
    } catch (e) {
      // Une panne de base : 500, SendCloud réessaiera (jusqu'à 10 fois en
      // une heure et demie), et l'état n'a rien appliqué à moitié qui gêne :
      // chaque étape est rejouable.
      console.error("[sendcloud] avis non traité :", String(e).slice(0, 300));
      return c.json({ error: "erreur interne" }, 500);
    }
  });
}
