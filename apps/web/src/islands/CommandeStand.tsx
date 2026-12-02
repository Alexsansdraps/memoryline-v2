/// <reference lib="dom" />
import { createSignal, onCleanup, onMount, Show, type JSX } from "solid-js";
import { lien, t, LANGUE_DEFAUT, type Langue } from "../i18n/utils.ts";
import {
  avecStand,
  ErreurSalon,
  getCartId,
  nouveauCartId,
  reprendreCartId,
  salonApi,
} from "../lib/api.ts";

/**
 * La dernière étape, au stand.
 *
 * Sur le site, on paie : adresse, livraison, carte bancaire. Au stand, le
 * client est devant la vendeuse et paie de la main à la main — il ne reste
 * qu'à savoir à qui appartient la commande, pour retrouver l'affiche à
 * l'impression et le prévenir quand elle est prête.
 *
 * Ce formulaire vit SOUS LE PANIER (CartIsland), qui sert de récapitulatif :
 * mêmes aperçus, mêmes quantités, sans aucun montant. Tout ce qui précède — le
 * catalogue, la fiche, le configurateur, l'affiche tirée d'une photo — est
 * celui de la boutique. C'était la demande : « le site, mais juste la
 * dernière étape qui change ». Une seule boutique vue autrement, plutôt que
 * deux interfaces qui divergent en silence.
 *
 * PLUS DE CODE DU STAND (30/11, Alexandra : « enlever le système de code de
 * stand, c'est chiant et inutile ! », puis « non laisse l'url comme elle est
 * en fait ») : la tablette envoie le numéro du stand de son adresse
 * (« ?stand=3 », BO › Ventes stand) en en-tête (api-navigateur.ts,
 * enteteNumeroStand), et l'API enregistre la vente si ce stand existe et est
 * ouvert. Rien à taper : le client donne son nom et valide.
 */

/** Une adresse e-mail plausible : la même règle que l'API (salon.ts). */
const COURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Ce que l'écran de confirmation a besoin de savoir de la vente. */
export interface VenteStand {
  numero: string;
  /** Le nom tapé par le client : « Revenir à ma commande » le lui rend. */
  nom: string;
  email: string;
  /** Le panier de la vente, pour pouvoir la ROUVRIR (« Revenir à ma commande »). */
  cartId: string;
}

/**
 * Le nom et l'adresse d'une vente qu'on rouvre, le temps du rechargement.
 *
 * « Revenir à ma commande » recharge la page sur le panier rouvert : le
 * client devait retaper son nom et son adresse pour corriger une affiche
 * (recette du 6/10). Ils passent par la session de l'onglet, liés au panier
 * qu'ils accompagnent. Ils RESTENT tant que ce panier est celui de la
 * tablette (recette du 17/11 : « Modifier » une affiche quitte le panier
 * pour la fiche, et au retour ils avaient déjà été effacés) ; ils partent dès
 * qu'un autre panier se présente — « Terminé » en ouvre un neuf : le
 * client suivant ne les trouvera pas.
 */
const CLE_CLIENT_ROUVERT = "ml_stand_client_rouvert";

/** Des champs larges et hauts : on les touche du doigt, sur une tablette. */
const CHAMP_NU =
  "border border-ink/25 bg-paper px-4 py-3 text-lg outline-none focus:border-ink";
const CHAMP = `mt-1 w-full ${CHAMP_NU}`;
const PRINCIPAL =
  "inline-flex items-center justify-center px-6 py-4 text-lg font-medium bg-ink text-paper transition-colors hover:bg-ink/85 disabled:opacity-50";

