/**
 * Les clés d'accès des comptes clients (09/12, Alexandra : « clé d'accès c
 * bien en + ») : se connecter avec Face ID, son empreinte ou le code de son
 * téléphone, sans mot de passe. C'est la norme WebAuthn (« passkeys »).
 *
 * Deux temps, chacun en deux appels :
 *
 *   - CRÉER une clé, connectée, depuis « Mes informations » : l'API donne un
 *     défi, l'appareil fabrique une paire de clés, la cliente confirme avec
 *     son visage ou son doigt, et l'API garde la clé PUBLIQUE (table
 *     cle_acces). La clé privée ne quitte jamais l'appareil.
 *   - SE CONNECTER avec, depuis la page Connexion, sans rien taper : l'API
 *     donne un défi, l'appareil propose ses clés pour memoryline.fr, la
 *     cliente confirme, l'appareil signe le défi, l'API vérifie la signature
 *     avec la clé publique gardée et ouvre la session comme un mot de passe.
 *
 * Écrit sans bibliothèque, comme les sessions et les mots de passe
 * (auth.ts) : le navigateur donne lui-même la clé publique au format SPKI
 * (getPublicKey()), que node:crypto lit tel quel ; il n'y a donc ni CBOR ni
 * COSE à décoder. Pas d'attestation demandée (« none ») : on ne cherche pas à
 * savoir quel appareil fabrique la clé, seulement qu'il la garde.
 *
 * Les défis vivent en mémoire, à usage unique et 5 minutes, comme ceux de
 * Google (connexion-google.ts) : un redémarrage de l'API en oublie au plus
 * quelques-uns, la cliente recommence.
 */
