/**
 * Se connecter, ou se créer un compte, avec Google (08/12, Alexandra : « la
 * connexion/inscription avec google faudrait mettre ça en place »).
 *
 * Le parcours classique d'OpenID Connect, tout côté serveur :
 *
 *  1. GET /compte/google/debut : le bouton du site y mène. On tire un état,
 *     un code PKCE et un nonce, gardés ici dix minutes ; l'état part aussi
 *     dans un cookie : le retour n'est accepté que dans le navigateur qui a
 *     cliqué. Puis direction la page de Google.
 *  2. GET /compte/google/retour : Google y renvoie avec un code, qu'on échange
 *     contre le jeton d'identité. Reçu directement de Google en HTTPS, il n'a
 *     pas besoin d'une vérification de signature (OpenID Connect Core,
 *     3.1.3.7) ; on contrôle son émetteur, son destinataire, son échéance, le
 *     nonce, et que Google a bien VÉRIFIÉ l'adresse. La session s'ouvre comme
 *     une connexion ordinaire, et la cliente revient à la page d'où elle
 *     était partie.
 *
 * Le compte : retrouvé par son identifiant Google (google_sub) ; sinon par
 * l'adresse e-mail, puisque Google l'a vérifiée, et relié à Google ; sinon
 * créé. Un compte créé ici reçoit un mot de passe tiré au hasard, que personne
 * ne connaît : toute la boutique reconnaît un compte à son mot de passe
 * (`passwordHash`, comptes.ts), et une fiche sans mot de passe serait prise
 * pour un visiteur de passage — la fusion des fiches du BO pourrait même la
 * retirer. « Mot de passe oublié » en donne un vrai à qui le veut.
 *
 * Les fiches de visiteur à la même adresse ne sont pas fondues : comme pour
 * l'inscription, le rattachement des commandes passe par le BO.
 *
 * Réglages : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET, dans le .env du
 * serveur. Sans eux, le site n'affiche pas le bouton (GET /compte/google).
 * L'adresse de retour à déclarer chez Google : PUBLIC_ORIGIN suivi de
 * /api/compte/google/retour (https://memoryline.fr/api/compte/google/retour).
 */
import type { Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNotNull, sql as raw } from "drizzle-orm";
import { db, schema } from "./db/client.js";
import { hashPassword } from "./auth.js";
import { courrierBienvenue } from "./mail.js";
import { cheminSite, langueLue, type Langue } from "./courriels/index.js";
import {
  creerSessionClient,
  lienDuCompte,
  nomComplet,
  poserCookie,
  prenomDe,
  previenirLeClient,
} from "./comptes.js";

const AUTORISATION = "https://accounts.google.com/o/oauth2/v2/auth";
const JETON = "https://oauth2.googleapis.com/token";
const EMETTEURS = new Set(["https://accounts.google.com", "accounts.google.com"]);
/** Le cookie qui lie le retour de Google au navigateur parti de chez nous. */
const COOKIE_ETAT = "ml_google";
/** Le temps de choisir son compte chez Google. */
const DUREE_MS = 10 * 60_000;
/** Garde-fou : au-delà, un robot remplit la mémoire, pas des clientes. */
const DEMANDES_MAX = 5000;

interface Demande {
  verificateur: string;
  nonce: string;
  retour: string | null;
  langue: Langue;
  expire: number;
}

/** Les départs vers Google en cours, par état. Une seule API : la mémoire suffit. */
const demandes = new Map<string, Demande>();

/** Ce que Google nous apprend de la personne, une fois le jeton contrôlé. */
export interface ProfilGoogle {
  sub: string;
  email: string;
  prenom: string | null;
  nom: string | null;
}

function reglages(): { id: string; secret: string } | null {
  const id = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
  const secret = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  return id && secret ? { id, secret } : null;
}

/**
 * L'adresse de retour déclarée chez Google, la même à l'aller et à
 * l'échange du code (Google refuse sinon). En local, sans PUBLIC_ORIGIN, le
 * proxy de développement.
 */
export function adresseDeRetourGoogle(): string {
  const origine =
    (process.env.PUBLIC_ORIGIN ?? "").trim().replace(/\/$/, "") || "http://localhost:8080";
  return `${origine}/api/compte/google/retour`;
}

/** Un chemin du site, jamais une autre adresse (même règle que retourSur du site). */
function retourSur(brut: string | null | undefined): string | null {
  const v = String(brut ?? "").trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return null;
  return v.slice(0, 300);
}

