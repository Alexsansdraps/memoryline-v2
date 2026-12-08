/// <reference lib="dom" />
import {
  t,
  lien,
  LANGUE_DEFAUT,
  LOCALE_COMPLETE,
  type CleUi,
  type Langue,
} from "../i18n/utils.ts";
import {
  batch,
  createSignal,
  createMemo,
  createEffect,
  ErrorBoundary,
  onCleanup,
  onMount,
  For,
  Index,
  Show,
  Suspense,
  untrack,
  type JSX,
} from "solid-js";
import {
  COULEURS_TEXTE_AFFICHE,
  COULEUR_TEXTE_DEFAUT,
  NB_LIGNES_AFFICHE,
  POLICE_SOUSTITRE_DEFAUT,
  POLICE_TITRE_DEFAUT,
  espaceAvantLigne,
  espacementDeLigne,
  familleCss,
  HAUT_DU_TEXTE,
  interligneDeLigne,
  INTERLIGNE_LIGNE_POSEE,
  ligneEnMajuscules,
  MARGE_DU_TEXTE,
  morceauxDeTexte,
  policeParId,
  limiterRetours,
  MORCEAUX_PAR_LIGNE,
  policesDeLaLigne,
  sousLignes,
  tailleDeLigneCqw,
  facteurTailleLigne,
  type Character,
  type PoliceAffiche,
  type PosterConfig,
  type TextBlock,
} from "@memoryline/types";
import {
  calerPersonnage,
  calerSurLesReperes,
  creerReperes,
  mesurerVerticaux,
  xAligne,
  type Calage,
  type CentreLigne,
  createReductionDesLignes,
  CLASSE_LIGNE_GLISSABLE,
  createIndiceGlisser,
  enFormeEmoji,
  peutContenirEmoji,
  regleDesEmojis,
  ZoneDefilante,
  type RegleEmojis,
  AideTailleGroupe,
  CurseurTailleGroupe,
  createTailleGroupe,
  TAILLE_GROUPE_MIN,
  TAILLE_GROUPE_MAX,
  type MessagesTailleGroupe,
} from "@memoryline/configurator";
import { PUBLIC_API_URL, assetUrl, browserApi, formatPrice, getCartId, versLePanier } from "../lib/api.ts";
import { lirePanier } from "../lib/api-navigateur.ts";
import {
  apercuAbsolu,
  attendreApercu,
  envoyerPhoto,
  lireStyles,
  verifierFormatPhoto,
  type StyleIA,
  genererAffiche,
  ErreurIA,
  TYPES_PHOTO,
  type EchecIA,
  bornerCadrage,
  CADRAGE_DEPART,
  cadrageNeutre,
  recadrerAffiche,
  visibleALUn,
  type CadrageIA,
} from "../lib/ia.ts";
import RelaisPhoto, { photoRefusee, type RelaisTransmis } from "./RelaisPhoto.tsx";
import { lireCatalogueMur } from "../lib/mur-photos.ts";
import { recadrerAuCentre, recadrerSelonLeCadrage } from "./RecadragePhoto.tsx";
import type { ReglagesCielLus } from "./CielEtoile.tsx";
import CielEtoile, {
  boitesLues,
  geometrieDuDessin,
  parOmbre,
  zoneDuDessin,
  basDuTexte,
  basDeLaPlace,
  MARGE_HAUT_CIEL,
  ECART_TEXTE_CIEL,
  type BoiteOmbre,
  type IdSigne,
  type MiseDuCiel,
  type PlaceTexte,
  type StyleCiel,
} from "./CielEtoile.tsx";
import type { CompositionIA } from "./PersonnagesIA.tsx";

/*
 * Les personnages et le muret (20/11) : leur écran ne vient qu'au besoin,
 * comme le configurateur sur les autres fiches (ProductConfigurator.tsx) —
 * la plupart des clients n'en ajoutent pas, et ni ce code ni la
 * bibliothèque des personnages n'ont à partir avec la fiche. Ils sont
 * demandés au repos dès la première création prête (voir
 * `personnagesDemandes`) : à l'ouverture, ils sont presque toujours là.
 *
 * Le module est gardé une fois arrivé, et redemandé à chaque besoin tant
 * qu'il n'est pas là (21/11). lazy() de solid-js gardait son PREMIER import
 * pour toute la vie de la page, échec compris : un morceau qui n'arrivait pas
 * (4G du marché) rendait « Les personnages n'ont pas pu être chargés » à
 * chaque nouvel essai, réseau revenu ou pas, jusqu'à un rechargement — qui
 * perd les textes tapés. Le navigateur, lui, redemande un module qui a échoué
 * (vérifié sur Chrome 156 et 158) : rouvrir suffit désormais. Et le grand
 * aperçu montre les personnages dès que le module arrive, par quelque chemin
 * que ce soit.
 */
type ModulePersonnages = typeof import("./PersonnagesIA.tsx");
const [modulePersonnages, setModulePersonnages] = createSignal<ModulePersonnages>();
const chargerPersonnages = (): Promise<ModulePersonnages> =>
  import("./PersonnagesIA.tsx").then((m) => {
    setModulePersonnages(() => m);
    return m;
  });

/**
 * Les refus du panier pour une affiche AVEC personnages (20/11) : le serveur
 * revérifie la création avant d'accepter la ligne, et répond par l'un de ces
 * codes (400 { error }). Une ligne sans personnage n'en reçoit jamais.
 */
const REFUS_PANIER = ["ia_indisponible", "ia_autre_affiche", "ia_personnages_paysage"] as const;
type RefusPanier = (typeof REFUS_PANIER)[number];

/**
 * La vignette du style « Mur de photos » (02/12) : une petite grille de
 * cases arrondies, dans le cadre en 4:5 des images des autres styles.
 */
function VignetteMur(): JSX.Element {
  const cases: [number, number][] = [];
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) cases.push([k, r]);
  return (
    <span class="flex aspect-[4/5] w-full items-center justify-center bg-paper-deep" aria-hidden="true">
      <svg viewBox="0 0 40 50" class="h-4/5 w-4/5 text-ink">
        <rect x="0" y="0" width="40" height="50" fill="#ffffff" />
        <For each={cases}>
          {([k, r]) => (
            <rect
              x={3 + k * 11.67}
              y={3 + r * 14.67}
              width="10.33"
              height="13.33"
              rx="1.4"
              fill="currentColor"
              fill-opacity={0.22 + ((k + r) % 3) * 0.14}
            />
          )}
        </For>
      </svg>
    </span>
  );
}

/**
 * Le code d'un refus du panier, lu dans l'erreur levée par l'ajout
 * (api-navigateur.ts : « API POST … -> 400 {"error":"ia_indisponible"} »).
 * Null pour toute autre panne.
 */
function refusDuPanier(e: unknown): RefusPanier | null {
  const texte = String(e);
  return REFUS_PANIER.find((code) => texte.includes(`"${code}"`)) ?? null;
}

/**
 * Parcours des affiches IA : le client choisit un style (quand la boutique en
 * propose), envoie une photo, lance la création, voit l'affiche générée,
 * recommence autant de fois qu'il le souhaite, puis met au panier celle qu'il
 * garde.
 *
 * AUCUN quota côté client — décision de la cliente, prise en connaissance du
 * coût. Le seul frein possible vient du serveur (anti-rafale, plafond de
 * dépense) et se lit ici comme un message d'attente, pas comme un refus sec.
 *
 * Les routes /ia/* peuvent ne pas encore répondre : chaque échec se termine
 * par une phrase en français et un geste à faire, jamais par une page cassée.
 *
 * Une affiche obtenue en portrait peut recevoir des personnages, de dos sur
 * un muret ou debout de face (20/11) : composés avec le module des affiches
 * personnalisables (PersonnagesIA.tsx), gardés avec leur création, envoyés
 * avec elle au panier. Sans personnage, rien ne change, ligne de panier
 * comprise.
 */
export interface AfficheIAProps {
  /**
   * Affiche « ciel étoilé » (26/11, case du BO) : la photo cède la place à
   * une date, une heure et un lieu.
   */
  ciel?: boolean;
  langue?: Langue;
  product: { id: number; name: string; basePriceCents: number };
  /** Formats vendus et leur prix, dans l'ordre du catalogue. */
  formats?: { format: string; priceCents: number }[];
  /**
   * Au stand : aucun montant sous les formats.
   *
   * L'affiche tirée d'une photo se vend au stand comme les autres, et comme
   * les autres sans prix : c'est la vendeuse qui les annonce. Le prix reste
   * calculé et enregistré avec la ligne du panier.
   */
  sansPrix?: boolean;
  /**
   * La tablette du stand : la photo peut alors venir du téléphone du client
   * (RelaisPhoto.tsx), avec le numéro du stand (plus de code depuis le
   * 30/11). Sur le site, le même relais existe depuis le 21/11, mais sur un grand écran seulement
   * (voir `grandEcran`) : sur un téléphone, le visiteur a sa photo sous la
   * main, dans l'appareil qui affiche la page.
   */
  stand?: boolean;
  /**
   * Le montage (01/12, Alexandra : « si la personne ajoute plusieurs photos
   * ça fait un montage ») : la fiche accepte plusieurs photos, d'un coup ou
   * l'une après l'autre ; le montage se fait ailleurs (AffichePhoto.tsx,
   * MurDePhotos.tsx). Plus de lien « Plusieurs photos ? » depuis le 01/12 au
   * soir (Alexandra : « enlève ça, permet juste d'en envoyer plus qu'une et
   * de pouvoir supp même la premier si besoin ») : la zone de dépôt en
   * ajoute, et la photo choisie se retire d'une croix.
   */
  montage?: boolean;
  /**
   * Plus d'une photo en tout : celle déjà choisie d'abord, puis les nouvelles ;
   * avec le relais du téléphone s'il est ouvert (01/12 au soir, et le 01/12
   * pour des photos du disque) : il reste ouvert au montage, sur le même code.
   *
   * Depuis le 02/12 (Alexandra : « style de l'affiche : il faut en ajouter un
   * avec mur de photos et là ça met direct en mur, les autres ne l'autorisent
   * pas ! »), le montage est un STYLE : on y passe en choisissant « Mur de
   * photos » (avec la photo d'ici, s'il y en a une), ou en répondant oui à
   * « Vous avez choisi plusieurs photos : faire un mur de photos ? ».
   */
  onMontage?: (fichiers: File[], relais?: RelaisTransmis) => void;
  /** Ouvrir la fenêtre dès l'arrivée (retour du montage, 01/12). */
  ouvrirDEmblee?: boolean;
  /**
   * La seule photo qui reste d'un montage (01/12 au soir, « Créer l'affiche
   * avec cette seule photo ») : elle arrive comme si le client venait de la
   * choisir ici. La création attend toujours « Créer mon affiche ».
   */
  photoDeDepart?: File | null;
  /**
   * Le relais du téléphone resté ouvert dans le montage (01/12) : il continue
   * ici, sur le même code, et le client envoie la suivante sans rescanner.
   */
  relaisDeDepart?: RelaisTransmis | null;
}

/** Étapes du parcours, dans l'ordre où le client les traverse. */
type Etape = "depot" | "envoi" | "generation" | "pret";

/* --------------------------------------------------------------------------
 * Les dessins d'attente
 *
 * Une case grise vide se lit comme une image qui n'a pas chargé (retour du
 * 6/10) : celle d'un style sans image d'exemple, comme le grand aperçu avant
 * la première création. On y pose un dessin simple, au trait, dans la couleur
 * du texte adoucie : il dit ce qui viendra là, sans faire croire à une image.
 * ------------------------------------------------------------------------ */

/** Ce que montre le dessin d'attente d'un style. */
type SujetStyle = "personnes" | "paysage" | "maison" | "image";

/**
 * Le sujet d'un style, deviné d'après son nom — dans la langue de la page :
 * le nom arrive traduit. Un nom qu'on ne reconnaît pas reçoit une image en
 * général : la boutique peut créer d'autres styles, ils auront leur dessin.
 */
function sujetDuStyle(titre: string): SujetStyle {
  const nom = titre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (/person|people|mensch|gens|famil|anima|tier|pet|mascota|portrait|couple/.test(nom)) return "personnes";
  if (/maison|house|haus|casa|batiment|building|gebaude|edific|ville|city|stadt|citta|ciudad/.test(nom))
    return "maison";
  if (/paysage|landscape|landschaft|paesagg|paisaj|nature|natur/.test(nom)) return "paysage";
  return "image";
}

/**
 * Le trait des dessins d'attente, sur une grille de 48 × 48.
 *
 * Des FONCTIONS, pas des éléments : un élément Solid est un nœud du document,
 * et deux styles au même sujet se seraient disputé le même dessin — le
 * second l'aurait arraché au premier.
 */
const TRAITS_STYLE: Record<SujetStyle, () => JSX.Element> = {
  personnes: () => (
    <>
      <circle cx="18" cy="17" r="5" />
      <path d="M8 36c0-6 4.5-10 10-10s10 4 10 10" />
      <circle cx="32.5" cy="20" r="4" />
      <path d="M28.5 29.5c1.2-1 2.6-1.5 4-1.5 4.4 0 7.5 3.4 7.5 8" />
    </>
  ),
  paysage: () => (
    <>
      <circle cx="33" cy="15" r="4" />
      <path d="M6 36l11-13 8 9 5-5 12 9" />
      <path d="M6 36h36" />
    </>
  ),
  maison: () => (
    <>
      <path d="M8 23L24 10l16 13" />
      <path d="M12.5 20v16h23V20" />
      <path d="M21 36v-9h6v9" />
    </>
  ),
  image: () => (
    <>
      <rect x="8" y="10" width="32" height="28" rx="2" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8 32l10-9 7 6 5-4 10 8" />
    </>
  ),
};

/**
 * Le dessin des deux boutons des personnages (20/11), au même trait et sur
 * la même grille : deux bustes vus de dos derrière le muret, ou deux
 * silhouettes debout, de face. Des fonctions, pour la même raison.
 */
const TRAITS_PERSONNAGES: Record<"back" | "front", () => JSX.Element> = {
  back: () => (
    <>
      <circle cx="17" cy="14" r="4.5" />
      <path d="M10 31v-4c0-4 3.1-7 7-7s7 3 7 7v4" />
      <circle cx="31" cy="16.5" r="4" />
      <path d="M25 31v-3.5c0-3.4 2.7-6.2 6-6.2s6 2.8 6 6.2V31" />
      <rect x="5" y="31" width="38" height="10" rx="1" />
      <path d="M5 36h38M17 31v5M31 36v5" />
    </>
  ),
  front: () => (
    <>
      <circle cx="18" cy="11" r="4.5" />
      <path d="M11 41V26c0-4 3.1-7 7-7s7 3 7 7v15" />
      <circle cx="32" cy="15" r="3.8" />
      <path d="M26.5 41V28.5c0-3.2 2.5-5.8 5.5-5.8s5.5 2.6 5.5 5.8V41" />
      <path d="M6 41h36" />
    </>
  ),
};

/** La case d'un style qui n'a pas encore d'image d'exemple. */
function AttenteStyle(props: { titre: string }): JSX.Element {
  return (
    <span class="flex aspect-[4/5] w-full items-center justify-center bg-paper-deep text-ink/40">
      <svg
        viewBox="0 0 48 48"
        class="h-16 w-16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        {TRAITS_STYLE[sujetDuStyle(props.titre)]()}
      </svg>
    </span>
  );
}

/**
 * Le grand aperçu, tant qu'il n'y a ni photo ni création : une affiche
 * esquissée — dans le sens choisi — au-dessus de la phrase qui dit ce qui
 * viendra là.
 */
function AttenteAffiche(props: { paysage: boolean; texte: string; ciel?: boolean }): JSX.Element {
  return (
    <div class="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-sm text-ink-soft">
      <svg
        viewBox="0 0 64 64"
        class="h-24 w-24 text-ink/30"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <Show
          when={props.paysage}
          fallback={
            <Show
              when={!props.ciel}
              fallback={
                // Le ciel étoilé (27/11) : une affiche, sa carte ronde, des étoiles.
                <>
                  <rect x="13" y="5" width="38" height="54" rx="1.5" />
                  <path d="M24 12h16" />
                  <circle cx="32" cy="35" r="12" />
                  <path d="M28 31.5l.01 0M35 30l.01 0M31 38l.01 0M37 37l.01 0M26 37l.01 0" stroke-width="2.5" />
                  <path d="M28 31.5L35 30 37 37" stroke-width="0.8" />
                </>
              }
            >
            <>
              <rect x="13" y="5" width="38" height="54" rx="1.5" />
              <path d="M24 12h16" />
              <rect x="18" y="17" width="28" height="34" rx="1" />
              <circle cx="37.5" cy="25" r="3.5" />
              <path d="M18 45l8-9 6 6 4-4 10 8" />
            </>
            </Show>
          }
        >
          <rect x="5" y="13" width="54" height="38" rx="1.5" />
          <path d="M24 19h16" />
          <rect x="11" y="24" width="42" height="22" rx="1" />
          <circle cx="44" cy="30" r="3" />
          <path d="M11 42l10-8 7 5 6-4 19 9" />
        </Show>
      </svg>
      <span>{props.texte}</span>
    </div>
  );
}

/**
 * Le texte d'une ligne de l'affiche, tel que l'écrit le fichier d'impression :
 * un bloc par morceau coupé à la main (touche Entrée), sans trou pour les
 * morceaux vides, et chaque bout dans la police qui sait l'écrire — la
 * manuscrite ne connaît pas les chiffres, ils s'écrivent en Caveat.
 * `data-sous-ligne` : c'est ce que mesure la réduction des lignes trop
 * longues (createReductionDesLignes).
 */
function MorceauxDeLigne(props: { valeur: string; police: PoliceAffiche }): JSX.Element {
  return (
    <For each={sousLignes(props.valeur)}>
      {(sousLigne) => (
        <div data-sous-ligne>
          <For each={morceauxDeTexte(sousLigne, props.police)}>
            {(morceau) => (
              // 30/11 : ♥ ☀ ❄ en couleur, comme sur le papier (enFormeEmoji,
              // à l'écran seulement : le texte enregistré ne change pas).
              <span style={{ "font-family": familleCss(morceau.police) }}>{enFormeEmoji(morceau.texte)}</span>
            )}
          </For>
        </div>
      )}
    </For>
  );
}

