/**
 * Les comptes OpenAI de la boutique (06/12).
 *
 * Alexandra, 06/12 : « prévoir un compte de sauvetage », « fais déjà le dev
 * pour la clé API et je la mettrais plus tard », « pouvoir changer dans les
 * params à la main le compte qu'on veut », « mets le choix avec juste les
 * adresses mail », « celle qui est déjà en place c l'adresse est :
 * agence.glowup@gmail.com », « margaux.rd@hotmail.fr la deuxième »,
 * « pouvoir ajouter un 3ème compte et qu'elle mette la clé dedans », « avec
 * un btn "tester la connexion" si possible et confirmation (sur chaque
 * compte) ».
 *
 * DEUX COMPTES au départ (« y'a pas 3 comptes hein, c 2 et tu peux en ajouter
 * d'autres »), numérotés 1 et 2, et ceux qu'on ajoute au BO (3, 4…, MAX_COMPTES
 * à la fois au plus). Tout compte se supprime, sauf celui qui sert (« qu'elle
 * puisse supprimer un compte OpenAI ou qu'elle puisse en ajouter ») : il est
 * marqué supprimé, sa clé effacée, et son numéro ne resservira pas. Chacun a :
 *   - son adresse mail : un libellé, c'est elle qu'on choisit au BO ;
 *   - sa clé, collée au BO (BO › Affiches IA › Comptes OpenAI) et gardée
 *     CHIFFRÉE en base (AES-256-GCM, clé tirée d'APP_SECRET comme les clés de
 *     paiement, paiements-cles.ts). Elle ne ressort jamais en clair, ni vers
 *     le BO ni vers le site : seulement ses 4 derniers caractères. À défaut,
 *     les comptes 1 et 2 prennent celle du .env (OPENAI_API_KEY,
 *     OPENAI_API_KEY_SECOURS) ;
 *   - le résultat de son dernier « Tester la connexion ».
 *
 * Le BO choisit le compte qui sert (« ia.compteOpenAI »). LE SAUVETAGE : quand
 * OpenAI refuse ce compte (plus de crédit, clé retirée), l'appel repart avec
 * le suivant qui a une clé (editerImages, ia.ts). Le refusé passe après les
 * autres pendant dix minutes.
 *
 * PAS DE SOLDE : OpenAI ne donne pas le crédit restant par son API. « Tester
 * la connexion » vérifie la clé et l'accès au modèle d'images sans rien
 * dépenser ; le crédit se lit sur la page de facturation de chaque compte.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { eq } from "drizzle-orm";
import { db, schema } from "./db/client.js";
import { deriverCles, matiereDuServeur, type ClesDerivees } from "./paiements-cles.js";

/** Le numéro d'un compte : 1 et 2 existent toujours, les suivants s'ajoutent au BO. */
export type IdCompte = number;
/** Les deux comptes de départ, présents tant qu'on ne les a pas supprimés. */
const COMPTES_DE_DEPART: readonly IdCompte[] = [1, 2];
/** Au plus six comptes à la fois : au-delà, « Ajouter un compte » n'est plus proposé. */
export const MAX_COMPTES = 6;
/** Les numéros ne resservent pas : un compte supprimé garde le sien. */
const NUMERO_MAX = 99;

/** Le réglage du BO : le numéro du compte qui sert (« 1 », « 2 » ou « 3 »). */
export const CLE_COMPTE_CHOISI = "ia.compteOpenAI";

/** Les adresses données par Alexandra le 06/12 ; la migration 0140 les pose, le BO les change. */
const EMAILS_PAR_DEFAUT: Record<IdCompte, string> = {
  1: "agence.glowup@gmail.com",
  2: "margaux.rd@hotmail.fr",
};

/** Les clés du .env : le compte 1 (celui d'avant le 06/12) et le 2. */
const CLES_DU_ENV: Record<IdCompte, string> = {
  1: (process.env.OPENAI_API_KEY ?? "").trim(),
  2: (process.env.OPENAI_API_KEY_SECOURS ?? "").trim(),
};

const OPENAI_BASE = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");

/* ------------------------------------------------- Jamais d'appel réel en dev */

