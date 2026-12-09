/**
 * Les clés d'accès côté navigateur (09/12, Alexandra : « clé d'accès c bien
 * en + ») : créer une clé depuis « Mes informations », se connecter avec
 * depuis la page Connexion. L'API fait tout le contrôle
 * (apps/api/src/cles-acces.ts) ; ici, on ne fait que passer les données
 * entre elle et l'appareil (Face ID, empreinte, code du téléphone).
 *
 * Les options de l'API sont demandées AVANT le clic, puis redemandées après
 * chaque essai : Safari n'ouvre la fenêtre de l'appareil que si elle suit le
 * geste de la personne de près, et un aller-retour réseau entre les deux
 * pouvait la lui faire refuser.
 */
import { PUBLIC_API_URL } from "./api-navigateur.ts";

/** Ce qui est arrivé, pour choisir le message. */
export type Issue = "ok" | "annule" | "inconnue" | "deja" | "echec" | "incompatible";

/** Le navigateur sait-il faire ? (Sinon, le bouton ne s'affiche pas.) */
export function clesAccesPossibles(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential === "function" &&
    !!navigator.credentials
  );
}

function versTexte(donnees: ArrayBuffer): string {
  const octets = new Uint8Array(donnees);
  let binaire = "";
  for (const o of octets) binaire += String.fromCharCode(o);
  return btoa(binaire).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function versOctets(texte: string): Uint8Array<ArrayBuffer> {
  const b64 = texte.replace(/-/g, "+").replace(/_/g, "/");
  const binaire = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const octets = new Uint8Array(new ArrayBuffer(binaire.length));
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets;
}

function poster(chemin: string, corps?: unknown): Promise<Response> {
  return fetch(`${PUBLIC_API_URL}${chemin}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps ?? {}),
  });
}

/** Une option demandée d'avance, rendue au premier qui la prend. */
function enReserve<T>(chemin: string): () => Promise<T | null> {
  const demander = () =>
    poster(chemin)
      .then((r) => (r.ok ? (r.json() as Promise<T>) : null))
      .catch(() => null);
  let reserve = demander();
  return () => {
    const prise = reserve;
    reserve = demander();
    return prise;
  };
}

/** Refus ou délai dépassé : la personne a fermé la fenêtre de l'appareil. */
function issueDeLErreur(e: unknown): Issue {
  const nom = e instanceof DOMException ? e.name : "";
  if (nom === "NotAllowedError" || nom === "AbortError") return "annule";
  if (nom === "InvalidStateError") return "deja";
  return "echec";
}

interface OptionsConnexion {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: UserVerificationRequirement;
}

/**
 * Le bouton « Se connecter avec une clé d'accès » : la fonction à appeler au
 * clic. La session est ouverte par l'API (cookie) quand elle répond « ok ».
 */
export function connexionParCle(): () => Promise<Issue> {
  const options = enReserve<OptionsConnexion>("/compte/cle-acces/connexion/debut");
  return async () => {
    if (!clesAccesPossibles()) return "incompatible";
    const o = await options();
    if (!o) return "echec";
    let cle: PublicKeyCredential | null;
    try {
      cle = (await navigator.credentials.get({
        publicKey: {
          challenge: versOctets(o.challenge),
          rpId: o.rpId,
          timeout: o.timeout,
          userVerification: o.userVerification,
        },
      })) as PublicKeyCredential | null;
    } catch (e) {
      return issueDeLErreur(e);
    }
    if (!cle) return "annule";
    const reponse = cle.response as AuthenticatorAssertionResponse;
    const r = await poster("/compte/cle-acces/connexion/fin", {
      id: cle.id,
      clientDataJSON: versTexte(reponse.clientDataJSON),
      authenticatorData: versTexte(reponse.authenticatorData),
      signature: versTexte(reponse.signature),
      userHandle: reponse.userHandle ? versTexte(reponse.userHandle) : null,
    }).catch(() => null);
    if (r?.ok) return "ok";
    if (r?.status === 401) {
      const corps = (await r.json().catch(() => null)) as { code?: string } | null;
      if (corps?.code === "inconnue") return "inconnue";
    }
    return "echec";
  };
}

interface OptionsCreation {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: PublicKeyCredentialParameters[];
  timeout: number;
  attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria;
  excludeCredentials: { type: "public-key"; id: string; transports?: AuthenticatorTransport[] }[];
}

/** Le bouton « Créer une clé d'accès » de « Mes informations » : la fonction à appeler au clic. */
export function creationDeCle(): () => Promise<Issue> {
  const options = enReserve<OptionsCreation>("/compte/cle-acces/creation/debut");
  return async () => {
    if (!clesAccesPossibles()) return "incompatible";
    const o = await options();
    if (!o) return "echec";
    let cle: PublicKeyCredential | null;
    try {
      cle = (await navigator.credentials.create({
        publicKey: {
          challenge: versOctets(o.challenge),
          rp: o.rp,
          user: { ...o.user, id: versOctets(o.user.id) },
          pubKeyCredParams: o.pubKeyCredParams,
          timeout: o.timeout,
          attestation: o.attestation,
          authenticatorSelection: o.authenticatorSelection,
          excludeCredentials: o.excludeCredentials.map((e) => ({ ...e, id: versOctets(e.id) })),
        },
      })) as PublicKeyCredential | null;
    } catch (e) {
      return issueDeLErreur(e);
    }
    if (!cle) return "annule";
    const reponse = cle.response as AuthenticatorAttestationResponse;
    // Les navigateurs d'avant 2023 ne donnent pas la clé publique toute prête.
    if (typeof reponse.getPublicKey !== "function") return "incompatible";
    const clePublique = reponse.getPublicKey();
    if (!clePublique) return "echec";
    const r = await poster("/compte/cle-acces/creation/fin", {
      id: cle.id,
      clientDataJSON: versTexte(reponse.clientDataJSON),
      authenticatorData: versTexte(reponse.getAuthenticatorData()),
      publicKey: versTexte(clePublique),
      publicKeyAlgorithm: reponse.getPublicKeyAlgorithm(),
      transports: typeof reponse.getTransports === "function" ? reponse.getTransports() : [],
    }).catch(() => null);
    if (r?.ok) return "ok";
    if (r?.status === 409) return "deja";
    return "echec";
  };
}