export default function AfficheIA(props: AfficheIAProps): JSX.Element {
  const tr = t(props.langue ?? LANGUE_DEFAUT);
  const locale = LOCALE_COMPLETE[props.langue ?? LANGUE_DEFAUT];

  const [etape, setEtape] = createSignal<Etape>("depot");
  const [echec, setEchec] = createSignal<EchecIA | RefusPanier | null>(null);
  const [survol, setSurvol] = createSignal(false);
  const [precision, setPrecision] = createSignal("");
  /**
   * Le sens de l'affiche : celui que le client CHOISIT pour la prochaine
   * génération, et celui de l'aperçu À L'ÉCRAN — les deux divergent le temps
   * qu'il change d'avis et relance. C'est le second qui part au panier : on
   * imprime l'affiche qu'il a vue, pas celle qu'il s'apprêtait à demander.
   */
  const [orientation, setOrientation] = createSignal<"portrait" | "paysage">("portrait");
  /**
   * Le client a-t-il choisi le sens lui-même ? Tant que non, la photo le
   * propose : une photo prise en largeur donne une affiche en paysage, sans
   * qu'il ait à y penser. Dès qu'il touche un des deux boutons, c'est son
   * choix qui compte, pour cette photo comme pour la suivante.
   */
  let sensChoisiALaMain = false;
  const [orientationApercu, setOrientationApercu] =
    createSignal<"portrait" | "paysage">("portrait");
  /**
   * Le sens du cadre d'aperçu : celui de l'affiche montrée, sinon celui
   * choisi — celui choisi aussi quand la photo s'y cadre (08/12, photoEnCadrage).
   */
  const sensAffiche = () => (apercu() && !photoEnCadrage() ? orientationApercu() : orientation());
  /**
   * Les tailles de texte sont en cqw (largeur du cadre). En paysage, le cadre
   * est 1,41 fois plus large pour la même feuille : on les ramène au petit
   * côté, exactement comme le PDF (voir pdf.ts, buildTextSvg).
   */
  const echelleTexte = () => (sensAffiche() === "paysage" ? 1 / Math.SQRT2 : 1);

  /**
   * Le nombre d'exemplaires.
   *
   * Il apparaît seulement une fois l'affiche obtenue, et c'est la différence
   * avec les deux autres parcours : ici, on ne sait pas encore ce qu'on
   * achète avant de l'avoir vu. Demander « combien ? » avant la génération
   * reviendrait à faire choisir une quantité d'une chose qui n'existe pas.
   *
   * Borné entre 1 et 20, comme ailleurs.
   */
  const [quantite, setQuantite] = createSignal(1);
  const bornerQuantite = (n: number) =>
    Math.min(20, Math.max(1, Math.trunc(n) || 1));

  /*
   * Les styles proposés par la boutique, et celui que la cliente a choisi.
   *
   * Lus une fois à l'ouverture. Une liste vide — boutique qui n'en a pas
   * encore créé, ou API muette — fait simplement disparaître le bloc : la
   * photo part sans style, avec la seule consigne générale.
   *
   * Dès qu'il y en a un, le style se choisit AVANT la photo. La création,
   * elle, attend toujours le bouton « Créer mon affiche » (voir choisirPhoto) :
   * la première génération, payée comme les suivantes, ne part jamais sans
   * le style ni le sens que la cliente a choisis.
   */
  const [styles, setStyles] = createSignal<StyleIA[]>([]);
  const [styleChoisi, setStyleChoisi] = createSignal<number | null>(null);
  onMount(() => void lireStyles(props.langue).then(setStyles));
  /** La boutique propose des styles : il faut en choisir un. */
  const choixDuStyle = () => styles().length > 0;
  /** Un style reste à choisir avant de créer l'affiche. */
  const styleManquant = () => choixDuStyle() && styleChoisi() === null;
  /*
   * Le rappel du style (20/11, une vente manquée au stand : la photo
   * restait grisée tant qu'aucun genre n'était choisi, et l'on touchait le
   * bouton sans que rien ne se passe). La photo — sur la tablette ou par le
   * téléphone — se choisit désormais à tout moment ; seul « Créer » attend le
   * style, et un appui sans lui AMÈNE au choix et le dit en rouge.
   */
  const [rappelStyle, setRappelStyle] = createSignal(false);
  /** Le bloc des styles, en haut de l'étape 1 : le rappel l'amène en vue. */
  let blocStyle: HTMLDivElement | undefined;
  const rappelerLeStyle = () => {
    setRappelStyle(true);
    // Les styles sont à l'étape 1 depuis le 27/11 : elle doit être montrée
    // AVANT de faire défiler jusqu'à eux.
    allerA("source", true);
    requestAnimationFrame(() => blocStyle?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  /**
   * Les trois lignes de texte, « comme sur les autres affiches » : mêmes
   * polices, mêmes deux couleurs, même rendu. L'affiche IA n'est pas un autre
   * produit, c'est une affiche dont le fond vient d'une photo — le texte se
   * compose par-dessus exactement comme sur un fond du catalogue, à l'écran
   * comme à l'impression.
   */
  /**
   * `taille` (27/11, Alexandra : « 3 tailles de texte à chaque fois sur chaque
   * ligne […] pour toutes les affiches », puis devant le ciel : « la taille des
   * textes sur les lignes ça se met où je vois rien ») : petit / moyen / grand.
   * Absente = moyen = la taille d'avant ; « m » n'est jamais envoyé, une ligne
   * d'avant garde donc son empreinte d'impression.
   */
  type Ligne = { value: string; font: string; x?: number; y?: number; taille?: "s" | "m" | "l" };
  const [lignes, setLignes] = createSignal<Ligne[]>(
    Array.from({ length: NB_LIGNES_AFFICHE }, (_, i) => ({
      value: "",
      font: i === 0 ? POLICE_TITRE_DEFAUT : POLICE_SOUSTITRE_DEFAUT,
    })),
  );
  const [couleur, setCouleur] = createSignal(COULEUR_TEXTE_DEFAUT);
  const modifierLigne = (rang: number, patch: Partial<Ligne>) =>
    setLignes((l) => l.map((x, i) => (i === rang ? { ...x, ...patch } : x)));

  /*
   * 30/11 — Comme au configurateur (StepBackgroundText) : sous une ligne, une
   * phrase dit quel emoji ne sera pas imprimé (jeu Twemoji de l'impression,
   * même règle que pdf.ts). Chargée avec le premier pictogramme tapé
   * seulement ; sans emoji, rien ne change à l'écran.
   */
  const [regleEmojis, setRegleEmojis] = createSignal<RegleEmojis | null>(null);
  createEffect(() => {
    if (regleEmojis() || !lignes().some((l) => peutContenirEmoji(l.value))) return;
    void regleDesEmojis().then((r) => {
      if (r) setRegleEmojis(() => r);
    });
  });
  /** Les emojis de ce texte que le papier n'aura pas. */
  const emojisNonImprimes = (valeur: string): string[] => {
    const r = regleEmojis();
    return r && peutContenirEmoji(valeur) ? r(valeur) : [];
  };

  /**
   * La frappe dans une ligne, avec la règle des affiches personnalisables :
   * la première ligne passe en capitales À LA SAISIE (voir
   * `ligneEnMajuscules`). Le texte enregistré est ainsi celui que l'aperçu
   * montre et que le fichier d'impression écrira — le moteur d'impression ne
   * transforme rien, il imprime ce que la ligne contient.
   *
   * Le champ est réécrit ici, curseur compris : sans cela, taper au milieu
   * d'un mot renverrait le curseur en fin de ligne à chaque lettre.
   */
  function saisirLigne(rang: number, champ: HTMLTextAreaElement) {
    // Trois morceaux au plus : les retours à la ligne en trop deviennent des
    // espaces (limiterRetours), sans perdre un mot.
    const brut = champ.value;
    const limite = limiterRetours(brut);
    const value = ligneEnMajuscules(rang) ? limite.toLocaleUpperCase() : limite;
    if (value !== brut) {
      const debut = champ.selectionStart;
      const fin = champ.selectionEnd;
      champ.value = value;
      // `ß` devient `SS` : la longueur change, l'ancienne position ne veut
      // plus rien dire, et le curseur reste alors où le navigateur le met.
      if (value.length === brut.length && debut !== null && fin !== null)
        champ.setSelectionRange(debut, fin);
    }
    modifierLigne(rang, { value });
  }

  /**
   * Déplacement d'une ligne à la souris (ou au doigt).
   *
   * Tant qu'une ligne n'a pas été touchée, elle suit la mise en page
   * automatique. Au premier geste, on relève où elle se trouve, on la détache,
   * et elle suit le pointeur. Sa position se garde en fractions de l'affiche :
   * la même valeur sert à l'aperçu, quelle que soit sa taille à l'écran, et au
   * PDF d'impression — c'est ce qui garantit que l'affiche livrée est celle
   * que le client a composée.
   */
  let boiteAffiche: HTMLDivElement | undefined;
  /**
   * La largeur du TEXTE d'une ligne à l'écran, en pixels (30/11) : celle de
   * ses morceaux, pas de sa boîte — empilée, la boîte prend toute la largeur
   * du bloc. Coupée à la main, la plus large de ses sous-lignes.
   */
  function largeurDuTexte(el: HTMLElement): number {
    const morceaux = [...el.querySelectorAll("span")].map((s) => s.getBoundingClientRect());
    if (!morceaux.length) return el.getBoundingClientRect().width;
    return Math.max(...morceaux.map((r) => r.right)) - Math.min(...morceaux.map((r) => r.left));
  }

  /**
   * Les trois boutons d'alignement rapide d'une ligne (30/11, Alexandra : « et
   * centré gauche, milieu, droite aussi c bien ») : bord gauche contre la
   * marge gauche de la zone de texte, centre EXACT (x = 0,5, ce que le
   * fichier d'impression relit), bord droit contre la marge droite. La
   * hauteur ne bouge pas : celle enregistrée, ou, pour une ligne encore
   * empilée, celle où on la voit.
   */
  function alignerLigne(rangDansLignes: number, cote: "gauche" | "centre" | "droite") {
    // Le ciel aussi depuis le 30/11 (Alexandra : « faut que ça soit le cas
    // partout, toutes les affiches, tous les supports »).
    if (!boiteAffiche) return;
    const rangAffiche = lignesAffichees().findIndex((l) => l.rang === rangDansLignes);
    const ligne = lignesAffichees()[rangAffiche];
    const el = boiteAffiche.querySelector<HTMLElement>(`[data-rang-texte="${rangAffiche}"]`);
    if (!ligne || !el) return;
    const cadre = boiteAffiche.getBoundingClientRect();
    if (cadre.width <= 0 || cadre.height <= 0) return;
    const boite = el.getBoundingClientRect();
    const y = typeof ligne.y === "number" ? ligne.y : (boite.top + boite.height / 2 - cadre.top) / cadre.height;
    const x = xAligne(cote, largeurDuTexte(el) / 2 / cadre.width, MARGE_DU_TEXTE);
    modifierLigne(rangDansLignes, { x, y: Math.min(0.97, Math.max(0.03, y)) });
  }

  function attraperLigne(e: PointerEvent, rangDansLignes: number) {
    if (!boiteAffiche) return;
    e.preventDefault();
    const cadre = boiteAffiche.getBoundingClientRect();
    const cible = e.currentTarget as HTMLElement;
    const boite = cible.getBoundingClientRect();
    // Le pointeur n'est pas forcément au centre de la ligne : on retient
    // l'écart pour que la ligne ne saute pas sous le doigt au premier pixel.
    const ecartX = e.clientX - (boite.left + boite.width / 2);
    const ecartY = e.clientY - (boite.top + boite.height / 2);
    /*
     * 30/11, Alexandra : « quand on balade le texte sur l'écran aussi faudrait
     * une ligne comme sur canva pour le recentrer bien facilement tu vois ? »
     * Repères magenta et calage (reperes-alignement.ts, packages/configurator)
     * sur le centre de l'affiche et sur l'axe des AUTRES lignes : posées, leur
     * place enregistrée ; empilées, leur centre mesuré à l'écran. Une ligne
     * calée au centre enregistre x = 0,5 pile, l'impression la centre donc
     * exactement. Les traits ne se montrent qu'une fois la ligne en mouvement.
     * Les autres lignes se mesurent au PREMIER mouvement, une fois la ligne
     * sortie de l'empilement (relecture du 30/11) : mesurées à l'appui, celles
     * empilées dessous remontaient ensuite, et le repère tombait dans le vide.
     */
    const boiteDuGeste = boiteAffiche;
    // 30/11, Alexandra : « et centré gauche, milieu, droite aussi c bien » —
    // le bord de la ligne se cale aussi sur les marges de la zone de texte.
    const bords = { demiLargeur: largeurDuTexte(cible) / 2 / cadre.width, marge: MARGE_DU_TEXTE };
    let autres: CentreLigne[] | null = null;
    const mesurerAutres = (): CentreLigne[] => {
      const affichees = lignesAffichees();
      const trouvees: CentreLigne[] = [];
      boiteDuGeste.querySelectorAll<HTMLElement>("[data-rang-texte]").forEach((el) => {
        const l = affichees[Number(el.dataset.rangTexte)];
        if (!l || l.rang === rangDansLignes) return;
        if (typeof l.x === "number" && typeof l.y === "number") {
          trouvees.push({ x: l.x, y: l.y });
          return;
        }
        const r = el.getBoundingClientRect();
        trouvees.push({
          x: (r.left + r.width / 2 - cadre.left) / cadre.width,
          y: (r.top + r.height / 2 - cadre.top) / cadre.height,
        });
      });
      return trouvees;
    };
    // 02/12 : écarts verticaux égaux entre lignes (reperes-alignement.ts,
    // mesurerVerticaux) : la hauteur de la ligne prise, mesurée à l'appui ;
    // les autres lignes au premier mouvement, une fois l'empilement refait.
    const rangVert = Number(cible.closest<HTMLElement>("[data-rang-texte]")?.dataset.rangTexte ?? -1);
    const vert0 = mesurerVerticaux(boiteDuGeste, cible, rangVert);
    let vertAutres: [number, number][] | null = null;
    const verticaux = () => {
      vertAutres ??= mesurerVerticaux(boiteDuGeste, cible, rangVert)?.autres ?? [];
      return vert0 ? { moi: vert0.moi, autres: vertAutres } : undefined;
    };
    const reperes = creerReperes(boiteAffiche);
    let calage: Calage = { x: null, y: null };
    const poser = (ev: PointerEvent) => {
      if (ev !== e) autres ??= mesurerAutres();
      const x = (ev.clientX - ecartX - cadre.left) / cadre.width;
      const y = (ev.clientY - ecartY - cadre.top) / cadre.height;
      const cale = calerSurLesReperes(
        { x: Math.min(0.97, Math.max(0.03, x)), y: Math.min(0.97, Math.max(0.03, y)) },
        autres ?? [],
        cadre.width,
        cadre.height,
        calage,
        bords,
        ev !== e ? verticaux() : undefined,
      );
      calage = cale.calage;
      if (ev !== e) reperes.montrer(calage);
      modifierLigne(rangDansLignes, cale.position);
    };
    // Les mouvements s'ecoutent sur la FENETRE, pas sur la ligne : au premier
    // deplacement la ligne quitte l'empilement pour le calque des positions
    // libres, donc son element est recree — une capture de pointeur posee
    // dessus se perdrait en route, et la ligne resterait plantee la ou on
    // l'a attrapee.
    poser(e);
    const selectionAvant = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const finir = () => {
      window.removeEventListener("pointermove", poser);
      window.removeEventListener("pointerup", finir);
      window.removeEventListener("pointercancel", finir);
      document.body.style.userSelect = selectionAvant;
      reperes.effacer();
    };
    window.addEventListener("pointermove", poser);
    window.addEventListener("pointerup", finir);
    window.addEventListener("pointercancel", finir);
  }

  /** Les lignes réellement écrites, dans l'ordre — celles qu'on dessine. */
  const lignesRemplies = () =>
    lignes()
      .map((l, rang) => ({ ...l, rang }))
      .filter((l) => l.value.trim() !== "");

  /**
   * Les deux calques de texte de l'aperçu (lignes empilées, lignes posées),
   * et la réduction des lignes trop longues pour la largeur du bloc : la
   * même règle que l'aperçu des affiches classiques et que le fichier
   * d'impression — réduite, jamais repliée.
   */
  let calqueEmpile: HTMLDivElement | undefined;
  let calquePose: HTMLDivElement | undefined;
  const reductionDeLigne = createReductionDesLignes(
    () => [calqueEmpile, calquePose],
    () =>
      lignesRemplies()
        .map((l) => `${l.font}\u0000${l.value}\u0000${typeof l.x === "number"}\u0000${l.taille ?? "m"}`)
        .join("\n") + sensAffiche(),
  );
  /** La police d'une ligne, par son rang parmi les lignes remplies. */
  const policeDeLigne = (font: string | undefined, rang: number) =>
    policeParId(font, rang === 0 ? POLICE_TITRE_DEFAUT : POLICE_SOUSTITRE_DEFAUT);

  // Les clés de traduction sont un type fermé : on les énumère au lieu de les
  // fabriquer par interpolation, sinon le compilateur ne peut plus garantir
  // qu'elles existent dans les cinq langues.
  /** Les trois tailles d'une ligne, petite à grande (27/11). */
  const TAILLES_LIGNE = [
    { id: "s", cle: "cfg.taille_s", px: 12 },
    { id: "m", cle: "cfg.taille_m", px: 15 },
    { id: "l", cle: "cfg.taille_l", px: 19 },
  ] as const;
  /** Les trois alignements rapides d'une ligne et leurs icônes à trois traits (30/11). */
  const ALIGNEMENTS_LIGNE = [
    { id: "gauche", cle: "ia.aligner_gauche", traits: "M2 3.5h12M2 8h8M2 12.5h10" },
    { id: "centre", cle: "ia.aligner_centre", traits: "M2 3.5h12M4 8h8M3 12.5h10" },
    { id: "droite", cle: "ia.aligner_droite", traits: "M2 3.5h12M6 8h8M4 12.5h10" },
  ] as const;
  const CLES_LIGNES = [
    { champ: "cfg.ligne1_champ", exemple: "cfg.ligne1_exemple" },
    { champ: "cfg.ligne2_champ", exemple: "cfg.ligne2_exemple" },
    { champ: "cfg.ligne3_champ", exemple: "cfg.ligne3_exemple" },
  ] as const;

  /*
   * Le nom des polices et des couleurs : la liste partagée
   * (@memoryline/types) ne le connaît qu'en français. La traduction se choisit
   * d'après l'identifiant, le même que celui du configurateur ; un
   * identifiant sans clé garde son nom français plutôt que de rester sans nom.
   */
  const CLES_POLICES: Record<string, CleUi> = {
    serif: "cfg.police.serif",
    abril: "cfg.police.abril",
    shabby: "cfg.police.shabby",
  };
  const CLES_COULEURS: Record<string, CleUi> = {
    blanc: "cfg.couleur.blanc",
    anthracite: "cfg.couleur.anthracite",
  };
  const nomTraduit = (
    cles: Record<string, CleUi>,
    choix: { id: string; libelle: string },
  ) => {
    const cle = cles[choix.id];
    return cle ? tr(cle) : choix.libelle;
  };
  const [ajout, setAjout] = createSignal(false);

  /** Chemin de la photo côté serveur, réutilisé à chaque nouvel essai. */
  const [chemin, setChemin] = createSignal<string | null>(null);
  /** Vignette locale de la photo choisie — affichée sans attendre le serveur. */
  const [photoLocale, setPhotoLocale] = createSignal<string | null>(null);
  const [nomPhoto, setNomPhoto] = createSignal<string | null>(null);
  /*
   * Le recadrage (30/11, Alexandra : « pouvoir redimensionner l'image envoyée
   * avant de générer l'affiche IA, tu as compris ? ») : la photo arrivée attend
   * dans `aRecadrer` qu'on la cadre (RecadragePhoto.tsx) ; seule la partie
   * gardée part au serveur. L'original reste dans `photoOriginale`.
   */
  /*
   * 03/12 (Alexandra : « simplifier à mort, les gens se perdent », plus de
   * bouton « Utiliser cette photo ») : la photo choisie ne s'ouvre plus dans
   * le cadre. Elle est recadrée d'office, au centre et aux proportions de
   * l'affiche (`auto`) ; « Photo entière » l'envoie telle quelle (`entiere`).
   * (« Ajuster » et son cadre `manuel` : retirés le 06/12, voir plus bas.) Le découpage et l'envoi se font au bouton « Créer mon
   * affiche », avec la création, d'un seul appui.
   */
  /*
   * 06/12 (Alexandra : « l'ajustement doit se faire à l'étape 2 pour IA ») :
   * plus de « Ajuster » ni de cadre ici. La photo part toujours recadrée au
   * centre (`auto`) ou entière (`entiere`) ; le cadrage se fait désormais à
   * l'étape 2, sur l'affiche déjà créée (ajusterOuvert, POST /ia/recadrer).
   */
  const [photoOriginale, setPhotoOriginale] = createSignal<File | null>(null);
  const [modeCadrage, setModeCadrage] = createSignal<"auto" | "entiere">("auto");
  /*
   * 08/12 (Alexandra : « il faut permettre le cadrage avant la génération
   * quand on a une image IA seule », puis « déplacer ou zoomer l'affiche doit
   * être étape 1 en fait ») : « Déplacer ou zoomer l'affiche » passe de
   * l'étape 2 à l'étape 1. La photo se glisse et se zoome DANS l'aperçu, aux
   * proportions de l'affiche (photoCadree), AVANT la création ; « Créer mon
   * affiche » n'envoie que la partie montrée (photoAEnvoyer). Ouvert d'office
   * quand la photo arrive, comme il l'était à l'étape 2 depuis le 07/12.
   * Mêmes gestes, mêmes boutons et même cadrage (x, y : le centre gardé, en
   * fractions de la photo ; zoom de 1 à 4) que celui de l'étape 2.
   */
  const [cadragePhoto, setCadragePhoto] = createSignal<CadrageIA>(CADRAGE_DEPART);
  /** Le cadrage de la photo pendant un geste : gardé au lâcher seulement. */
  const [cadragePhotoVif, setCadragePhotoVif] = createSignal<CadrageIA | null>(null);
  /*
   * Plus de bouton « Cadrage terminé » (08/12, Alexandra : « enlève ça ») : à
   * l'étape 1, la photo se cadre TOUJOURS, sans rien ouvrir ni fermer. Ailleurs
   * (l'attente de la création, à l'étape 2), elle ne bouge pas.
   */
  const cadrerPhotoOuvert = () => volet() === "source" && !!photoOriginale() && !modeCiel();
  /** Taille de la photo dans l'aperçu (balise <img>, orientation EXIF comprise). */
  const [taillePhoto, setTaillePhoto] = createSignal<{ l: number; h: number } | null>(null);
  const cadragePhotoMontre = (): CadrageIA => cadragePhotoVif() ?? cadragePhoto();
  const cleCadragePhoto = () => {
    const c = cadragePhoto();
    return `${c.x}|${c.y}|${c.zoom}`;
  };
  /** L'aperçu montre la photo à cadrer : à l'étape 1, même quand l'affiche existe déjà. */
  const photoEnCadrage = () => cadrerPhotoOuvert() && !!photoLocale() && modeCadrage() !== "entiere";
  /**
   * Le zoom le plus fort : la partie gardée garde au moins 400 px au grand
   * côté (la règle de RecadragePhoto, zoomMax), 4 au plus.
   */
  const zoomMaxPhoto = () => {
    const t = taillePhoto();
    if (!t) return 1;
    const { fw, fh } = visibleALUn(t.l, t.h, orientation());
    return Math.max(1, Math.min(4, Math.max(fw * t.l, fh * t.h) / 400));
  };
  /** Change le cadrage de la photo ; `garder` : le poser tout de suite (sinon pendant le geste). */
  function changerCadragePhoto(c: CadrageIA, garder = true) {
    const t = taillePhoto();
    const borne = t
      ? bornerCadrage({ ...c, zoom: Math.min(c.zoom, zoomMaxPhoto()) }, t.l, t.h, orientation())
      : CADRAGE_DEPART;
    if (garder) {
      setCadragePhotoVif(null);
      setCadragePhoto(borne);
    } else setCadragePhotoVif(borne);
  }
  // Le sens change, ou la photo est mesurée : le cadrage revient dans ses bornes.
  createEffect(() => {
    const t = taillePhoto();
    const sens = orientation();
    if (!t) return;
    const c = untrack(cadragePhoto);
    const b = bornerCadrage({ ...c, zoom: Math.min(c.zoom, untrack(zoomMaxPhoto)) }, t.l, t.h, sens);
    if (b.x !== c.x || b.y !== c.y || b.zoom !== c.zoom) setCadragePhoto(b);
  });
  /** Le cadrage de la photo envoyée (`chemin`), au moment de l'envoi (cleCadragePhoto). */
  let cadrageEnvoye: string | null = null;
  /**
   * Le cadrage de la photo dont vient l'affiche montrée (posé à sa création,
   * lancerGeneration). S'il n'est plus celui de l'aperçu, « Continuer »
   * devient « Recréer mon affiche », avec son avertissement (aRecreer). null :
   * pas d'affiche, ou elle ne vient pas de la photo d'ici (revoir).
   */
  const [cadrageDeLAffiche, setCadrageDeLAffiche] = createSignal<string | null>(null);
  const cadrageAChange = (): boolean =>
    !!photoOriginale() && cadrageDeLAffiche() !== null && cadrageDeLAffiche() !== cleCadragePhoto();
  /** Le numéro de la photo choisie : une nouvelle photo, un nouvel envoi. */
  let numeroPhoto = 0;
  /**
   * Ce que la photo envoyée (`chemin`) représente : la photo, le sens et le
   * cadrage d'alors (cleActuelle), ou « creation » quand `chemin` est la
   * source d'une création revue. Rien n'a changé depuis : pas de nouvel envoi.
   */
  let cleEnvoyee: string | null = null;
  // 08/12 : le cadrage de l'étape 1 en fait partie : cadrée autrement, la photo repart.
  const cleActuelle = () => `${numeroPhoto}|${orientation()}|${modeCadrage()}|${cleCadragePhoto()}`;
  /** Au stand, « Créer mon affiche » touché sans photo : on montre le QR code. */
  const [rappelPhoto, setRappelPhoto] = createSignal(false);

  const [publicId, setPublicId] = createSignal<string | null>(null);
  /** Adresse affichée (elle peut porter un paramètre anti-cache). */
  const [apercu, setApercu] = createSignal<string | null>(null);
  /**
   * Adresse BRUTE renvoyée par l'API, telle qu'elle part au panier. Comme le
   * fond d'une affiche, cette valeur reste des années dans la commande : y
   * figer le préfixe de l'API ou un paramètre anti-cache la rendrait caduque.
   */
  const [apercuChemin, setApercuChemin] = createSignal<string | null>(null);

  /**
   * Le bouton de l'étape 1 une fois l'affiche créée (06/12, Alexandra : « si
   * l'affiche est déjà générée et qu'on veut modifier le texte (affiche par
   * IA) il faut que le bouton générer l'affiche soit en "continuer" et qu'on
   * regénère pas », puis « il faut aussi un bouton pour regénérer l'affiche
   * si jamais on change de photo […] mettre un avertissement que ça va
   * regénérer […] on voit le btn uniquement si l'image de base change ») :
   *  - l'affiche est là : « Continuer », vers « Votre affiche », sans nouvelle
   *    création, qui se paie — le texte se pose par-dessus l'image, et le
   *    style, le sens ou la précision changés passent par « Une autre
   *    version », à l'étape 2 ;
   *  - la photo a changé depuis (une nouvelle photo retire l'affiche montrée,
   *    choisirPhoto) : « Recréer mon affiche », avec son avertissement ;
   *  - aucune affiche encore : « Créer mon affiche », comme avant.
   */
  const [dejaCreee, setDejaCreee] = createSignal(false);
  // 08/12 : la photo recadrée à l'étape 1 depuis l'affiche montrée, c'est « Recréer mon affiche ».
  const affichePrete = (): boolean => !!apercu() && !!publicId() && !occupe() && !modeCiel() && !cadrageAChange();
  const aRecreer = (): boolean => dejaCreee() && !affichePrete() && !!photoOriginale() && !occupe() && !modeCiel();

  /**
   * Toutes les affiches obtenues pendant la séance, dans l'ordre.
   *
   * Une nouvelle création REMPLAÇAIT la précédente : au stand, une famille
   * qui en essayait trois ne pouvait plus revoir la première, ni en garder
   * deux — alors que chacune a été payée. Elles restent donc toutes ici, en
   * vignettes sous l'aperçu : on en revoit une d'un toucher, on coche celles
   * qu'on garde, et elles partent ensemble au panier.
   *
   * Gardées aussi en mémoire (memoireDesCreations : l'onglet au stand, le
   * navigateur sur le site, depuis le 27/11) : un rechargement par erreur
   * sur la tablette ne doit pas les faire perdre. La clé porte le PANIER :
   * au stand, « Terminé » repart d'un panier neuf, et le client suivant ne
   * voit donc rien de celles du précédent. Chacune garde la photo dont elle
   * vient, pour pouvoir la relancer.
   */
  type Creation = {
    publicId: string;
    /** Adresse brute de l'aperçu, celle qui part au panier. */
    apercuChemin: string;
    /** Adresse affichée. */
    apercu: string;
    sens: "portrait" | "paysage";
    /** La photo côté serveur dont elle est tirée. */
    source: string;
    /**
     * Ses personnages et son muret (20/11), en portrait seulement. Absente :
     * l'affiche part au panier exactement comme avant. Gardée avec la
     * création, elle survit au retour sur une autre création et au
     * rechargement de la page.
     */
    compo?: CompositionIA;
    /** Quand elle a été créée (ms) : au-delà de JOURS_DES_CREATIONS, elle n'est plus proposée. */
    le?: number;
    /** Un ciel étoilé (27/11) : son style et la place de son texte, d'où se posent les lignes. */
    mise?: MiseDuCiel;
    /**
     * Le cadrage choisi par les clients à l'étape 2 (06/12, Alexandra :
     * « l'ajustement doit se faire à l'étape 2 pour IA ») : l'image déjà
     * créée, déplacée et zoomée dans l'affiche. Absent : comme avant.
     */
    cadrage?: CadrageIA;
    /**
     * La dernière génération faite par POST /ia/recadrer pour ce cadrage
     * (`cle` = cleDuCadrage) : le même cadrage redemandé la réutilise, sans
     * nouvel appel. C'est elle qui part au panier.
     */
    recadree?: { cle: string; publicId: string; apercuChemin: string };
  };
  /** Lue dans le navigateur seulement : le panier n'existe pas au rendu serveur. */
  let cleCreations = "";
  const [creations, setCreations] = createSignal<Creation[]>([]);
  /** Les créations cochées pour le panier, par leur identifiant. */
  const [aAjouter, setAAjouter] = createSignal<string[]>([]);
  /**
   * Où vivent les créations (relecture du 27/11). Sur le site, dans le
   * NAVIGATEUR (localStorage) : depuis la limite de trois essais par jour,
   * une cliente qui fermait l'onglet, ou rouvrait la fiche dans un autre,
   * perdait ses créations ET ne pouvait plus en refaire — plus rien à mettre
   * au panier. Au stand, dans l'ONGLET, comme avant (sessionStorage) : la
   * tablette passe d'un client à l'autre.
   */
  const memoireDesCreations = (): Storage => (props.stand ? sessionStorage : localStorage);
  /** Une création plus vieille ne se propose plus : son image a pu être effacée du serveur. */
  const JOURS_DES_CREATIONS = 7;
  onMount(() => {
    try {
      cleCreations = `ml_ia_creations_${getCartId()}_${props.product.id}`;
      const lire = (m: Storage) => {
        const l = JSON.parse(m.getItem(cleCreations) ?? "[]") as Creation[];
        return Array.isArray(l) ? l : [];
      };
      // Sur le site, aussi celles qu'un onglet d'avant ce changement avait
      // gardées pour lui seul.
      const lues = props.stand ? lire(sessionStorage) : [...lire(localStorage), ...lire(sessionStorage)];
      const limite = Date.now() - JOURS_DES_CREATIONS * 86_400_000;
      const vues = new Set<string>();
      setCreations(
        lues.filter((c) => {
          if (!c?.publicId || !c?.apercu || vues.has(c.publicId)) return false;
          vues.add(c.publicId);
          return !c.le || c.le >= limite;
        }),
      );
    } catch {
      /* mémoire indisponible (navigation privée…) : la séance repart de zéro */
    }
    // Arrivée du ciel étoilé (26/11, /ciel-etoile) : la page du ciel a rangé
    // sa création parmi celles de la séance et l'ouvre ici, où l'on pose
    // textes, personnages, format, comme sur une affiche tirée d'une photo.
    try {
      const adresse = new URL(location.href);
      const id = adresse.searchParams.get("creation");
      const venue = id ? creations().find((c) => c.publicId === id) : undefined;
      if (venue) revoir(venue);
      if (id) {
        adresse.searchParams.delete("creation");
        history.replaceState(history.state, "", adresse.pathname + adresse.search + adresse.hash);
      }
    } catch {
      /* adresse illisible : la page s'ouvre comme d'habitude */
    }
  });
  function memoriserCreations(liste: Creation[]) {
    // Datées à leur arrivée (27/11), pour ne plus proposer, des jours plus
    // tard, une création dont l'image a été effacée du serveur.
    const datees = liste.map((c) => (c.le ? c : { ...c, le: Date.now() }));
    setCreations(datees);
    try {
      if (cleCreations) memoireDesCreations().setItem(cleCreations, JSON.stringify(datees));
    } catch {
      /* mémoire pleine ou interdite : la liste vit au moins dans la page */
    }
  }
  /** Montre une création dans le grand aperçu, comme si elle venait d'arriver. */
  function revoir(c: Creation) {
    setPublicId(c.publicId);
    setApercuChemin(c.apercuChemin);
    setApercu(c.apercu);
    setOrientationApercu(c.sens);
    setChemin(c.source);
    // « Une autre version » repart de la photo de CETTE création.
    cleEnvoyee = "creation";
    // Elle ne vient peut-être pas de la photo d'ici : pas de « Recréer » pour son cadrage (08/12).
    setCadrageDeLAffiche(null);
    setEchec(null);
    setAjusterOuvert(false);
    setCadrageVif(null);
    setEtape("pret");
    setDejaCreee(true);
  }
  /**
   * Le ciel étoilé (26/11, Alexandra : « fais moi en fiche produit
   * personnalisable avec texte comme pour les affiches » ; « c'est 2 produits
   * différents ») : sur l'affiche « Ciel étoilé » (case du BO, `ciel`), la
   * photo cède la place à une date, une heure et une ville ; le ciel dessiné
   * (API /ia/ciel) devient l'affiche montrée, et la suite — textes,
   * personnages, format, panier — est celle de cette fiche.
   */
  const modeCiel = () => props.ciel === true;
  function cielCree(c: { publicId: string; apercuChemin: string; apercu: string; mise: MiseDuCiel }) {
    // Le couple arrive en paysage (27/11 au soir) : l'aperçu se couche, et la
    // ligne de panier part en paysage (orientation de la config), comme une
    // affiche photo en paysage.
    const sens = c.mise.paysage ? "paysage" : "portrait";
    setEchec(null);
    setChemin(null);
    setPublicId(c.publicId);
    setApercuChemin(c.apercuChemin);
    setOrientationApercu(sens);
    setApercu(c.apercu);
    setEtape("pret");
    memoriserCreations([
      ...creations().filter((x) => x.publicId !== c.publicId),
      { ...c, sens, source: "" },
    ]);
  }

  /*
   * La mise en page du ciel (27/11, Alexandra : « pas de drag and drop par
   * les clients surtout, ils vont faire n'imp ça doit être simple », « genre
   * "texte en haut, texte en bas" », « texte trop collé aussi », « ensemble
   * mais trop de place entre tête et cercle »).
   *
   * Dans la fenêtre du ciel, les lignes ne se déplacent plus : elles se
   * POSENT d'office, en un bloc rapproché du dessin — au-dessus de lui (texte
   * en haut) ou dessous (texte en bas) —, avec un vrai écart entre elles,
   * mesuré sur les polices (une Manuscrite déborde de sa ligne, elle ne mord
   * plus sur la voisine). Ces places partent avec chaque ligne, comme celles
   * d'une ligne déplacée sur l'affiche photo : le moteur commun (aperçu,
   * fichier d'impression) n'en sait pas plus, et les autres affiches ne
   * bougent pas.
   */
  const [texteCiel, setTexteCiel] = createSignal<PlaceTexte>("haut");
  /** Le style du formulaire, pour la place du texte par défaut. */
  let styleCielVu: StyleCiel | null = null;
  /** Le même, à suivre : l'étape Personnages n'existe que pour « nuit » (27/11). */
  const [styleCiel, setStyleCiel] = createSignal<StyleCiel | null>(null);
  /** Les qualités posées d'office sur la dernière ligne, tant qu'on n'y touche pas. */
  let qualitesPosees = "";
  /**
   * Le style ou les signes changent dans le formulaire : la place du texte
   * revient à celle du style (en haut pour le ciel de cette nuit, en bas pour
   * un signe) ; un seul signe remplit la dernière ligne de ses trois qualités
   * (27/11, Alexandra : « pas mal du tout l'idée des qualités ! ») si elle est
   * vide — ou si elle porte encore celles posées d'office pour un autre signe.
   * Pour un couple, rien d'automatique.
   */
  function reglageCiel(r: { style: StyleCiel; signes: IdSigne[] }) {
    if (r.style !== styleCielVu) {
      styleCielVu = r.style;
      setStyleCiel(r.style);
      setTexteCiel(r.style === "nuit" ? "haut" : "bas");
      // Un autre style, une autre feuille (le couple est en paysage) : le
      // dessin reprend sa place calculée (01/12).
      setPositionDessin(null);
      // Les personnages vont sur tous les styles depuis le 27/11 au soir
      // (Alexandra : « il faut aussi pouvoir mettre les personnages sur les
      // signes couple et signes sans cercle ») : changer de style les garde.
    }
    const derniere = NB_LIGNES_AFFICHE - 1;
    const actuelle = lignes()[derniere]?.value ?? "";
    const unSigne = (r.style === "signe" || r.style === "libre") && r.signes.length === 1;
    const qualites = unSigne ? tr(`ciel.qualites.${r.signes[0]!}`) : "";
    if (qualites && (actuelle.trim() === "" || actuelle === qualitesPosees)) {
      modifierLigne(derniere, { value: qualites });
      qualitesPosees = qualites;
    } else if (!qualites && qualitesPosees && actuelle === qualitesPosees) {
      // Plus un seul signe (couple, ciel de cette nuit) : les qualités posées
      // d'office s'en vont ; une ligne retouchée par la cliente reste (27/11,
      // relecture : « la ligne 3 garde les qualités de la Vierge sur le couple »).
      modifierLigne(derniere, { value: "" });
      qualitesPosees = "";
    }
  }
  /** La mise du ciel montré (celle de sa création), à défaut celle d'avant les styles. */
  const miseMontree = (): MiseDuCiel =>
    creations().find((c) => c.publicId === publicId())?.mise ?? { style: "nuit", texte: "haut", ville: false, signes: [] };
  /*
   * Sur un fond clair (« Crème »), le texte passe en gris anthracite tant que
   * la cliente n'a pas choisi sa couleur ; sur un fond sombre, il revient au
   * blanc (27/11, relecture : « les lignes sont blanches sur beige »).
   */
  let couleurChoisie = false;
  const ANTHRACITE = COULEURS_TEXTE_AFFICHE.find((c) => c.id === "anthracite")?.hex ?? COULEUR_TEXTE_DEFAUT;
  createEffect(() => {
    if (!modeCiel()) return;
    const clair = miseMontree().clair === true;
    if (!couleurChoisie) setCouleur(clair ? ANTHRACITE : COULEUR_TEXTE_DEFAUT);
  });
  /** Le redessin attend une date ou un signe (CielEtoile, `onIncomplet`). */
  const [cielIncomplet, setCielIncomplet] = createSignal(false);

  /**
   * Les places des lignes remplies sur le ciel montré : x au milieu, y au
   * centre de chaque ligne (en fraction de la hauteur), comme une ligne posée.
   */
  const placesDuCiel = createMemo(() => {
    const remplies = lignesRemplies();
    const mise = miseMontree();
    const zone = zoneDuDessin(mise);
    // Taille d'une ligne en fraction de la HAUTEUR : en portrait, la largeur
    // est 1/√2 de la hauteur ; en paysage (le couple, 27/11), la ligne se
    // mesure sur le petit côté, qui EST la hauteur (comme le fichier
    // d'impression, pdf.ts : Math.min(width, height)).
    const taille = (rang: number) =>
      ((tailleDeLigneCqw(rang) / 100) * (1 - 2 * MARGE_DU_TEXTE)) / (mise.paysage ? 1 : Math.SQRT2);
    const boites = remplies.map((l, rang) => {
      const police = policeDeLigne(l.font, rang);
      // × la taille choisie sur la ligne (27/11) : une grande ligne pousse
      // les suivantes, comme à l'impression.
      const t = taille(rang) * facteurTailleLigne(l.taille);
      const n = Math.max(1, sousLignes(l.value).length);
      // Ce qui dépasse de la boîte de ligne, en haut et en bas : les grandes
      // hampes de la Manuscrite (et de sa police de secours pour les chiffres).
      const polices = [police, ...morceauxDeTexte(l.value, police).map((m) => m.police)];
      const deborde = Math.max(0, ...polices.map((p) => (p.ascendante + p.descendante - INTERLIGNE_LIGNE_POSEE) / 2)) * t;
      return { t, boite: n * t * INTERLIGNE_LIGNE_POSEE, deborde };
    });
    // Entre deux lignes : leurs débords, plus un tiers de la plus petite.
    const ecarts = boites.slice(1).map((b, i) => boites[i]!.deborde + b.deborde + 0.33 * Math.min(b.t, boites[i]!.t));
    const hauteur =
      boites.reduce((s, b) => s + b.boite, 0) +
      ecarts.reduce((s, e) => s + e, 0) +
      (boites[0]?.deborde ?? 0) +
      (boites[boites.length - 1]?.deborde ?? 0);
    // Mise en page centrée (27/11 au soir) : le bloc se pose à ECART_TEXTE_CIEL
    // du dessin, LE MÊME écart en haut et en bas (27/11 vers 23 h 55,
    // Alexandra : « problème d'espacement entre texte en haut et texte en
    // bas » : centré entre le bord et le dessin, le texte du haut flottait loin
    // du cercle quand celui du bas le touchait presque). Le dessin s'est poussé
    // pour lui garder cette place (dispositionCentree) ; les bornes ne servent
    // que de garde-fou, une ligne ou trois.
    const centre = typeof mise.hauteurTexte === "number";
    const bande = basDeLaPlace(!!mise.personnages && mise.style === "nuit");
    const haut = centre
      ? mise.texte === "haut"
        ? Math.max(MARGE_HAUT_CIEL, zone.haut - ECART_TEXTE_CIEL - hauteur)
        : Math.max(zone.bas, Math.min(zone.bas + ECART_TEXTE_CIEL, bande - hauteur))
      : mise.texte === "haut"
        ? Math.max(0.045, zone.haut - 0.03 - hauteur)
        : // Avec des personnages, le bloc s'arrête au-dessus de leurs têtes (27/11).
          Math.min(zone.bas + 0.03, basDuTexte(mise) - hauteur);
    const places = new Map<number, { x: number; y: number }>();
    let y = haut + (boites[0]?.deborde ?? 0);
    remplies.forEach((l, i) => {
      const b = boites[i]!;
      places.set(l.rang, { x: 0.5, y: Math.round((y + b.boite / 2) * 10000) / 10000 });
      y += b.boite + (ecarts[i] ?? 0);
    });
    return { places, hauteur };
  });
  /** La hauteur du bloc de texte, pour placer le dessin autour (27/11 au soir). */
  const hauteurTexteCiel = () => (lignesRemplies().length ? placesDuCiel().hauteur : 0);

  /*
   * Le dessin du ciel se déplace au doigt et à la souris sur l'aperçu (01/12,
   * Alexandra : « pour ciel étoilé uniquement, pouvoir bouger la
   * constellation comme on veut », « faut que ça soit proche de l'autre type
   * d'affiche »). Le dessin est cuit dans l'image par le serveur : pendant le
   * geste, un fantôme (le cercle, translucide, à la taille du dessin) suit le
   * doigt, avec les repères magenta des lignes de texte (calage sur le milieu
   * de l'affiche et sur la place d'origine du dessin) ; au lâcher, la place
   * part au serveur et le ciel se redessine (CielEtoile, `positionDessin`),
   * comme après l'ajout d'un personnage. Le texte garde sa place à lui.
   */
  const [positionDessin, setPositionDessin] = createSignal<{ x: number; y: number } | null>(null);
  /** La place du fantôme pendant le geste ; null hors du geste. */
  const [gesteDessin, setGesteDessin] = createSignal<{ x: number; y: number } | null>(null);
  /** Le dessin tel qu'il sera au prochain dessin : la mise du ciel montré, à la place demandée. */
  const geometrieMontree = createMemo(() =>
    geometrieDuDessin({ ...miseMontree(), positionDessin: positionDessin() ?? undefined }),
  );
  const memePlace = (a?: { x: number; y: number } | null, b?: { x: number; y: number } | null) =>
    (!a && !b) || (!!a && !!b && Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4);
  /** Le ciel montré n'est pas encore à la place demandée : le fantôme reste visible. */
  const dessinEnAttente = () => !!gesteDessin() || !memePlace(positionDessin(), miseMontree().positionDessin);
  /**
   * Garde le dessin dans la feuille (lettres, ville et coordonnées comprises),
   * et son bas AU-DESSUS de la bande des personnages (01/12, relecture :
   * « glissé tout en bas, le cercle peut passer sous les collines, ce qui
   * cache la ville et les coordonnées, et sous les têtes des personnages ») :
   * `yMax` (geometrieDuDessin), le même bornage que l'API. Le bas passe avant
   * le haut quand tout ne tient pas.
   */
  function bornerDessin(g: ReturnType<typeof geometrieDuDessin>, x: number, y: number) {
    const m = 0.01;
    const entre = (v: number, a: number, b: number) => (a > b ? (a + b) / 2 : Math.min(b, Math.max(a, v)));
    return { x: entre(x, g.demiLargeur + m, 1 - g.demiLargeur - m), y: Math.min(g.yMax, 1 - g.dessous - m, Math.max(g.dessus + m, y)) };
  }
  /** Retient la place (arrondie) ; revenue à la place calculée, plus rien n'est retenu. */
  function poserDessin(p: { x: number; y: number }) {
    const g = geometrieMontree();
    const q = { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000 };
    setPositionDessin(memePlace(q, { x: g.xDefaut, y: g.yDefaut }) ? null : q);
  }
  function attraperDessin(e: PointerEvent) {
    if (!boiteAffiche || e.button > 0) return;
    e.preventDefault();
    const boite = boiteAffiche;
    const cadre = boite.getBoundingClientRect();
    if (cadre.width <= 0 || cadre.height <= 0) return;
    const g = geometrieMontree();
    // Le doigt n'est pas forcément au centre : le dessin ne saute pas sous lui.
    const ecartX = e.clientX - (cadre.left + g.x * cadre.width);
    const ecartY = e.clientY - (cadre.top + g.y * cadre.height);
    const id = e.pointerId;
    const reperes = creerReperes(boite);
    let calage: Calage = { x: null, y: null };
    let bouge = false;
    const poser = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const brut = bornerDessin(
        g,
        (ev.clientX - ecartX - cadre.left) / cadre.width,
        (ev.clientY - ecartY - cadre.top) / cadre.height,
      );
      // Les repères : le milieu de l'affiche, et la place d'origine du dessin.
      const cale = calerSurLesReperes(brut, [{ x: g.xDefaut, y: g.yDefaut }], cadre.width, cadre.height, calage);
      calage = cale.calage;
      reperes.montrer(calage);
      bouge = true;
      setGesteDessin(bornerDessin(g, cale.position.x, cale.position.y));
    };
    const selectionAvant = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const nettoyer = () => {
      window.removeEventListener("pointermove", poser);
      window.removeEventListener("pointerup", finir);
      window.removeEventListener("pointercancel", annuler);
      window.removeEventListener("pointerdown", secondDoigt);
      document.body.style.userSelect = selectionAvant;
      reperes.effacer();
    };
    const finir = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      nettoyer();
      const p = gesteDessin();
      setGesteDessin(null);
      if (bouge && p) poserDessin(p);
    };
    const annuler = () => {
      nettoyer();
      setGesteDessin(null);
    };
    // Un second doigt : c'est un pincement (taille des personnages), pas un glisser.
    const secondDoigt = (ev: PointerEvent) => {
      if (ev.pointerId !== id) annuler();
    };
    window.addEventListener("pointermove", poser);
    window.addEventListener("pointerup", finir);
    window.addEventListener("pointercancel", annuler);
    window.addEventListener("pointerdown", secondDoigt);
  }
  /** Au clavier : les flèches déplacent le dessin (Maj : plus vite), redessiné un instant après. */
  let minuteurClavierDessin: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(minuteurClavierDessin));
  function clavierDessin(e: KeyboardEvent) {
    const pas = e.shiftKey ? 0.05 : 0.01;
    const d =
      e.key === "ArrowLeft" ? [-pas, 0] : e.key === "ArrowRight" ? [pas, 0] : e.key === "ArrowUp" ? [0, -pas] : e.key === "ArrowDown" ? [0, pas] : null;
    if (!d) return;
    e.preventDefault();
    const g = geometrieMontree();
    const depart = gesteDessin() ?? { x: g.x, y: g.y };
    setGesteDessin(bornerDessin(g, depart.x + d[0]!, depart.y + d[1]!));
    clearTimeout(minuteurClavierDessin);
    minuteurClavierDessin = setTimeout(() => {
      const p = gesteDessin();
      setGesteDessin(null);
      if (p) poserDessin(p);
    }, 600);
  }
  /**
   * Les lignes remplies telles qu'on les dessine : posées d'office sur un ciel.
   * 30/11, Alexandra : « faut que ça soit le cas partout, toutes les affiches,
   * tous les supports, que le texte se comporte pareil et avec le truc canva
   * aussi » : une ligne du ciel DÉPLACÉE (glissée ou alignée) garde sa place à
   * elle, qui part au panier et à l'impression ; une ligne jamais touchée
   * garde exactement la place calculée (placesDuCiel), comme avant.
   */
  const lignesAffichees = () =>
    modeCiel()
      ? lignesRemplies().map((l) =>
          typeof l.x === "number" && typeof l.y === "number" ? l : { ...l, ...placesDuCiel().places.get(l.rang) },
        )
      : lignesRemplies();

  /**
   * 01/12, Alexandra : « montrer qu'on peut bouger les textes » : la première
   * fois que l'aperçu montre du texte sur cet appareil (une fois pour la
   * photo, une fois pour le ciel), la première ligne glisse un peu et une
   * étiquette dit le geste (IndiceGlisser.ts, packages/configurator).
   */
  createIndiceGlisser({
    cle: modeCiel() ? "ciel" : "ia",
    actif: () => lignesAffichees().length > 0,
    trouver: () => {
      const ligne =
        calqueEmpile?.querySelector<HTMLElement>("[data-rang-texte]") ??
        calquePose?.querySelector<HTMLElement>("[data-rang-texte]");
      const conteneur = boiteAffiche;
      return ligne && conteneur ? { ligne, conteneur } : null;
    },
    texte: () => tr("texte.glisser_indice"),
  });

  /*
   * Les ombres chinoises du ciel (27/11, Alexandra : « les personnages tu
   * mets uniquement les ombres chinoises hein ! ») : de 0 à 4, de gauche à
   * droite, posées par l'API dans l'image même. `choixSilhouettes` : ce qui
   * est coché ; `ombresCiel` : ce qui est sur le ciel, avec la place et la
   * taille de chacune depuis le 01/12 (son changement le redessine).
   */
  /*
   * Les scènes proposées, rangées par groupe (27/11 au soir, Alexandra :
   * « faudrait que ça soit plus logique y'a trop de possibilités », « ça fait
   * bcp de possibilités le client va se prendre la tête ») : on choisit QUI,
   * puis UNE scène — plus de mélange à huit ni de glisser-déposer. Les tracés
   * viennent de la 2e planche d'ombres d'Alexandra (apps/api/src/ciel-ombres-2.ts) ;
   * les dix d'avant restent connues de l'API pour les ciels déjà créés.
   *
   * Les familles du 28/11 (Alexandra : « il faut que tu prennes ce qui n'existe
   * pas encore [...] une femme avec 2 filles, une femme avec 2 garçons [...] un
   * homme seul avec ses 2 enfants ») : 21 scènes de plus, et l'onglet « En
   * famille » partagé en trois — maman et enfants, papa et enfants, deux parents
   * et enfants —, du plus simple au plus nombreux ; les familles avec un animal
   * vont dans « Avec un animal », à la suite de leur animal (travaux/ombres/TRI.md).
   * Même ordre que GROUPES_OMBRES (ciel-ombres-2.ts, travaux/ombres/ecrire-ombres.py).
   */
  const GROUPES_SILHOUETTES = {
    seul: [
      "femme-ondulee",
      "femme-longs",
      "femme-carre",
      "femme-tres-longs-boucles",
      "femme-bouclee-courte",
      "femme-chignon-haut",
      "femme-queue-de-cheval",
      "homme-court",
      "homme-boucle",
      "homme-capuche",
      "homme-casquette",
      "homme-bonnet-laine",
      "enfant-boucle",
      "enfant-casquette",
      "fillette-couettes",
      "fillette-cheveux-longs",
      "fillette-chignon",
    ],
    couple: [
      "couple-homme-femme",
      "couple-frises",
      "couple-femmes-queue",
      "couple-femmes-chignon",
      "couple-hommes-epaule",
      "couple-hommes-front",
    ],
    maman: [
      "famille-femme-enfant",
      "famille-maman-montre-ciel",
      "maman-fille-garcon",
      "maman-deux-filles",
      "maman-deux-garcons",
      "maman-fille-ado",
      "maman-deux-filles-garcon",
      "maman-fille-deux-garcons",
      "maman-trois-garcons",
    ],
    papa: [
      "famille-papa-bebe",
      "papa-garcon",
      "famille-papa-ado",
      "famille-homme-deux-bebes",
      "papa-fille-garcon",
      "papa-deux-garcons",
      "famille-epaules-bebe",
      "papa-trois-enfants",
    ],
    // Papa et maman, deux mamans, deux papas.
    parents: [
      "famille-homme-bebe-femme",
      "parents-fille",
      "parents-garcon",
      "deux-mamans-fille",
      "deux-mamans-garcon",
      "famille-deux-hommes-enfant",
      "parents-fille-garcon",
      "famille-quatre",
      "deux-mamans-fille-garcon",
      "parents-trois-enfants",
    ],
    // Deux chevaux seulement (27/11 au soir, Alexandra : « ça sert à rien d'en
    // avoir plein », puis « non c bien une femme avec un cheval couché et un
    // homme ») : la femme et son cheval couché, l'homme et son cheval. Les
    // autres chevaux ne sont plus proposés (l'API les connaît encore).
    animal: [
      "femme-chien",
      "homme-chien",
      "femme-petit-chien",
      "homme-petit-chien",
      "homme-grand-chien",
      "enfant-chien",
      "deux-enfants-chien",
      "papa-enfant-chien",
      "femme-chat",
      "homme-chat",
      "femme-chat-chien",
      "papa-trois-enfants-chat",
      "parents-deux-garcons-chat",
      "femme-lapin",
      "homme-deux-lapins",
      "femme-cheval-couche",
      "homme-cheval",
    ],
    // Plus d'onglet « Animaux » (28/11 vers 1 h 45, Alexandra : « enlève les
    // animaux seuls ils sont mal faits de toute façon ») : chien-assis,
    // chat-assis, lapin, deux-lapins et chien-et-cheval ne sont plus proposés ;
    // l'API les connaît encore pour redessiner les ciels déjà créés.
  } as const;
  type GroupeSilhouettes = keyof typeof GROUPES_SILHOUETTES;
  type SceneSilhouette = (typeof GROUPES_SILHOUETTES)[GroupeSilhouettes][number];
  const [groupeSilhouettes, setGroupeSilhouettes] = createSignal<GroupeSilhouettes>("seul");
  /**
   * La taille de TOUTES les ombres (27/11 au soir, Alexandra : « pas une
   * taille par personnage, sinon des deltas bizarres »), en continu depuis le
   * 01/12 (« pour la taille des persos il faut mettre le même système que sur
   * les autres affiches normales ») : le curseur, le pincement à deux doigts
   * sur l'aperçu, Ctrl + molette et l'aide de la première fois du
   * configurateur (TailleGroupe.tsx, packages/configurator), mêmes bornes.
   * `echelleVue` suit le geste ; `echelleCiel` part au serveur, au lâcher du
   * curseur ou à la fin du pincement seulement : un redessin par geste, pas
   * un par pixel.
   */
  const [echelleVue, setEchelleVue] = createSignal(1);
  const [echelleCiel, setEchelleCiel] = createSignal(1);
  let minuteurEchelle: ReturnType<typeof setTimeout> | undefined;
  /** Un doigt (ou le bouton de la souris) est posé : on attend qu'il se lève. */
  let doigtPose = false;
  function validerEchelle() {
    clearTimeout(minuteurEchelle);
    if (doigtPose) return;
    const k = Math.round(echelleVue() * 100) / 100;
    if (k !== untrack(echelleCiel)) setEchelleCiel(k);
  }
  onMount(() => {
    const pose = () => {
      doigtPose = true;
    };
    const leve = (e: PointerEvent | TouchEvent) => {
      if ("touches" in e && e.touches.length > 0) return;
      doigtPose = false;
      validerEchelle();
    };
    window.addEventListener("pointerdown", pose);
    window.addEventListener("pointerup", leve);
    window.addEventListener("pointercancel", leve);
    window.addEventListener("touchend", leve);
    onCleanup(() => {
      window.removeEventListener("pointerdown", pose);
      window.removeEventListener("pointerup", leve);
      window.removeEventListener("pointercancel", leve);
      window.removeEventListener("touchend", leve);
    });
  });
  onCleanup(() => clearTimeout(minuteurEchelle));
  const tailleOmbres = createTailleGroupe({
    actif: () => modeCiel() && choixSilhouettes().length > 0 && (volet() === "personnages" || volet() === "format"),
    valeur: echelleVue,
    bornes: () => ({ min: TAILLE_GROUPE_MIN, max: TAILLE_GROUPE_MAX }),
    poser: (k) => {
      setEchelleVue(k);
      // Ctrl + molette et le clavier n'ont pas de « lâcher » : un instant de calme suffit.
      clearTimeout(minuteurEchelle);
      minuteurEchelle = setTimeout(validerEchelle, 450);
    },
  });
  /** Les libellés du curseur et de l'aide, ceux du configurateur. */
  const messagesTaille = (): MessagesTailleGroupe => ({
    tailleGroupe: tr("cfg.taille_groupe"),
    tailleGroupeMoins: tr("cfg.taille_groupe_moins"),
    tailleGroupePlus: tr("cfg.taille_groupe_plus"),
    tailleGroupeAideDoigt: tr("cfg.taille_groupe_aide_doigt"),
    tailleGroupeAideSouris: tr("cfg.taille_groupe_aide_souris"),
  });
  const [choixSilhouettes, setChoixSilhouettes] = createSignal<string[]>([]);
  /*
   * La place et la taille de chaque ombre (01/12, Alexandra : « glisser chaque
   * ombre SUR SA LIGNE », « un curseur de taille SOUS CHAQUE ombre de la
   * liste ») : alignées sur `choixSilhouettes`, le milieu de l'ombre en
   * fraction de la largeur (null : sa place dans le groupe) et son facteur
   * (null : 1). Une ombre ajoutée ou retirée ajoute ou retire sa case au même
   * rang (ajouterScene, retirerScene).
   */
  const [placesOmbres, setPlacesOmbres] = createSignal<(number | null)[]>([]);
  const [echellesOmbres, setEchellesOmbres] = createSignal<(number | null)[]>([]);
  /** Ce qui est sur le ciel, ou part le redessiner : les ombres, leurs places, leurs tailles. */
  type OmbresDuCiel = { silhouettes: string[]; places: (number | null)[]; echelles: (number | null)[] };
  const [ombresCiel, setOmbresCiel] = createSignal<OmbresDuCiel>({ silhouettes: [], places: [], echelles: [] });
  const cleOmbres = (o: OmbresDuCiel) => `${o.silhouettes.join(",")}|${o.places.join(",")}|${o.echelles.join(",")}`;
  /*
   * Plus de bouton « Mettre sur mon ciel » (27/11, Alexandra : « pas de
   * bouton mettre sur mon ciel ça doit agir direct ») : chaque ajout, retrait,
   * déplacement ou changement de taille redessine, après 400 ms pour
   * regrouper les clics ; et pas tant qu'un doigt (ou la souris) tient encore
   * un curseur (01/12) : un redessin par geste.
   */
  let minuteurSilhouettes: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    const n = choixSilhouettes().length;
    const voulu: OmbresDuCiel = {
      silhouettes: [...choixSilhouettes()],
      places: parOmbre(placesOmbres(), n),
      echelles: parOmbre(echellesOmbres(), n),
    };
    clearTimeout(minuteurSilhouettes);
    if (cleOmbres(voulu) === cleOmbres(untrack(ombresCiel))) return;
    const poser = () => {
      if (doigtPose) minuteurSilhouettes = setTimeout(poser, 250);
      else if (cleOmbres(voulu) !== cleOmbres(untrack(ombresCiel))) setOmbresCiel(voulu);
    };
    minuteurSilhouettes = setTimeout(poser, 400);
  });
  onCleanup(() => clearTimeout(minuteurSilhouettes));

  /*
   * Les ombres se glissent sur l'aperçu, de gauche à droite seulement (01/12,
   * Alexandra : « glisser chaque ombre SUR SA LIGNE seulement : souris et
   * doigt, pas de haut ni de bas, chevauchement permis », « des repères
   * comme Canva », « au premier glisser, les autres ombres figées à leur
   * place »). Elles sont cuites dans l'image par le serveur : une poignée
   * invisible se pose sur la boîte de chacune, rendue par l'API avec le ciel
   * (boitesSilhouettes) ; pendant le geste, un fantôme la suit avec les
   * repères roses des autres affiches (calerPersonnage, packages/configurator :
   * centre de l'affiche, écarts égaux, milieu de deux voisines) ; au lâcher,
   * sa place part au serveur et le ciel se redessine. Les autres prennent
   * alors leur place du moment : plus rien ne bouge sous les yeux du client.
   */
  /** Les boîtes du ciel montré, si elles disent bien les ombres de la liste ; sinon un redessin arrive. */
  const boitesMontrees = (): BoiteOmbre[] | null => {
    const m = miseMontree();
    const b = m.boitesSilhouettes;
    if (!b?.length || !m.silhouettes || b.length !== m.silhouettes.length) return null;
    return m.silhouettes.join(",") === choixSilhouettes().join(",") ? b : null;
  };
  /**
   * L'ombre attend son redessin : sa place demandée n'est pas encore partie
   * pour le ciel montré, et se voit ailleurs que sur l'image (une ombre
   * seulement figée à sa place ne montre pas de fantôme).
   */
  const ombreEnAttente = (rang: number, b: BoiteOmbre): boolean => {
    const voulu = placesOmbres()[rang];
    if (typeof voulu !== "number") return false;
    const envoye = miseMontree().placesSilhouettes?.[rang];
    if (typeof envoye === "number" && Math.abs(voulu - envoye) < 1e-4) return false;
    return Math.abs(voulu - (b.x0 + b.x1) / 2) > 0.002;
  };
  /** Le milieu de chaque ombre tel qu'on le voit : sa place demandée, sinon celle de l'image. */
  const milieuxDesOmbres = (boites: readonly BoiteOmbre[]) =>
    boites.map((b, k) => placesOmbres()[k] ?? (b.x0 + b.x1) / 2);
  /** L'ombre prise et la place de son fantôme pendant le geste ; null hors du geste. */
  const [gesteOmbre, setGesteOmbre] = createSignal<{ rang: number; x: number } | null>(null);
  /**
   * Au lâcher : la place de l'ombre, et les AUTRES figées là où on les voit
   * (« au premier glisser, les autres ombres figées à leur place ») — sans
   * quoi le groupe se recentrerait sans elle et elles bougeraient toutes.
   */
  function poserOmbre(rang: number, x: number, milieux: readonly number[]) {
    const r4 = (v: number) => Math.round(v * 10000) / 10000;
    const n = choixSilhouettes().length;
    if (milieux.length !== n) return;
    setPlacesOmbres((l) => parOmbre(l, n).map((p, k) => (k === rang ? r4(x) : (p ?? r4(milieux[k]!)))));
  }
  function attraperOmbre(e: PointerEvent, rang: number) {
    const boites = boitesMontrees();
    const b = boites?.[rang];
    if (!boiteAffiche || !boites || !b || e.button > 0) return;
    const conteneur = boiteAffiche;
    const cadre = conteneur.getBoundingClientRect();
    if (cadre.width <= 0) return;
    e.preventDefault();
    const milieux = milieuxDesOmbres(boites);
    const demi = boites.map((x) => (x.x1 - x.x0) / 2);
    // Les autres ne bougent pas pendant le geste : leurs bords, mesurés une fois.
    const autres = boites.flatMap((_, k) => (k === rang ? [] : [[milieux[k]! - demi[k]!, milieux[k]! + demi[k]!] as const]));
    const moi = { versGauche: demi[rang]!, versDroite: demi[rang]! };
    // Gardée dans la feuille, comme l'API la pose.
    const garder = (x: number) => Math.min(1 - demi[rang]!, Math.max(demi[rang]!, x));
    // Les traits d'écart à mi-corps de l'ombre prise, comme sur les autres affiches.
    const yEcarts = b.y0 + (b.y1 - b.y0) * 0.62;
    const reperes = creerReperes(conteneur);
    const id = e.pointerId;
    const departX = e.clientX;
    let cible: number | null = null;
    let bouge = false;
    const poser = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      // Seul x suit le geste : les pieds restent sur la colline.
      const cale = calerPersonnage(garder(milieux[rang]! + (ev.clientX - departX) / cadre.width), moi, autres, cadre.width, cible);
      cible = cale.cible;
      reperes.montrer({ x: cale.centre ? 0.5 : null, y: null });
      reperes.montrerEcarts(cale.ecarts, yEcarts);
      bouge = true;
      setGesteOmbre({ rang, x: garder(cale.x) });
    };
    const selectionAvant = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    const nettoyer = () => {
      window.removeEventListener("pointermove", poser);
      window.removeEventListener("pointerup", finir);
      window.removeEventListener("pointercancel", annuler);
      window.removeEventListener("pointerdown", secondDoigt);
      document.body.style.userSelect = selectionAvant;
      reperes.effacer();
    };
    const finir = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      nettoyer();
      const g = gesteOmbre();
      setGesteOmbre(null);
      if (bouge && g) poserOmbre(rang, g.x, milieux);
    };
    const annuler = () => {
      nettoyer();
      setGesteOmbre(null);
    };
    // Un second doigt : c'est un pincement (taille des personnages), pas un glisser.
    const secondDoigt = (ev: PointerEvent) => {
      if (ev.pointerId !== id) annuler();
    };
    window.addEventListener("pointermove", poser);
    window.addEventListener("pointerup", finir);
    window.addEventListener("pointercancel", annuler);
    window.addEventListener("pointerdown", secondDoigt);
  }
  /** Au clavier : ← et → déplacent l'ombre (Maj : plus vite), redessinée un instant après. */
  let minuteurClavierOmbre: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(minuteurClavierOmbre));
  function clavierOmbre(e: KeyboardEvent, rang: number) {
    const pas = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const boites = boitesMontrees();
    const b = boites?.[rang];
    if (!pas || !boites || !b) return;
    e.preventDefault();
    const milieux = milieuxDesOmbres(boites);
    const demi = (b.x1 - b.x0) / 2;
    const g = gesteOmbre();
    const depart = g?.rang === rang ? g.x : milieux[rang]!;
    setGesteOmbre({ rang, x: Math.min(1 - demi, Math.max(demi, depart + pas * (e.shiftKey ? 0.05 : 0.01))) });
    clearTimeout(minuteurClavierOmbre);
    minuteurClavierOmbre = setTimeout(() => {
      const fin = gesteOmbre();
      setGesteOmbre(null);
      if (fin) poserOmbre(fin.rang, fin.x, milieux);
    }, 600);
  }
  function basculerAjout(id: string) {
    setAAjouter((liste) =>
      liste.includes(id) ? liste.filter((x) => x !== id) : [...liste, id],
    );
  }

  /**
   * Les personnages d'une création, s'il y en a. Une composition vide n'en
   * est pas une : jamais de muret sans personnage (décision du 20/11), ni à
   * l'écran ni au panier.
   */
  const compoDe = (id: string | null | undefined): CompositionIA | undefined => {
    const compo = id ? creations().find((c) => c.publicId === id)?.compo : undefined;
    return compo && Array.isArray(compo.personnages) && compo.personnages.length > 0
      ? compo
      : undefined;
  };
  /** Ceux de la création montrée, en portrait comme en paysage (03/12). */
  const compoMontree = () => compoDe(publicId());
  /** Pose (ou retire, sans personnage) la composition d'une création. */
  function poserCompo(id: string, compo: CompositionIA | null) {
    memoriserCreations(
      creations().map((c) => {
        if (c.publicId !== id) return c;
        const { compo: _ancienne, ...sansCompo } = c;
        return compo && compo.personnages.length > 0 ? { ...sansCompo, compo } : sansCompo;
      }),
    );
  }

  /*
   * Le cadrage de l'affiche créée, à l'étape 2 (06/12, Alexandra :
   * « l'ajustement doit se faire à l'étape 2 pour IA », option A) : les
   * clients déplacent et zooment l'image DÉJÀ CRÉÉE dans le format de
   * l'affiche, sans la recréer ni rien payer. L'aperçu suit en CSS seulement
   * (imageCadree) ; au passage au format ou au panier, POST /ia/recadrer
   * découpe l'image pleine côté serveur (versionAImprimer) et la ligne du
   * panier porte la nouvelle génération, sous la même forme qu'aujourd'hui.
   * Les textes et les personnages restent où ils sont : ils sont posés sur
   * l'affiche, pas sur l'image.
   */
  const [ajusterOuvert, setAjusterOuvert] = createSignal(false);
  /*
   * 07/12, Alexandra : « étape 2 on doit comprendre qu'on peut bouger le
   * canva » : en arrivant à « Votre affiche », le cadrage était OUVERT
   * d'office. 08/12 (« déplacer ou zoomer l'affiche doit être étape 1 en
   * fait ») : il n'est plus à l'étape 2 — ni bouton, ni ouverture d'office ;
   * il cadre la photo à l'étape 1, avant la création (photoCadree). Ce qui
   * suit reste pour les créations déjà cadrées ici avant le 08/12 : elles
   * partent au panier recadrées (versionAImprimer), comme avant.
   */
  const [recadrageEnCours, setRecadrageEnCours] = createSignal(false);
  /** Taille de l'aperçu chargé : mêmes proportions que l'image pleine (fabriquerApercu les garde). */
  const [tailleImage, setTailleImage] = createSignal<{ l: number; h: number } | null>(null);
  /** Le cadrage pendant un geste : écrit en mémoire seulement au lâcher. */
  const [cadrageVif, setCadrageVif] = createSignal<CadrageIA | null>(null);
  const cleDuCadrage = (c: CadrageIA, sens: "portrait" | "paysage") => `${c.x}|${c.y}|${c.zoom}|${sens}`;
  const creationMontree = () => creations().find((c) => c.publicId === publicId());
  const cadrageMontre = (): CadrageIA => cadrageVif() ?? creationMontree()?.cadrage ?? CADRAGE_DEPART;
  /** Pose (ou retire, s'il ne change rien) le cadrage d'une création. */
  function poserCadrage(id: string, cadrage: CadrageIA | null) {
    memoriserCreations(
      creations().map((c) => {
        if (c.publicId !== id) return c;
        const { cadrage: _ancien, ...sansCadrage } = c;
        return cadrage && !cadrageNeutre(cadrage) ? { ...sansCadrage, cadrage } : sansCadrage;
      }),
    );
  }
  /** Ramène un cadrage dans ses bornes, d'après l'image montrée. */
  function borner(c: CadrageIA): CadrageIA {
    const taille = tailleImage();
    return taille ? bornerCadrage(c, taille.l, taille.h, orientationApercu()) : CADRAGE_DEPART;
  }
  /** Change le cadrage de la création montrée ; `garder` : l'écrire en mémoire tout de suite. */
  function changerCadrage(c: CadrageIA, garder = true) {
    const id = publicId();
    if (!id) return;
    const borne = borner(c);
    if (garder) {
      setCadrageVif(null);
      poserCadrage(id, borne);
    } else setCadrageVif(borne);
  }
  /**
   * Ce qui part au panier pour une création : elle-même quand son cadrage ne
   * change rien (aucun appel), sinon sa version recadrée — réutilisée si le
   * même cadrage a déjà été appliqué, demandée au serveur sinon (gratuit).
   * null après un échec, dont la cause est posée.
   */
  async function versionAImprimer(
    id: string,
  ): Promise<{ publicId: string; apercuChemin: string | null } | null> {
    const c = creations().find((x) => x.publicId === id);
    const cad = c?.cadrage;
    if (!c || !cad || cadrageNeutre(cad))
      return { publicId: id, apercuChemin: c?.apercuChemin ?? (id === publicId() ? apercuChemin() : null) };
    const cle = cleDuCadrage(cad, c.sens);
    if (c.recadree?.cle === cle) return { publicId: c.recadree.publicId, apercuChemin: c.recadree.apercuChemin };
    // Déjà demandé (fermeture d'« Ajuster » puis « Continuer ») : la même réponse.
    const enRoute = recadragesEnRoute.get(`${id}|${cle}`);
    if (enRoute) return enRoute;
    const demande = recadrerMaintenant(id, c.sens, cad, cle);
    recadragesEnRoute.set(`${id}|${cle}`, demande);
    try {
      return await demande;
    } finally {
      recadragesEnRoute.delete(`${id}|${cle}`);
    }
  }
  const recadragesEnRoute = new Map<string, Promise<{ publicId: string; apercuChemin: string | null } | null>>();
  async function recadrerMaintenant(
    id: string,
    sens: "portrait" | "paysage",
    cad: CadrageIA,
    cle: string,
  ): Promise<{ publicId: string; apercuChemin: string | null } | null> {
    setRecadrageEnCours(true);
    try {
      const r = await recadrerAffiche({
        productId: props.product.id,
        cartId: getCartId(),
        publicId: id,
        cadrage: cad,
        orientation: sens,
      });
      memoriserCreations(
        creations().map((x) =>
          x.publicId === id ? { ...x, recadree: { cle, publicId: r.publicId, apercuChemin: r.apercu } } : x,
        ),
      );
      return { publicId: r.publicId, apercuChemin: r.apercu };
    } catch (e) {
      setEchec(causeDe(e));
      return null;
    } finally {
      setRecadrageEnCours(false);
    }
  }
  const appliquerRecadrage = () => {
    const id = publicId();
    return id ? versionAImprimer(id) : Promise.resolve(null);
  };
  /** L'identifiant dont ApercuPersonnages montre l'image : la version recadrée quand elle existe. */
  const idPourLApercu = (): string | null => {
    const c = creationMontree();
    const cad = c?.cadrage;
    if (c && cad && !cadrageNeutre(cad) && c.recadree?.cle === cleDuCadrage(cad, c.sens)) return c.recadree.publicId;
    return publicId();
  };
  /** Ferme « Ajuster » ; avec des personnages, le recadrage s'applique aussitôt (gratuit). */
  function fermerAjuster() {
    setAjusterOuvert(false);
    setCadrageVif(null);
    if (compoMontree() && !cadrageNeutre(creationMontree()?.cadrage)) void appliquerRecadrage();
  }

  /** Secondes écoulées : une attente muette laisse croire à un blocage. */
  const [secondes, setSecondes] = createSignal(0);
  let chrono: ReturnType<typeof setInterval> | undefined;
  function demarrerChrono() {
    setSecondes(0);
    clearInterval(chrono);
    chrono = setInterval(() => setSecondes((s) => s + 1), 1000);
  }
  function arreterChrono() {
    clearInterval(chrono);
    chrono = undefined;
  }

  const formats = () =>
    props.formats?.length
      ? props.formats
      : [{ format: "A4", priceCents: props.product.basePriceCents }];
  const [format, setFormat] = createSignal(
    props.formats?.[0]?.format ?? "A4",
  );
  const prixCourant = createMemo(
    () =>
      formats().find((f) => f.format === format())?.priceCents ??
      props.product.basePriceCents,
  );

  onCleanup(() => {
    arreterChrono();
    const url = photoLocale();
    if (url) URL.revokeObjectURL(url);
  });

  /** Message français de l'échec en cours. */
  const messageEchec = () => {
    switch (echec()) {
      case "indisponible":
        return tr("ia.err.indisponible");
      case "format":
        return tr("ia.err.format");
      case "trop_lourde":
        return tr("ia.err.trop_lourde");
      case "rafale":
        return tr("ia.err.rafale");
      // Trois essais par jour sur le site (27/11) ; la tablette du stand n'a
      // pas de limite.
      case "quota":
        return tr("ia.err.quota");
      case "plafond":
        return tr("ia.err.plafond");
      // Plus de crédit chez OpenAI (25/11). Jamais dit à la cliente (Alexandra :
      // « faut pas le dire au client ») : au stand, elle est invitée à voir le
      // vendeur ; sur le site, à réessayer plus tard. La boutique, elle, est
      // prévenue par courrier (alerterCreditEpuise, côté API).
      case "credit":
        return tr(props.stand ? "ia.err.credit_stand" : "ia.err.credit");
      case "generation":
        return tr("ia.err.generation");
      case "attente":
        return tr("ia.err.attente");
      // Le recadrage de l'étape 2 (06/12, POST /ia/recadrer).
      case "recadrage":
        return tr("ia.err.recadrage");
      case "inconnu":
        return tr("ia.err.inconnu");
      // Une affiche avec personnages que le panier refuse (20/11).
      case "ia_indisponible":
        return tr("ia.refus.indisponible");
      case "ia_autre_affiche":
        return tr("ia.refus.autre_affiche");
      case "ia_personnages_paysage":
        return tr("ia.refus.personnages_paysage");
      default:
        return null;
    }
  };

  /** Ramène une exception, quelle qu'elle soit, à une cause affichable. */
  function causeDe(e: unknown): EchecIA {
    return e instanceof ErreurIA ? e.code : "inconnu";
  }

  /**
   * Le sens que la photo suggère : en largeur, nettement plus large que haute,
   * elle donne une affiche en paysage. Lu sur l'image telle que le navigateur
   * l'affiche — la rotation d'une photo de téléphone (EXIF) comprise.
   */
  function sensDeLaPhoto(url: string): Promise<"portrait" | "paysage" | null> {
    return new Promise((resoudre) => {
      const img = new Image();
      img.onload = () =>
        resoudre(
          img.naturalWidth && img.naturalHeight
            ? img.naturalWidth > img.naturalHeight * 1.1
              ? "paysage"
              : "portrait"
            : null,
        );
      img.onerror = () => resoudre(null);
      img.src = url;
    });
  }

  /**
   * L'affiche photo qui propose le montage (01/12, AffichePhoto.tsx) — jamais
   * un ciel. Sans elle, la photo se choisit et se remplace comme avant.
   */
  const avecMontage = () => !!props.montage && !!props.onMontage && !modeCiel();
  /**
   * Combien de photos le téléphone peut envoyer (03/12, Alexandra : « ça
   * bloque la personne si elle veut mettre plusieurs photos ») : sur
   * l'affiche qui propose le montage, autant que le mur de photos en prend
   * (« ia.murPhotosMax », BO › Affiches IA ; 9 à défaut, comme
   * MurDePhotos.tsx) — dès la deuxième, le mur s'ouvre (photosChoisies).
   * Sans montage, une seule.
   */
  const [murMax, setMurMax] = createSignal(9);
  onMount(() => {
    if (!avecMontage()) return;
    lireCatalogueMur()
      .then((c) => {
        const m = Number(c.max);
        setMurMax(Number.isFinite(m) && m >= 2 ? Math.min(m, 9) : 9);
      })
      .catch(() => {});
  });
  /** Le même fichier, choisi une seconde fois : même nom, même poids, même date. */
  const memeFichier = (a: File, b: File) =>
    a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
  /**
   * La photo choisie qui compte pour le montage (01/12 au soir) : au cadrage,
   * envoyée, ou source de l'affiche montrée. Celle dont l'envoi a échoué ou a
   * été refusé ne compte pas : la suivante la remplace, comme avant, au lieu
   * de partir en montage avec elle.
   */
  // 03/12 : la photo ne part plus qu'à « Créer mon affiche » ; choisie, elle compte.
  const photoGardee = () => photoOriginale();
  /**
   * La zone de dépôt ramassée en une ligne, « Ajouter des photos » (01/12,
   * Alexandra : « faut que ça soit opti ui et ux ») : la photo gardée est dans
   * sa vignette juste au-dessus, la zone ne fait plus qu'en ajouter — et la
   * vignette, la zone et le relais du téléphone tiennent sur l'écran de la
   * tablette sans défiler. Pendant l'envoi de cette photo aussi (éteinte, et
   * le relais attend la fin de l'envoi) : la zone ne regrandit pas trois
   * secondes pour rapetisser aussitôt. Une photo dont l'envoi a échoué ne
   * compte pas (photoGardee) : la zone redevient celle d'une étape sans photo.
   */
  // 03/12 : avec ou sans montage — sans lui, la ligne dit « Changer de photo ».
  const zoneCompacte = () => !!nomPhoto() && !!photoGardee();
  /**
   * La zone de dépôt et le bouton fichier : partout sur le site ; au stand,
   * seulement en développement (03/12, Alexandra : « sur stand ça dégage en
   * prod (pas en test) ») — en ligne, la tablette n'a que le QR code.
   */
  const depotFichiers = () => !props.stand || import.meta.env.DEV;

  /**
   * Le relais du téléphone d'une fenêtre à l'autre (01/12, RelaisPhoto.tsx) :
   * celui du montage, repris une seule fois par le relais de cette fenêtre
   * (`reprise`) ; et de quoi passer le sien au montage (`passerLaMain`).
   */
  let relaisAReprendre = props.relaisDeDepart ?? null;
  let passerLeRelais: (() => RelaisTransmis | null) | undefined;
  /** Le relais qui part au montage : celui qui est ouvert ici, sinon celui du montage pas encore repris. */
  function relaisAPasser(): RelaisTransmis | undefined {
    const r = passerLeRelais?.() ?? relaisAReprendre;
    relaisAReprendre = null;
    return r ?? undefined;
  }

  /**
   * La photo de cette fenêtre telle que le téléphone la voit (02/12, séance
   * synchronisée) : celle de la vignette, du moment où elle arrive jusqu'à
   * sa croix — au cadrage, pendant son envoi, sous l'affiche créée.
   */
  const photosDeLaFenetre = (): File[] => {
    const f = photoOriginale();
    return f && nomPhoto() ? [f] : [];
  };

  /**
   * Le client a retiré des photos sur son téléphone (02/12) : si c'est celle
   * d'ici, elle part comme à sa croix (reprendreDepart) ; les affiches déjà
   * créées restent dans « Vos créations ».
   */
  function retireesDuTelephone(fichiers: File[]) {
    const f = photoOriginale();
    if (f && fichiers.includes(f)) reprendreDepart();
  }

  /**
   * (Ce qui suit valait jusqu'au 02/12 ; depuis, plusieurs photos ne font
   * plus le montage d'office, la fiche le propose : voir `proposition`.)
   *
   * Les photos qui arrivent — champ, glisser-déposer, téléphone (01/12) : sur
   * l'affiche photo qui propose le montage, plusieurs photos SONT un montage,
   * sa fenêtre prend le relais (AffichePhoto.tsx). Celle déjà choisie compte
   * depuis le 01/12 au soir (Alexandra : « permet juste d'en envoyer plus
   * qu'une ») : une de plus, et c'est un montage, elle en tête — elle ne se
   * remplace plus, elle se retire d'une croix. Rien n'est coupé à 7 : le
   * montage dit lui-même que les suivantes n'ont pas été ajoutées. Une seule
   * en tout : l'affiche IA. La liste est copiée AVANT que le champ soit remis
   * à zéro.
   *
   * Le montage se décide sur les seules photos d'un format accepté (01/12 au
   * soir) : un PDF glissé avec la photo choisie ne fait pas un montage d'une
   * photo, il passe par choisirPhoto, qui dit son refus et garde la photo.
   * Quand le montage part, la liste entière part avec : il dit lui-même
   * lesquelles il refuse. Le relais du téléphone, s'il est ouvert, suit au
   * montage au lieu de se fermer (relaisAPasser) — que la photo qui y fait
   * passer vienne du téléphone (01/12 au soir) ou du disque (01/12).
   *
   * `encore` (02/12) : les photos du téléphone encore en route, choisies
   * d'un coup avec celles-ci. Elles comptent déjà : plusieurs photos
   * choisies sur le téléphone font le montage dès la première arrivée, sans
   * passer par le cadre de l'affiche photo.
   */
  /*
   * 02/12 (Alexandra : « les autres ne l'autorisent pas ! ») : hors du style
   * « Mur de photos », l'affiche se fait avec UNE photo. Plusieurs ne font
   * plus le montage d'office : la fiche le PROPOSE (`proposition`, les photos
   * en attente de la réponse, celle d'ici d'abord). Oui : le style « Mur de
   * photos », avec toutes ; non : on garde la première.
   */
  const [proposition, setProposition] = createSignal<File[] | null>(null);

  function photosChoisies(liste: File[], encore = 0, duTelephone = false) {
    if (!avecMontage()) {
      const f = liste[0];
      // Une seule photo ici : les autres, arrivées avec elle du téléphone, ne
      // sont pas gardées — le téléphone le dit (02/12).
      liste.slice(1).forEach((x) => photoRefusee(x, "max"));
      if (f) void choisirPhoto(f);
      return;
    }
    const deja = photoGardee();
    // La photo déjà choisie, rechoisie, ne se double pas : seule, elle se
    // relance, comme avant.
    const nouvelles = deja ? liste.filter((f) => !memeFichier(f, deja)) : liste;
    const valables = nouvelles.filter((f) => !verifierFormatPhoto(f));
    /*
     * 03/12 (Alexandra : « si plusieurs photos, sélectionner automatiquement
     * mur de photos et passer en mur direct », « faut pas que ça bloque
     * quelqu'un », « pas trop de clics inutiles ») : plusieurs photos —
     * choisies d'un coup, ajoutées à celle d'ici, ou encore en route depuis
     * le téléphone (`encore`) — SONT le style « Mur de photos », sans
     * question : le montage s'ouvre avec toutes, celle d'ici en tête, et le
     * relais du téléphone le suit (relaisAPasser). Il dit lui-même lesquelles
     * il refuse (format, maximum du BO). Une seule : elle remplace celle
     * d'ici, comme avant.
     */
    setProposition(null);
    if ((deja ? 1 : 0) + valables.length + encore >= 2) {
      props.onMontage?.([...(deja ? [deja] : []), ...nouvelles], relaisAPasser());
      return;
    }
    const f = valables[0] ?? nouvelles[0] ?? liste[0];
    if (duTelephone) liste.filter((x) => x !== f).forEach((x) => photoRefusee(x, "max"));
    if (f) void choisirPhoto(f);
  }

  /** « Mur de photos », choisi dans les styles (02/12) : le montage, avec la photo d'ici s'il y en a une. */
  /** La carte « Mur de photos » de la liste des styles (02/12), posée en 2e. */
  const carteMur = () => (
    <Show when={avecMontage()}>
      <button
        type="button"
        aria-pressed={false}
        disabled={occupe()}
        onClick={choisirLeMur}
        class="ml-choix flex w-[8.5rem] shrink-0 snap-start flex-col border border-ink/15 text-left hover:border-ink/45 disabled:opacity-60 sm:w-[9.5rem]"
        data-style-mur
      >
        <VignetteMur />
        <span class="px-3 py-2.5 text-sm">{tr("ia.style_mur")}</span>
      </button>
    </Show>
  );
  function choisirLeMur() {
    if (occupe()) return;
    setRappelStyle(false);
    setProposition(null);
    props.onMontage?.(photosDeLaFenetre(), relaisAPasser());
  }

  /** La réponse à « faire un mur de photos ? » (02/12). */
  function repondreAuMur(oui: boolean) {
    const enAttente = proposition();
    setProposition(null);
    if (!enAttente?.length) return;
    if (oui) {
      props.onMontage?.(enAttente, relaisAPasser());
      return;
    }
    // Non : la première — celle d'ici si elle y était, sinon la première
    // d'un format accepté (un refusé le dit, comme toujours).
    const premiere = enAttente.find((f) => !verifierFormatPhoto(f)) ?? enAttente[0]!;
    if (premiere !== photoGardee()) void choisirPhoto(premiere);
  }

  /**
   * Une photo arrive — du disque, d'un glisser-déposer ou du téléphone.
   *
   * Elle part sur le serveur, mais la création, elle, attend TOUJOURS le
   * bouton « Créer mon affiche ». Elle partait autrefois d'elle-même quand la
   * boutique ne proposait pas de style : le client n'avait alors pas le temps
   * de choisir le sens de l'affiche, rangé juste sous la photo, et recevait un
   * portrait qu'il n'avait pas demandé — une création qui se paie. Le temps de
   * relire son style, son sens, de changer de photo ou d'ajouter une
   * précision, c'est lui qui décide.
   */
  async function choisirPhoto(fichier: File) {
    /*
     * On ne contrôle plus le POIDS ici : `envoyerPhoto` réduit la photo avant
     * de l'envoyer, et une photo de téléphone de 20 Mo devient 400 Ko. La
     * refuser ici reviendrait à refuser ce qui, une seconde plus tard, serait
     * parfaitement acceptable. Le format, lui, se vérifie toujours — un PDF
     * n'est pas une photo, et aucune réduction n'y changera rien.
     */
    // La photo n'attend plus le style (20/11) : elle s'envoie, et c'est
    // « Créer » qui le demande.
    const refus = verifierFormatPhoto(fichier);
    if (refus) {
      setEchec(refus);
      // Le refus se lit à l'étape de la photo (27/11), même quand elle
      // arrive du téléphone pendant qu'on regarde une autre étape.
      signalerEchec("source");
      return;
    }
    // Une photo choisie, ou arrivée du téléphone pendant qu'on regarde une
    // autre étape : on revient à l'étape 1, où elle se crée (27/11).
    allerA("source");
    const ancienne = photoLocale();
    if (ancienne) URL.revokeObjectURL(ancienne);
    const locale = URL.createObjectURL(fichier);
    setPhotoLocale(locale);
    setNomPhoto(fichier.name);
    // Le sens suit la photo tant que le client ne l'a pas choisi lui-même.
    if (!sensChoisiALaMain)
      void sensDeLaPhoto(locale).then((sens) => {
        if (sens && !sensChoisiALaMain && photoLocale() === locale) setOrientation(sens);
      });
    setEchec(null);
    setPublicId(null);
    setApercu(null);
    setApercuChemin(null);
    setChemin(null);
    // 03/12 : elle ne s'ouvre plus dans le cadre ; recadrée d'office au
    // centre, elle part avec la création (creerMonAffiche). 06/12 : le
    // cadrage se fait à l'étape 2, sur l'affiche créée.
    setPhotoOriginale(fichier);
    numeroPhoto++;
    cleEnvoyee = null;
    setModeCadrage("auto");
    setAjusterOuvert(false);
    // 08/12 : la photo arrive centrée dans l'aperçu, où elle se cadre tout de suite.
    setCadragePhoto(CADRAGE_DEPART);
    setCadragePhotoVif(null);
    setTaillePhoto(null);
    setCadrageDeLAffiche(null);
    cadrageEnvoye = null;
    setRappelPhoto(false);
  }

  /**
   * Ce qui part au serveur (03/12) : la photo entière si on l'a demandé,
   * sinon la partie centrale aux proportions de l'affiche. Une photo que le
   * navigateur ne sait pas découper part entière, comme avant. (06/12 : plus
   * de cadre fait à la main ici, Alexandra : « l'ajustement doit se faire à
   * l'étape 2 pour IA ».)
   */
  async function photoAEnvoyer(): Promise<{ fichier: File; entiere: boolean } | null> {
    const original = photoOriginale();
    if (!original) return null;
    if (modeCadrage() === "entiere") return { fichier: original, entiere: true };
    // 08/12 : la partie que montre l'aperçu, cadrée à l'étape 1 ; sans geste,
    // le centre, comme avant.
    const cadrage = cadragePhoto();
    const f = cadrageNeutre(cadrage)
      ? await recadrerAuCentre(original, orientation())
      : await recadrerSelonLeCadrage(original, orientation(), cadrage);
    return f ? { fichier: f, entiere: false } : { fichier: original, entiere: true };
  }

  /**
   * Découpe et envoie la photo (03/12, premier temps de « Créer mon
   * affiche ») : le chemin côté serveur, ou null après un échec, dit à
   * l'étape où il se lit. L'affiche déjà montrée reste à l'écran.
   */
  async function envoyerLaPhoto(): Promise<string | null> {
    setEchec(null);
    setEtape("envoi");
    demarrerChrono();
    try {
      const cadrage = cleCadragePhoto();
      const choix = await photoAEnvoyer();
      if (!choix) throw new ErreurIA("inconnu");
      const cle = cleActuelle();
      // Déjà ramenée à 2048 px et en JPEG quand elle est recadrée : pas de
      // seconde compression.
      const distant = await envoyerPhoto(choix.fichier, !choix.entiere);
      setChemin(distant);
      cleEnvoyee = cle;
      cadrageEnvoye = cadrage;
      return distant;
    } catch (e) {
      setEchec(causeDe(e));
      setEtape(apercu() ? "pret" : "depot");
      signalerEchec(apercu() ? "affiche" : "source");
      return null;
    } finally {
      arreterChrono();
    }
  }

  /**
   * « Créer mon affiche » (03/12, Alexandra : « en un appui, le découpage +
   * l'envoi + la création ») : le style d'abord (le rappel l'amène), la
   * photo ensuite (sur le site, le choix du fichier s'ouvre ; au stand, le
   * QR code se montre), puis l'étape « Votre affiche », qui attend avec le
   * client. La photo déjà envoyée telle quelle ne repart pas.
   */
  async function creerMonAffiche() {
    if (occupe()) return;
    if (styleManquant()) {
      rappelerLeStyle();
      return;
    }
    if (!photoOriginale()) {
      if (depotFichiers()) champFichier?.click();
      else {
        setRappelPhoto(true);
        requestAnimationFrame(() => boiteRelais?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
      }
      return;
    }
    const dejaEnvoyee = !!chemin() && cleEnvoyee === cleActuelle();
    if (!dejaEnvoyee) setEtape("envoi");
    allerA("affiche", true);
    const source = dejaEnvoyee ? chemin() : await envoyerLaPhoto();
    if (source) await lancerGeneration(source);
  }

  /**
   * « Une autre version » (03/12) : la même photo, telle qu'envoyée — celle
   * de la création revue, ou celle d'ici si rien n'a changé ; sinon, comme
   * « Créer mon affiche ».
   */
  function autreVersion() {
    if (occupe()) return;
    if (styleManquant()) {
      rappelerLeStyle();
      return;
    }
    setAjusterOuvert(false);
    const source = chemin();
    if (source && (cleEnvoyee === "creation" || !photoOriginale() || cleEnvoyee === cleActuelle()))
      void lancerGeneration(source);
    else void creerMonAffiche();
  }

  /**
   * « Une autre version », sans compte d'essais : plus de limite par jour
   * (03/12, Alexandra : « il faut pas de garde fou là dessus »).
   */
  const libelleAutreVersion = () => tr("ia.autre_version");

  /** Lance (ou relance) une génération sur la photo déjà envoyée. */
  async function lancerGeneration(cheminPhoto?: string) {
    const source = cheminPhoto ?? chemin();
    // Jamais de génération sans le style quand la boutique en propose : le
    // bouton est éteint, ceci garde la règle si un autre chemin y menait.
    if (!source || styleManquant()) return;
    setEchec(null);
    setAjusterOuvert(false);
    setEtape("generation");
    demarrerChrono();
    // Le sens demandé À CE MOMENT : s'il change pendant la génération,
    // l'aperçu garde celui dans lequel il a été fabriqué.
    const sens = orientation();
    // « Générer une autre version » reprend les personnages de la création
    // montrée, si la nouvelle est dans le même sens (décision du 20/11 ; le
    // paysage aussi depuis le 03/12) : c'est gratuit, et ils se retirent d'un
    // geste. Leurs places ne dépendent pas de l'image, seulement du sens de
    // la feuille : elles valent telles quelles sur la nouvelle.
    const compoAReprendre = sens === orientationApercu() ? compoDe(publicId()) : undefined;
    try {
      const gen = await genererAffiche({
        productId: props.product.id,
        photo: source,
        cartId: getCartId(),
        precision: precision(),
        promptId: styleChoisi(),
        orientation: sens,
      });
      const url = apercuAbsolu(gen.apercuUrl);
      // « en_cours » : l'image n'existe pas encore, on attend qu'elle réponde.
      const prete = gen.status === "prete" ? url : await attendreApercu(url);
      setPublicId(gen.publicId);
      setApercuChemin(gen.apercuUrl);
      setOrientationApercu(sens);
      setApercu(prete);
      setEtape("pret");
      setDejaCreee(true);
      // Le cadrage de la photo d'où elle vient (08/12), sauf si c'est celle
      // d'une création revue.
      setCadrageDeLAffiche(cleEnvoyee === "creation" ? null : cadrageEnvoye);
      // Elle rejoint les précédentes au lieu de les effacer.
      memoriserCreations([
        ...creations().filter((c) => c.publicId !== gen.publicId),
        {
          publicId: gen.publicId,
          apercuChemin: gen.apercuUrl,
          apercu: prete,
          sens,
          source,
          ...(compoAReprendre ? { compo: compoAReprendre } : {}),
        },
      ]);
      // L'affiche est là, à l'étape « Votre affiche » (03/12) : « Une autre
      // version » et « Continuer ».
    } catch (e) {
      setEchec(causeDe(e));
      // On garde la photo ET l'affiche déjà obtenue : un essai raté ne doit
      // ni effacer l'aperçu retenu, ni obliger à rechoisir le fichier.
      setEtape(apercu() ? "pret" : "depot");
      // Les trois essais du jour, une création qui n'aboutit pas… : le
      // message est sous ce qui relance — « Une autre version » quand une
      // affiche est là, sinon « Créer mon affiche » (03/12).
      signalerEchec(apercu() ? "affiche" : "source");
    } finally {
      arreterChrono();
    }
  }

  function reprendreDepart() {
    const url = photoLocale();
    if (url) URL.revokeObjectURL(url);
    setPhotoLocale(null);
    setNomPhoto(null);
    setChemin(null);
    // Le cadrage de l'étape 2 en cours se ferme avec la photo (06/12).
    setAjusterOuvert(false);
    setPhotoOriginale(null);
    setModeCadrage("auto");
    // Celui de l'étape 1 repart du centre (08/12).
    setCadragePhoto(CADRAGE_DEPART);
    setCadragePhotoVif(null);
    setTaillePhoto(null);
    setCadrageDeLAffiche(null);
    cadrageEnvoye = null;
    cleEnvoyee = null;
    setPublicId(null);
    setApercu(null);
    setApercuChemin(null);
    setEchec(null);
    setEtape("depot");
    // « Recommencer » ramène à l'étape 1, où tout repart (27/11).
    allerA("source");
  }

  /**
   * Les affiches qui partiront au panier : celles qu'on a cochées, dans
   * l'ordre où elles ont été créées ; sans coche, celle qu'on regarde.
   */
  const affichesAAjouter = (): { publicId: string; apercuChemin: string | null; sens: "portrait" | "paysage" }[] => {
    const cochees = creations().filter((c) => aAjouter().includes(c.publicId));
    if (cochees.length) return cochees;
    const id = publicId();
    return id ? [{ publicId: id, apercuChemin: apercuChemin(), sens: orientationApercu() }] : [];
  };

  /** Les affiches déjà parties au panier pendant cet ajout (voir plus bas). */
  const dejaAuPanier = new Set<string>();

  async function ajouterAuPanier() {
    const affiches = affichesAAjouter();
    if (!affiches.length || ajout()) return;
    setAjout(true);
    setEchec(null);
    try {
      // Rouverte depuis le panier : on remplace SA ligne par l'affiche montrée.
      const ligne = ligneModifiee();
      if (ligne != null) {
        const id = publicId();
        if (id) {
          // 06/12 : recadrée à l'étape 2, c'est sa version recadrée qui part.
          const v = await versionAImprimer(id);
          if (!v) throw new ErreurIA("recadrage");
          await ajouterUneAffiche(
            { publicId: v.publicId, apercuChemin: v.apercuChemin, sens: orientationApercu(), creation: id },
            ligne,
          );
        }
        window.location.href = versLePanier(
          lien(props.langue ?? LANGUE_DEFAUT, "/commande"),
          lien(props.langue ?? LANGUE_DEFAUT, "/panier"),
        );
        return;
      }
      // Les mêmes textes, le même format et le même nombre d'exemplaires pour
      // chacune : c'est le réglage qu'on voit à l'écran au moment d'ajouter.
      // L'une après l'autre, pour que le panier les garde dans cet ordre ; si
      // le réseau lâche au milieu, un nouvel essai ne remet pas en double
      // celles qui sont déjà passées.
      for (const a of affiches) {
        if (dejaAuPanier.has(a.publicId)) continue;
        // 06/12 : la version recadrée à l'étape 2, s'il y en a une (gratuite,
        // réutilisée si le même cadrage a déjà été appliqué). dejaAuPanier
        // garde l'identifiant de la création d'origine.
        const v = await versionAImprimer(a.publicId);
        if (!v) throw new ErreurIA("recadrage");
        await ajouterUneAffiche({ publicId: v.publicId, apercuChemin: v.apercuChemin, sens: a.sens, creation: a.publicId });
        dejaAuPanier.add(a.publicId);
      }
      window.location.href = versLePanier(
        lien(props.langue ?? LANGUE_DEFAUT, "/commande"),
        lien(props.langue ?? LANGUE_DEFAUT, "/panier"),
      );
    } catch (e) {
      // Une affiche avec personnages refusée par le serveur (20/11) reçoit
      // sa phrase ; toute autre panne, le message d'avant.
      // Le recadrage refusé, une rafale (06/12) : leur propre phrase.
      setEchec(refusDuPanier(e) ?? (e instanceof ErreurIA ? e.code : "inconnu"));
      // À l'étape du format, sous « Ajouter au panier » (27/11).
      signalerEchec("format");
      setAjout(false);
    }
  }

  /** Une ligne de panier pour UNE affiche obtenue. */
  async function ajouterUneAffiche(
    a: {
      publicId: string;
      apercuChemin: string | null;
      sens: "portrait" | "paysage";
      /** La création d'origine quand `publicId` est sa version recadrée (06/12). */
      creation?: string;
    },
    /** Rouverte depuis le panier (27/11 au soir) : la ligne à remplacer. */
    ligneAModifier?: number,
  ) {
    // Les personnages de CETTE création (20/11), en portrait comme en paysage
    // (03/12 ; le serveur y pose alors le muret étiré, decor-paysage.ts).
    // Sans eux, la ligne est exactement celle d'avant, au caractère près :
    // vue de face, aucun personnage, aucun décor.
    const compo = compoDe(a.creation ?? a.publicId) ?? null;
    const config: PosterConfig = {
      schemaVersion: 1,
      productId: props.product.id,
      format: format() === "A3" ? "A3" : "A4",
      ...(a.sens === "paysage" ? { orientation: "paysage" as const } : {}),
      view: compo ? compo.vue : "front",
      // Le muret, de dos seulement, et jamais sans personnage : c'est le
      // décor que le fichier d'impression pose derrière eux.
      ...(compo && compo.vue === "back" && compo.decor ? { foregroundUrl: compo.decor } : {}),
      // Compacte, sans trou : l'API refuse une entrée vide au milieu, et
      // le rendu ne lit de toute façon que la suite des lignes remplies.
      texts: {
        lines: lignesAffichees().map(
          (l): TextBlock => ({
            value: l.value.trim(),
            font: l.font,
            color: couleur(),
            // Petit ou grand seulement : « moyen » n'écrit rien (27/11).
            ...(l.taille && l.taille !== "m" ? { taille: l.taille } : {}),
            ...(typeof l.x === "number" && typeof l.y === "number"
              ? { x: l.x, y: l.y }
              : {}),
          }),
        ),
      },
      // Tels que le module les a rendus : places, échelles, tenues,
      // couleurs. Le fichier d'impression les pose à ces places-là.
      characters: compo ? compo.personnages : [],
      // C'est CE champ qui rattache la ligne à la génération retenue : le
      // serveur y retrouve le fichier sans filigrane à imprimer une fois la
      // commande payée.
      aiPublicId: a.publicId,
      // Avec personnages, l'adresse de l'aperçu telle que le serveur la
      // contrôle (20/11) ; sans, celle d'avant, inchangée.
      aiApercuUrl: compo ? `/ia/apercu/${a.publicId}` : (a.apercuChemin ?? undefined),
    };
    if (ligneAModifier != null) {
      // La même ligne, revalidée (27/11 au soir, Alexandra : « la modifier
      // pour la revalider et la remettre modifiée ») : le serveur la
      // recontrôle comme à l'ajout.
      await browserApi.updateCartItem(getCartId(), ligneAModifier, {
        config,
        unitPriceCents: prixCourant(),
        quantity: quantite(),
        langue: props.langue ?? LANGUE_DEFAUT,
      });
      return;
    }
    await browserApi.addCartItem(getCartId(), {
      productId: props.product.id,
      unitPriceCents: prixCourant(),
      quantity: quantite(),
      title: props.product.name,
      config,
      langue: props.langue ?? LANGUE_DEFAUT,
    });
  }

  let champFichier: HTMLInputElement | undefined;
  /** Le relais du téléphone (03/12) : au stand, « Créer » sans photo l'amène en vue. */
  let boiteRelais: HTMLDivElement | undefined;

  const occupe = () => etape() === "envoi" || etape() === "generation";

  /**
   * L'outil vit dans une MODALE, comme le configurateur des autres affiches :
   * la fiche produit garde sa mise en page (galerie, titre, prix, formats), un
   * seul bouton « Personnaliser », et tout le travail se fait par-dessus.
   * Même coquille CSS (.ml-modal-*), même verrou du défilement, même touche
   * Échap — le client ne doit pas sentir qu'il change de produit.
   */
  const [ouverte, setOuverte] = createSignal(false);
  function verrouillerDefilement(verrou: boolean) {
    document.body.style.overflow = verrou ? "hidden" : "";
  }
  function ouvrir() {
    setOuverte(true);
    verrouillerDefilement(true);
  }
  function fermer() {
    // Une génération en cours continue côté serveur : on ne la perd pas, on
    // ferme juste la fenêtre ; rouvrir retrouve l'état tel quel.
    setOuverte(false);
    verrouillerDefilement(false);
  }
  function surTouche(e: KeyboardEvent) {
    if (e.key !== "Escape" || !ouverte()) return;
    // Pendant la composition des personnages, Échap vaut « Retour » (20/11) :
    // il ramène à l'affiche sans rien garder, et ne ferme pas la fenêtre.
    if (composer()) {
      fermerComposition();
      return;
    }
    fermer();
  }
  onMount(() => {
    window.addEventListener("keydown", surTouche);
    // Retour du montage (01/12) : la fenêtre est déjà ouverte.
    const photo = props.photoDeDepart;
    if (props.ouvrirDEmblee || photo) ouvrir();
    // Avec sa seule photo qui reste (01/12 au soir) : elle arrive comme si le
    // client venait de la choisir — le cadre s'ouvre, puis elle part au
    // serveur ; le style, lui, ne se demande qu'à « Créer mon affiche », et
    // aucune création ne part sans ce bouton.
    if (photo) void choisirPhoto(photo);
  });
  onCleanup(() => {
    window.removeEventListener("keydown", surTouche);
    verrouillerDefilement(false);
  });

  /* ------------------------------------------------------------------------
   * Les personnages (20/11 : « faut pouvoir ajouter personnages et murets si
   * les gens veulent pour les images à partir de leurs photos ! »).
   *
   * La composition se fait dans la même fenêtre : l'écran de l'affiche est
   * masqué — pas démonté : ses calques de texte et le relais de photo restent
   * tels quels —, et le module de personnalisation prend sa place, sur sa
   * seule étape « Personnages » (PersonnagesIA.tsx). « Retour », Échap et la
   * croix ramènent à l'affiche sans rien garder ; un clic à côté de la
   * fenêtre ne fait rien, comme sur les affiches personnalisables.
   * ---------------------------------------------------------------------- */

  /**
   * La composition en cours : la création qui reçoit les personnages, la vue
   * choisie et les personnages de départ (ceux de « Modifier »). Null hors
   * composition.
   */
  const [composer, setComposer] = createSignal<{
    publicId: string;
    vue: "back" | "front";
    personnages: Character[];
  } | null>(null);
  /** La boîte qui défile dans la fenêtre : on y retrouve sa place au retour. */
  let corpsModale: HTMLDivElement | undefined;
  let hautAvantComposition = 0;

  /*
   * Une entrée d'historique pendant la composition : sur la tablette, le
   * geste « retour » d'Android quitterait sinon la fiche, et l'affiche en
   * cours avec elle. Il ne fait que « Retour ». Même procédé que la fenêtre
   * des affiches personnalisables (ProductConfigurator.tsx).
   */
  const MARQUE_COMPOSITION = "mlPersoIA";
  const entreeComposition = () =>
    typeof history !== "undefined" &&
    Boolean((history.state as Record<string, unknown> | null)?.[MARQUE_COMPOSITION]);
  /**
   * Les reculs dans l'historique que fermerComposition a demandés et dont
   * l'événement n'est pas encore arrivé : ceux-là ne sont pas un geste du
   * client, surPopstate les laisse passer.
   */
  let reculsAttendus = 0;

  /**
   * Ouvre la composition sur la création montrée : « Assis sur le muret »
   * (vue de dos), « Debout, de face », ou « Modifier » (la même vue, ses
   * personnages). Jamais pendant une création ou un ajout. En paysage aussi
   * depuis le 03/12.
   */
  function ouvrirComposition(vue: "back" | "front") {
    const id = publicId();
    if (!id || occupe() || ajout() || composer()) return;
    const deja = compoDe(id);
    hautAvantComposition = corpsModale?.scrollTop ?? 0;
    setComposer({
      publicId: id,
      vue,
      personnages: deja && deja.vue === vue ? deja.personnages : [],
    });
    corpsModale?.scrollTo({ top: 0 });
    // Le second coup d'un double appui tomberait sur le module, qui vient de
    // prendre la place des boutons.
    avalerLesClicsUnInstant();
    if (!entreeComposition())
      history.pushState(
        { ...((history.state as object | null) ?? {}), [MARQUE_COMPOSITION]: true },
        "",
      );
  }

  /**
   * Referme la composition — « Retour », Échap, la croix, le geste retour du
   * téléphone, ou après « Valider ». L'écran de l'affiche revient où on
   * l'avait laissé, sur le bloc des personnages.
   */
  function fermerComposition() {
    if (!composer()) return;
    setComposer(null);
    // L'entrée posée à l'ouverture s'en va avec elle : le geste retour
    // suivant ramène à la page d'avant, comme sans composition.
    if (entreeComposition()) {
      reculsAttendus++;
      history.back();
    }
    avalerLesClicsUnInstant();
    const haut = hautAvantComposition;
    requestAnimationFrame(() => corpsModale?.scrollTo({ top: haut }));
  }

  /**
   * Un double appui sur « Valider les personnages » (au doigt, sur la
   * tablette) tomberait, au second coup, sur ce qui revient à sa place sous
   * le doigt : « Ajouter au panier », ou « Générer une autre version » — une
   * création payée que personne n'a demandée. Les clics du court instant qui
   * suit l'ouverture ou la fermeture de la composition sont donc avalés.
   */
  function avalerLesClicsUnInstant() {
    const avaler = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };
    window.addEventListener("click", avaler, true);
    window.setTimeout(() => window.removeEventListener("click", avaler, true), 400);
  }

  /** « Valider les personnages » : la composition rejoint SA création. */
  function validerComposition(compo: CompositionIA) {
    const encours = composer();
    if (!encours) return;
    // Validée sans personnage, elle n'existe plus : c'est « Retirer ».
    poserCompo(encours.publicId, compo);
    // Un refus du panier visait peut-être les personnages d'avant.
    setEchec(null);
    fermerComposition();
  }

  /** « Retirer » : la création repart sans personnage ni muret. */
  function retirerComposition() {
    const id = publicId();
    if (!id || occupe() || ajout()) return;
    poserCompo(id, null);
    setEchec(null);
  }

  function surPopstate() {
    if (reculsAttendus > 0) {
      reculsAttendus--;
      return;
    }
    // Le geste retour du téléphone pendant la composition : comme « Retour ».
    if (composer() && !entreeComposition()) fermerComposition();
  }
  onMount(() => {
    window.addEventListener("popstate", surPopstate);
    // Une marque retrouvée au chargement (page rechargée en pleine
    // composition) : on la retire, sinon la prochaine fermeture reculerait
    // d'une page de trop.
    if (entreeComposition()) {
      const reste = { ...(history.state as Record<string, unknown>) };
      delete reste[MARQUE_COMPOSITION];
      history.replaceState(reste, "");
    }
  });
  onCleanup(() => window.removeEventListener("popstate", surPopstate));

  /** « 3 personnages, assis sur le muret » : leur nombre, puis la vue. */
  const resumeCompo = (compo: CompositionIA): string => {
    const n = compo.personnages.length;
    return tr("ia.perso.resume")
      .replace("{nombre}", () => `${n} ${n > 1 ? tr("panier.personnages") : tr("panier.personnage")}`)
      .replace("{vue}", () =>
        tr(compo.vue === "back" ? "ia.perso.resume_muret" : "ia.perso.resume_face"),
      );
  };

  /**
   * Le module des personnages et leur bibliothèque, demandés au repos dès la
   * première création prête : sur la tablette du stand, en 4G, la première
   * ouverture attendait sinon tout cela d'un coup. Une seule fois ; un échec
   * se rattrape à l'ouverture.
   */
  let personnagesDemandes = false;
  createEffect(() => {
    if (etape() !== "pret" || personnagesDemandes) return;
    personnagesDemandes = true;
    const auRepos =
      window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 2000));
    auRepos(() => {
      void chargerPersonnages()
        .then((m) => m.chargerBibliotheque(props.langue))
        .catch(() => {});
    });
  });

  /**
   * Le relais du téléphone sur le site (21/11, Alexandra : « le module de QR
   * code […] sur le site classique aussi ») : seulement sur un écran d'au
   * moins 768 px de large, un ordinateur ou une tablette. Sur un téléphone,
   * la photo se choisit directement — un QR code à scanner avec le téléphone
   * même qui l'affiche n'aurait pas de sens. Un téléphone tourné à
   * l'horizontale dépasse pourtant 768 px : il se reconnaît à son écran
   * tactile de moins de 600 px de petit côté.
   *
   * Suivi en direct : une fenêtre rétrécie sous 768 px retire le relais, qui
   * se ferme alors comme à « Annuler ». Au stand, rien de tout cela n'est lu :
   * le relais y est toujours là, comme avant.
   */
  const largeurRelais = window.matchMedia("(min-width: 768px)");
  const estGrandEcran = () =>
    largeurRelais.matches &&
    !(
      window.matchMedia("(pointer: coarse)").matches &&
      Math.min(window.screen.width, window.screen.height) < 600
    );
  const [grandEcran, setGrandEcran] = createSignal(estGrandEcran());
  const suivreLargeur = () => setGrandEcran(estGrandEcran());
  largeurRelais.addEventListener("change", suivreLargeur);
  onCleanup(() => largeurRelais.removeEventListener("change", suivreLargeur));

  /** L'image seule dans le grand aperçu : sans personnage, ou en les attendant. */
  const imageApercu = () => (
    <img
      src={apercu()!}
      alt={tr("ia.apercu_alt")}
      class="absolute inset-0 h-full w-full object-contain"
      onLoad={(e) => setTailleImage({ l: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
    />
  );

  /**
   * L'image cadrée dans l'affiche (06/12, Alexandra : « l'ajustement doit se
   * faire à l'étape 2 pour IA ») : posée en pourcentages de l'aperçu d'après
   * le cadrage (CSS seulement, aucun appel), sans bord vide — c'est ce que
   * l'impression gardera. « Ajuster » ouvert, on la fait glisser au doigt ou
   * à la souris, on la zoome en pinçant, à la molette ou au clavier. Les
   * calques de texte restent au-dessus : glisser une ligne la déplace, elle.
   */
  const imageCadree = () => {
    let boite: HTMLDivElement | undefined;
    const pointeurs = new Map<number, { x: number; y: number }>();
    let depart: { cadrage: CadrageIA; ecart: number } | null = null;
    const visible = () => {
      const taille = tailleImage();
      return taille ? visibleALUn(taille.l, taille.h, orientationApercu()) : { fw: 1, fh: 1 };
    };
    const style = (): JSX.CSSProperties => {
      const c = cadrageMontre();
      const { fw, fh } = visible();
      const largeur = (100 * c.zoom) / fw;
      const hauteur = (100 * c.zoom) / fh;
      return {
        position: "absolute",
        width: `${largeur}%`,
        height: `${hauteur}%`,
        left: `${50 - c.x * largeur}%`,
        top: `${50 - c.y * hauteur}%`,
        "max-width": "none",
        "user-select": "none",
        "-webkit-user-drag": "none",
      };
    };
    const ecartDesDoigts = () => {
      const [a, b] = [...pointeurs.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const zoomer = (facteur: number, garder = true) => {
      const c = cadrageMontre();
      changerCadrage({ ...c, zoom: c.zoom * facteur }, garder);
    };
    const deplacer = (dx: number, dy: number) => {
      const c = cadrageMontre();
      changerCadrage({ ...c, x: c.x + dx, y: c.y + dy });
    };
    return (
      <div
        ref={(el) => {
          boite = el;
          el.addEventListener(
            "wheel",
            (e) => {
              if (!ajusterOuvert()) return;
              e.preventDefault();
              zoomer(Math.exp(-e.deltaY * 0.0015));
            },
            { passive: false },
          );
        }}
        class="absolute inset-0 overflow-hidden"
        data-image-cadree
        tabIndex={ajusterOuvert() ? 0 : -1}
        role={ajusterOuvert() ? "group" : undefined}
        aria-label={ajusterOuvert() ? tr("ia.ajuster.cadre") : undefined}
        style={{
          "touch-action": ajusterOuvert() ? "none" : undefined,
          cursor: ajusterOuvert() ? "grab" : undefined,
        }}
        onPointerDown={(e) => {
          if (!ajusterOuvert()) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          depart = pointeurs.size === 2 ? { cadrage: cadrageMontre(), ecart: ecartDesDoigts() } : null;
        }}
        onPointerMove={(e) => {
          const avant = pointeurs.get(e.pointerId);
          if (!ajusterOuvert() || !avant || !boite) return;
          pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const c = cadrageMontre();
          if (pointeurs.size >= 2) {
            // Deux doigts : le pincement zoome, autour du centre gardé.
            if (depart && depart.ecart > 0)
              changerCadrage({ ...c, zoom: depart.cadrage.zoom * (ecartDesDoigts() / depart.ecart) }, false);
            return;
          }
          const r = boite.getBoundingClientRect();
          const { fw, fh } = visible();
          const dx = e.clientX - avant.x;
          const dy = e.clientY - avant.y;
          // L'image suit le doigt : le centre gardé part dans l'autre sens.
          changerCadrage(
            {
              ...c,
              x: c.x - dx / ((r.width * c.zoom) / fw || 1),
              y: c.y - dy / ((r.height * c.zoom) / fh || 1),
            },
            false,
          );
        }}
        onPointerUp={(e) => {
          if (!pointeurs.delete(e.pointerId)) return;
          depart = null;
          // Écrit en mémoire au lâcher seulement.
          if (!pointeurs.size) changerCadrage(cadrageMontre());
        }}
        onPointerCancel={(e) => {
          if (!pointeurs.delete(e.pointerId)) return;
          depart = null;
          if (!pointeurs.size) changerCadrage(cadrageMontre());
        }}
        onKeyDown={(e) => {
          if (!ajusterOuvert()) return;
          const c = cadrageMontre();
          const pas = 0.02 / c.zoom;
          if (e.key === "ArrowLeft") deplacer(pas, 0);
          else if (e.key === "ArrowRight") deplacer(-pas, 0);
          else if (e.key === "ArrowUp") deplacer(0, pas);
          else if (e.key === "ArrowDown") deplacer(0, -pas);
          else if (e.key === "+" || e.key === "=") zoomer(1.1);
          else if (e.key === "-" || e.key === "_") zoomer(1 / 1.1);
          else return;
          e.preventDefault();
        }}
      >
        <img
          src={apercu()!}
          alt={tr("ia.apercu_alt")}
          draggable={false}
          style={style()}
          onLoad={(e) => setTailleImage({ l: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
      </div>
    );
  };
  /** L'image cadrée remplace l'image entière : « Ajuster » ouvert, ou un cadrage posé. */
  // Un mémo : il ne prévient que si la réponse change, et l'image ne se
  // recrée donc pas à chaque mouvement du doigt.
  const montrerImageCadree = createMemo(
    () => !modeCiel() && (ajusterOuvert() || !cadrageNeutre(cadrageMontre())),
  );

  /**
   * La photo cadrée dans l'aperçu, à l'étape 1 (08/12, Alexandra : « déplacer
   * ou zoomer l'affiche doit être étape 1 en fait ») : les gestes de
   * l'ancien cadrage de l'étape 2 (imageCadree), mais sur la photo, avant la
   * création. Posée en pourcentages de l'aperçu d'après cadragePhoto, sans
   * bord vide : ce qu'on voit est ce qui part à la création (photoAEnvoyer,
   * recadrerSelonLeCadrage). À l'étape 1, elle se glisse au doigt ou à la
   * souris, se zoome en pinçant, à la molette ou au clavier ; ailleurs
   * (l'attente de la création), elle reste pâle et immobile, comme avant.
   */
  const photoCadree = () => {
    let boite: HTMLDivElement | undefined;
    const pointeurs = new Map<number, { x: number; y: number }>();
    let depart: { cadrage: CadrageIA; ecart: number } | null = null;
    const visible = () => {
      const taille = taillePhoto();
      return taille ? visibleALUn(taille.l, taille.h, orientation()) : { fw: 1, fh: 1 };
    };
    const style = (): JSX.CSSProperties => {
      // Pas encore mesurée : la photo couvre l'aperçu, centrée, comme avant.
      if (!taillePhoto())
        return { position: "absolute", inset: "0", width: "100%", height: "100%", "object-fit": "cover" };
      const c = cadragePhotoMontre();
      const { fw, fh } = visible();
      const largeur = (100 * c.zoom) / fw;
      const hauteur = (100 * c.zoom) / fh;
      return {
        position: "absolute",
        width: `${largeur}%`,
        height: `${hauteur}%`,
        left: `${50 - c.x * largeur}%`,
        top: `${50 - c.y * hauteur}%`,
        "max-width": "none",
        "user-select": "none",
        "-webkit-user-drag": "none",
      };
    };
    const ecartDesDoigts = () => {
      const [a, b] = [...pointeurs.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const zoomer = (facteur: number, garder = true) => {
      const c = cadragePhotoMontre();
      changerCadragePhoto({ ...c, zoom: c.zoom * facteur }, garder);
    };
    const deplacer = (dx: number, dy: number) => {
      const c = cadragePhotoMontre();
      changerCadragePhoto({ ...c, x: c.x + dx, y: c.y + dy });
    };
    return (
      <div
        ref={(el) => {
          boite = el;
          el.addEventListener(
            "wheel",
            (e) => {
              if (!cadrerPhotoOuvert()) return;
              e.preventDefault();
              zoomer(Math.exp(-e.deltaY * 0.0015));
            },
            { passive: false },
          );
        }}
        class="absolute inset-0 overflow-hidden"
        data-photo-cadree
        tabIndex={cadrerPhotoOuvert() ? 0 : -1}
        role={cadrerPhotoOuvert() ? "group" : undefined}
        aria-label={cadrerPhotoOuvert() ? tr("ia.ajuster.cadre") : undefined}
        style={{
          "touch-action": cadrerPhotoOuvert() ? "none" : undefined,
          cursor: cadrerPhotoOuvert() ? "grab" : undefined,
        }}
        onPointerDown={(e) => {
          if (!cadrerPhotoOuvert()) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          depart = pointeurs.size === 2 ? { cadrage: cadragePhotoMontre(), ecart: ecartDesDoigts() } : null;
        }}
        onPointerMove={(e) => {
          const avant = pointeurs.get(e.pointerId);
          if (!cadrerPhotoOuvert() || !avant || !boite) return;
          pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const c = cadragePhotoMontre();
          if (pointeurs.size >= 2) {
            // Deux doigts : le pincement zoome, autour du centre gardé.
            if (depart && depart.ecart > 0)
              changerCadragePhoto({ ...c, zoom: depart.cadrage.zoom * (ecartDesDoigts() / depart.ecart) }, false);
            return;
          }
          const r = boite.getBoundingClientRect();
          const { fw, fh } = visible();
          const dx = e.clientX - avant.x;
          const dy = e.clientY - avant.y;
          // La photo suit le doigt : le centre gardé part dans l'autre sens.
          changerCadragePhoto(
            {
              ...c,
              x: c.x - dx / ((r.width * c.zoom) / fw || 1),
              y: c.y - dy / ((r.height * c.zoom) / fh || 1),
            },
            false,
          );
        }}
        onPointerUp={(e) => {
          if (!pointeurs.delete(e.pointerId)) return;
          depart = null;
          // Gardé au lâcher seulement.
          if (!pointeurs.size) changerCadragePhoto(cadragePhotoMontre());
        }}
        onPointerCancel={(e) => {
          if (!pointeurs.delete(e.pointerId)) return;
          depart = null;
          if (!pointeurs.size) changerCadragePhoto(cadragePhotoMontre());
        }}
        onKeyDown={(e) => {
          if (!cadrerPhotoOuvert()) return;
          const c = cadragePhotoMontre();
          const pas = 0.02 / c.zoom;
          if (e.key === "ArrowLeft") deplacer(pas, 0);
          else if (e.key === "ArrowRight") deplacer(-pas, 0);
          else if (e.key === "ArrowUp") deplacer(0, pas);
          else if (e.key === "ArrowDown") deplacer(0, -pas);
          else if (e.key === "+" || e.key === "=") zoomer(1.1);
          else if (e.key === "-" || e.key === "_") zoomer(1 / 1.1);
          else return;
          e.preventDefault();
        }}
      >
        <img
          src={photoLocale()!}
          alt=""
          draggable={false}
          class={cadrerPhotoOuvert() ? undefined : "opacity-40"}
          style={style()}
          onLoad={(e) => setTaillePhoto({ l: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
      </div>
    );
  };

  /* ------------------------------------------------------------------------
   * Les étapes de la fenêtre (27/11).
   *
   * Alexandra, devant la colonne des réglages — styles, photo, sens,
   * précision, lignes et polices, couleur, formats : « J'aimerais des steps
   * pour ça, avec des petits onglets », « où on peut retourner modifier
   * évidemment » ; puis, sur le ciel étoilé : « pareil ici on met des steps
   * car la page est trop longue », « quand on ouvre c'est trop long faut des
   * steps ». Tout s'y empilait, sur plus de deux écrans de la tablette.
   *
   * Quatre étapes, comme le module des affiches personnalisables (ses
   * pastilles, sa barre du bas) : 1. la Photo — le style, la photo, le
   * relais, le sens, la précision, « Créer mon affiche » — ou le Ciel — son
   * formulaire ; 2. le Texte ; 3. les Personnages ; 4. le Format et le
   * panier. Chaque pastille se touche à tout moment, en arrière pour
   * modifier comme en avant ; « Retour » et « Continuer » font de même au
   * bas de la fenêtre.
   *
   * Rien d'autre ne change : mêmes états, mêmes appels, même aperçu, mêmes
   * « Vos créations », même panier. Les étapes cachées restent MONTÉES
   * (attribut `hidden`, jamais de <Show>) : le relais du téléphone continue
   * d'attendre la photo, le formulaire du ciel garde sa date et sa ville, et
   * rien de ce qui est tapé ne se perd d'une étape à l'autre.
   * ---------------------------------------------------------------------- */
  /*
   * 03/12 (Alexandra : « y'a trop de trucs sur le parcours, c'est trop
   * compliqué, il faut simplifier à mort, les gens se perdent ») : l'affiche
   * photo passe à TROIS étapes — 1. Votre photo (la photo, le style, « Créer
   * mon affiche ») ; 2. Votre affiche (l'attente, le résultat, « Une autre
   * version », « Continuer », et sous l'aperçu les volets fermés « Ajouter un
   * texte » et « Ajouter des personnages ») ; 3. Format et panier. Les étapes
   * 2 et 3 ne s'ouvrent qu'une fois l'affiche créée (« on ne doit pas pouvoir
   * accéder à Texte et Personnages si l'affiche n'est pas générée »). Le ciel
   * étoilé garde ses quatre étapes, fermées de même avant le ciel dessiné.
   */
  type Onglet = "source" | "affiche" | "texte" | "personnages" | "format";
  const TOUS_LES_ONGLETS: Onglet[] = ["source", "texte", "personnages", "format"];
  const ONGLETS_PHOTO: Onglet[] = ["source", "affiche", "format"];
  /** Une étape qui se touche : la première toujours, « Votre affiche » dès la création lancée, les autres l'affiche là. */
  const ongletOuvert = (o: Onglet) =>
    o === "source" || !!apercu() || (o === "affiche" && occupe());
  /*
   * Les étapes montrées : sur un ciel, Personnages seulement pour « Ciel de
   * cette nuit » (27/11, Alexandra : « donc tu mets pas l'étape 3 pour les
   * autres styles ») ; les pastilles se renumérotent.
   */
  // Toutes les étapes pour tous les styles depuis le 27/11 au soir : les
  // personnages vont aussi sur un signe, un couple, un signe sans cercle.
  const ongletsVisibles = createMemo<Onglet[]>(() => (modeCiel() ? TOUS_LES_ONGLETS : ONGLETS_PHOTO));
  /** Le nom d'une étape : la première est la Photo, ou le Ciel. */
  const nomOnglet = (o: Onglet): string =>
    tr(
      !modeCiel()
        ? o === "source"
          ? "ia.etape.votre_photo"
          : o === "affiche"
            ? "ia.etape.votre_affiche"
            : "ia.etape.format_panier"
        : o === "source"
          ? "ia.etape.ciel"
          : o === "texte"
            ? "ia.etape.texte"
            : o === "personnages"
              ? "cfg.etape.personnages"
              : "cfg.etape.format",
    );
  /** L'étape montrée. Pas `etape`, qui dit autre chose (depot, envoi, generation, pret). */
  const [volet, setVolet] = createSignal<Onglet>("source");

  /*
   * Rouvrir une affiche depuis le panier (27/11 au soir, Alexandra : « quand
   * on est dans le panier, on puisse modifier une affiche, la modifier pour la
   * revalider et la remettre modifiée ») : la fiche reçoit `?edit=ID_DE_LIGNE`,
   * comme les affiches personnalisables. La fenêtre s'ouvre sur l'affiche de
   * la ligne — sa création, ses textes, ses personnages, son format, son
   * nombre — et, pour un ciel, sur son formulaire tel qu'il était. Le bouton
   * final remplace la ligne au lieu d'en ajouter une.
   */
  const [ligneModifiee, setLigneModifiee] = createSignal<number | null>(null);
  const [reglagesCielInitiaux, setReglagesCielInitiaux] = createSignal<ReglagesCielLus | null>(null);
  onMount(async () => {
    const editId = new URLSearchParams(window.location.search).get("edit");
    if (!editId) return;
    try {
      type LignePanier = { id: number; quantity?: number; config?: PosterConfig | null };
      const panier = await lirePanier<{ status?: string | null; items: LignePanier[] }>(getCartId());
      const item = panier?.items.find((i) => String(i.id) === editId);
      const cfg = item?.config;
      if (!item || !cfg?.aiPublicId) return;
      const id = cfg.aiPublicId;
      const sens: "portrait" | "paysage" = cfg.orientation === "paysage" ? "paysage" : "portrait";
      const chemin = cfg.aiApercuUrl ?? `/ia/apercu/${id}`;
      let mise: MiseDuCiel | undefined;
      if (modeCiel()) {
        const r = await fetch(`${PUBLIC_API_URL}/ia/ciel/reglages/${encodeURIComponent(id)}`);
        if (r.ok) {
          const repondu = (await r.json()) as { reglages?: ReglagesCielLus; boitesSilhouettes?: unknown };
          const lu = repondu.reglages ?? {};
          const style = lu.style ?? "nuit";
          const texte = lu.texte ?? (style === "nuit" ? "haut" : "bas");
          styleCielVu = style;
          setStyleCiel(style);
          setTexteCiel(texte);
          // Les ombres, et la place et la taille de chacune (01/12) : telles
          // qu'elles sont sur le ciel, avec leurs boîtes pour les glisser.
          const ombres = lu.silhouettes ?? [];
          const placesLues = parOmbre(lu.placesSilhouettes, ombres.length);
          const echellesLues = parOmbre(lu.echellesSilhouettes, ombres.length);
          const boitesOmbres = boitesLues(repondu.boitesSilhouettes);
          batch(() => {
            setChoixSilhouettes(ombres);
            setPlacesOmbres(placesLues);
            setEchellesOmbres(echellesLues);
            setOmbresCiel({ silhouettes: [...ombres], places: placesLues, echelles: echellesLues });
          });
          // La taille des ombres : en continu depuis le 01/12 ; une des trois
          // tailles d'avant devient son facteur (petite 0,8, grande 1,25, comme l'API).
          const echelle =
            typeof lu.echelleSilhouettes === "number"
              ? lu.echelleSilhouettes
              : lu.tailleSilhouettes === "s"
                ? 0.8
                : lu.tailleSilhouettes === "l"
                  ? 1.25
                  : 1;
          setEchelleVue(echelle);
          setEchelleCiel(echelle);
          // Le dessin posé au doigt (01/12) reste où il était.
          const pd = lu.positionDessin;
          const place = pd && typeof pd.x === "number" && typeof pd.y === "number" ? { x: pd.x, y: pd.y } : null;
          setPositionDessin(place);
          setReglagesCielInitiaux(lu);
          mise = {
            style,
            texte,
            ville: !!lu.afficherVille,
            signes: lu.signes ?? [],
            personnages: (lu.silhouettes ?? []).length > 0,
            ...(style === "couple" && sens === "paysage" ? { paysage: true } : {}),
            ...(typeof lu.hauteurTexte === "number" ? { hauteurTexte: lu.hauteurTexte } : {}),
            ...(place ? { positionDessin: place } : {}),
            silhouettes: [...ombres],
            ...(placesLues.some((p) => p !== null) ? { placesSilhouettes: placesLues } : {}),
            ...(echellesLues.some((k) => k !== null) ? { echellesSilhouettes: echellesLues } : {}),
            ...(boitesOmbres.length ? { boitesSilhouettes: boitesOmbres } : {}),
          };
        }
      }
      // Les lignes de texte, dans l'ordre ; sur un ciel, leurs places se
      // recalculent (elles suivent le dessin), sur une photo elles restent.
      const lues = cfg.texts && "lines" in cfg.texts ? (cfg.texts.lines ?? []) : [];
      setLignes((l) =>
        l.map((x, i) => {
          const b = lues[i];
          if (!b) return { ...x, value: "" };
          return {
            value: b.value ?? "",
            font: b.font ?? x.font,
            ...(b.taille === "s" || b.taille === "l" ? { taille: b.taille } : {}),
            // Sur un ciel aussi depuis le 30/11 (« toutes les affiches, tous
            // les supports ») : la place lue se garde ; celle qui n'est que la
            // place calculée est retirée plus bas, une fois le ciel remis.
            ...(typeof b.x === "number" && typeof b.y === "number" ? { x: b.x, y: b.y } : {}),
          };
        }),
      );
      const premiereCouleur = lues.find((b) => b?.color)?.color;
      if (premiereCouleur) {
        setCouleur(premiereCouleur);
        couleurChoisie = true;
      }
      if (cfg.format) setFormat(cfg.format);
      if (item.quantity) setQuantite(bornerQuantite(item.quantity));
      const compo =
        !modeCiel() && (cfg.characters?.length ?? 0) > 0
          ? ({ vue: cfg.view === "back" ? "back" : "front", personnages: cfg.characters ?? [], decor: cfg.foregroundUrl ?? null } as CompositionIA)
          : undefined;
      const apercuVu = apercuAbsolu(chemin);
      memoriserCreations([
        ...creations().filter((c) => c.publicId !== id),
        { publicId: id, apercuChemin: chemin, apercu: apercuVu, sens, source: "", ...(compo ? { compo } : {}), ...(mise ? { mise } : {}) },
      ]);
      setPublicId(id);
      setApercuChemin(chemin);
      setOrientationApercu(sens);
      setApercu(apercuVu);
      setEtape("pret");
      // Rouverte pour changer son texte : « Continuer », sans nouvelle création (06/12).
      setDejaCreee(true);
      setLigneModifiee(item.id);
      /*
       * 30/11, Alexandra : « faut que ça soit le cas partout, toutes les
       * affiches, tous les supports ». Le panier d'un ciel porte la place de
       * CHAQUE ligne, déplacée ou non : celle qui tombe sur la place calculée
       * (à 0,002 près) n'a jamais été déplacée, elle redevient libre de
       * suivre le dessin, comme avant ; les autres gardent leur place.
       */
      if (modeCiel()) {
        const calculees = placesDuCiel().places;
        setLignes((l) =>
          l.map((x, rang) => {
            const p = calculees.get(rang);
            if (typeof x.x !== "number" || typeof x.y !== "number" || !p) return x;
            if (Math.abs(x.x - p.x) > 0.002 || Math.abs(x.y - p.y) > 0.002) return x;
            const { x: _x, y: _y, ...reste } = x;
            return reste;
          }),
        );
      }
      ouvrir();
      // L'affiche photo rouvre sur « Votre affiche » (03/12), le ciel sur son texte.
      setVolet(modeCiel() ? "texte" : "affiche");
    } catch {
      /* rien de grave : la fiche s'ouvre comme d'habitude */
    }
  });
  const idEtape = (o: Onglet) => `ml-ia-${props.product.id}-etape-${o}`;
  let rangeeOnglets: HTMLDivElement | undefined;

  /**
   * Montre une étape. `auDoigt` : c'est un appui du client — une pastille,
   * « Continuer », « Retour ». L'étape qui arrive prend la place de celle où
   * il touchait, et le second coup d'un double appui, sur la tablette,
   * tomberait sur ce qui vient d'arriver sous son doigt : comme à l'ouverture
   * des personnages, les clics de l'instant qui suit sont avalés.
   *
   * Le focus qui était dans l'étape qui se cache — « Continuer » excepté,
   * qui reste —, retomberait au début de la page : il passe à la pastille de
   * la nouvelle étape, dans la fenêtre.
   */
  function allerA(o: Onglet, auDoigt = false) {
    if (o === volet()) return;
    // « Ajuster » (06/12) se referme quand on quitte « Votre affiche ».
    if (volet() === "affiche" && ajusterOuvert()) fermerAjuster();
    const quittee = document.getElementById(idEtape(volet()));
    const focusDedans = !!quittee && quittee.contains(document.activeElement);
    setVolet(o);
    if (focusDedans)
      rangeeOnglets
        ?.querySelector<HTMLButtonElement>(`[data-etape="${o}"]`)
        ?.focus({ preventScroll: true });
    if (auDoigt) avalerLesClicsUnInstant();
    // Le haut de l'étape en vue : « Continuer » se touche au bas de la
    // fenêtre, et l'étape suivante commencerait sinon au-dessus de son bord.
    queueMicrotask(montrerLesOnglets);
  }

  /**
   * La rangée des pastilles, ramenée en haut de la fenêtre : passée au-dessus
   * du bord, ou loin en dessous — au téléphone, sous le grand aperçu, où
   * l'étape nouvelle commençait derrière la barre du bas. Sur un grand écran,
   * elle est déjà en haut de sa colonne : rien ne bouge.
   */
  function montrerLesOnglets() {
    if (!corpsModale || !rangeeOnglets) return;
    const ecart =
      rangeeOnglets.getBoundingClientRect().top - corpsModale.getBoundingClientRect().top;
    if (ecart < 0 || ecart > corpsModale.clientHeight * 0.4)
      corpsModale.scrollTo({ top: Math.max(0, corpsModale.scrollTop + ecart - 12) });
  }

  /**
   * L'étape où se lit l'échec en cours : celle du geste qui l'a causé — la
   * photo (son envoi, la création) ou le format (le panier). Un échec arrivé
   * pendant qu'on regarde une autre étape y ramène, et son message se met en
   * vue, même au bas de l'étape : il doit se voir.
   */
  const [ongletEchec, setOngletEchec] = createSignal<"source" | "affiche" | "format">("source");
  let messagePhoto: HTMLParagraphElement | undefined;
  let messageAffiche: HTMLParagraphElement | undefined;
  let messageFormat: HTMLParagraphElement | undefined;
  function signalerEchec(o: "source" | "affiche" | "format") {
    // Le ciel n'a pas d'étape « Votre affiche » : son échec se lit à l'étape 1.
    const ou = o === "affiche" && modeCiel() ? "source" : o;
    setOngletEchec(ou);
    allerA(ou);
    requestAnimationFrame(() =>
      (ou === "source" ? messagePhoto : ou === "affiche" ? messageAffiche : messageFormat)?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      }),
    );
  }

  /**
   * La barre du bas, collée au bord de la fenêtre comme celle du module
   * (`.ml-cfg-pied`) : « Retour », sauf à la première étape ; « Continuer »,
   * sauf à la dernière, où « Ajouter au panier » tient ce rôle. À la
   * première étape, tant qu'aucune affiche n'existe, « Continuer » n'est
   * qu'un contour : l'action principale y reste « Créer mon affiche ».
   */
  const barreDesEtapes = () => {
    const rang = () => ongletsVisibles().indexOf(volet());
    const precedente = () => ongletsVisibles()[rang() - 1];
    const suivante = () => ongletsVisibles()[rang() + 1];
    const enContour = () => volet() === "source" && !apercu();
    return (
      <div
        class="ml-cfg-pied sticky bottom-0 z-[3] mt-6 flex items-center justify-between gap-3 border-t border-ink/10 bg-paper py-3"
      >
        <Show when={precedente()} fallback={<span />}>
          {(p) => (
            <button
              type="button"
              onClick={() => allerA(p(), true)}
              class="inline-flex items-center gap-2 border border-ink/30 px-5 py-2.5 text-sm font-medium transition-colors hover:border-ink"
            >
              <span aria-hidden="true">←</span>
              {tr("cfg.retour")}
            </button>
          )}
        </Show>
        <Show when={suivante()}>
          {(s) => (
            <button
              type="button"
              // Fermée tant que le ciel n'est pas dessiné (03/12).
              disabled={!ongletOuvert(s())}
              onClick={() => allerA(s(), true)}
              class={`inline-flex items-center gap-2 rounded-full border border-ink px-6 py-2.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                enContour() ? "enabled:hover:bg-ink enabled:hover:text-paper" : "bg-ink text-paper hover:bg-ink/85"
              }`}
            >
              {tr("cfg.continuer")}
              <span aria-hidden="true">→</span>
            </button>
          )}
        </Show>
      </div>
    );
  };

  /* ------------------------------------------------------------------------
   * Les morceaux de la colonne qui servent deux fois depuis le 27/11 : dans
   * les étapes, et dans la colonne du ciel étoilé, restée d'un seul tenant.
   * Rangés ici tels qu'ils étaient écrits dans la colonne.
   * ---------------------------------------------------------------------- */

  /*
   * Les trois lignes, avec les règles des affiches personnalisables
   * (packages/types/src/fonts.ts) : chaque ligne ne propose que SES
   * polices — `policesDeLaLigne` —, et la première s'écrit en capitales.
   * Chaque police est montrée DANS la police, sous son nom, comme au
   * configurateur ; la couleur est commune aux trois. L'étape « Textes ».
   */
  const blocTextes = () => (
    <div class="mt-5 space-y-3">
      {/* Plus de boutons « Texte en haut » / « Texte en bas » sur le ciel
          (01/12, Alexandra : « pouvoir bouger la constellation comme on veut
          donc enlever texte en haut et texte en bas ») : le texte garde la
          place du style, et chaque ligne comme le dessin se déplacent au
          doigt sur l'aperçu. */}
      <Index each={lignes()}>
        {(ligne, rang) => (
          <label class="block text-sm">
            <span class="font-medium">{tr(CLES_LIGNES[rang]!.champ)}</span>
            {/* Une zone de texte : la touche Entrée coupe la ligne,
                trois morceaux au plus, comme au configurateur — qui
                ne l'écrit plus sous les champs, ici non plus. */}
            <span class="relative mt-1 block">
            <textarea
              rows={Math.min(MORCEAUX_PAR_LIGNE, ligne().value.split("\n").length)}
              value={ligne().value}
              maxLength={60}
              placeholder={tr(CLES_LIGNES[rang]!.exemple)}
              onInput={(e) => saisirLigne(rang, e.currentTarget)}
              aria-describedby={emojisNonImprimes(ligne().value).length > 0 ? `ml-ia-emoji-${rang}` : undefined}
              class="w-full resize-none border border-ink/20 bg-paper py-2 pl-3 pr-9 text-sm leading-snug focus:border-ink focus:outline-none"
            />
            {/* 02/12, Alexandra : « un bouton sur chaque champ de texte pour
                vider direct (une petite croix) ». */}
            <Show when={ligne().value !== ""}>
              <button
                type="button"
                aria-label={tr("texte.vider")}
                title={tr("texte.vider")}
                onClick={(e) => {
                  e.preventDefault();
                  modifierLigne(rang, { value: "" });
                }}
                class="absolute right-1 top-1 flex h-7 w-7 items-center justify-center text-base leading-none text-ink/50 hover:text-ink"
              >
                ✕
              </button>
            </Show>
            </span>
            {/* 30/11 : l'emoji que le papier n'aura pas, dit sous la ligne
                (comme au configurateur). Toujours là, vide le plus souvent :
                un lecteur d'écran annonce la phrase quand elle arrive. */}
            <span aria-live="polite" class="block">
              <Show when={emojisNonImprimes(ligne().value).length > 0}>
                <span
                  id={`ml-ia-emoji-${rang}`}
                  class="mt-1.5 block text-[13px] leading-snug"
                  style={{ color: "#92400e" }}
                >
                  {tr(
                    emojisNonImprimes(ligne().value).length > 1
                      ? "cfg.emojis_non_imprimes"
                      : "cfg.emoji_non_imprime",
                  ).replace("{emojis}", emojisNonImprimes(ligne().value).join(" "))}
                </span>
              </Show>
            </span>
            {/* Écarts de 10 px : la coche du choix fait (`ml-choix`)
                déborde de son coin d'autant, et ne doit pas mordre sur
                le champ au-dessus ni sur la police voisine. */}
            <div class="mt-2.5 flex flex-wrap gap-2.5">
              <For each={policesDeLaLigne(rang)}>
                {(police) => (
                  <button
                    type="button"
                    aria-pressed={ligne().font === police.id}
                    title={nomTraduit(CLES_POLICES, police)}
                    onClick={() => modifierLigne(rang, { font: police.id })}
                    class="ml-choix border border-ink/20 px-3 py-1.5 text-lg leading-snug hover:border-ink/45"
                    style={{ "font-family": familleCss(police) }}
                  >
                    {nomTraduit(CLES_POLICES, police)}
                  </button>
                )}
              </For>
            </div>
            {/* Trois « A » de tailles croissantes, comme sous les lignes des
                affiches personnalisables (27/11) ; moyen = la taille d'avant. */}
            <div role="group" aria-label={tr("cfg.taille_ligne")} class="mt-2.5 flex items-end gap-2.5">
              <For each={TAILLES_LIGNE}>
                {(t) => (
                  <button
                    type="button"
                    aria-pressed={(ligne().taille ?? "m") === t.id}
                    aria-label={tr(t.cle)}
                    title={tr(t.cle)}
                    onClick={() => modifierLigne(rang, { taille: t.id })}
                    class="ml-choix min-w-[2.25rem] border border-ink/20 px-2 py-1 leading-none hover:border-ink/45"
                    style={{ "font-size": `${t.px}px` }}
                  >
                    A
                  </button>
                )}
              </For>
            </div>
            {/* Alignement rapide (30/11, Alexandra : « et centré gauche,
                milieu, droite aussi c bien ») : la ligne contre la marge
                gauche, au centre exact ou contre la marge droite, à la même
                hauteur (alignerLigne). Sur le ciel aussi depuis le 30/11
                (« toutes les affiches, tous les supports »). */}
            {/* Pas sur le ciel (01/12, Alexandra : « supprimer les 3 boutons
                d'alignement ») : ses lignes se calent au doigt, repères compris. */}
            {/* Ni ailleurs (01/12 : « pour tous les produits, toutes les affiches du site »). */}
            <Show when={false && !modeCiel()}>
            <div role="group" aria-label={tr("ia.aligner")} class="mt-2.5 flex items-center gap-2.5">
                <For each={ALIGNEMENTS_LIGNE}>
                  {(a) => (
                    <button
                      type="button"
                      aria-label={tr(a.cle)}
                      title={tr(a.cle)}
                      disabled={ligne().value.trim() === ""}
                      onClick={() => alignerLigne(rang, a.id)}
                      class="flex h-9 min-w-[2.5rem] items-center justify-center border border-ink/20 px-2 hover:border-ink/45 disabled:opacity-40"
                    >
                      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
                        <path d={a.traits} />
                      </svg>
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </label>
        )}
      </Index>

      {/* 01/12, Alexandra : « montrer qu'on peut bouger les textes » — une
          phrase qui reste, sous les champs. Plus sur l'affiche photo (03/12 :
          « simplifier à mort ») : l'animation de la première fois le montre
          (createIndiceGlisser). Le ciel la garde. */}
      <Show when={modeCiel()}>
        <p class="text-xs text-ink-soft">{tr("texte.glisser_astuce")}</p>
      </Show>

      <div>
        <p class="text-sm font-medium">{tr("cfg.couleur_texte")}</p>
        <div class="mt-2.5 flex gap-3">
          <For each={COULEURS_TEXTE_AFFICHE}>
            {(c) => (
              <button
                type="button"
                aria-pressed={couleur() === c.hex}
                aria-label={nomTraduit(CLES_COULEURS, c)}
                title={nomTraduit(CLES_COULEURS, c)}
                onClick={() => {
                  couleurChoisie = true;
                  setCouleur(c.hex);
                }}
                // La couleur garde son fond (style en ligne) ; le choix
                // fait reçoit les marques communes (`ml-choix`).
                class="ml-choix h-9 w-9 border border-ink/30 hover:border-ink/60"
                style={{ background: c.hex }}
              />
            )}
          </For>
        </div>
      </div>
    </div>
  );

  /**
   * Les formats, sans montant au stand : l'étape « Format ». `marge` :
   * l'écart au-dessus, celui de la colonne où ils se posent.
   */
  const blocFormats = (marge: string) => (
    <Show when={formats().length > 1}>
      <div class={marge}>
        <p class="text-sm font-medium">{tr("produit.format")}</p>
        {/* Les mêmes cases que le format de la fiche, et le même choix
            fait (`ml-choix`) : plus de noir plein, qu'on prenait pour un
            bouton à presser. */}
        <div class="mt-3 flex gap-3">
          <For each={formats()}>
            {(f) => (
              <button
                type="button"
                onClick={() => setFormat(f.format)}
                aria-pressed={format() === f.format}
                class="ml-choix border border-ink/20 px-4 py-3 text-left text-sm hover:border-ink/45"
              >
                <span class="block font-semibold">{f.format}</span>
                <Show when={!props.sansPrix}>
                  <span class="block font-semibold text-ink-soft">
                    {formatPrice(f.priceCents, locale)}
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </div>
    </Show>
  );

  /**
   * Les personnages (20/11), facultatifs, une fois l'affiche obtenue : sous
   * la couleur du texte, à l'étape « Textes » depuis le 27/11. En portrait
   * comme en paysage depuis le 03/12 (avant, une phrase disait qu'ils
   * n'allaient qu'en portrait). Ils ne changent pas le
   * prix : aucun montant ici, au stand comme sur le site.
   */
  const blocPersonnages = () => (
    <div class="mt-1">
      {/* Plus de titre (03/12) : le volet « Ajouter des personnages » le dit. */}
      <Show
        // 03/12 : les deux sens. La phrase « en portrait seulement » reste
        // pour une création d'un sens inconnu.
        when={orientationApercu() === "portrait" || orientationApercu() === "paysage"}
        fallback={<p class="mt-1 text-sm text-ink-soft">{tr("ia.perso.paysage")}</p>}
      >
        {/* Avec des personnages : ce qu'il y a, et les deux gestes.
            Pour passer de dos à face, on retire puis on rechoisit :
            on ne mélange jamais les deux sur une affiche. */}
        <Show
          when={compoMontree()}
          fallback={
            <>
              {/* Deux gros boutons, le muret d'abord (décision du
                  20/11) : assez grands pour le doigt, et l'on voit
                  d'un coup d'œil ce que chacun donne. Plus de phrase
                  d'aide au-dessus (27/11, Alexandra : « supprimer les
                  phrases côté client qui sont inutiles ») : le titre et
                  les deux cartes suffisent. */}
              <div class="mt-2 grid grid-cols-2 gap-3">
                <For each={["back", "front"] as const}>
                  {(vue) => (
                    <button
                      type="button"
                      disabled={occupe() || ajout()}
                      onClick={() => ouvrirComposition(vue)}
                      class="flex flex-col items-center justify-center gap-1 border border-ink/15 px-3 py-3.5 text-center transition-colors hover:border-ink/45 disabled:opacity-60"
                    >
                      <svg
                        viewBox="0 0 48 48"
                        class="h-10 w-10 text-ink/60"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.6"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        {TRAITS_PERSONNAGES[vue]()}
                      </svg>
                      <span class="text-sm font-semibold">
                        {tr(vue === "back" ? "ia.perso.muret" : "ia.perso.face")}
                      </span>
                      <span class="text-xs text-ink-soft">
                        {tr(vue === "back" ? "ia.perso.muret_detail" : "ia.perso.face_detail")}
                      </span>
                    </button>
                  )}
                </For>
              </div>
            </>
          }
        >
          {(compo) => (
            <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span>{resumeCompo(compo())}</span>
              <span aria-hidden="true" class="text-ink-soft">
                ·
              </span>
              <button
                type="button"
                disabled={occupe() || ajout()}
                onClick={() => ouvrirComposition(compo().vue)}
                class="underline underline-offset-4 transition-colors hover:text-terracotta disabled:opacity-60"
              >
                {tr("ia.perso.modifier")}
              </button>
              <span aria-hidden="true" class="text-ink-soft">
                ·
              </span>
              <button
                type="button"
                disabled={occupe() || ajout()}
                onClick={retirerComposition}
                class="underline underline-offset-4 transition-colors hover:text-terracotta disabled:opacity-60"
              >
                {tr("ia.perso.retirer")}
              </button>
            </p>
          )}
        </Show>
      </Show>
    </div>
  );

  /**
   * Les ombres chinoises du ciel (27/11), à la place des personnages de
   * l'affiche photo : leurs tracés viennent de l'API (les mêmes que ceux
   * posés dans l'image), lus à la première ouverture de l'étape.
   */
  const [formesSilhouettes, setFormesSilhouettes] = createSignal<
    Record<string, { d: string; gauche: number; droite: number; haut: number }>
  >({});
  createEffect(() => {
    // Aussi dès qu'une ombre est posée (01/12) : son fantôme, quand on la
    // glisse sur l'aperçu, en prend la forme.
    if (!modeCiel() || (volet() !== "personnages" && !choixSilhouettes().length) || Object.keys(formesSilhouettes()).length)
      return;
    // `?v=…` changée à chaque nouveau catalogue (27/11 au soir, Alexandra : « y a
    // plus de prévisu ??? » — le navigateur gardait la liste sans les
    // nouvelles ombres). Avant, `?v=assises` (les vignettes montraient encore les
    // silhouettes debout) : la réponse reste une heure en cache, l'adresse
    // neuve passe outre l'ancienne liste.
    void fetch(`${PUBLIC_API_URL}/ia/ciel/silhouettes?v=ombres-groupes-5`)
      .then((r) => r.json())
      .then((data: { silhouettes?: { id: string; d: string; gauche: number; droite: number; haut: number }[] }) =>
        setFormesSilhouettes(Object.fromEntries((data.silhouettes ?? []).map((s) => [s.id, s]))),
      )
      .catch(() => {
        /* sans tracés, les vignettes gardent leur nom */
      });
  });
  const dessinSilhouette = (id: string, classe: string) => {
    const f = formesSilhouettes()[id];
    return (
      <Show when={f} fallback={<span class={classe} />}>
        {(s) => (
          <svg
            viewBox={`${s().gauche - 4} ${s().haut - 4} ${s().droite - s().gauche + 8} ${-s().haut + 8}`}
            class={classe}
            fill="currentColor"
            aria-hidden="true"
          >
            <path d={s().d} />
          </svg>
        )}
      </Show>
    );
  };
  const nomSilhouette = (id: SceneSilhouette) => tr(`ciel.silh.${id}`);
  /** La scène posée sur le ciel, sans son « :m » de miroir ; null : aucune. */
  /*
   * Plusieurs scènes à nouveau (27/11 au soir, Alexandra : « on peut plus
   * ajouter plusieurs personnages là, on peut en mettre qu'un seul ??? ») :
   * un toucher ajoute la scène, jusqu'à SCENES_MAX ; elles
   * se posent de gauche à droite dans l'ordre choisi. Les groupes restent : on
   * ne voit que ceux d'un onglet à la fois.
   */
  // 8 scènes au plus (27/11 au soir, Alexandra : « 8 pas 4 ombres max stp ») :
  // le même maximum que l'API (SILHOUETTES_MAX) ; un groupe trop large
  // rapetisse pour tenir dans la largeur.
  const SCENES_MAX = 8;
  const sansMiroir = (x: string) => x.split(":")[0]!;
  /*
   * Un toucher AJOUTE toujours (27/11 au soir, Alexandra : « si je veux mettre
   * plusieurs fois le même lapin ou plusieurs fois la même scène, ça me la
   * supprime. Pour supprimer, il faut uniquement qu'on puisse le faire au
   * niveau de la croix ») : la même scène peut revenir plusieurs fois ; seule
   * la croix de la scène posée la retire.
   */
  /**
   * Une scène de plus, au bout de la liste, avec sa case de place (vide :
   * l'API la pose à la place libre la plus proche, jamais sur une ombre déjà
   * placée, 01/12) et de taille (vide : 1).
   */
  function ajouterScene(id: SceneSilhouette) {
    const n = choixSilhouettes().length;
    if (n >= SCENES_MAX) return;
    batch(() => {
      setPlacesOmbres((l) => [...parOmbre(l, n), null]);
      setEchellesOmbres((l) => [...parOmbre(l, n), null]);
      setChoixSilhouettes((l) => [...l, id]);
    });
  }
  /** Retire la scène de ce rang, avec sa place et sa taille : les autres gardent les leurs. */
  function retirerScene(rang: number) {
    const n = choixSilhouettes().length;
    batch(() => {
      setPlacesOmbres((l) => parOmbre(l, n).filter((_, k) => k !== rang));
      setEchellesOmbres((l) => parOmbre(l, n).filter((_, k) => k !== rang));
      setChoixSilhouettes((l) => l.filter((_, k) => k !== rang));
    });
  }
  /** Le curseur sous une scène (01/12) : sa taille, de 0,7 à 1,3 ; 1 ne retient rien. */
  function reglerEchelleOmbre(rang: number, k: number) {
    const n = choixSilhouettes().length;
    const v = Math.round(Math.min(TAILLE_GROUPE_MAX, Math.max(TAILLE_GROUPE_MIN, k)) * 100) / 100;
    setEchellesOmbres((l) => parOmbre(l, n).map((e, j) => (j === rang ? (v === 1 ? null : v) : e)));
  }
  /** Combien de fois la scène est posée : le chiffre sur sa vignette. */
  const foisPosee = (id: SceneSilhouette) => choixSilhouettes().filter((x) => sansMiroir(x) === id).length;
  const blocSilhouettes = () => (
    <div class="mt-5">
      <p class="text-sm font-medium">{tr("ia.perso.titre")}</p>
      {/* 1. Qui : six onglets (28/11 : la famille partagée en maman, papa, parents). */}
      <div role="tablist" aria-label={tr("ia.perso.titre")} class="mt-2 flex flex-wrap gap-2">
        <For each={Object.keys(GROUPES_SILHOUETTES) as GroupeSilhouettes[]}>
          {(g) => (
            <button
              type="button"
              role="tab"
              aria-selected={groupeSilhouettes() === g}
              onClick={() => setGroupeSilhouettes(g)}
              class={`border px-3 py-1.5 text-sm transition-colors ${
                groupeSilhouettes() === g ? "border-ink bg-ink text-paper" : "border-ink/20 hover:border-ink/45"
              }`}
            >
              {tr(`ciel.groupe.${g}`)}
            </button>
          )}
        </For>
      </div>
      {/* 2. Les scènes (un toucher en pose une de plus, le ciel se redessine). Plus
          de bouton « Aucun » (27/11 au soir, Alexandra : « il sert à rien ») :
          la croix de chaque scène posée la retire. */}
      <div role="group" aria-label={tr(`ciel.groupe.${groupeSilhouettes()}`)} class="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
        <For each={GROUPES_SILHOUETTES[groupeSilhouettes()] as readonly SceneSilhouette[]}>
          {(id) => (
            <button
              type="button"
              disabled={choixSilhouettes().length >= SCENES_MAX}
              onClick={() => ajouterScene(id)}
              class="relative flex min-w-0 flex-col items-center gap-1 border border-ink/15 px-1 pb-1.5 pt-2 text-center text-[11px] leading-tight hover:border-ink/45 disabled:opacity-50"
            >
              {dessinSilhouette(id, "h-14 w-full text-ink/80")}
              <span>{nomSilhouette(id)}</span>
              <Show when={foisPosee(id) > 0}>
                <span class="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-terracotta px-1 text-[10px] font-semibold leading-none text-paper">
                  {foisPosee(id)}
                </span>
              </Show>
            </button>
          )}
        </For>
      </div>
      {/* Les scènes posées, de gauche à droite : ✕ en retire une. Plus de ⇄
          pour la retourner (01/12, Alexandra : « supp ça du coup ») : les
          personnages se placent maintenant en les glissant sur l'aperçu. Une
          scène déjà retournée (« :m ») le reste. */}
      <Show when={choixSilhouettes().length > 0}>
        <div class="mt-3 flex flex-wrap items-end gap-3 border border-dashed border-ink/20 p-2">
          {/* Par position (Index) : la même scène peut être posée deux fois, la croix retire celle-ci. */}
          <Index each={choixSilhouettes()}>
            {(x, i) => (
              <div class="flex w-20 flex-col items-center gap-1">
                <div class="relative flex h-16 w-16 items-end justify-center text-ink">
                  <span class="flex h-full w-full" style={x().endsWith(":m") ? { transform: "scaleX(-1)" } : undefined}>
                    {dessinSilhouette(sansMiroir(x()), "h-full w-full")}
                  </span>
                  <button
                    type="button"
                    aria-label={`${tr("ciel.silh.retirer")} : ${nomSilhouette(sansMiroir(x()) as SceneSilhouette)}`}
                    onClick={() => retirerScene(i)}
                    class="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink text-[11px] leading-none text-paper hover:bg-terracotta"
                  >
                    ✕
                  </button>
                </div>
                {/* Sa taille à elle (01/12, Alexandra : « un curseur de taille
                    SOUS CHAQUE ombre de la liste ») : de 0,7 à 1,3, en plus
                    de celle de toutes les ombres (sous l'aperçu). Le ciel se
                    redessine au lâcher. */}
                <input
                  type="range"
                  min={TAILLE_GROUPE_MIN}
                  max={TAILLE_GROUPE_MAX}
                  step="0.05"
                  value={echellesOmbres()[i] ?? 1}
                  aria-label={`${tr("ciel.silh.taille_une")} : ${nomSilhouette(sansMiroir(x()) as SceneSilhouette)}`}
                  onInput={(e) => reglerEchelleOmbre(i, Number(e.currentTarget.value))}
                  class="w-full accent-ink"
                />
              </div>
            )}
          </Index>
          <span class="ml-auto self-center text-xs tabular-nums text-ink-soft">
            {choixSilhouettes().length}/{SCENES_MAX}
          </span>
        </div>
      </Show>
      {/* Le ciel ne peut pas se redessiner (un couple à une seule date) :
          on le dit ici aussi (27/11, relecture). */}
      <Show when={cielIncomplet()}>
        <p role="status" class="mt-2 text-sm text-terracotta-deep">
          {tr("ciel.signe_manque")}
        </p>
      </Show>
    </div>
  );

  /**
   * Le nombre d'exemplaires : les mêmes boutons qu'ailleurs dans la
   * boutique, deux touches plutôt qu'un champ seul, parce que sur un
   * téléphone passer de 1 à 3 se fait au pouce sans ouvrir le clavier.
   */
  const blocQuantite = () => (
    <div class="inline-flex items-center border border-ink/20">
      <button
        type="button"
        onClick={() => setQuantite((q) => bornerQuantite(q - 1))}
        disabled={ajout() || occupe() || quantite() <= 1}
        aria-label={tr("panier.moins")}
        class="px-3 py-2.5 text-lg leading-none text-ink-soft transition-colors hover:text-ink disabled:opacity-40"
      >
        −
      </button>
      <input
        type="number"
        min="1"
        max="20"
        value={quantite()}
        onInput={(e) =>
          setQuantite(bornerQuantite(Number(e.currentTarget.value)))
        }
        disabled={ajout() || occupe()}
        aria-label={tr("panier.quantite")}
        class="w-12 border-x border-ink/20 bg-transparent py-2.5 text-center text-sm focus:outline-none"
      />
      <button
        type="button"
        onClick={() => setQuantite((q) => bornerQuantite(q + 1))}
        disabled={ajout() || occupe() || quantite() >= 20}
        aria-label={tr("panier.plus")}
        class="px-3 py-2.5 text-lg leading-none text-ink-soft transition-colors hover:text-ink disabled:opacity-40"
      >
        +
      </button>
    </div>
  );

  /** « Ajouter au panier », ou « Ajouter les 3 affiches au panier » quand on en a coché plusieurs. */
  const boutonAjouter = () => (
    <button
      type="button"
      // Éteint tant qu'aucune affiche n'existe : l'étape « Format » se
      // montre à tout moment depuis le 27/11 (étapes de la fenêtre).
      disabled={ajout() || occupe() || !apercu()}
      aria-busy={ajout()}
      onClick={() => void ajouterAuPanier()}
      class="rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60"
    >
      {/* Pendant l'ajout, un rond qui tourne et ce qui se passe en
          toutes lettres : le « … » seul se lisait comme une panne. */}
      <Show
        when={!ajout()}
        fallback={
          <>
            <span class="ml-spinner ml-spinner-clair mr-2" aria-hidden="true" />
            {tr("produit.ajout_en_cours")}
          </>
        }
      >
        {ligneModifiee() != null
          ? tr("cfg.valider_affiche")
          : affichesAAjouter().length > 1
            ? tr("ia.ajouter_n").replace("{n}", String(affichesAAjouter().length))
            : tr("produit.ajouter")}
      </Show>
    </button>
  );

  /*
   * Plus de « Recommencer » (03/12, les boutons en double) : la croix de la
   * photo fait la même chose (reprendreDepart).
   */

  /**
   * Un volet fermé par défaut (03/12) : « Ajouter du texte », « Ajouter des
   * personnages », « Plus d'options ». Un vrai <details> : il s'ouvre au
   * clavier comme au doigt, et ce qu'il contient reste monté.
   */
  const voletFerme = (titre: string, contenu: () => JSX.Element, nom: string, ouvert = false) => (
    <details class="group mt-3 border border-ink/15" data-volet={nom} open={ouvert}>
      <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {titre}
        <span aria-hidden="true" class="text-lg leading-none transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <div class="border-t border-ink/10 px-4 pb-4">{contenu()}</div>
    </details>
  );

  return (
    <>
      <button
        type="button"
        onClick={ouvrir}
        class="mt-8 inline-block rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors"
      >
        {tr("produit.personnaliser")}
      </button>
      {/* Plus de phrase sous le bouton : « Envoyez une photo : nous en tirons
          une affiche… » est l'un des textes que la boutique a barrés comme
          inutiles (carte Trello « IA photo »), et la description de la fiche,
          juste en dessous, dit déjà la même chose. */}

      <Show when={ouverte()}>
    {/* En PLEIN ÉCRAN au site aussi (30/11, décision d'Alexandra du 28/11 :
        « Sur toutes ») : jusque-là seulement à la tablette. Même rendu que la
        fenêtre des affiches personnalisables (`ml-modal-plein-ecran`,
        global.css) : aperçu et étapes côte à côte au-dessus de 768 px, l'un
        sous l'autre en dessous. */}
    <div
      class="ml-modal-overlay ml-modal-plein-ecran"
      role="dialog"
      aria-modal="true"
      aria-label={modeCiel() ? tr("ciel.titre_fenetre") : tr("ia.titre")}
      onClick={(e) => {
        // Pendant la composition des personnages, un clic à côté ne ferme
        // rien (20/11) : un doigt qui glisse hors de la fenêtre, sur la
        // tablette, emporterait sinon les personnages en cours.
        if (e.target === e.currentTarget && !composer()) fermer();
      }}
    >
    {/* Toute la hauteur permise, d'une étape à l'autre (27/11) : la fenêtre
        se centre sur sa hauteur, et une étape plus courte — le style, le
        format — la faisait rapetisser et descendre de 70 px sur un grand
        écran, petits onglets compris, qui fuyaient sous la souris. La colonne
        d'un seul tenant d'avant la remplissait de toute façon. Au téléphone
        et sur la tablette en portrait, elle est déjà plein écran. (30/11 :
        plein écran partout, la règle `ml-modal-plein-ecran` l'emporte.) */}
    <div class="ml-modal-panel md:h-[92vh]">
      <header class="ml-modal-head">
        <h2 class="text-xl sm:text-2xl">{modeCiel() ? tr("ciel.titre_fenetre") : tr("ia.titre")}</h2>
        {/* Pendant la composition, la croix vaut « Retour » : elle ramène à
            l'affiche, sans rien garder. */}
        <button
          type="button"
          class="ml-modal-close"
          aria-label={tr("cfg.fermer")}
          onClick={() => (composer() ? fermerComposition() : fermer())}
        >
          ✕
        </button>
      </header>
    <div class="ml-modal-body" ref={corpsModale}>
      {/* La composition des personnages (20/11), à la place de l'écran de
          l'affiche, qui reste monté mais masqué. Le module qui n'arrive pas
          (réseau du marché) ou qui casse ne fait pas tomber la fenêtre : une
          phrase, et « Retour » ramène à l'affiche, intacte. */}
      <Show when={composer()} keyed>
        {(c) => {
          // Chaque ouverture redemande le module s'il n'est pas là (21/11) :
          // après un échec, « Retour » puis un nouvel appui réessaie vraiment.
          const [moduleManquant, setModuleManquant] = createSignal(false);
          if (!modulePersonnages())
            chargerPersonnages().catch(() => setModuleManquant(true));
          const erreur = () => (
            <div class="py-12 text-center">
              <p role="alert" class="text-terracotta-deep">
                {tr("ia.perso.erreur")}
              </p>
              <button
                type="button"
                onClick={fermerComposition}
                class="mt-5 rounded-full border border-ink px-6 py-3 text-sm font-medium hover:bg-ink hover:text-paper transition-colors"
              >
                {tr("cfg.retour")}
              </button>
            </div>
          );
          const attente = () => (
            <p class="flex items-center justify-center gap-2 py-16 text-ink-soft" role="status">
              <span class="ml-spinner" aria-hidden="true" />
              {tr("ia.perso.chargement")}
            </p>
          );
          return (
            <ErrorBoundary fallback={erreur()}>
              <Suspense fallback={attente()}>
                <Show
                  when={modulePersonnages()}
                  fallback={moduleManquant() ? erreur() : attente()}
                >
                  {(m) => {
                    const ComposerPersonnages = m().default;
                    return (
                      <ComposerPersonnages
                        langue={props.langue}
                        product={props.product}
                        publicId={c.publicId}
                        format={format() === "A3" ? "A3" : "A4"}
                        vue={c.vue}
                        orientation={orientationApercu()}
                        personnages={c.personnages}
                        onValider={validerComposition}
                        onRetour={fermerComposition}
                      />
                    );
                  }}
                </Show>
              </Suspense>
            </ErrorBoundary>
          );
        }}
      </Show>
      {/* Dans la modale (1040 px au plus) : l'aperçu à gauche à une taille où
          l'on juge une affiche, les réglages à droite. En plein écran (30/11),
          `ml-ia-grille` et `ml-ia-apercu` (global.css) reprennent les colonnes
          de la fenêtre des affiches personnalisables : l'aperçu aussi grand
          que la hauteur le permet, les étapes à 520 px au plus. */}
      <div
        class="ml-ia-grille grid gap-8 items-start md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]"
        style={{ display: composer() ? "none" : undefined }}
      >
        {/* ------------------------------ Aperçu ------------------------- */}
        {/* Collé en haut dès qu'il y a deux colonnes : sur la tablette, la
            colonne des réglages dépasse l'écran, et l'aperçu — la photo, la
            création en cours, les textes qu'on tape — sortait de la vue au
            moment précis où l'on touchait ce qui le change. */}
        <div class="ml-ia-apercu md:sticky md:top-0" data-sens={sensAffiche()}>
          <div
            ref={(el) => {
              boiteAffiche = el;
              // Le pincement et Ctrl + molette des ombres du ciel (01/12).
              if (modeCiel()) tailleOmbres.brancher(el);
            }}
            class="relative w-full overflow-hidden border border-ink/10 bg-paper-deep"
            style={{ "aspect-ratio": sensAffiche() === "paysage" ? "1.4142 / 1" : "1 / 1.4142" }}
          >
            {/* 08/12 : à l'étape 1, la photo prend la place de l'affiche
                montrée : c'est là qu'elle se cadre (photoEnCadrage). */}
            <Show
              when={apercu() && !photoEnCadrage()}
              fallback={
                <Show
                  when={photoLocale()}
                  fallback={
                    <AttenteAffiche
                      paysage={sensAffiche() === "paysage"}
                      ciel={modeCiel()}
                      texte={modeCiel() ? tr("ciel.attente") : tr("ia.apercu_vide")}
                    />
                  }
                >
                  {/* La photo du client, en attendant l'affiche : il voit tout
                      de suite que c'est bien la bonne qui part. Telle qu'elle
                      partira (03/12) : aux proportions de l'affiche, cadrée à
                      l'étape 1 (08/12, photoCadree) ; entière si on l'a
                      demandé. */}
                  <Show
                    when={modeCadrage() !== "entiere"}
                    fallback={
                      <img
                        src={photoLocale()!}
                        alt=""
                        class="absolute inset-0 h-full w-full object-contain opacity-40"
                      />
                    }
                  >
                    {photoCadree()}
                  </Show>
                </Show>
              }
            >
              {/* Pas de filigrane SVG ici : celui de /ia/apercu est CUIT dans
                  les pixels de l'image. Il protège donc mieux que le nôtre —
                  qui disparaîtrait si on enregistrait l'image seule — et deux
                  filigranes superposés rendaient l'affiche illisible. */}
              {/* Avec des personnages (20/11) : l'image, le muret et les
                  personnages, dessinés par l'aperçu du module — sans son
                  filigrane ni son texte. Les calques de texte ci-dessous
                  restent par-dessus, déplaçables comme avant. En attendant
                  le module, ou s'il ne vient pas, l'image seule. */}
              {/* 06/12 : l'image cadrée à l'étape 2 (imageCadree). Avec des
                  personnages, seule pendant « Ajuster » (leur aperçu dessine
                  son propre fond, qui ne se décale pas) ; « Ajuster » fermé,
                  ils reviennent sur la version recadrée (idPourLApercu). */}
              <Show
                when={!compoMontree() || !ajusterOuvert() || modeCiel()}
                fallback={imageCadree()}
              >
              <Show
                when={compoMontree()}
                fallback={montrerImageCadree() ? imageCadree() : imageApercu()}
              >
                {(compo) => {
                  // Le module, s'il n'est pas là, est redemandé (21/11) : les
                  // personnages paraissent dès qu'il arrive, par ce chemin ou
                  // par un autre (préchargement, composition).
                  if (!modulePersonnages()) void chargerPersonnages().catch(() => {});
                  return (
                    <ErrorBoundary fallback={imageApercu()}>
                      <Suspense fallback={imageApercu()}>
                        <Show when={modulePersonnages()} fallback={imageApercu()}>
                          {(m) => {
                            const ApercuPersonnages = m().ApercuPersonnages;
                            return (
                              <ApercuPersonnages
                                langue={props.langue}
                                publicId={idPourLApercu()!}
                                format={format() === "A3" ? "A3" : "A4"}
                                compo={compo()}
                                orientation={orientationApercu()}
                                alt={tr("ia.apercu_alt")}
                                repli={imageApercu}
                              />
                            );
                          }}
                        </Show>
                      </Suspense>
                    </ErrorBoundary>
                  );
                }}
              </Show>
              </Show>
            </Show>

            {/* Le texte, posé sur l'affiche comme sur les autres : même
                position (en haut), mêmes tailles, mêmes polices. Ce que le
                client voit ici est ce que le PDF imprimera. */}
            <Show when={lignesRemplies().length > 0}>
              {/* Deux calques de texte, même largeur, même unité de taille :
                  les lignes non touchées s'empilent en haut (calque 1), les
                  lignes déplacées sont posées à leur point (calque 2). Une
                  ligne passe de l'un à l'autre au premier geste. */}
              {/* Toute la mise en page — haut du bloc, marges, tailles,
                  interlignes, espaces, espacement des lettres — vient de
                  packages/types (mise-en-page-texte.ts), comme pour l'aperçu
                  des affiches classiques et pour le fichier d'impression. Une
                  ligne n'est jamais repliée : trop longue, elle est réduite
                  (reductionDeLigne), comme à l'impression. */}
              <div
                ref={calqueEmpile}
                style={{
                  position: "absolute",
                  left: "0",
                  right: "0",
                  top: `${HAUT_DU_TEXTE * 100}%`,
                  "text-align": "center",
                  "pointer-events": "none",
                  padding: `0 ${MARGE_DU_TEXTE * 100}%`,
                  "container-type": "inline-size",
                  "z-index": "200",
                }}
              >
                <Index each={lignesAffichees()}>
                  {(ligne, rang) => (
                    <Show when={typeof ligne().x !== "number"}>
                      <div
                        data-rang-texte={rang}
                        title={tr("ia.deplacer_ligne")}
                        // 01/12 : contour pointillé (survol ; toujours sur tablette).
                        class={CLASSE_LIGNE_GLISSABLE}
                        onPointerDown={(e) => attraperLigne(e, ligne().rang)}
                        style={{
                          "pointer-events": "auto",
                          cursor: "move",
                          "touch-action": "none",
                          "user-select": "none",
                          "font-family": familleCss(policeDeLigne(ligne().font, rang)),
                          color: couleur(),
                          "font-size": `${tailleDeLigneCqw(rang) * echelleTexte() * reductionDeLigne(rang) * facteurTailleLigne(ligne().taille)}cqw`,
                          "line-height": String(interligneDeLigne(rang)),
                          "letter-spacing": `${espacementDeLigne(rang)}em`,
                          "margin-top": `${espaceAvantLigne(rang)}em`,
                          "white-space": "nowrap",
                        }}
                      >
                        <MorceauxDeLigne
                          valeur={ligne().value}
                          police={policeDeLigne(ligne().font, rang)}
                        />
                      </div>
                    </Show>
                  )}
                </Index>
              </div>
              <div
                ref={calquePose}
                style={{
                  position: "absolute",
                  inset: "0",
                  "pointer-events": "none",
                  padding: `0 ${MARGE_DU_TEXTE * 100}%`,
                  "container-type": "inline-size",
                  "z-index": "201",
                }}
              >
                <Index each={lignesAffichees()}>
                  {(ligne, rang) => (
                    <Show when={typeof ligne().x === "number"}>
                      <div
                        data-rang-texte={rang}
                        title={tr("ia.deplacer_ligne")}
                        // 01/12 : contour pointillé (survol ; toujours sur tablette).
                        class={CLASSE_LIGNE_GLISSABLE}
                        onPointerDown={(e) => attraperLigne(e, ligne().rang)}
                        style={{
                          position: "absolute",
                          left: `${(ligne().x ?? 0.5) * 100}%`,
                          top: `${(ligne().y ?? 0.1) * 100}%`,
                          transform: "translate(-50%, -50%)",
                          // Les morceaux d'une ligne coupée à la main, centrés
                          // l'un sous l'autre, comme le fichier d'impression
                          // les pose.
                          "text-align": "center",
                          "white-space": "nowrap",
                          "pointer-events": "auto",
                          cursor: "move",
                          "touch-action": "none",
                          "user-select": "none",
                          "font-family": familleCss(policeDeLigne(ligne().font, rang)),
                          color: couleur(),
                          "font-size": `${tailleDeLigneCqw(rang) * echelleTexte() * reductionDeLigne(rang) * facteurTailleLigne(ligne().taille)}cqw`,
                          "line-height": String(INTERLIGNE_LIGNE_POSEE),
                          "letter-spacing": `${espacementDeLigne(rang)}em`,
                        }}
                      >
                        <MorceauxDeLigne
                          valeur={ligne().value}
                          police={policeDeLigne(ligne().font, rang)}
                        />
                      </div>
                    </Show>
                  )}
                </Index>
              </div>
            </Show>

            {/* Le dessin du ciel, qu'on attrape (01/12, voir attraperDessin) :
                sous les lignes de texte, qui restent attrapables par-dessus.
                Invisible au repos (le contour pointillé au survol de la
                souris, comme une ligne) ; pendant le geste et jusqu'au
                nouveau dessin, un fantôme translucide montre où il ira. */}
            <Show when={modeCiel() && apercu() && !occupe()}>
              <div
                role="button"
                tabIndex={0}
                aria-label={tr("ciel.deplacer_dessin")}
                title={tr("ciel.deplacer_dessin")}
                class={CLASSE_LIGNE_GLISSABLE}
                onPointerDown={attraperDessin}
                onKeyDown={clavierDessin}
                style={(() => {
                  const g = geometrieMontree();
                  const p = gesteDessin() ?? { x: g.x, y: g.y };
                  const visible = dessinEnAttente();
                  return {
                    position: "absolute",
                    left: `${(p.x - g.rx) * 100}%`,
                    top: `${(p.y - g.ry) * 100}%`,
                    width: `${g.rx * 200}%`,
                    height: `${g.ry * 200}%`,
                    "border-radius": "9999px",
                    "z-index": "100",
                    cursor: "move",
                    "touch-action": "none",
                    "user-select": "none",
                    color: couleur(),
                    ...(visible
                      ? { background: "rgba(255, 255, 255, 0.16)", outline: "1px dashed currentColor", "outline-offset": "0" }
                      : {}),
                  };
                })()}
              />
            </Show>
            {/* Les ombres du ciel, qu'on glisse de gauche à droite (01/12, voir
                attraperOmbre) : une poignée invisible sur la boîte de chacune,
                au-dessus du dessin, sous les lignes de texte (le contour
                pointillé au survol de la souris). Pendant le geste et jusqu'au
                nouveau dessin, un fantôme de sa forme montre où elle ira. */}
            <Show when={modeCiel() && apercu() && !occupe() ? boitesMontrees() : null}>
              {(boites) => (
                <Index each={boites()}>
                  {(b, rang) => {
                    const id = () => choixSilhouettes()[rang] ?? "";
                    const nom = () => `${tr("ciel.silh.deplacer")} : ${nomSilhouette(sansMiroir(id()) as SceneSilhouette)}`;
                    const pris = () => gesteOmbre()?.rang === rang;
                    const fantome = () => pris() || ombreEnAttente(rang, b());
                    return (
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={nom()}
                        title={nom()}
                        class={CLASSE_LIGNE_GLISSABLE}
                        onPointerDown={(e) => attraperOmbre(e, rang)}
                        onKeyDown={(e) => clavierOmbre(e, rang)}
                        style={(() => {
                          const demi = (b().x1 - b().x0) / 2;
                          const x = pris()
                            ? gesteOmbre()!.x
                            : fantome()
                              ? (placesOmbres()[rang] ?? (b().x0 + b().x1) / 2)
                              : (b().x0 + b().x1) / 2;
                          return {
                            position: "absolute",
                            left: `${(x - demi) * 100}%`,
                            top: `${b().y0 * 100}%`,
                            width: `${demi * 200}%`,
                            height: `${(b().y1 - b().y0) * 100}%`,
                            "z-index": "150",
                            // De gauche à droite seulement : la page défile encore au doigt.
                            "touch-action": "pan-y",
                            "user-select": "none",
                            color: couleur(),
                            ...(fantome()
                              ? { background: "rgba(255, 255, 255, 0.16)", outline: "1px dashed currentColor", "outline-offset": "0" }
                              : {}),
                          };
                        })()}
                      >
                        <Show when={fantome()}>
                          <span
                            class="pointer-events-none flex h-full w-full opacity-60"
                            style={id().endsWith(":m") ? { transform: "scaleX(-1)" } : undefined}
                          >
                            {dessinSilhouette(sansMiroir(id()), "h-full w-full")}
                          </span>
                        </Show>
                      </div>
                    );
                  }}
                </Index>
              )}
            </Show>
            <Show when={tailleOmbres.aide()}>
              <AideTailleGroupe messages={messagesTaille()} />
            </Show>

            {/* Pas de signature de la boutique sur l'aperçu : comme pour
                toutes les créations, elle n'est posée que sur le fichier
                d'impression (apps/api/src/pdf.ts, signaturePosee). */}

            <Show when={occupe()}>
              <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-paper/70 p-6 text-center">
                <span class="ml-spinner" aria-hidden="true" />
                <p class="text-sm font-medium">
                  {etape() === "envoi" ? tr("ia.envoi") : tr("ia.generation")}
                </p>
                <p class="text-xs text-ink-soft">{tr("ia.generation_duree")}</p>
                <p class="text-xs tabular-nums text-ink-soft">{secondes()} s</p>
              </div>
            </Show>
          </div>

          {/* La taille de toutes les ombres (01/12, Alexandra : « le curseur
              Taille des personnages à GAUCHE, sous l'aperçu, comme sur
              l'affiche personnalisée ») : le curseur − / + des affiches
              normales ; le pincement et Ctrl + molette sur l'aperçu. */}
          <Show when={modeCiel() && apercu() && choixSilhouettes().length > 0 && (volet() === "personnages" || volet() === "format")}>
            <CurseurTailleGroupe
              valeur={echelleVue()}
              min={TAILLE_GROUPE_MIN}
              max={TAILLE_GROUPE_MAX}
              onChange={tailleOmbres.regler}
              messages={messagesTaille()}
            />
          </Show>
          <Show when={apercu()}>
            <p class="mt-2 text-xs text-ink-soft">{tr("ia.filigrane_note")}</p>
          </Show>
          {/* 01/12 : dire, une fois pour toutes, que le ciel se déplace. */}
          <Show when={modeCiel() && apercu()}>
            <p class="mt-1 text-xs text-ink-soft">{tr("ciel.dessin_astuce")}</p>
          </Show>
          {/* 01/12 : et que les ombres se glissent, sur leur ligne. */}
          <Show when={modeCiel() && apercu() && choixSilhouettes().length > 0}>
            <p class="mt-1 text-xs text-ink-soft">{tr("ciel.silh.astuce")}</p>
          </Show>

          {/* Les affiches de la séance, dès qu'il y en a deux : un toucher
              sur une vignette la remet dans le grand aperçu ; la case la
              garde pour le panier. Vignettes assez grandes pour le doigt,
              sur la tablette du stand. */}
          {/* Pas sur le ciel étoilé (26/11, Alexandra : « supprime ça pour ce
              produit ») : on redessine son ciel, on ne collectionne pas les
              versions ; seule l'affiche montrée part au panier. */}
          <Show when={!modeCiel() && creations().length > 1}>
            <div class="mt-4">
              <p class="text-sm font-medium">
                {tr("ia.creations_titre").replace("{n}", String(creations().length))}
              </p>
              {/* Plus de phrase d'aide sous le titre (03/12) : la case « Garder » se lit seule. */}
              <ul class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
                <For each={creations()}>
                  {(c, i) => {
                    const vue = () => publicId() === c.publicId;
                    const gardee = () => aAjouter().includes(c.publicId);
                    const nom = () => tr("ia.creation_n").replace("{n}", String(i() + 1));
                    /**
                     * Ses personnages (20/11) : cochée avec d'autres, chacune
                     * part avec les siens, ou sans. Le nombre se lit sur la
                     * vignette, pour qu'on sache lesquelles en ont.
                     */
                    const nbPersonnages = () => compoDe(c.publicId)?.personnages.length ?? 0;
                    return (
                      <li class="relative">
                        <button
                          type="button"
                          disabled={occupe()}
                          onClick={() => revoir(c)}
                          aria-label={
                            nbPersonnages()
                              ? `${nom()} — ${nbPersonnages()} ${
                                  nbPersonnages() > 1 ? tr("panier.personnages") : tr("panier.personnage")
                                }`
                              : nom()
                          }
                          aria-current={vue() ? "true" : undefined}
                          class={`relative block w-full overflow-hidden border-2 bg-paper-deep transition-colors disabled:opacity-60 ${
                            vue() ? "border-ink" : "border-ink/15 hover:border-ink/45"
                          }`}
                          style={{ "aspect-ratio": c.sens === "paysage" ? "1.4142 / 1" : "1 / 1.4142" }}
                        >
                          <img src={c.apercu} alt="" loading="lazy" class="h-full w-full object-contain" />
                          <Show when={nbPersonnages()}>
                            <span
                              aria-hidden="true"
                              class="absolute bottom-1 right-1 inline-flex items-center gap-0.5 bg-ink px-1 py-0.5 text-[10px] font-medium leading-none text-paper"
                            >
                              <svg viewBox="0 0 12 12" class="h-2.5 w-2.5" fill="currentColor">
                                <circle cx="6" cy="3.5" r="2.3" />
                                <path d="M1.6 11.5c0-2.7 2-4.8 4.4-4.8s4.4 2.1 4.4 4.8z" />
                              </svg>
                              {nbPersonnages()}
                            </span>
                          </Show>
                        </button>
                        <label class="mt-1 flex cursor-pointer items-center gap-1.5 text-xs">
                          <input
                            type="checkbox"
                            checked={gardee()}
                            disabled={ajout()}
                            onChange={() => basculerAjout(c.publicId)}
                            class="h-5 w-5 accent-ink"
                            aria-label={`${tr("ia.garder")} — ${nom()}`}
                          />
                          {tr("ia.garder")}
                        </label>
                      </li>
                    );
                  }}
                </For>
              </ul>
            </div>
          </Show>
        </div>

        {/* ---------------------------- Commandes ------------------------ */}
        {/* Les étapes (27/11, voir `volet`) : les pastilles en haut, une étape
            à la fois, la barre « Retour / Continuer » collée au bas de la
            fenêtre. `min-w-0` : la rangée des pastilles ne passe jamais à la
            ligne ; sans lui, sa largeur minimale élargissait la colonne, et
            la fenêtre défilait de côté sur un téléphone de 320 px. */}
        <div class="min-w-0">
          {/* Les pastilles, comme celles du module des affiches
              personnalisables (`.ml-cfg-etapes`) : sur une ligne, numérotées,
              celle de l'étape montrée pleine (`aria-current`). Chacune se
              touche à tout moment, pour revenir modifier comme pour aller
              plus loin. */}
          <div
            ref={rangeeOnglets}
            class="ml-cfg-etapes mt-1 flex flex-nowrap gap-1.5"
            role="group"
            aria-label={tr("ia.etapes")}
          >
            <For each={ongletsVisibles()}>
              {(o, i) => {
                const vu = () => volet() === o;
                return (
                  <button
                    type="button"
                    data-etape={o}
                    aria-controls={idEtape(o)}
                    aria-current={vu() ? "step" : undefined}
                    // Grisées tant que l'affiche n'existe pas (03/12).
                    disabled={!ongletOuvert(o)}
                    onClick={() => allerA(o, true)}
                    // Le modèle des étapes de TOUTES les affiches (01/12,
                    // Alexandra : « que les étapes soient comme le produit
                    // affiche-a-partir-de-votre-photo était avant mais sur tous
                    // les produits ») : cases droites, noire pour l'étape en
                    // cours, grises sinon. Le module (packages/configurator,
                    // index.tsx) et le mur de photos reprennent ces couleurs.
                    class={`ml-cfg-etape inline-flex min-h-8 min-w-0 flex-auto items-center justify-center whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      vu() ? "bg-ink text-paper" : "bg-ink/10 text-ink enabled:hover:bg-ink/15"
                    }`}
                  >
                    <span class="min-w-0 overflow-hidden text-ellipsis">
                      {i() + 1}. {nomOnglet(o)}
                    </span>
                  </button>
                );
              }}
            </For>
          </div>

          {/* 1. Photo — le style, la photo, ce qui en fait une affiche — ou
              Ciel — son formulaire. « Générer une autre version » et
              « Recommencer » sont ici, près de ce qu'ils refont. */}
          <div id={idEtape("source")} hidden={volet() !== "source"}>
            <Show when={modeCiel()}>
              <div class="mt-5">
                <CielEtoile
                  langue={props.langue ?? LANGUE_DEFAUT}
                  productId={Number(props.product.id)}
                  occupe={occupe() || !!composer()}
                  onCree={cielCree}
                  texte={texteCiel()}
                  silhouettes={ombresCiel().silhouettes}
                  placesSilhouettes={ombresCiel().places}
                  echellesSilhouettes={ombresCiel().echelles}
                  echelleSilhouettes={echelleCiel()}
                  positionDessin={positionDessin()}
                  initial={reglagesCielInitiaux()}
                  hauteurTexte={hauteurTexteCiel()}
                  onReglage={reglageCiel}
                  onIncomplet={setCielIncomplet}
                />
              </div>
            </Show>
            <Show when={!modeCiel()}>
              {/* 03/12 (Alexandra : « y'a trop de trucs sur le parcours […]
                  il faut simplifier à mort, les gens se perdent ») : UN écran.
                  En haut, de quoi choisir la photo ; dessous, les styles ; en
                  bas, UN bouton, « Créer mon affiche ». Le sens et la
                  précision sont dans « Plus d'options », replié. Plus de
                  consigne permanente (« photo nette »), plus de « Recadrer »,
                  « Recommencer » ni « Choisir une photo » en double. */}

              {/* La photo. Sur le site, la zone de dépôt : clic OU
                  glisser-déposer, un vrai <input> dedans, utilisable au
                  clavier et aux lecteurs d'écran. `relative` (21/11) : le
                  champ masqué (sr-only) est en position absolue ; sans ancêtre
                  positionné, il faisait défiler le fond de la fenêtre. Sans
                  photo, elle porte le gros bouton « Choisir ma photo » ; avec
                  une photo, elle tient sur une ligne : « Ajouter des photos »
                  (le montage), ou « Changer de photo ». */}
              {/* Au stand, ni zone de dépôt ni bouton fichier (03/12,
                  Alexandra : « enlever la zone "Déposez vos photos ici" pour
                  les stands, c'est juste pour moi en mode test ») : le QR code
                  seul, ouvert d'emblée (RelaisPhoto, `ouvrirSeul`). En
                  développement, elle reste, pour les essais (depotFichiers). */}
              <Show when={depotFichiers()}>
                <label
                  class={`relative mt-5 flex items-center justify-center border-2 border-dashed text-center transition-colors ${
                    zoneCompacte() ? "gap-2 px-4 py-3" : "flex-col gap-2 px-4 py-6"
                  } ${
                    survol()
                      ? "cursor-pointer border-terracotta bg-terracotta/5"
                      : "cursor-pointer border-ink/25 hover:border-ink/50"
                  } ${occupe() ? "pointer-events-none opacity-60" : ""} has-focus-visible:ring-2 has-focus-visible:ring-terracotta has-focus-visible:ring-offset-2`}
                  onDragOver={(e) => {
                    // Toujours retenu, même éteinte : une photo lâchée à côté du
                    // but ne doit pas remplacer la boutique par l'image seule.
                    e.preventDefault();
                    setSurvol(true);
                  }}
                  onDragLeave={() => setSurvol(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setSurvol(false);
                    photosChoisies([...(e.dataTransfer?.files ?? [])]);
                  }}
                  data-depot-photo
                >
                  <input
                    ref={champFichier}
                    type="file"
                    accept={TYPES_PHOTO.join(",")}
                    multiple={!!props.montage}
                    class="sr-only"
                    disabled={occupe()}
                    onChange={(e) => {
                      const l = [...(e.currentTarget.files ?? [])];
                      // Remise à zéro : rechoisir LE MÊME fichier doit relancer.
                      e.currentTarget.value = "";
                      photosChoisies(l);
                    }}
                  />
                  <Show
                    when={zoneCompacte()}
                    fallback={
                      <>
                        {/* Le gros bouton : un <span> dans le <label>, qui
                            ouvre le champ comme le reste de la zone. */}
                        <span class="rounded-full bg-ink px-8 py-3 font-medium text-paper">
                          {tr("ia.choisir_photo")}
                        </span>
                        <span class="hidden text-xs text-ink-soft md:block">{tr("ia.depot_ou")}</span>
                      </>
                    }
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      class="shrink-0"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                    >
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span class="text-sm font-medium">
                      {tr(avecMontage() ? "ia.ajouter_photos" : "ia.changer_photo")}
                    </span>
                  </Show>
                  {/* Les formats pour les seuls lecteurs d'écran : un fichier
                      refusé le dit de toute façon (ia.err.format). */}
                  <span class="sr-only">{tr("ia.depot_formats")}</span>
                </label>
              </Show>

              {/* Le relais du téléphone : au stand toujours (le QR code
                  d'emblée), sur le site sur un grand écran (21/11, un bouton
                  l'ouvre). Mêmes règles qu'avant : la photo du téléphone passe
                  par photosChoisies (une à la fois hors du mur, `max` à 1) ;
                  le relais passe au montage et en revient sur le même code
                  (`passerLaMain`, `reprise`) ; pendant un envoi, une création
                  ou la composition des personnages, ce qui arrive attend
                  (`occupe`). L'étape cachée reste montée : il reste à l'écoute. */}
              <Show when={props.stand || grandEcran()}>
                <div ref={boiteRelais}>
                  <RelaisPhoto
                    langue={props.langue}
                    stand={!!props.stand}
                    disponible={true}
                    occupe={occupe() || !!composer()}
                    photos={photosDeLaFenetre()}
                    // Plusieurs photos depuis le téléphone (03/12) : dès la
                    // deuxième, le mur de photos (photosChoisies).
                    max={avecMontage() ? murMax() : 1}
                    ouvrirSeul={!!props.stand}
                    reprise={() => {
                      const r = relaisAReprendre;
                      relaisAReprendre = null;
                      return r;
                    }}
                    passerLaMain={(f) => (passerLeRelais = f)}
                    onPhotos={(l, encore) => photosChoisies(l, encore, true)}
                    onRetrait={retireesDuTelephone}
                  />
                </div>
              </Show>
              <Show when={rappelPhoto() && !photoOriginale()}>
                <p role="alert" class="mt-2 bg-terracotta/10 px-3 py-2 text-sm font-medium text-terracotta-deep">
                  {tr("ia.choisir_photo_dabord")}
                </p>
              </Show>

              {/* La photo choisie, en vignette : son nom, son sens, et la
                  croix qui la retire (le cadrage, revenu à l'étape 1 le
                  08/12, est juste dessous : « Déplacer ou zoomer
                  l'affiche ») — l'étape
                  revient à vide (reprendreDepart), les affiches déjà créées
                  restent dans « Vos créations ». La croix ronde et noire du
                  montage (MurDePhotos.tsx) : un rond de 32 px dans un bouton
                  de 44 px, la taille d'un doigt. */}
              <Show when={nomPhoto()}>
                <div class="mt-3 flex items-center gap-3 border border-ink/20 p-2" data-photo-choisie>
                  <Show
                    when={photoLocale()}
                    fallback={<span aria-hidden="true" class="h-16 w-16 shrink-0 rounded-md bg-paper-deep" />}
                  >
                    <img src={photoLocale()!} alt="" class="h-16 w-16 shrink-0 rounded-md object-cover" />
                  </Show>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm text-ink-soft" title={nomPhoto() ?? undefined}>
                      {nomPhoto()}
                    </span>
                    {/* Le sens de l'affiche, ICI, avec la photo dont il dit le
                        cadrage (03/12, Alexandra : « je trouve pas ça logique
                        où c'est actuellement ») : il suit la photo tout seul
                        (sensDeLaPhoto) ; deux petits boutons pour le changer. */}
                    <span class="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("ia.orientation")}>
                      <For each={["portrait", "paysage"] as const}>
                        {(sens) => (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={orientation() === sens}
                            disabled={occupe() || !!composer()}
                            onClick={() => {
                              sensChoisiALaMain = true;
                              setOrientation(sens);
                            }}
                            class={`ml-choix inline-flex min-h-8 items-center gap-1.5 border border-ink/15 px-2.5 py-1 text-xs hover:border-ink/45 disabled:opacity-60 ${
                              orientation() === sens ? "font-semibold" : ""
                            }`}
                            data-sens={sens}
                          >
                            <span
                              aria-hidden="true"
                              class={`inline-block border-2 border-current ${sens === "portrait" ? "h-4 w-3" : "h-3 w-4"}`}
                            />
                            {tr(sens === "portrait" ? "ia.portrait" : "ia.paysage")}
                          </button>
                        )}
                      </For>
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={tr("ia.supprimer_photo")}
                    title={tr("ia.supprimer_photo")}
                    disabled={occupe() || !!composer()}
                    onClick={(e) => {
                      // La croix part avec la photo (01/12) : si elle avait le
                      // focus — au clavier —, il passe à la zone de dépôt qui
                      // prend sa place, au lieu de retomber hors de la fenêtre.
                      const avaitLeFocus = document.activeElement === e.currentTarget;
                      reprendreDepart();
                      if (avaitLeFocus && depotFichiers()) champFichier?.focus({ preventScroll: true });
                    }}
                    class="group -mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center outline-hidden [-webkit-tap-highlight-color:transparent] disabled:cursor-not-allowed"
                  >
                    <span
                      aria-hidden="true"
                      class="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-lg leading-none text-paper group-enabled:group-hover:bg-ink/85 group-enabled:group-active:bg-terracotta group-enabled:group-active:shadow-[0_0_0_4px_rgba(156,22,22,0.3)] group-focus-visible:ring-2 group-focus-visible:ring-terracotta group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-paper group-disabled:opacity-40 motion-safe:transition motion-safe:group-enabled:group-active:scale-95"
                    >
                      ×
                    </span>
                  </button>
                </div>
              </Show>

              {/* « Déplacer ou zoomer l'affiche », à l'étape 1 (08/12,
                  Alexandra : « déplacer ou zoomer l'affiche doit être étape 1
                  en fait ») : la photo se cadre dans l'aperçu avant la
                  création. Le même panneau qu'à l'étape 2 avant ; plus de
                  bouton pour l'ouvrir ou le fermer (08/12, « Cadrage
                  terminé » : « enlève ça ») : il est toujours là. */}
              <Show when={photoEnCadrage()}>
                <div class="mt-3 border border-ink/15 p-3" data-cadrer-photo-panneau>
                  <p class="text-sm text-ink-soft">{tr("ia.ajuster.aide")}</p>
                  <div class="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-label={tr("mur.case.moins")}
                      title={tr("mur.case.moins")}
                      disabled={cadragePhotoMontre().zoom <= 1}
                      onClick={() =>
                        changerCadragePhoto({ ...cadragePhotoMontre(), zoom: cadragePhotoMontre().zoom / 1.1 })
                      }
                      class="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-ink/30 text-lg hover:border-ink disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min="1"
                      max={zoomMaxPhoto()}
                      step="0.01"
                      value={cadragePhotoMontre().zoom}
                      disabled={zoomMaxPhoto() <= 1}
                      aria-label={tr("ia.recadrage.zoom")}
                      title={tr("ia.recadrage.zoom")}
                      onInput={(e) =>
                        changerCadragePhoto({ ...cadragePhotoMontre(), zoom: Number(e.currentTarget.value) }, false)
                      }
                      onChange={(e) =>
                        changerCadragePhoto({ ...cadragePhotoMontre(), zoom: Number(e.currentTarget.value) })
                      }
                      class="min-h-11 w-36 flex-1 accent-ink"
                    />
                    <button
                      type="button"
                      aria-label={tr("mur.case.plus")}
                      title={tr("mur.case.plus")}
                      disabled={cadragePhotoMontre().zoom >= zoomMaxPhoto() - 0.0001}
                      onClick={() =>
                        changerCadragePhoto({ ...cadragePhotoMontre(), zoom: cadragePhotoMontre().zoom * 1.1 })
                      }
                      class="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-ink/30 text-lg hover:border-ink disabled:opacity-40"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      disabled={cadrageNeutre(cadragePhotoMontre())}
                      onClick={() => changerCadragePhoto(CADRAGE_DEPART)}
                      class="min-h-11 px-2 text-sm underline underline-offset-4 hover:text-terracotta disabled:opacity-40"
                    >
                      {tr("ia.ajuster.remettre")}
                    </button>
                  </div>
                </div>
              </Show>

              {/* Les styles, en vignettes, « Mur de photos » en 2e (02/12).
                  Une carte par style — sa première image, son nom —, assez
                  grande pour le doigt. TOUJOURS une rangée qui défile de côté
                  (27/11, Alexandra : « ça doit tjs rester scroll
                  horizontal ») ; un peu de marge en haut et à droite : la
                  coche du style choisi déborde du coin de sa carte. */}
              <Show when={choixDuStyle() || avecMontage()}>
                <div ref={blocStyle}>
                  <p class="mt-6 font-medium">{tr("ia.style_titre")}</p>
                  <Show when={rappelStyle() && styleManquant()}>
                    <p role="alert" class="mt-2 bg-terracotta/10 px-3 py-2 text-sm font-medium text-terracotta-deep">
                      {tr("ia.style_manquant")}
                    </p>
                  </Show>
                  <ZoneDefilante
                    sens="horizontal"
                    versDebut={tr("cfg.precedent")}
                    versFin={tr("cfg.suivant")}
                    class="mt-1 flex snap-x gap-3 overflow-x-auto pb-1 pr-2 pt-2"
                  >
                    <For each={styles()}>
                      {(st, rangStyle) => {
                        const actif = () => styleChoisi() === st.id;
                        const image = assetUrl(st.images[0], 400);
                        return (
                          <>
                          <button
                            type="button"
                            aria-pressed={actif()}
                            disabled={occupe()}
                            // Toucher le style déjà choisi le GARDE : il est
                            // obligatoire, et un second appui involontaire sur
                            // la tablette ne doit pas éteindre la suite.
                            onClick={() => {
                              setStyleChoisi(st.id);
                              setRappelStyle(false);
                            }}
                            // Le choix fait se dessine par `ml-choix` (global.css).
                            class="ml-choix flex w-[8.5rem] shrink-0 snap-start flex-col border border-ink/15 text-left hover:border-ink/45 disabled:opacity-60 sm:w-[9.5rem]"
                          >
                            <Show when={image} fallback={<AttenteStyle titre={st.titre} />}>
                              <img
                                src={image!}
                                alt=""
                                loading="lazy"
                                class="aspect-[4/5] w-full object-cover"
                              />
                            </Show>
                            <span
                              class={`px-3 py-2.5 text-sm ${actif() ? "font-semibold" : ""}`}
                            >
                              {st.titre}
                            </span>
                          </button>
                          {/* 02/12 : « propose le mur de photos en 2e dans la liste des styles ». */}
                          <Show when={rangStyle() === 0}>{carteMur()}</Show>
                          </>
                        );
                      }}
                    </For>
                    {/* « Mur de photos » (02/12) : le choisir ouvre le montage,
                        avec la photo d'ici s'il y en a une — jusqu'à 9
                        (MurDePhotos.tsx). Aucun autre style : la carte seule. */}
                    <Show when={styles().length === 0}>{carteMur()}</Show>
                  </ZoneDefilante>
                </div>
              </Show>

              {/* La précision, sous les styles : c'est une consigne pour le
                  dessin (03/12). Le champ est affiché d'emblée (Alexandra :
                  « mets pas le petit +, tu affiches le champ de base »). */}
              <label class="mt-4 block text-sm">
                <span class="font-medium">{tr("ia.precision")}</span>
                <input
                  type="text"
                  value={precision()}
                  disabled={occupe()}
                  placeholder={tr("ia.precision_exemple")}
                  onInput={(e) => setPrecision(e.currentTarget.value)}
                  class="mt-1 w-full border border-ink/20 bg-paper px-3 py-2 text-sm focus:border-ink focus:outline-none disabled:opacity-60"
                />
              </label>

              {/* Le texte n'est plus ici depuis le 06/12 : à l'étape 2, à côté
                  des personnages (Margaux : « mettre le texte au même niveau
                  que les personnages, donc à l'étape 2 »). */}

              <Show when={messageEchec() && ongletEchec() === "source"}>
                <p
                  ref={messagePhoto}
                  role="status"
                  class="mt-4 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep"
                >
                  {messageEchec()}
                </p>
              </Show>
              {/* UN bouton (03/12) : découpe, envoi et création d'un seul appui
                  (creerMonAffiche). Sans style, il amène au choix ; sans
                  photo, il ouvre le choix du fichier (au stand, montre le QR
                  code). */}
              {/* 06/12 : l'affiche est là, « Continuer », sans nouvelle
                  création ; la photo a changé depuis, « Recréer mon affiche »
                  avec son avertissement, et lui seulement dans ce cas ; sinon
                  « Créer mon affiche » (voir affichePrete, aRecreer). */}
              <Show when={aRecreer()}>
                <p class="mt-5 border-l-4 border-terracotta bg-terracotta/5 px-4 py-3 text-sm text-ink" role="note">
                  {/* 08/12 : la même photo, cadrée autrement à l'étape 1. */}
                  {cadrageAChange() ? tr("ia.recreer_avis_cadrage") : tr("ia.recreer_avis")}
                </p>
              </Show>
              <div class={aRecreer() ? "mt-4" : "mt-6"}>
                <button
                  type="button"
                  disabled={occupe()}
                  aria-busy={occupe()}
                  onClick={() => (affichePrete() ? allerA("affiche", true) : void creerMonAffiche())}
                  class="w-full rounded-full bg-ink px-8 py-3.5 font-medium text-paper transition-colors hover:bg-ink/85 disabled:opacity-60 sm:w-auto"
                  data-creer-affiche
                >
                  <Show when={affichePrete()} fallback={aRecreer() ? tr("ia.recreer") : tr("ia.generer")}>
                    <span class="inline-flex items-center gap-2">
                      {tr("cfg.continuer")}
                      <span aria-hidden="true">→</span>
                    </span>
                  </Show>
                </button>
              </div>
            </Show>
          </div>

          {/* 2. Votre affiche (03/12) : l'attente, puis le résultat, deux
              boutons — « Une autre version » et « Continuer » —, et sous eux
              les volets FERMÉS « Ajouter du texte (facultatif) » (06/12,
              Margaux : « mettre le texte au même niveau que les personnages,
              donc à l'étape 2 » ; il était à l'étape 1 depuis le 03/12) et
              « Ajouter des personnages ». Le texte est posé par-dessus
              l'image : le changer ne recrée rien, ne coûte rien. Rien de
              tout cela avant que l'affiche existe : la pastille est grisée. */}
          <Show when={!modeCiel()}>
            <div id={idEtape("affiche")} hidden={volet() !== "affiche"}>
              <Show when={occupe()}>
                <div class="mt-6 flex items-start gap-3" role="status" data-attente-affiche>
                  <span class="ml-spinner mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p class="font-medium">{etape() === "envoi" ? tr("ia.envoi") : tr("ia.attente_titre")}</p>
                    <p class="mt-1 text-sm text-ink-soft">{tr("ia.generation_duree")}</p>
                  </div>
                </div>
              </Show>
              <Show when={messageEchec() && ongletEchec() === "affiche"}>
                <p
                  ref={messageAffiche}
                  role="status"
                  class="mt-5 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep"
                >
                  {messageEchec()}
                </p>
              </Show>
              {/* Caché, pas démonté, pendant une autre version : les volets
                  restent ouverts comme on les a laissés. */}
              <div hidden={!apercu() || occupe()}>
                <div class="mt-5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={occupe() || ajout()}
                    onClick={autreVersion}
                    class="rounded-full border border-ink px-6 py-3 text-sm font-medium transition-colors hover:bg-ink hover:text-paper disabled:opacity-60"
                    data-autre-version
                  >
                    {libelleAutreVersion()}
                  </button>
                  {/* « Déplacer ou zoomer l'affiche » n'est plus ici depuis le
                      08/12 (Alexandra : « doit être étape 1 en fait ») : il
                      cadre la photo à l'étape 1, avant la création. */}
                  <button
                    type="button"
                    disabled={recadrageEnCours()}
                    aria-busy={recadrageEnCours()}
                    onClick={async () => {
                      // Le cadrage s'applique ici (gratuit, réutilisé s'il l'a
                      // déjà été) : la suite voit l'affiche telle qu'imprimée.
                      setAjusterOuvert(false);
                      setCadrageVif(null);
                      if (await appliquerRecadrage()) allerA("format", true);
                      else signalerEchec("affiche");
                    }}
                    class="inline-flex items-center gap-2 rounded-full bg-ink px-8 py-3 font-medium text-paper transition-colors hover:bg-ink/85 disabled:opacity-60"
                    data-continuer
                  >
                    <Show when={recadrageEnCours()}>
                      <span class="ml-spinner" aria-hidden="true" />
                    </Show>
                    {tr("cfg.continuer")}
                    <span aria-hidden="true">→</span>
                  </button>
                </div>
                <div class="mt-4">
                  {/* 06/12 : le texte revient ici, juste avant les personnages
                      (mt-3 de chaque volet), fermé par défaut. */}
                  {voletFerme(tr("ia.ajouter_texte"), blocTextes, "texte")}
                  {voletFerme(tr("ia.ajouter_personnages"), blocPersonnages, "personnages")}
                </div>
              </div>
            </div>
          </Show>

          {/* Le ciel étoilé garde ses étapes Texte et Personnages (03/12 :
              rien n'y bouge, sinon qu'elles attendent le ciel dessiné). */}
          <Show when={modeCiel()}>
            <div id={idEtape("texte")} hidden={volet() !== "texte"}>
              {blocTextes()}
            </div>
            <div id={idEtape("personnages")} hidden={volet() !== "personnages"}>
              <Show
                when={apercu()}
                fallback={<p class="mt-5 text-sm text-ink-soft">{tr("ia.etape.creer_dabord")}</p>}
              >
                {blocSilhouettes()}
              </Show>
            </div>
          </Show>

          {/* 3. Le format, puis le panier : « Ajouter au panier » reste
              éteint tant qu'aucune affiche n'existe. Un refus du panier se lit
              juste au-dessus. */}
          <div id={idEtape("format")} hidden={volet() !== "format"}>
            {blocFormats("mt-5")}
            <Show when={!apercu()}>
              <p class="mt-5 text-sm text-ink-soft">{tr("ia.etape.creer_dabord")}</p>
            </Show>
            <Show when={messageEchec() && ongletEchec() === "format"}>
              <p
                ref={messageFormat}
                role="status"
                class="mt-4 border border-terracotta/40 bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep"
              >
                {messageEchec()}
              </p>
            </Show>
            <div class="mt-6 flex flex-wrap items-center gap-3">
              <Show when={apercu()}>{blocQuantite()}</Show>
              {boutonAjouter()}
            </div>
          </div>

          {/* La barre « Retour / Continuer » : le ciel seulement depuis le
              03/12 ; l'affiche photo a ses boutons dans ses étapes, et les
              pastilles pour revenir en arrière. */}
          <Show when={modeCiel()}>{barreDesEtapes()}</Show>
        </div>
      </div>
    </div>
    </div>
    </div>
      </Show>
    </>
  );
}