/**
 * EN DÉVELOPPEMENT, AUCUN VRAI APPEL À OPENAI (06/12, Alexandra) : qu'une clé
 * traîne dans le .env de développement ou ait été collée au BO de la copie
 * locale, rien ne doit partir chez OpenAI ni se payer. Vrai dès que NODE_ENV
 * n'est pas « production » (l'image de prod le fixe), SAUF quand
 * OPENAI_BASE_URL désigne un faux serveur local (http://127.0.0.1 ou
 * http://localhost) : c'est le banc d'essai des tests (ia-openai-replis…),
 * qui ne coûte rien. Lue à chaque appel : les essais posent l'adresse avant.
 * Pure (l'environnement en paramètre) : testée.
 */
export function pasDAppelOpenAIReel(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === "production") return false;
  const base = (env.OPENAI_BASE_URL ?? "").trim();
  return !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(base);
}

/* --------------------------------------------------------------- Chiffrement */

let clesServeur: ClesDerivees | null | undefined;
/** Les clés tirées d'APP_SECRET (comme les clés de paiement) ; null sans matière. */
function clesDuServeur(): ClesDerivees | null {
  if (clesServeur !== undefined) return clesServeur;
  const m = matiereDuServeur({ APP_SECRET: process.env.APP_SECRET, DATABASE_URL: process.env.DATABASE_URL });
  clesServeur = m ? deriverCles(m.matiere, m.source) : null;
  return clesServeur;
}
/** Une clé OpenAI se paie : elle ne se garde qu'avec APP_SECRET, comme une clé de paiement live. */
export function chiffrementPossible(): boolean {
  return !!clesDuServeur()?.solide;
}
/** La case elle-même : une clé recopiée d'un compte à l'autre en base ne se déchiffre plus. */
const aad = (id: IdCompte) => Buffer.from(`openai:compte:${id}`, "utf8");

/** « o1.<marque>.<iv>.<tag>.<texte chiffré> », en base64url. */
function chiffrerCle(id: IdCompte, valeur: string): string {
  const cles = clesDuServeur();
  if (!cles?.solide) throw new Error("APP_SECRET manquante ou trop courte");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cles.chiffrement, iv, { authTagLength: 16 });
  c.setAAD(aad(id));
  const texte = Buffer.concat([c.update(valeur, "utf8"), c.final()]);
  return ["o1", cles.marque, iv.toString("base64url"), c.getAuthTag().toString("base64url"), texte.toString("base64url")].join(".");
}