/** La page de connexion du site, avec le message « Google n'a pas abouti » ou sans. */
function versLaConnexion(langue: Langue, retour: string | null, erreur: boolean): string {
  const p = new URLSearchParams();
  if (erreur) p.set("erreur", "google");
  if (retour) p.set("retour", retour);
  const q = p.toString();
  return `${cheminSite(langue, "/compte/connexion")}${q ? `?${q}` : ""}`;
}

function purger(): void {
  const maintenant = Date.now();
  for (const [etat, d] of demandes) if (d.expire < maintenant) demandes.delete(etat);
}

/**
 * Le contenu du jeton d'identité, s'il est bien pour nous et à jour ; null
 * sinon. Exportée pour l'essai : elle ne touche à rien.
 */
export function lireJetonIdentite(
  jeton: string,
  clientId: string,
  nonce: string,
  maintenant = Date.now(),
): ProfilGoogle | null {
  const morceaux = jeton.split(".");
  if (morceaux.length !== 3) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(Buffer.from(morceaux[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!EMETTEURS.has(String(p.iss ?? ""))) return null;
  if (!aud.includes(clientId)) return null;
  if (typeof p.exp !== "number" || p.exp * 1000 < maintenant) return null;
  if (p.nonce !== nonce) return null;
  // Une adresse que Google n'a pas vérifiée ne prouve rien : elle ne doit
  // ouvrir aucun compte existant.
  if (p.email_verified !== true && p.email_verified !== "true") return null;
  const sub = typeof p.sub === "string" ? p.sub.trim() : "";
  const email = typeof p.email === "string" ? p.email.trim().toLowerCase() : "";
  if (!sub || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const texte = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null;
  return { sub: sub.slice(0, 255), email, prenom: texte(p.given_name), nom: texte(p.family_name) };
}

/**
 * Le compte de cette personne : retrouvé, relié ou créé. Exportée pour
 * l'essai, qui l'appelle avec un profil inventé.
 */
export async function compteGoogle(
  profil: ProfilGoogle,
  langue: Langue,
): Promise<{ ok: true; id: number; cree: boolean } | { ok: false; raison: string }> {
  const maintenant = new Date();

  // 1. Déjà relié : l'identifiant Google ne change jamais.
  const [relie] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(eq(schema.customers.googleSub, profil.sub));
  if (relie) {
    await db
      .update(schema.customers)
      .set({ lastLoginAt: maintenant })
      .where(eq(schema.customers.id, relie.id));
    return { ok: true, id: relie.id, cree: false };
  }

  // 2. Un compte à cette adresse (un VRAI compte, avec mot de passe) : on le
  // relie. Google a vérifié l'adresse, c'est la preuve que l'inscription
  // ordinaire n'apporte pas.
  const [compte] = await db
    .select()
    .from(schema.customers)
    .where(
      and(
        raw`lower(coalesce(${schema.customers.email}, '')) = ${profil.email}`,
        isNotNull(schema.customers.passwordHash),
      ),
    );
  if (compte) {
    // Déjà relié à UN AUTRE compte Google : on ne choisit pas entre les deux.
    if (compte.googleSub && compte.googleSub !== profil.sub)
      return { ok: false, raison: "autre compte Google déjà relié" };
    await db
      .update(schema.customers)
      .set({
        googleSub: profil.sub,
        lastLoginAt: maintenant,
        // On complète, on n'écrase jamais ce que la cliente a écrit.
        ...(!compte.firstName && profil.prenom ? { firstName: profil.prenom } : {}),
        ...(!compte.lastName && profil.nom ? { lastName: profil.nom } : {}),
      })
      .where(eq(schema.customers.id, compte.id));
    return { ok: true, id: compte.id, cree: false };
  }

  // 3. Personne : un compte neuf, comme une inscription. Le mot de passe est
  // tiré au hasard et jeté : voir l'en-tête.
  const [client] = await db
    .insert(schema.customers)
    .values({
      name: nomComplet(profil.prenom, profil.nom, null),
      firstName: profil.prenom,
      lastName: profil.nom,
      email: profil.email,
      passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
      acceptsMarketing: false,
      langue,
      lastLoginAt: maintenant,
      googleSub: profil.sub,
    })
    .returning();
  if (!client) return { ok: false, raison: "création impossible" };
  await previenirLeClient(
    client.email,
    courrierBienvenue({
      prenomClient: prenomDe(client, langue),
      lien: lienDuCompte(langue, "/compte"),
      langue,
    }),
  );
  return { ok: true, id: client.id, cree: true };
}

export function mountConnexionGoogle(app: Hono): void {
  /** Le site demande s'il doit montrer le bouton. */
  app.get("/compte/google", (c) => c.json({ actif: reglages() !== null }));

  app.get("/compte/google/debut", (c: Context) => {
    const langue = langueLue(c.req.query("langue")) ?? "fr";
    const retour = retourSur(c.req.query("retour"));
    const r = reglages();
    purger();
    if (!r || demandes.size >= DEMANDES_MAX)
      return c.redirect(versLaConnexion(langue, retour, true), 303);
    const etat = randomBytes(24).toString("base64url");
    const verificateur = randomBytes(32).toString("base64url");
    const nonce = randomBytes(16).toString("base64url");
    demandes.set(etat, { verificateur, nonce, retour, langue, expire: Date.now() + DUREE_MS });
    setCookie(c, COOKIE_ETAT, etat, {
      httpOnly: true,
      // « Lax » : le cookie revient avec la cliente quand Google la renvoie ici.
      sameSite: "Lax",
      secure: adresseDeRetourGoogle().startsWith("https://"),
      path: "/",
      maxAge: DUREE_MS / 1000,
    });
    const p = new URLSearchParams({
      client_id: r.id,
      redirect_uri: adresseDeRetourGoogle(),
      response_type: "code",
      scope: "openid email profile",
      state: etat,
      nonce,
      code_challenge: createHash("sha256").update(verificateur).digest("base64url"),
      code_challenge_method: "S256",
      // Toujours le choix du compte : sur un ordinateur partagé, on ne veut
      // pas entrer d'office avec le compte Google resté ouvert.
      prompt: "select_account",
      hl: langue,
    });
    return c.redirect(`${AUTORISATION}?${p.toString()}`, 302);
  });

  app.get("/compte/google/retour", async (c: Context) => {
    const etat = c.req.query("state") ?? "";
    const demande = demandes.get(etat);
    if (demande) demandes.delete(etat); // un état ne sert qu'une fois
    const cookie = getCookie(c, COOKIE_ETAT);
    deleteCookie(c, COOKIE_ETAT, { path: "/" });
    const langue = demande?.langue ?? "fr";
    const retour = demande?.retour ?? null;
    const r = reglages();
    if (!r || !demande || demande.expire < Date.now() || !cookie || cookie !== etat) {
      console.warn("[google] retour refusé : état inconnu, périmé ou d'un autre navigateur");
      return c.redirect(versLaConnexion(langue, retour, true), 303);
    }
    // « Annuler » chez Google : retour à la connexion, sans reproche.
    if (c.req.query("error")) return c.redirect(versLaConnexion(langue, retour, false), 303);
    const code = c.req.query("code") ?? "";
    if (!code) return c.redirect(versLaConnexion(langue, retour, true), 303);

    let profil: ProfilGoogle | null = null;
    try {
      const rep = await fetch(JETON, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: r.id,
          client_secret: r.secret,
          redirect_uri: adresseDeRetourGoogle(),
          grant_type: "authorization_code",
          code_verifier: demande.verificateur,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const corps = (await rep.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
      if (!rep.ok || typeof corps?.id_token !== "string")
        console.warn(`[google] échange du code refusé (${rep.status}) ${String(corps?.error ?? "")}`);
      else {
        profil = lireJetonIdentite(corps.id_token, r.id, demande.nonce);
        if (!profil) console.warn("[google] jeton d'identité refusé (émetteur, échéance, nonce ou adresse non vérifiée)");
      }
    } catch (e) {
      console.error("[google] Google injoignable :", e instanceof Error ? e.message : e);
    }
    if (!profil) return c.redirect(versLaConnexion(langue, retour, true), 303);

    const issue = await compteGoogle(profil, langue);
    if (!issue.ok) {
      console.warn(`[google] connexion refusée : ${issue.raison}`);
      return c.redirect(versLaConnexion(langue, retour, true), 303);
    }
    poserCookie(c, await creerSessionClient(issue.id));
    return c.redirect(retour ?? cheminSite(langue, "/compte"), 303);
  });
}