import type { Context, Hono } from "hono";
import { createHash, createHmac, createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "./db/client.js";
import { clientDeLaRequete, creerSessionClient, nomComplet, poserCookie } from "./comptes.js";

/** -7 ES256 (presque tous), -8 Ed25519, -257 RS256 (Windows Hello). */
const ALGORITHMES = [-7, -8, -257] as const;
const DUREE_MS = 5 * 60_000;
const DEFIS_MAX = 5000;
/** Au-delà, on supprime d'abord une ancienne clé. */
const CLES_MAX = 20;
const DELAI_APPAREIL_MS = 120_000;

/* -------------------------------------------------------------------------- */
/*  Le site : son adresse et son identifiant                                  */
/* -------------------------------------------------------------------------- */

/** L'adresse publique du site ; en local, le proxy de développement. */
function origineDuSite(): string {
  return (process.env.PUBLIC_ORIGIN ?? "").trim().replace(/\/$/, "") || "http://localhost:8080";
}

/** L'identifiant WebAuthn du site : son nom de domaine (« memoryline.fr »). */
export function idDuSite(): string {
  try {
    return new URL(origineDuSite()).hostname;
  } catch {
    return "localhost";
  }
}

/**
 * La page qui a demandé la signature est-elle bien la nôtre ? L'adresse
 * publique exacte ; en local, n'importe quel port de localhost (le site sous
 * le proxy, ou Astro seul).
 */
function origineAcceptee(origine: string): boolean {
  if (origine === origineDuSite()) return true;
  if (idDuSite() !== "localhost") return false;
  try {
    return new URL(origine).hostname === "localhost";
  } catch {
    return false;
  }
}

/**
 * L'identifiant du compte remis à l'appareil : toujours le même pour un même
 * compte (l'appareil REMPLACE alors une ancienne clé au lieu d'en empiler),
 * sans rien dire de la personne (ni adresse ni numéro lisible). Il n'est pas
 * contrôlé à la connexion : c'est la signature, vérifiée avec la clé
 * publique de CETTE clé, qui prouve le compte.
 */
function poignee(customerId: number): string {
  const secret = process.env.APP_SECRET || process.env.DATABASE_URL || "memoryline";
  return createHmac("sha256", secret).update(`cle-acces:${customerId}`).digest().subarray(0, 32).toString("base64url");
}

/** « iPhone », « Mac »… : le nom affiché dans « Mes informations ». Null si on ne sait pas. */
export function nomDeLAppareil(agent: string): string | null {
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  if (/Android/.test(agent)) return "Android";
  if (/CrOS/.test(agent)) return "Chromebook";
  if (/Macintosh|Mac OS X/.test(agent)) return "Mac";
  if (/Windows/.test(agent)) return "Windows";
  if (/Linux/.test(agent)) return "Linux";
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Les défis                                                                 */
/* -------------------------------------------------------------------------- */

interface Defi {
  genre: "creation" | "connexion";
  /** Le compte qui crée une clé ; null pour une connexion. */
  customerId: number | null;
  expire: number;
}
const defis = new Map<string, Defi>();

function nouveauDefi(genre: Defi["genre"], customerId: number | null): string {
  const maintenant = Date.now();
  for (const [d, v] of defis) if (v.expire < maintenant) defis.delete(d);
  // Plein (quelqu'un qui en demande en boucle) : le plus ancien s'en va.
  while (defis.size >= DEFIS_MAX) {
    const premier = defis.keys().next().value;
    if (premier === undefined) break;
    defis.delete(premier);
  }
  const defi = randomBytes(32).toString("base64url");
  defis.set(defi, { genre, customerId, expire: maintenant + DUREE_MS });
  return defi;
}

/** Le défi est-il l'un des nôtres, à jour, du bon genre ? Il ne sert qu'une fois. */
function prendreDefi(defi: string, genre: Defi["genre"], customerId: number | null): boolean {
  const d = defis.get(defi);
  if (!d) return false;
  defis.delete(defi);
  return d.genre === genre && d.expire >= Date.now() && (genre === "connexion" || d.customerId === customerId);
}

/* -------------------------------------------------------------------------- */
/*  Ce que renvoie l'appareil                                                 */
/* -------------------------------------------------------------------------- */

function octets(brut: unknown): Buffer | null {
  if (typeof brut !== "string" || !brut || brut.length > 20_000 || !/^[A-Za-z0-9_-]+$/.test(brut)) return null;
  return Buffer.from(brut, "base64url");
}

/** Le texte que le NAVIGATEUR a signé avec le défi : son genre, le défi, la page. */
export function lireDonneesClient(
  brut: Buffer,
  genre: "webauthn.create" | "webauthn.get",
): { defi: string; origine: string } | null {
  try {
    const o = JSON.parse(brut.toString("utf8")) as Record<string, unknown>;
    if (o.type !== genre || typeof o.challenge !== "string" || typeof o.origin !== "string") return null;
    // Une page d'un autre site qui nous aurait mis dans un cadre.
    if (o.crossOrigin === true) return null;
    return { defi: o.challenge, origine: o.origin };
  } catch {
    return null;
  }
}

/**
 * Les données de l'APPAREIL : pour quel site (empreinte du domaine), la
 * présence de la personne (drapeaux) et son compteur ; à la création,
 * l'identifiant de la nouvelle clé.
 */
export function lireDonneesAppareil(
  brut: Buffer,
): { site: Buffer; presente: boolean; verifiee: boolean; compteur: number; identifiant: string | null } | null {
  if (brut.length < 37) return null;
  const drapeaux = brut[32]!;
  let identifiant: string | null = null;
  if (drapeaux & 0x40) {
    // Données de la clé créée : 16 octets d'AAGUID, la longueur, l'identifiant.
    if (brut.length < 55) return null;
    const longueur = brut.readUInt16BE(53);
    if (brut.length < 55 + longueur) return null;
    identifiant = brut.subarray(55, 55 + longueur).toString("base64url");
  }
  return {
    site: brut.subarray(0, 32),
    presente: (drapeaux & 0x01) !== 0,
    verifiee: (drapeaux & 0x04) !== 0,
    compteur: brut.readUInt32BE(33),
    identifiant,
  };
}

function empreinteDuSite(): Buffer {
  return createHash("sha256").update(idDuSite()).digest();
}

/** La clé publique SPKI, si elle correspond bien à l'algorithme annoncé. */
export function lireClePublique(spki: Buffer, algorithme: number): KeyObject | null {
  try {
    const cle = createPublicKey({ key: spki, format: "der", type: "spki" });
    if (algorithme === -7)
      return cle.asymmetricKeyType === "ec" && cle.asymmetricKeyDetails?.namedCurve === "prime256v1" ? cle : null;
    if (algorithme === -8) return cle.asymmetricKeyType === "ed25519" ? cle : null;
    if (algorithme === -257) return cle.asymmetricKeyType === "rsa" ? cle : null;
    return null;
  } catch {
    return null;
  }
}

/** La signature de l'appareil : sur ses données suivies de l'empreinte du texte du navigateur. */
export function signatureValide(cle: KeyObject, algorithme: number, signe: Buffer, signature: Buffer): boolean {
  try {
    if (algorithme === -7) return verify("sha256", signe, { key: cle, dsaEncoding: "der" }, signature);
    if (algorithme === -257) return verify("sha256", signe, cle, signature);
    if (algorithme === -8) return verify(null, signe, cle, signature);
    return false;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  Trop d'échecs depuis une même adresse                                     */
/* -------------------------------------------------------------------------- */

const ECHECS_FENETRE_MS = 15 * 60_000;
const ECHECS_MAX = 20;
const echecs = new Map<string, { n: number; fin: number }>();

function ipAppelant(c: Context): string {
  return c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || c.req.header("x-real-ip") || "local";
}
function bloque(ip: string): boolean {
  const e = echecs.get(ip);
  return Boolean(e && e.fin > Date.now() && e.n >= ECHECS_MAX);
}
function noterEchec(ip: string): void {
  const maintenant = Date.now();
  if (echecs.size > 500) for (const [k, v] of echecs) if (v.fin < maintenant) echecs.delete(k);
  const e = echecs.get(ip);
  if (!e || e.fin < maintenant) echecs.set(ip, { n: 1, fin: maintenant + ECHECS_FENETRE_MS });
  else e.n += 1;
}

/* -------------------------------------------------------------------------- */
/*  Les routes                                                                */
/* -------------------------------------------------------------------------- */

export function mountClesAcces(app: Hono): void {
  /** Les clés du compte connecté, pour « Mes informations ». */
  app.get("/compte/cle-acces", async (c) => {
    const moi = await clientDeLaRequete(c);
    if (!moi) return c.json({ error: "Non authentifié" }, 401);
    const cles = await db
      .select({
        id: schema.clesAcces.id,
        nom: schema.clesAcces.nom,
        creeLe: schema.clesAcces.creeLe,
        utiliseLe: schema.clesAcces.utiliseLe,
      })
      .from(schema.clesAcces)
      .where(eq(schema.clesAcces.customerId, moi.id))
      .orderBy(asc(schema.clesAcces.creeLe));
    return c.json({ cles });
  });

  /** Créer une clé, 1 : le défi et ce que l'appareil doit savoir. */
  app.post("/compte/cle-acces/creation/debut", async (c) => {
    const moi = await clientDeLaRequete(c);
    if (!moi) return c.json({ error: "Non authentifié" }, 401);
    const existantes = await db
      .select({ identifiant: schema.clesAcces.identifiant, transports: schema.clesAcces.transports })
      .from(schema.clesAcces)
      .where(eq(schema.clesAcces.customerId, moi.id));
    if (existantes.length >= CLES_MAX)
      return c.json({ error: "Trop de clés d'accès : supprimez-en une d'abord." }, 409);
    const nom = nomComplet(moi.firstName, moi.lastName, moi.name) || moi.email || "Memory Line";
    return c.json({
      challenge: nouveauDefi("creation", moi.id),
      rp: { id: idDuSite(), name: "Memory Line" },
      user: { id: poignee(moi.id), name: moi.email ?? nom, displayName: nom },
      pubKeyCredParams: ALGORITHMES.map((alg) => ({ type: "public-key", alg })),
      timeout: DELAI_APPAREIL_MS,
      attestation: "none",
      authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "preferred" },
      // L'appareil qui a déjà une clé pour ce compte le dit, au lieu d'en refaire une.
      excludeCredentials: existantes.map((e) => ({
        type: "public-key",
        id: e.identifiant,
        ...(e.transports ? { transports: e.transports.split(",") } : {}),
      })),
    });
  });

  /** Créer une clé, 2 : l'appareil l'a faite, on garde sa clé publique. */
  app.post("/compte/cle-acces/creation/fin", async (c) => {
    const moi = await clientDeLaRequete(c);
    if (!moi) return c.json({ error: "Non authentifié" }, 401);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const texteClient = octets(b.clientDataJSON);
    const donneesAppareil = octets(b.authenticatorData);
    const spki = octets(b.publicKey);
    const identifiant = typeof b.id === "string" ? b.id : "";
    const algorithme = Number(b.publicKeyAlgorithm);
    if (!texteClient || !donneesAppareil || !spki || !octets(identifiant))
      return c.json({ error: "Réponse de l'appareil incomplète." }, 400);

    const client = lireDonneesClient(texteClient, "webauthn.create");
    if (!client || !prendreDefi(client.defi, "creation", moi.id) || !origineAcceptee(client.origine))
      return c.json({ error: "Demande expirée : recommencez." }, 400);
    const appareil = lireDonneesAppareil(donneesAppareil);
    if (!appareil || !appareil.site.equals(empreinteDuSite()) || !appareil.presente || appareil.identifiant !== identifiant)
      return c.json({ error: "Réponse de l'appareil invalide." }, 400);
    if (!lireClePublique(spki, algorithme))
      return c.json({ error: "Type de clé non pris en charge." }, 400);

    const transports = Array.isArray(b.transports)
      ? b.transports.filter((t): t is string => typeof t === "string" && /^[a-z-]{1,20}$/.test(t)).slice(0, 6).join(",")
      : "";
    const [creee] = await db
      .insert(schema.clesAcces)
      .values({
        customerId: moi.id,
        identifiant,
        clePublique: spki.toString("base64url"),
        algorithme,
        compteur: appareil.compteur,
        transports: transports || null,
        nom: nomDeLAppareil(c.req.header("user-agent") ?? ""),
      })
      .onConflictDoNothing({ target: schema.clesAcces.identifiant })
      .returning({ id: schema.clesAcces.id });
    if (!creee) return c.json({ error: "Cette clé d'accès existe déjà." }, 409);
    console.log(`[cle-acces] clé créée pour le compte ${moi.id}`);
    return c.json({ ok: true });
  });

  /** Se connecter, 1 : un défi, sans dire quel compte (l'appareil propose ses clés). */
  app.post("/compte/cle-acces/connexion/debut", (c) =>
    c.json({
      challenge: nouveauDefi("connexion", null),
      rpId: idDuSite(),
      timeout: DELAI_APPAREIL_MS,
      userVerification: "preferred",
    }),
  );

  /** Se connecter, 2 : la signature de l'appareil ; juste, la session s'ouvre. */
  app.post("/compte/cle-acces/connexion/fin", async (c) => {
    const ip = ipAppelant(c);
    if (bloque(ip)) return c.json({ error: "Trop de tentatives, réessayez plus tard" }, 429);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const texteClient = octets(b.clientDataJSON);
    const donneesAppareil = octets(b.authenticatorData);
    const signature = octets(b.signature);
    const identifiant = typeof b.id === "string" ? b.id : "";
    if (!texteClient || !donneesAppareil || !signature || !octets(identifiant))
      return c.json({ error: "Réponse de l'appareil incomplète." }, 400);

    const client = lireDonneesClient(texteClient, "webauthn.get");
    if (!client || !prendreDefi(client.defi, "connexion", null) || !origineAcceptee(client.origine))
      return c.json({ error: "Demande expirée : recommencez." }, 400);
    const appareil = lireDonneesAppareil(donneesAppareil);
    if (!appareil || !appareil.site.equals(empreinteDuSite()) || !appareil.presente)
      return c.json({ error: "Réponse de l'appareil invalide." }, 400);

    // La clé, et un vrai compte derrière (un compte a un mot de passe ; ceux
    // créés par Google en ont un, tiré au hasard).
    const [cle] = await db
      .select({
        id: schema.clesAcces.id,
        customerId: schema.clesAcces.customerId,
        clePublique: schema.clesAcces.clePublique,
        algorithme: schema.clesAcces.algorithme,
        compteur: schema.clesAcces.compteur,
      })
      .from(schema.clesAcces)
      .innerJoin(schema.customers, eq(schema.customers.id, schema.clesAcces.customerId))
      .where(and(eq(schema.clesAcces.identifiant, identifiant), isNotNull(schema.customers.passwordHash)));
    if (!cle) {
      noterEchec(ip);
      // Supprimée de « Mes informations » mais encore sur l'appareil.
      return c.json({ error: "Clé d'accès inconnue", code: "inconnue" }, 401);
    }
    const clePublique = lireClePublique(Buffer.from(cle.clePublique, "base64url"), cle.algorithme);
    const signe = Buffer.concat([donneesAppareil, createHash("sha256").update(texteClient).digest()]);
    if (!clePublique || !signatureValide(clePublique, cle.algorithme, signe, signature)) {
      noterEchec(ip);
      return c.json({ error: "Signature invalide" }, 401);
    }
    // Un compteur qui recule : la clé a été copiée. Les clés synchronisées
    // (iCloud, Google) restent à 0, et c'est permis.
    if ((cle.compteur > 0 || appareil.compteur > 0) && appareil.compteur <= cle.compteur) {
      console.warn(`[cle-acces] compteur qui recule pour la clé ${cle.id} : refusée`);
      noterEchec(ip);
      return c.json({ error: "Clé d'accès refusée" }, 401);
    }
    echecs.delete(ip);

    const maintenant = new Date();
    await db
      .update(schema.clesAcces)
      .set({ compteur: appareil.compteur, utiliseLe: maintenant })
      .where(eq(schema.clesAcces.id, cle.id));
    await db.update(schema.customers).set({ lastLoginAt: maintenant }).where(eq(schema.customers.id, cle.customerId));
    poserCookie(c, await creerSessionClient(cle.customerId));
    return c.json({ ok: true });
  });

  /** Supprimer une clé de son compte (elle reste sur l'appareil, mais n'ouvre plus rien). */
  app.post("/compte/cle-acces/supprimer", async (c) => {
    const moi = await clientDeLaRequete(c);
    if (!moi) return c.json({ error: "Non authentifié" }, 401);
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "Clé inconnue" }, 400);
    const supprimees = await db
      .delete(schema.clesAcces)
      .where(and(eq(schema.clesAcces.id, id), eq(schema.clesAcces.customerId, moi.id)))
      .returning({ id: schema.clesAcces.id });
    if (!supprimees.length) return c.json({ error: "Clé inconnue" }, 404);
    return c.json({ ok: true });
  });
}
