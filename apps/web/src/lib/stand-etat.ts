/// <reference lib="dom" />
/**
 * « Stand fermé », en haut de la tablette (17/11) :
 *
 *   « on ne doit pas pouvoir valider le panier si le stand est fermé, et il
 *   faut l'afficher en haut, sous la bande Mode stand, uniquement si le stand
 *   est fermé ; s'il est ouvert, on n'affiche rien. »
 *
 * À chaque page en mode stand, on demande au serveur l'état du stand de la
 * tablette : celui du numéro de son adresse (« ?stand=3 »), envoyé en
 * en-tête — plus de code retenu depuis le 30/11 (Alexandra : « enlever le
 * système de code de stand, c'est chiant et inutile ! »). Fermé : la bande
 * `#ml-stand-ferme` apparaît, et la caisse du stand refuse de valider
 * (CommandeStand.tsx fait la même lecture).
 *
 * Sans numéro (un aperçu du back-office), on ne peut savoir de quel stand il
 * s'agit : la bande ne s'affiche que si AUCUN stand n'est ouvert. Le serveur,
 * lui, refuse toujours une vente sans le numéro d'un stand ouvert : cette
 * bande n'est qu'un repère.
 */
import { PUBLIC_API_URL, enteteNumeroStand, numeroDuStandDeLaTablette } from "./api-navigateur.ts";

export async function signalerStandFerme(): Promise<void> {
  if (document.documentElement.dataset.stand !== "1") return;
  const bande = document.getElementById("ml-stand-ferme");
  if (!bande) return;
  const numero = numeroDuStandDeLaTablette();
  try {
    const res = await fetch(`${PUBLIC_API_URL}/salon/etat`, { headers: enteteNumeroStand() });
    if (!res.ok) return;
    const etat = (await res.json()) as {
      ouvert: boolean;
      autorise: boolean;
      standFerme?: boolean;
      standId?: number | null;
    };
    // Plus de rangement sur le stand d'un code retenu (18/11 → 30/11) : le
    // numéro de l'adresse dit déjà QUEL stand, et le middleware en tire sa page.
    const ferme = numero ? !etat.autorise && (etat.standFerme === true || !etat.ouvert) : !etat.ouvert;
    bande.hidden = !ferme;
    if (ferme) document.documentElement.dataset.standFerme = "1";
    else delete document.documentElement.dataset.standFerme;
  } catch {
    // Le serveur n'a pas répondu : on ne dit rien plutôt qu'une chose fausse.
  }
}
