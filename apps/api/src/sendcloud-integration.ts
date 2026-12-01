/**
 * « Activer le suivi des colis » : l'adresse du webhook réglée dans SendCloud
 * PAR L'API, sans passer par le panel (01/12).
 *
 * Alexandra, 01/12 : « faut que margaux n'aie pas grand chose voire rien à
 * faire avec les états des commandes sites », puis « oui les deux ». Margaux
 * clique une fois au BO › Paiements ; la marche à la main (Réglages ›
 * Intégrations › Configurer) reste, repliée, en secours.
 *
 * Doc SendCloud (API v3, la même que pour les bordereaux) :
 *   - GET  /api/v3/integrations        → { data: [ { id, shop_name, type,
 *     webhook_active, webhook_url, … } ] } (« type » s'appelait « system »
 *     en v2) ;
 *   - PATCH /api/v3/integrations/{id}  → 204 sans corps ; on n'envoie QUE
 *     `webhook_active` et `webhook_url` (« webhook_url » est exigé quand
 *     « webhook_active » vaut true). Aucun autre réglage de l'intégration
 *     n'est touché : nom, points relais, retours restent ce qu'ils sont.
 *
 * Quelle intégration ? Celle de type « api » : c'est elle qui porte les clés
 * (SENDCLOUD_PUBLIC_KEY / SECRET_KEY) qui achètent les bordereaux, et c'est
 * sa clé secrète qui signe les avis (sendcloud-suivi.ts). La liste ne dit
 * pas à quelle intégration appartiennent les clés : s'il y en a plusieurs de
 * type « api », on prend celle qui a déjà notre adresse, sinon on refuse en
 * clair plutôt que de deviner — régler la mauvaise ne servirait à rien.
 *
 * Jamais d'adresse locale envoyée à SendCloud : il ne joint pas localhost.
 * Le journal du serveur ne porte ni clé ni adresse de cliente.
 */
import { adresseDuWebhookSendcloud } from "./sendcloud-suivi.js";

/** Lues à chaque appel (comme la signature) : rien à redémarrer pour un essai. */
function cles(): { publique: string; secrete: string } {
  return {
    publique: (process.env.SENDCLOUD_PUBLIC_KEY ?? "").trim(),
    secrete: (process.env.SENDCLOUD_SECRET_KEY ?? "").trim(),
  };
}

function base(): string {
  return `${(process.env.SENDCLOUD_PANEL_URL ?? "https://panel.sendcloud.sc").trim().replace(/\/+$/, "")}/api/v3`;
}

interface IntegrationSendcloud {
  id: number;
  shop_name?: string | null;
  type?: string | null;
  system?: string | null;
  webhook_active?: boolean | null;
  webhook_url?: string | null;
}

/** Ce que le BO affiche dans « Le suivi des colis ». */
export interface EtatSuiviSendcloud {
  /** Les clés SendCloud sont posées sur ce serveur. */
  configure: boolean;
  /** L'adresse du webhook de la boutique (PUBLIC_ORIGIN + /api/webhooks/sendcloud). */
  adresse: string;
  /** Adresse locale : SendCloud ne la joindrait pas, on ne la règle pas. */
  local: boolean;
  /** L'intégration API retenue, ou null (aucune, plusieurs, ou pas lue). */
  integration: { id: number; nom: string } | null;
  /** Le webhook est coché dans SendCloud. */
  actif: boolean;
  /** L'adresse réglée chez SendCloud (null : aucune). */
  adresseReglee: string | null;
  /** L'adresse réglée est la nôtre. */
  identique: boolean;
  /** Tout est en place : coché ET notre adresse. */
  suiviActif: boolean;
  /** Pourquoi on n'a pas pu lire ou choisir (en français), sinon null. */
  probleme: string | null;
}