export default function CommandeStand(props: {
  langue?: Langue;
  /**
   * Le nombre d'affiches du panier, exemplaires compris : le bouton dit
   * « Valider mon affiche » ou « Valider mes affiches ».
   */
  nombre: number;
  /** Une ligne du panier est en train d'être modifiée : on attend qu'elle ait fini. */
  occupe?: boolean;
  /** La vente est enregistrée : le panier laisse la place à la confirmation. */
  onEnregistree: (vente: VenteStand) => void;
}): JSX.Element {
  const tr = t(props.langue ?? LANGUE_DEFAUT);

  /*
   * Plus de bloc « Code du stand » (30/11) : ni saisie, ni vérification à
   * montrer. Seuls restent les deux refus que le serveur peut opposer à la
   * tablette — stand fermé, stand plus reconnu (archivé) —, dits
   * au-dessus du formulaire.
   */
  const [erreurStand, setErreurStand] = createSignal<string | null>(null);

  /**
   * Le stand de cette tablette est FERMÉ (17/11) : on ne valide rien, et on
   * le dit — la même phrase que la bande du haut (lib/stand-etat.ts).
   */
  const [standFerme, setStandFerme] = createSignal(false);

  const [nom, setNom] = createSignal("");
  const [courriel, setCourriel] = createSignal("");
  const [envoi, setEnvoi] = createSignal(false);
  const [erreur, setErreur] = createSignal<string | null>(null);

  /**
   * L'état du stand de la tablette, lu au chargement : un stand fermé depuis
   * hier se découvrirait sinon au moment de valider. `autorise`, et non
   * `ouvert` : `ouvert` dit seulement qu'un stand est ouvert QUELQUE PART.
   * Sans réponse (réseau), on laisse valider : le serveur tranchera.
   */
  async function lireEtat() {
    try {
      const etat = await salonApi.etat();
      if (etat.autorise) {
        setStandFerme(false);
        setErreurStand(null);
        return;
      }
      const ferme = etat.standFerme === true || !etat.ouvert;
      setStandFerme(ferme);
      // 02/12, Alexandra : « Tablette non reconnue » ne doit plus jamais s'écrire ;
      // seul « stand fermé » se dit (le serveur prend d'office le stand ouvert).
      setErreurStand(ferme ? tr("stand.ferme") : null);
    } catch {
      // Le stand n'a pas répondu : rien à dire tant qu'on ne valide pas.
    }
  }

  onMount(() => {
    void lireEtat();

    // Une vente rouverte : on rend au client le nom et l'adresse qu'il avait
    // tapés, s'ils accompagnent bien le panier qui revient.
    try {
      const brut = sessionStorage.getItem(CLE_CLIENT_ROUVERT);
      const client = brut
        ? (JSON.parse(brut) as { cartId?: string; nom?: string; email?: string })
        : null;
      if (client && client.cartId === getCartId()) {
        setNom(client.nom ?? "");
        setCourriel(client.email ?? "");
      } else if (brut) {
        sessionStorage.removeItem(CLE_CLIENT_ROUVERT);
      }
    } catch {
      // Session refusée ou illisible : les champs restent vides, comme avant.
    }
  });

  async function valider(e: Event) {
    e.preventDefault();
    if (envoi() || props.occupe || props.nombre === 0 || standFerme()) return;
    const n = nom().trim();
    const m = courriel().trim();
    if (!n) {
      setErreur(tr("stand.nom_vide"));
      return;
    }
    // Facultative depuis le 27/11 : vide, on passe ; tapée, elle doit tenir.
    if (m && !COURRIEL.test(m)) {
      setErreur(tr("stand.email_invalide"));
      return;
    }
    setErreur(null);

    setEnvoi(true);
    try {
      const panierServi = getCartId();
      // Le numéro du stand part en en-tête (salonApi) : plus de code à
      // vérifier avant (30/11).
      const commande = await salonApi.commander({
        cartId: panierServi,
        name: n,
        email: m,
      });
      // Le panier servi est clos : la tablette repart d'un panier neuf tout de
      // suite, même si personne ne touche « Terminé ». On retient
      // l'ancien : « Revenir à ma commande » le rouvre.
      nouveauCartId();
      props.onEnregistree({
        numero: commande.number,
        nom: n,
        email: m,
        cartId: panierServi,
      });
    } catch (err) {
      if (err instanceof ErreurSalon && err.statut === 403) {
        // Stand refermé (ou archivé) en plein salon : le panier, le nom et
        // l'adresse restent en l'état ; on dit lequel.
        await lireEtat();
        if (!erreurStand()) setErreur(tr("stand.erreur"));
      } else {
        setErreur(
          err instanceof ErreurSalon && err.message ? err.message : tr("stand.erreur"),
        );
      }
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div class="max-w-xl">
      {/* Plus de champ « Code du stand » (30/11, Alexandra : « enlever le
          système de code de stand, c'est chiant et inutile ! ») : seul un
          refus du stand (fermé, ou plus reconnu) se dit
          ici. */}
      <Show when={erreurStand()}>
        <p role="alert" class="bg-terracotta/10 px-4 py-3 text-terracotta-deep">
          {erreurStand()}
        </p>
      </Show>

      <form class="mt-5 flex flex-col gap-5" onSubmit={valider} novalidate>
        <label class="block">
          <span class="text-sm font-medium">{tr("stand.nom")}</span>
          <input
            value={nom()}
            onInput={(e) => {
              setNom(e.currentTarget.value);
              // Le reproche s'efface dès qu'on corrige : resté affiché, il
              // laisserait croire que la correction n'a pas été prise.
              setErreur(null);
            }}
            autocomplete="off"
            required
            class={CHAMP}
          />
        </label>
        <label class="block">
          <span class="text-sm font-medium">{tr("stand.email")}</span>
          <input
            type="email"
            value={courriel()}
            onInput={(e) => {
              setCourriel(e.currentTarget.value);
              setErreur(null);
            }}
            autocomplete="off"
            autocapitalize="off"
            spellcheck={false}
            inputmode="email"
            class={CHAMP}
          />
          {/* Aucune phrase sous l'adresse : au stand, le client parle à la
              vendeuse, qui lui dit elle-même la suite. (Aucun courrier ne part
              à la validation ; le seul qu'il recevra est « Votre affiche est
              prête », quand la commande est marquée prête au back-office.) */}
        </label>
        <Show when={erreur()}>
          <p role="alert" class="bg-terracotta/10 px-4 py-3 text-terracotta-deep">
            {erreur()}
          </p>
        </Show>
        <button
          type="submit"
          class={PRINCIPAL}
          disabled={
            envoi() ||
            props.occupe ||
            props.nombre === 0 ||
            standFerme()
          }
          aria-busy={envoi()}
        >
          {/* Pendant l'enregistrement : un rond qui tourne à côté du libellé,
              et le bouton reste noir (global.css lit `aria-busy`). */}
          {envoi() ? (
            <>
              <span class="ml-spinner ml-spinner-clair mr-3" aria-hidden="true" />
              {tr("stand.envoi")}
            </>
          ) : props.nombre > 1 ? (
            tr("stand.valider_plusieurs")
          ) : (
            tr("stand.valider_une")
          )}
        </button>
      </form>
    </div>
  );
}

/**
 * La vente est enregistrée.
 *
 * C'est l'écran que la vendeuse regarde en rendant la tablette : le numéro se
 * lit de loin, et « Terminé » repart du catalogue avec un panier vide.
 * Le lien porte `?stand=<numéro>` : le mode stand vit dans l'adresse (17/11,
 * avecStand).
 */
export function ConfirmationStand(props: {
  langue?: Langue;
  vente: VenteStand;
}): JSX.Element {
  const langue = props.langue ?? LANGUE_DEFAUT;
  const tr = t(langue);
  const [retour, setRetour] = createSignal<"repos" | "encours" | "erreur">("repos");
  const [raison, setRaison] = createSignal("");

  /*
   * « Revenir à ma commande » — le bouton, ET la flèche retour de la
   * tablette. Le client voit une erreur après avoir validé : la vente est
   * rouverte côté serveur (salon.ts, /salon/commandes/rouvrir), son panier
   * rendu à la tablette, et la page se recharge dessus, prête à corriger.
   */
  async function revenir() {
    if (retour() === "encours") return;
    setRetour("encours");
    try {
      await salonApi.rouvrir({
        cartId: props.vente.cartId,
        numero: props.vente.numero,
      });
      reprendreCartId(props.vente.cartId);
      try {
        sessionStorage.setItem(
          CLE_CLIENT_ROUVERT,
          JSON.stringify({
            cartId: props.vente.cartId,
            nom: props.vente.nom,
            email: props.vente.email,
          }),
        );
      } catch {
        // Sans session, le client retapera son nom : la vente est rouverte.
      }
      window.dispatchEvent(new Event("ml:panier"));
      window.location.reload();
    } catch (e) {
      setRaison(e instanceof ErreurSalon && e.message ? e.message : "");
      setRetour("erreur");
      // La flèche retour a déjà consommé l'entrée d'historique : on la
      // remet, pour qu'un second appui retente.
      history.pushState({ mlVenteStand: true }, "");
    }
  }

  onMount(() => {
    // Une entrée d'historique à nous : la flèche retour de la tablette
    // revient à la commande au lieu de quitter la page sur un panier vide.
    history.pushState({ mlVenteStand: true }, "");
    // La flèche retour ne rouvre plus d'office (19/11) : la vente est payée
    // dès la validation (et, depuis le 26/11, « À imprimer » au BO), et un
    // autre client tient peut-être déjà la tablette. On demande ; sinon,
    // l'entrée d'historique est remise.
    const surRetour = () => {
      if (!window.confirm(`${tr("stand.revenir")} ?`)) {
        history.pushState({ mlVenteStand: true }, "");
        return;
      }
      void revenir();
    };
    window.addEventListener("popstate", surRetour);
    // Le navigateur peut garder cette page en mémoire et la RESSERVIR telle
    // quelle par la flèche retour, confirmation comprise. Qui tient alors la
    // tablette, on n'en sait rien : peut-être déjà le client suivant, et
    // « Revenir à ma commande » lui rendrait le nom et l'adresse e-mail du
    // précédent. Une page resservie se recharge donc TOUJOURS, sur le panier
    // neuf (il l'est depuis l'enregistrement). Ne la recharger qu'après
    // « Terminé » laissait le trou ouvert : la tablette pouvait
    // quitter la confirmation par l'en-tête (logo, menu, panier), qui reste
    // affiché au stand. La flèche retour depuis la confirmation elle-même
    // n'est pas concernée : elle reste dans la page (`popstate` ci-dessus).
    const surPageResservie = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", surPageResservie);
    onCleanup(() => {
      window.removeEventListener("popstate", surRetour);
      window.removeEventListener("pageshow", surPageResservie);
    });
  });

  return (
    <div class="mx-auto mt-6 max-w-2xl border border-ink/15 bg-paper-deep px-6 py-10 text-center sm:px-10">
      {/* Le message que la boutique a demandé : le client sait qu'il a fini,
          et à qui s'adresser. Plus de « nous vous écrirons à… ». */}
      <p class="text-2xl sm:text-3xl">{tr("stand.merci")}</p>
      <p class="mt-8 text-sm text-ink-soft">
        {tr("stand.numero")}
      </p>
      <p class="mt-1 text-5xl font-medium tabular-nums sm:text-6xl">
        {props.vente.numero}
      </p>
      <Show when={retour() === "erreur"}>
        <p class="mt-6 text-terracotta-deep">{raison() || tr("stand.revenir_erreur")}</p>
      </Show>
      {/* Les deux boutons dans une rangée à eux, séparés : collés l'un à
          l'autre (le `inline-flex` de PRINCIPAL l'emportait sur le `flex` qui
          devait les empiler), ils se lisaient comme un seul bouton bicolore,
          décalé de deux pixels. Côte à côte et de même hauteur dès la
          tablette, l'un sous l'autre sur un téléphone. */}
      <div class="mt-10 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:justify-center">
        <button
          type="button"
          onClick={() => void revenir()}
          disabled={retour() === "encours"}
          class="inline-flex items-center justify-center border-2 border-ink px-8 py-4 text-lg font-medium transition-colors hover:bg-ink hover:text-paper disabled:opacity-50"
        >
          {tr("stand.revenir")}
        </button>
        <a
          href={avecStand(lien(langue, "/affiches"))}
          class={`${PRINCIPAL} px-10`}
          onClick={() => {
            // Le panier a déjà été remis à neuf à l'enregistrement. On le refait
            // ici au cas où une affiche y serait entrée depuis — un retour
            // arrière, un second onglet : le client suivant n'hérite de rien.
            nouveauCartId();
          }}
        >
          {tr("stand.suivant")}
        </a>
      </div>
    </div>
  );
}