/** La clé en clair, ou null si elle ne se lit plus (APP_SECRET changée, valeur abîmée). Ne lève jamais. */
function dechiffrerCle(id: IdCompte, stocke: string): string | null {
  try {
    const cles = clesDuServeur();
    const p = String(stocke).split(".");
    if (!cles || p.length !== 5 || p[0] !== "o1" || p[1] !== cles.marque) return null;
    const d = createDecipheriv("aes-256-gcm", cles.chiffrement, Buffer.from(p[2]!, "base64url"), { authTagLength: 16 });
    d.setAAD(aad(id));
    d.setAuthTag(Buffer.from(p[3]!, "base64url"));
    return Buffer.concat([d.update(Buffer.from(p[4]!, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------- Lecture */

export interface CompteLu {
  id: IdCompte;
  email: string;
  /** La clé en clair : pour l'en-tête d'un appel à OpenAI, nulle part ailleurs. */
  cle: string;
  /** D'où vient la clé : collée au BO, ou le .env (comptes 1 et 2). */
  source: "bo" | "env" | null;
  /** Une clé est en base mais ne se déchiffre plus : à recoller. */
  illisible: boolean;
  test: { le: string; ok: boolean; message: string } | null;
}

let cache: { liste: CompteLu[]; choisi: IdCompte; le: number } | null = null;
const DUREE_DU_CACHE_MS = 20_000;
/** Après un enregistrement au BO : relire tout de suite. */
export function oublierLesComptesLus(): void {
  cache = null;
}

const idValide = (v: unknown): IdCompte | null => {
  // « principal » / « secours » : les valeurs d'un premier essai du 06/12.
  const n = v === "principal" ? 1 : v === "secours" ? 2 : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= NUMERO_MAX ? n : null;
};

async function lireTout(): Promise<{ liste: CompteLu[]; choisi: IdCompte }> {
  const maintenant = Date.now();
  if (cache && maintenant - cache.le < DUREE_DU_CACHE_MS) return cache;
  let lignes: (typeof schema.openaiComptes.$inferSelect)[] = [];
  let choisi: IdCompte = 1;
  try {
    lignes = await db.select().from(schema.openaiComptes);
  } catch {
    /* table absente (avant 0140) ou base injoignable : le .env seul */
  }
  try {
    const [r] = await db
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(eq(schema.settings.key, CLE_COMPTE_CHOISI));
    choisi = idValide(r?.value) ?? 1;
  } catch {
    /* réglage illisible : le compte 1 */
  }
  // Les deux comptes de départ, même sans ligne en base, puis ceux qu'on a
  // ajoutés — sauf ceux qu'on a supprimés.
  const supprimes = new Set(lignes.filter((l) => l.supprime).map((l) => l.id));
  const ids = [...new Set([...COMPTES_DE_DEPART, ...lignes.map((l) => l.id)])]
    .filter((id) => idValide(id) !== null && !supprimes.has(id))
    .sort((a, b) => a - b);
  const liste = ids.map((id): CompteLu => {
    const l = lignes.find((x) => x.id === id);
    const enBase = l?.cleChiffree ? dechiffrerCle(id, l.cleChiffree) : null;
    const env = CLES_DU_ENV[id] ?? "";
    return {
      id,
      email: (l?.email ?? "").trim() || (l ? "" : (EMAILS_PAR_DEFAUT[id] ?? "")),
      cle: enBase || env,
      source: enBase ? "bo" : env ? "env" : null,
      illisible: !!l?.cleChiffree && !enBase,
      test: l?.testeLe
        ? { le: l.testeLe.toISOString(), ok: !!l.testOk, message: l.testMessage ?? "" }
        : null,
    };
  });
  cache = { liste, choisi, le: maintenant };
  return cache;
}

/** Une clé est posée quelque part : l'IA est branchée. */
export async function iaBranchee(): Promise<boolean> {
  return (await lireTout()).liste.some((c) => c.cle);
}
/** Au démarrage, sans la base : une clé dans le .env. */
export const cleDansLeEnv = (): boolean => Object.values(CLES_DU_ENV).some((cle) => cle.length > 0);

/* ------------------------------------------------------------------ Sauvetage */

/**
 * Ce refus vient du COMPTE, pas de la demande : plus de crédit, facturation
 * arrêtée, clé retirée ou inconnue. Un autre compte peut donc réussir. (Un
 * « trop de demandes à la minute » n'en est pas un : il passe tout seul.)
 */
const REFUS_DU_COMPTE =
  /insufficient_quota|credit_balance_exhausted|no credits|billing_hard_limit_reached|billing_not_active|invalid_api_key|incorrect api key|account_deactivated/i;
export function refusDuCompte(status: number, detail: string): boolean {
  if (status === 401) return true;
  return [400, 402, 403, 429].includes(status) && REFUS_DU_COMPTE.test(detail);
}

const ATTENTE_APRES_REFUS_MS = 10 * 60_000;
const refuseJusqua = new Map<IdCompte, number>();
export function noterRefusDuCompte(id: IdCompte, maintenant = Date.now()): void {
  refuseJusqua.set(id, maintenant + ATTENTE_APRES_REFUS_MS);
}
const refuseRecemment = (id: IdCompte, maintenant: number): boolean => (refuseJusqua.get(id) ?? 0) > maintenant;

/**
 * L'ordre d'essai : le compte choisi, puis les autres par numéro — seulement
 * ceux qui ont une clé. Un compte refusé il y a moins de dix minutes passe
 * après ceux qui ne l'ont pas été. (Pure : testée.)
 */
export function ordreDesComptes(choisi: IdCompte, avecCle: IdCompte[], maintenant = Date.now()): IdCompte[] {
  const tries = [...avecCle].sort((a, b) => a - b);
  const ordre = [...tries.filter((id) => id === choisi), ...tries.filter((id) => id !== choisi)];
  const frais = ordre.filter((id) => !refuseRecemment(id, maintenant));
  const refuses = ordre.filter((id) => refuseRecemment(id, maintenant));
  return [...frais, ...refuses];
}

/** Les comptes à essayer pour un appel, dans l'ordre, avec leur clé. */
export async function comptesAEssayer(): Promise<{ id: IdCompte; cle: string }[]> {
  const { liste, choisi } = await lireTout();
  const avecCle = liste.filter((c) => c.cle).map((c) => c.id);
  return ordreDesComptes(choisi, avecCle).map((id) => ({ id, cle: liste.find((c) => c.id === id)!.cle }));
}

/** La clé qui sert, pour les appels simples (traductions, horaires du stand) ; vide sans clé. */
export async function cleOpenAIQuiSert(): Promise<string> {
  return (await comptesAEssayer())[0]?.cle ?? "";
}

/** Comment nommer un compte dans un courrier : son adresse, sinon « compte N ». */
export async function nomDuCompte(id: IdCompte): Promise<string> {
  const c = (await lireTout()).liste.find((x) => x.id === id);
  return c?.email || `compte ${id}`;
}

/** Les adresses des comptes qui ont une clé, pour le courrier « plus de crédit ». */
export async function nomsDesComptesAvecCle(): Promise<string[]> {
  return (await lireTout()).liste.filter((c) => c.cle).map((c) => c.email || `compte ${c.id}`);
}

/* ------------------------------------------------------- Ce que voit le BO */

export interface EtatDesComptes {
  choisi: IdCompte;
  /** APP_SECRET permet de garder une clé collée au BO. */
  chiffrement: boolean;
  /** « Ajouter un compte » est encore possible (MAX_COMPTES). */
  ajoutPossible: boolean;
  comptes: {
    id: IdCompte;
    email: string;
    source: "bo" | "env" | null;
    /** Les 4 derniers caractères de la clé, pour la reconnaître ; jamais plus. */
    fin: string | null;
    illisible: boolean;
    test: { le: string; ok: boolean; message: string } | null;
  }[];
}

export async function etatDesComptes(): Promise<EtatDesComptes> {
  oublierLesComptesLus();
  const { liste, choisi } = await lireTout();
  return {
    choisi,
    chiffrement: chiffrementPossible(),
    ajoutPossible: liste.length < MAX_COMPTES,
    comptes: liste.map((c) => ({
      id: c.id,
      email: c.email,
      source: c.source,
      fin: c.cle ? c.cle.slice(-4) : null,
      illisible: c.illisible,
      test: c.test,
    })),
  };
}

/**
 * « Tester la connexion » : la clé est-elle acceptée, et ce compte voit-il le
 * modèle d'images réglé ? Deux lectures gratuites, aucune image créée. Le
 * crédit, lui, ne se lit pas par l'API.
 */
export async function testerCle(cle: string, modele: string): Promise<{ ok: boolean; message: string }> {
  if (!cle) return { ok: false, message: "Aucune clé pour ce compte : collez-la d'abord, puis enregistrez." };
  // En développement (06/12) : aucune lecture chez OpenAI, la clé n'est pas éprouvée.
  if (pasDAppelOpenAIReel())
    return {
      ok: true,
      message: `Test simulé en développement : aucun appel n'est envoyé à OpenAI depuis la copie locale. La clé n'a pas été vérifiée ; elle le sera en production.`,
    };
  const lire = (chemin: string) =>
    fetch(`${OPENAI_BASE}${chemin}`, {
      headers: { Authorization: `Bearer ${cle}` },
      signal: AbortSignal.timeout(15_000),
    });
  try {
    const r = await lire("/models");
    if (r.status === 401) return { ok: false, message: "Clé refusée par OpenAI : elle est fausse, ou elle a été supprimée." };
    if (r.status === 429)
      return { ok: false, message: "OpenAI refuse ce compte pour l'instant (crédit épuisé ou trop de demandes)." };
    if (!r.ok) return { ok: false, message: `OpenAI répond une erreur (${r.status}) : réessayez dans un instant.` };
    const m = await lire(`/models/${encodeURIComponent(modele)}`);
    if (m.ok)
      return {
        ok: true,
        message: `Connexion réussie : la clé est valide et le modèle d'images ${modele} est accessible. Le crédit restant se lit sur la page de facturation d'OpenAI.`,
      };
    return {
      ok: true,
      message: `Connexion réussie, mais OpenAI ne montre pas le modèle ${modele} à ce compte : si les affiches échouent avec lui, vérifiez l'organisation (Settings › Organization › General › Verify Organization).`,
    };
  } catch {
    return { ok: false, message: "OpenAI ne répond pas : réessayez dans un instant." };
  }
}

/* ------------------------------------------------------------------ Routes */

/** Une clé OpenAI : « sk- » puis des lettres, chiffres, tirets. */
const FORME_DE_CLE = /^sk-[A-Za-z0-9_-]{20,300}$/;

/**
 * Les routes du BO (le propriétaire seul : garde /admin/* d'index.ts).
 * `modeleDesImages` vient d'ia.ts, qui monte ces routes (pas d'import croisé).
 */
export function mountComptesOpenAI(app: Hono, modeleDesImages: () => Promise<string>): void {
  app.get("/admin/ia/comptes-openai", async (c: Context) => c.json(await etatDesComptes()));

  /**
   * Enregistre le choix, les adresses et les clés collées. Une case de clé
   * vide garde la clé en place ; `retirer` l'efface. Une nouvelle clé efface
   * le dernier test, qui ne valait que pour l'ancienne.
   */
  app.put("/admin/ia/comptes-openai", async (c: Context) => {
    const b = (await c.req.json().catch(() => ({}))) as {
      choisi?: unknown;
      comptes?: { id?: unknown; email?: unknown; cle?: unknown; retirer?: unknown }[];
    };
    const demandes = Array.isArray(b.comptes) ? b.comptes : [];
    // Tout est vérifié AVANT d'écrire : une demande refusée ne laisse rien à moitié
    // enregistré. Seuls les comptes présents se modifient (un compte s'ajoute par
    // « Ajouter un compte », pas par ici).
    oublierLesComptesLus();
    const presents = new Set((await lireTout()).liste.map((x) => x.id));
    const lues: { id: IdCompte; email: string | undefined; cle: string; retirer: boolean }[] = [];
    for (const d of demandes) {
      const id = idValide(d.id);
      if (!id || !presents.has(id)) return c.json({ error: "Compte inconnu" }, 400);
      const email = typeof d.email === "string" ? d.email.trim().slice(0, 120) : undefined;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        return c.json({ error: `Compte ${id} : « ${email} » n'est pas une adresse mail.` }, 400);
      const cle = typeof d.cle === "string" ? d.cle.trim() : "";
      if (cle && !FORME_DE_CLE.test(cle))
        return c.json({ error: `Compte ${id} : ce n'est pas une clé OpenAI (elle commence par « sk- »).` }, 400);
      if (cle && !chiffrementPossible())
        return c.json(
          { error: "La clé ne peut pas être gardée : APP_SECRET manque sur le serveur, ou elle est trop courte." },
          400,
        );
      lues.push({ id, email, cle, retirer: d.retirer === true });
    }
    for (const { id, email, cle, retirer } of lues) {
      const d = { retirer };
      const maj: Partial<typeof schema.openaiComptes.$inferInsert> = { updatedAt: new Date() };
      if (email !== undefined) maj.email = email;
      if (cle || d.retirer === true) {
        maj.cleChiffree = cle ? chiffrerCle(id, cle) : null;
        maj.testeLe = null;
        maj.testOk = null;
        maj.testMessage = null;
      }
      await db
        .insert(schema.openaiComptes)
        .values({ id, email: email ?? EMAILS_PAR_DEFAUT[id] ?? "", ...maj })
        .onConflictDoUpdate({ target: schema.openaiComptes.id, set: maj });
    }
    const choisi = b.choisi === undefined ? null : idValide(b.choisi);
    oublierLesComptesLus();
    if (b.choisi !== undefined && (!choisi || !(await lireTout()).liste.some((x) => x.id === choisi)))
      return c.json({ error: "Compte choisi inconnu" }, 400);
    if (choisi)
      await db
        .insert(schema.settings)
        .values({ key: CLE_COMPTE_CHOISI, value: String(choisi), label: "Compte OpenAI qui sert", group: "ia" })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: String(choisi), updatedAt: new Date() } });
    oublierLesComptesLus();
    return c.json(await etatDesComptes());
  });

  /** « Ajouter un compte » : une case vide de plus, à un numéro neuf (MAX_COMPTES à la fois au plus). */
  app.post("/admin/ia/comptes-openai", async (c: Context) => {
    oublierLesComptesLus();
    const { liste } = await lireTout();
    if (liste.length >= MAX_COMPTES) return c.json({ error: `Pas plus de ${MAX_COMPTES} comptes.` }, 400);
    // Au-dessus de tous les numéros déjà donnés, supprimés compris.
    const toutes = await db.select({ id: schema.openaiComptes.id }).from(schema.openaiComptes);
    const id = Math.max(...COMPTES_DE_DEPART, ...liste.map((x) => x.id), ...toutes.map((x) => x.id)) + 1;
    if (id > NUMERO_MAX) return c.json({ error: "Plus de numéro de compte disponible." }, 400);
    // Les comptes de départ existent même sans ligne : on les écrit, pour que le numéro suivant tienne.
    for (const x of liste)
      await db.insert(schema.openaiComptes).values({ id: x.id, email: x.email }).onConflictDoNothing();
    await db.insert(schema.openaiComptes).values({ id, email: "" }).onConflictDoNothing();
    oublierLesComptesLus();
    return c.json(await etatDesComptes());
  });

  /**
   * « Supprimer ce compte » : n'importe lequel, sauf celui qui sert. Il est
   * marqué supprimé et sa clé collée effacée ; un compte de départ ne reprend
   * pas non plus celle du .env (il ne sert plus du tout).
   */
  app.delete("/admin/ia/comptes-openai/:id", async (c: Context) => {
    const id = idValide(c.req.param("id"));
    if (!id) return c.json({ error: "Compte inconnu" }, 400);
    oublierLesComptesLus();
    const { liste, choisi } = await lireTout();
    const compte = liste.find((x) => x.id === id);
    if (!compte) return c.json({ error: "Ce compte n'existe plus." }, 400);
    if (choisi === id)
      return c.json({ error: "Ce compte est celui qui sert : choisissez-en un autre avant de le supprimer." }, 400);
    const maj = { supprime: true, cleChiffree: null, testeLe: null, testOk: null, testMessage: null, updatedAt: new Date() };
    await db
      .insert(schema.openaiComptes)
      .values({ id, email: compte.email, ...maj })
      .onConflictDoUpdate({ target: schema.openaiComptes.id, set: maj });
    oublierLesComptesLus();
    return c.json(await etatDesComptes());
  });

  /** « Tester la connexion » d'un compte : le résultat est gardé et montré au BO. */
  app.post("/admin/ia/comptes-openai/:id/tester", async (c: Context) => {
    const id = idValide(c.req.param("id"));
    if (!id) return c.json({ error: "Compte inconnu" }, 400);
    oublierLesComptesLus();
    const compte = (await lireTout()).liste.find((x) => x.id === id)!;
    const r = compte.illisible
      ? { ok: false, message: "La clé enregistrée ne se lit plus (APP_SECRET a changé) : recollez-la." }
      : await testerCle(compte.cle, await modeleDesImages());
    const maj = { testeLe: new Date(), testOk: r.ok, testMessage: r.message, updatedAt: new Date() };
    await db
      .insert(schema.openaiComptes)
      .values({ id, email: compte.email, ...maj })
      .onConflictDoUpdate({ target: schema.openaiComptes.id, set: maj });
    oublierLesComptesLus();
    return c.json({ id, ...r });
  });
}