async function appel(
  methode: "GET" | "PATCH",
  chemin: string,
  corps?: unknown,
): Promise<{ ok: boolean; statut: number; json: unknown }> {
  const { publique, secrete } = cles();
  const res = await fetch(`${base()}${chemin}`, {
    method: methode,
    headers: {
      Authorization: `Basic ${Buffer.from(`${publique}:${secrete}`).toString("base64")}`,
      Accept: "application/json",
      ...(corps ? { "Content-Type": "application/json" } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const texte = await res.text();
  let json: unknown = null;
  try {
    json = texte ? JSON.parse(texte) : null;
  } catch {
    json = { message: texte.slice(0, 200) };
  }
  return { ok: res.ok, statut: res.status, json };
}

/** Le refus de SendCloud en une phrase, sans jamais une longue suite (une clé). */
function raison(json: unknown, statut: number): string {
  const c = json as {
    errors?: { detail?: string; source?: { pointer?: string } }[];
    error?: { message?: string } | string;
    message?: string;
  } | null;
  const lignes = c?.errors?.map((e) => [e.source?.pointer, e.detail].filter(Boolean).join(" : ")) ?? [];
  const brut =
    lignes.filter(Boolean).join(" ; ") ||
    (typeof c?.error === "string" ? c.error : c?.error?.message) ||
    c?.message ||
    `réponse HTTP ${statut}`;
  return brut.replace(/[A-Za-z0-9_-]{30,}/g, "…").slice(0, 300);
}

const normaliser = (u: string | null | undefined) => (u ?? "").trim().replace(/\/+$/, "").toLowerCase();

/** Les intégrations de type « api », lues chez SendCloud ; lève avec une phrase claire. */
async function integrationsApi(): Promise<IntegrationSendcloud[]> {
  const r = await appel("GET", "/integrations");
  if (r.statut === 401 || r.statut === 403)
    throw new Error("SendCloud refuse les clés de ce serveur (accès aux intégrations).");
  if (!r.ok) throw new Error(`SendCloud n'a pas donné la liste des intégrations : ${raison(r.json, r.statut)}.`);
  const j = r.json as { data?: IntegrationSendcloud[] } | IntegrationSendcloud[] | null;
  const liste = Array.isArray(j) ? j : (j?.data ?? []);
  return liste.filter(
    (i) => i && Number.isInteger(i.id) && String(i.type ?? i.system ?? "").toLowerCase() === "api",
  );
}

/**
 * Choisit l'intégration API : la seule, ou celle qui a déjà notre adresse.
 * Rend une phrase quand on ne peut pas choisir sans deviner.
 */
function choisir(
  liste: IntegrationSendcloud[],
  adresse: string,
): { integration: IntegrationSendcloud } | { probleme: string } {
  if (liste.length === 0)
    return {
      probleme:
        "Aucune intégration « API » dans SendCloud. Les clés de ce serveur devraient en venir : vérifiez Réglages › Intégrations.",
    };
  if (liste.length === 1) return { integration: liste[0]! };
  const nous = liste.filter((i) => normaliser(i.webhook_url) === normaliser(adresse));
  if (nous.length === 1) return { integration: nous[0]! };
  return {
    probleme:
      `SendCloud a ${liste.length} intégrations « API » (${liste.map((i) => i.shop_name || `n° ${i.id}`).join(", ")}) : ` +
      "impossible de savoir laquelle porte les clés de la boutique. Réglez l'adresse à la main sur la bonne (marche à suivre ci-dessous).",
  };
}

function etatDe(
  i: IntegrationSendcloud,
  w: { adresse: string; local: boolean },
): EtatSuiviSendcloud {
  const actif = i.webhook_active === true;
  const adresseReglee = (i.webhook_url ?? "").trim() || null;
  const identique = normaliser(adresseReglee) === normaliser(w.adresse);
  return {
    configure: true,
    ...w,
    integration: { id: i.id, nom: i.shop_name || `Intégration API n° ${i.id}` },
    actif,
    adresseReglee,
    identique,
    suiviActif: actif && identique && !w.local,
    probleme: null,
  };
}

function vide(w: { adresse: string; local: boolean }, configure: boolean, probleme: string | null): EtatSuiviSendcloud {
  return {
    configure,
    ...w,
    integration: null,
    actif: false,
    adresseReglee: null,
    identique: false,
    suiviActif: false,
    probleme,
  };
}

/** « Vérifier » : lit chez SendCloud si le suivi est en place. Ne modifie rien. */
export async function etatSuiviSendcloud(): Promise<EtatSuiviSendcloud> {
  const w = adresseDuWebhookSendcloud();
  const { publique, secrete } = cles();
  if (!publique || !secrete) return vide(w, false, "SendCloud n'est pas branché sur ce serveur.");
  try {
    const choix = choisir(await integrationsApi(), w.adresse);
    if ("probleme" in choix) return vide(w, true, choix.probleme);
    return etatDe(choix.integration, w);
  } catch (e) {
    return vide(w, true, e instanceof Error ? e.message : String(e));
  }
}

/**
 * « Activer le suivi des colis » : coche le webhook et y met notre adresse,
 * sur l'intégration API, puis relit pour le confirmer. Rend l'état et une
 * phrase pour Margaux ; `ok: false` avec la raison si SendCloud refuse.
 */
export async function activerSuiviSendcloud(): Promise<{
  ok: boolean;
  message: string;
  etat: EtatSuiviSendcloud;
}> {
  const avant = await etatSuiviSendcloud();
  if (!avant.configure) return { ok: false, message: avant.probleme ?? "SendCloud n'est pas branché.", etat: avant };
  if (avant.local)
    return {
      ok: false,
      message: `L'adresse de la boutique est locale (${avant.adresse}) : SendCloud ne la joindrait pas. Le suivi s'active depuis le BO en ligne.`,
      etat: avant,
    };
  if (!avant.integration) return { ok: false, message: avant.probleme ?? "Intégration introuvable.", etat: avant };
  if (avant.suiviActif)
    return { ok: true, message: "Le suivi des colis était déjà actif : rien à changer.", etat: avant };

  const id = avant.integration.id;
  let r: Awaited<ReturnType<typeof appel>>;
  try {
    r = await appel("PATCH", `/integrations/${id}`, { webhook_active: true, webhook_url: avant.adresse });
  } catch (e) {
    return {
      ok: false,
      message: `SendCloud n'a pas répondu (${e instanceof Error ? e.message.slice(0, 120) : "erreur réseau"}). Réessayez, ou réglez l'adresse à la main.`,
      etat: avant,
    };
  }
  if (!r.ok) {
    console.warn(`[sendcloud] activation du suivi refusée (intégration ${id}, HTTP ${r.statut})`);
    return {
      ok: false,
      message: `SendCloud a refusé le réglage : ${raison(r.json, r.statut)}. Réglez l'adresse à la main (marche à suivre ci-dessous).`,
      etat: avant,
    };
  }
  const apres = await etatSuiviSendcloud();
  console.info(`[sendcloud] suivi des colis activé sur l'intégration ${id}`);
  return apres.suiviActif
    ? {
        ok: true,
        message:
          "Suivi des colis activé : SendCloud préviendra la boutique à chaque étape d'un colis." +
          (avant.adresseReglee && !avant.identique ? ` (L'ancienne adresse, ${avant.adresseReglee}, est remplacée.)` : ""),
        etat: apres,
      }
    : {
        ok: false,
        message:
          "SendCloud a accepté le réglage, mais la relecture ne le montre pas encore. Cliquez « Vérifier » dans un instant.",
        etat: apres,
      };
}
