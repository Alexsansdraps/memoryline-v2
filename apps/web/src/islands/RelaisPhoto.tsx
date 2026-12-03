/// <reference lib="dom" />
import { createEffect, createSignal, on, onCleanup, Show, type JSX } from "solid-js";
import { lien, t, LANGUE_DEFAUT, type Langue } from "../i18n/utils.ts";
import { ErreurRelais, fermerRelais, ouvrirRelais, type RelaisOuvert } from "../lib/ia.ts";
import {
  envoyerVignetteSeance,
  lireSeanceEcran,
  nouvelleCle,
  petiteImage,
  prendrePhotoSeance,
  rapporterSeance,
  type MotifRefus,
} from "../lib/seance-photos.ts";

/**
 * « Envoyer des photos depuis votre téléphone » — sur la tablette du stand,
 * et (21/11) sur les grands écrans du site.
 *
 * Au marché de Noël, la photo à mettre en affiche est dans le téléphone du
 * client. Plutôt que de la faire passer par un courriel ou une messagerie, la
 * tablette montre un QR code et une adresse courte : le client scanne, et ses
 * photos arrivent ici. Elles suivent ensuite EXACTEMENT le chemin d'une photo
 * choisie sur la tablette (`onPhotos`) : une seule, l'affiche photo ; deux à
 * sept, le montage ; au-delà, le montage dit que les suivantes n'ont pas été
 * ajoutées. Jamais de création lancée d'office : c'est une dépense, elle part
 * d'un geste.
 *
 * Au stand, le relais s'ouvre au premier clic, avec le numéro du stand de
 * l'adresse de la tablette (30/11, Alexandra : « enlever le système de code
 * de stand, c'est chiant et inutile ! ») — comme pour valider les ventes. Sur
 * le site (21/11), sans numéro : l'API le borne à sa façon. La fiche ne le
 * montre que sur un grand écran (AfficheIA.tsx).
 *
 * LA SÉANCE SYNCHRONISÉE (02/12, Alexandra : « par contre il marche pas bien
 * l'envoi par QR code, on doit pouvoir synchroniser le site avec le tel, sur
 * le tel on choisit toutes les photos qu'on veut et ça les ajoute sur la
 * tablette, si on en supprime une ça la supp de la tablette, etc. ») : la
 * liste des photos est la MÊME des deux côtés, le temps du code. Le client en
 * choisit plusieurs d'un coup sur son téléphone, elles arrivent toutes ici ;
 * une croix là-bas la retire ici ; une photo ajoutée ou retirée ici (disque,
 * croix, « Annuler ») l'est là-bas, vignette comprise, dans l'ordre de
 * l'écran. C'est l'écran qui fait foi : il dit sa liste (`photos`) au
 * serveur, qui ne fait que la boîte aux lettres (apps/api/src/ia-relais.ts).
 * Le relais ne s'arrête plus à la première photo : il écoute jusqu'au bout
 * du code, sauf pendant un envoi ou une création (`occupe`), où ce qui
 * arrive attend son tour sur le serveur. Le téléphone qui se déconnecte ne
 * bloque rien : les photos déjà là restent.
 *
 * Chaque photo a une CLÉ (cleDePhoto), la même d'une fenêtre à l'autre : la
 * photo du téléphone garde la sienne, celle du disque en reçoit une. Rien ne
 * se double, ni sur le serveur, ni ici.
 *
 * L'écran PASSE voir la séance toutes les secondes et demie, plutôt que de
 * garder une connexion ouverte : un wifi de marché coupe les connexions
 * longues sans prévenir, un passage manqué se rattrape au suivant.
 */

/** Une photo déposée sur le téléphone arrive ici en moins de deux secondes. */
const SONDAGE_MS = 1500;

/**
 * Au-delà de l'échéance, on laisse au serveur le temps de le dire lui-même.
 * L'horloge d'une tablette n'est pas toujours juste ; la sienne fait foi.
 */
const TOLERANCE_MS = 10_000;

/** Une photo remise à la fenêtre et jamais rangée en une minute : on n'en attend plus rien (le serveur non plus). */
const LIVREE_MS = 60_000;

type Etat = "ferme" | "ouverture" | "attente" | "relie" | "expire" | "erreur";

/** Un bouton secondaire, assez grand pour le doigt. */
const SECONDAIRE =
  "border border-ink/30 px-4 py-2.5 text-sm font-medium transition-colors hover:border-ink disabled:opacity-60";

/**
 * La clé de chaque photo de la fenêtre (02/12) : tirée à la première
 * demande, gardée tant que le fichier vit. Les deux fenêtres (affiche photo,
 * montage) se passent les MÊMES fichiers : la clé les suit.
 */
const clesDesPhotos = new WeakMap<File, string>();
export function cleDePhoto(f: File): string {
  let cle = clesDesPhotos.get(f);
  if (!cle) {
    cle = nouvelleCle();
    clesDesPhotos.set(f, cle);
  }
  return cle;
}

/**
 * La fenêtre n'a pas gardé cette photo (02/12) : plus de 7, ou illisible.
 * Si elle venait du téléphone, il le dira (et la retirera de sa liste).
 */
const refusDesPhotos = new WeakMap<File, MotifRefus>();
export function photoRefusee(f: File, motif: MotifRefus): void {
  refusDesPhotos.set(f, motif);
}

/**
 * Un relais passé d'une fenêtre à l'autre (01/12 au soir). Passer de
 * l'affiche photo au montage, ou revenir du montage par « Créer l'affiche
 * avec cette seule photo » (AfficheIA.tsx, MurDePhotos.tsx, AffichePhoto.tsx),
 * démonte une fenêtre, et son relais avec elle : fermé, le code mourait, le
 * téléphone répondait « Ce code a expiré » et une photo déjà déposée se
 * perdait. Transmis (`passerLaMain`), il reste ouvert, et le relais de
 * l'autre fenêtre le reprend (`reprise`) : le client continue d'envoyer sans
 * rescanner. Avec la séance (02/12), le relais emporte aussi ce qu'il n'a
 * pas encore dit au serveur : sans cela, l'autre fenêtre reprendrait les
 * mêmes photos une seconde fois.
 */
export interface RelaisTransmis {
  relais: RelaisOuvert;
  /** L'échéance du code, en heure de la tablette. */
  fin: number;
  /** À l'écoute du téléphone, ou relié à lui. */
  etat: "attente" | "relie";
  /** Les photos du téléphone remises à la fenêtre, pas encore rangées : clé, fichier, heure. */
  livrees: [string, File, number][];
  /** Celles dont le serveur ne sait pas encore qu'elles sont prises. */
  prises: string[];
  /** Les retraits du téléphone faits ici, pas encore confirmés au serveur. */
  retraitsFaits: string[];
}

const memeListe = (a: string[], b: string[] | null) =>
  !!b && a.length === b.length && a.every((c, i) => c === b[i]);

export default function RelaisPhoto(props: {
  langue?: Langue;
  /**
   * La tablette du stand (absent : la tablette aussi, comme avant le 21/11).
   * Faux : un écran du site — ni numéro de stand, ni phrase qui parle de toucher.
   */
  stand?: boolean;
  /** Faux tant qu'un style reste à choisir : la même règle que la zone de dépôt. */
  disponible: boolean;
  /**
   * La fenêtre envoie une photo ou crée une affiche : ce qui arrive du
   * téléphone (photos, retraits) attend sur le serveur qu'elle ait fini.
   */
  occupe: boolean;
  /** Les photos de la fenêtre, dans son ordre (02/12) : c'est la liste que voit le téléphone. */
  photos: File[];
  /** Combien elle en prend (02/12) : 7 au montage, 1 sur une affiche sans montage. */
  max: number;
  /**
   * Des photos arrivées du téléphone, à traiter comme des photos choisies ici
   * (02/12 : plusieurs d'un coup). `encore` : combien sont encore en route —
   * l'affiche photo en fait un montage dès la première.
   */
  onPhotos: (fichiers: File[], encore: number) => void;
  /** Le client a retiré ces photos d'une croix sur son téléphone (02/12) : elles partent d'ici aussi. */
  onRetrait: (fichiers: File[]) => void;
  /**
   * De quoi passer le relais à l'autre fenêtre (01/12), donné une fois, à
   * la création : la fenêtre l'appelle juste avant de se démonter pour
   * l'autre. Il rend le code encore ouvert, que le démontage ne fermera pas
   * (RelaisTransmis) ; null s'il n'y en a pas, et le démontage ferme alors
   * ce qui reste, comme avant.
   */
  passerLaMain?: (transmettre: () => RelaisTransmis | null) => void;
  /**
   * Le relais transmis par l'autre fenêtre (01/12 au soir), demandé une fois,
   * à la création : on en est où il en était là-bas.
   */
  reprise?: () => RelaisTransmis | null;
}): JSX.Element {
  const langue = props.langue ?? LANGUE_DEFAUT;
  const tr = t(langue);
  /** Fixé au montage : la fiche ne passe pas du stand au site sous les yeux. */
  const auStand = props.stand !== false;

  const [etat, setEtat] = createSignal<Etat>("ferme");
  const [relais, setRelais] = createSignal<RelaisOuvert | null>(null);
  const [message, setMessage] = createSignal<string | null>(null);
  /** Le QR code, en SVG. Null tant qu'il se dessine — l'adresse écrite suffit. */
  const [qr, setQr] = createSignal<string | null>(null);
  /** L'échéance du code en heure de la TABLETTE, recalée à chaque passage. */
  const [fin, setFin] = createSignal(0);
  const [maintenant, setMaintenant] = createSignal(Date.now());
  /** Les photos encore en route depuis le téléphone : on le dit, elles arrivent. */
  const [enRoute, setEnRoute] = createSignal(0);

  let sondage: ReturnType<typeof setTimeout> | undefined;
  let horloge: ReturnType<typeof setInterval> | undefined;
  /**
   * Le numéro du relais en cours. Une réponse qui arrive pour un relais déjà
   * fermé — la vendeuse a demandé un nouveau code entre-temps — est ignorée :
   * sans cela, une photo destinée au client précédent pourrait s'afficher.
   */
  let numero = 0;
  /** Le code est passé à une autre fenêtre (01/12 au soir, `passerLaMain`) : le démontage ne le ferme pas. */
  let transmis = false;

  /*
   * Ce que la fenêtre doit encore dire au serveur (02/12). Tout est redit
   * tant qu'il n'a pas répondu : un rapport perdu ne perd rien.
   */
  /** Les photos du téléphone prises ici, que le serveur croit encore en attente. */
  let prises = new Set<string>();
  /** Les photos du téléphone remises à la fenêtre et pas encore rangées dans sa liste. */
  let livrees = new Map<string, { fichier: File; t: number }>();
  /** Les retraits du téléphone faits ici, à confirmer. */
  let retraitsFaits = new Set<string>();
  /** La liste et le nombre que le serveur connaît (null : à lui dire). */
  let listeServeur: string[] | null = null;
  let maxServeur: number | null = null;
  /** Les photos de la liste dont le téléphone n'a pas la vignette. */
  let manquantes: string[] = [];
  let rapportEnCours = false;
  let rapportARefaire = false;
  let minuterieRapport: ReturnType<typeof setTimeout> | undefined;
  let vignettesEnCours = false;
  /** Une vignette qui n'a pas pu partir : son prochain essai. */
  const vignettesRatees = new Map<string, number>();

  const clesDeLaFenetre = () => props.photos.map(cleDePhoto);
  const fichierDeCle = (cle: string) => props.photos.find((f) => cleDePhoto(f) === cle);

  /**
   * L'adresse du téléphone, bâtie sur le site que la tablette affiche.
   *
   * Pas sur celle que l'API croit être la sienne : la tablette est, par
   * définition, sur une adresse que le téléphone peut joindre — tunnel de
   * test compris —, et le texte et le QR code disent ainsi la même chose.
   */
  const adresse = () => {
    const r = relais();
    return r ? `${window.location.origin}${lien(langue, r.chemin)}` : "";
  };
  /** La même, sans « https:// » : c'est ce qu'on lit à voix haute et qu'on tape. */
  const debutAdresse = () => {
    const r = relais();
    if (!r) return "";
    const chemin = lien(langue, r.chemin);
    return `${window.location.host}${chemin.slice(0, chemin.length - r.code.length)}`;
  };
  const minutesRestantes = () =>
    Math.max(1, Math.ceil((fin() - maintenant()) / 60_000));

  function arreterMinuteries() {
    clearTimeout(sondage);
    clearInterval(horloge);
    clearTimeout(minuterieRapport);
    sondage = undefined;
    horloge = undefined;
  }

  /** Ce que la séance retenait d'un code : il n'en reste rien pour le suivant. */
  function oublierLaSeance() {
    prises = new Set();
    livrees = new Map();
    retraitsFaits = new Set();
    listeServeur = null;
    maxServeur = null;
    manquantes = [];
    vignettesRatees.clear();
    setEnRoute(0);
  }

  /** Oublie le relais en cours, côté tablette ET côté serveur — sauf s'il a été transmis. */
  function abandonner() {
    const r = relais();
    numero++;
    arreterMinuteries();
    setRelais(null);
    setQr(null);
    if (r && !transmis) void fermerRelais(r.jeton);
    transmis = false;
    oublierLaSeance();
  }

  function fermer() {
    abandonner();
    setMessage(null);
    setEtat("ferme");
  }

  async function dessinerQr(texte: string, moi: number) {
    try {
      // Chargé à la demande : seuls la tablette du stand et les grands écrans
      // du site en ont besoin, et seulement quand un client n'a pas sa photo
      // sous la main. C'est un module CommonJS : Vite en range le contenu
      // sous `default`.
      const module = await import("qrcode");
      const QRCode = module.default ?? module;
      const svg = await QRCode.toString(texte, {
        type: "svg",
        // « M » : un reflet sur l'écran de la tablette ou une trace de doigt
        // ne l'empêchent pas d'être lu, et le code reste gros et simple.
        errorCorrectionLevel: "M",
        // 03/12 (Alexandra : « flashcode plus détecté chez moi ») : la marge
        // blanche fait 4 modules, la norme des QR codes, au lieu de 2. Avec
        // 2, le code collait au gris de l'encadré, et à un fond sombre quand
        // le navigateur assombrit la page (thème sombre forcé du téléphone
        // ou de la tablette) : certains appareils photo ne trouvaient plus
        // ses bords. Noir pur sur blanc pur : le plus fort contraste.
        margin: 4,
        color: { dark: "#000000", light: "#ffffff" },
      });
      if (moi === numero) setQr(svg);
    } catch {
      // Pas de QR code : l'adresse écrite en dessous fait le même travail.
    }
  }

  function demarrerHorloge() {
    clearInterval(horloge);
    setMaintenant(Date.now());
    horloge = setInterval(() => setMaintenant(Date.now()), 1000);
  }

  /**
   * Ouvre un relais : au stand, avec le numéro du stand (30/11, plus de
   * code du stand) ; sur le site, sans rien (21/11). Toujours à séance
   * (02/12) ; la liste de la fenêtre part aussitôt.
   */
  async function ouvrir() {
    abandonner();
    const moi = numero;
    setMessage(null);
    setEtat("ouverture");
    try {
      const r = await ouvrirRelais();
      if (moi !== numero) {
        void fermerRelais(r.jeton);
        return;
      }
      setRelais(r);
      setFin(Date.now() + r.resteSecondes * 1000);
      setEtat("attente");
      void dessinerQr(adresse(), moi);
      demarrerHorloge();
      planifier(moi);
      void rapporter(moi);
    } catch (e) {
      if (moi !== numero) return;
      const cause = e instanceof ErreurRelais ? e.code : "injoignable";
      // La tablette refusée (stand fermé ou archivé) : on le dit,
      // plus de code à redemander (30/11). Sur le site, un refus se dit
      // comme une panne.
      setMessage(
        tr(
          cause === "rafale"
            ? "ia.relais.rafale"
            : cause === "stand_refuse" && auStand
              ? "ia.relais.injoignable"
              : "ia.relais.injoignable",
        ),
      );
      setEtat("erreur");
    }
  }

  function demarrer() {
    if (!props.disponible) return;
    void ouvrir();
  }

  function planifier(moi: number) {
    clearTimeout(sondage);
    sondage = setTimeout(() => void relever(moi), SONDAGE_MS);
  }

  function expirer() {
    // Le code est mort côté serveur, ou le sera dans l'instant : inutile de
    // lui demander de le fermer. Les photos déjà là restent dans la fenêtre.
    numero++;
    arreterMinuteries();
    setRelais(null);
    setQr(null);
    oublierLaSeance();
    setEtat("expire");
  }

  /**
   * Un passage sur la séance : les retraits du téléphone, puis ses photos
   * arrivées, puis le rapport de la fenêtre (sa liste, ce qu'elle a pris).
   */
  async function relever(moi: number) {
    const r = relais();
    if (moi !== numero || !r) return;
    // La fenêtre envoie une photo, ou crée une affiche : ce qui arrive du
    // téléphone attend le prochain passage, plutôt que de se mêler à
    // l'envoi en cours ou de changer la photo d'une affiche qui naît.
    if (props.occupe) {
      planifier(moi);
      return;
    }
    try {
      const vue = await lireSeanceEcran(r.jeton);
      if (moi !== numero) return;
      if (vue === "expire") {
        expirer();
        return;
      }
      if (vue.resteSecondes !== null) setFin(Date.now() + vue.resteSecondes * 1000);
      if (vue.telephone && etat() === "attente") setEtat("relie");
      listeServeur = vue.liste.map((e) => e.cle);
      manquantes = vue.liste.filter((e) => !e.vignette).map((e) => e.cle);

      // 1. Les photos que le client a retirées sur son téléphone. Une photo
      //    remise à la fenêtre mais pas encore rangée (le montage fabrique sa
      //    vignette) se retire au passage suivant ; une clé qui ne désigne
      //    rien ici se confirme telle quelle.
      const aRetirer: File[] = [];
      for (const cle of vue.retraits) {
        if (retraitsFaits.has(cle)) continue;
        const fichier = fichierDeCle(cle);
        if (fichier) {
          aRetirer.push(fichier);
          retraitsFaits.add(cle);
        } else if (!livrees.has(cle) && !prises.has(cle)) retraitsFaits.add(cle);
      }
      if (aRetirer.length) props.onRetrait(aRetirer);
      if (moi !== numero) return;

      // 2. Les photos arrivées, prises dans l'ordre du choix, et remises
      //    ensemble à la fenêtre : plusieurs d'un coup font un montage.
      const attendues = () => vue.arrivees.filter((a) => !prises.has(a.cle) && !livrees.has(a.cle));
      const fichiers: File[] = [];
      for (const a of attendues().filter((x) => x.pret)) {
        try {
          const f = await prendrePhotoSeance(r.jeton, a.cle, `${tr("ia.relais.nom_photo")}.jpg`);
          if (moi !== numero) return;
          clesDesPhotos.set(f, a.cle);
          fichiers.push(f);
        } catch {
          // Coupée en route : elle attend toujours sur le serveur, la suite au prochain passage.
          break;
        }
      }
      // Notées AVANT de les remettre : si l'une fait passer au montage, le
      // relais part avec elles (`passerLaMain`), et l'autre fenêtre ne les
      // reprend pas une seconde fois.
      const t0 = Date.now();
      for (const f of fichiers) {
        prises.add(cleDePhoto(f));
        livrees.set(cleDePhoto(f), { fichier: f, t: t0 });
      }
      setEnRoute(attendues().length);
      if (fichiers.length) {
        props.onPhotos(fichiers, attendues().length);
        // Passées au montage : c'est son relais qui le dit au serveur.
        if (moi !== numero) return;
      }

      // 3. Le rapport : ce qui a été pris, retiré, refusé, et la liste.
      await rapporter(moi);
      if (moi !== numero) return;
      if (etat() === "relie" && manquantes.length) void envoyerVignettes(moi);
    } catch {
      // Un hoquet du réseau : on repasse au prochain tour.
    }
    if (moi !== numero) return;
    if (Date.now() > fin() + TOLERANCE_MS) expirer();
    else planifier(moi);
  }

  /** Un rapport bientôt : la liste de la fenêtre vient de changer (02/12). */
  function planifierRapport() {
    const moi = numero;
    clearTimeout(minuterieRapport);
    minuterieRapport = setTimeout(() => void rapporter(moi), 250);
  }

  /**
   * Le rapport de la fenêtre au serveur (02/12), seulement s'il y a du
   * nouveau : sa liste dans son ordre, les photos prises, les refusées, les
   * retraits faits, combien elle en prend. Un seul à la fois ; ce qui change
   * pendant qu'il part en déclenche un autre.
   */
  async function rapporter(moi: number): Promise<void> {
    const r = relais();
    if (!r || moi !== numero) return;
    if (rapportEnCours) {
      rapportARefaire = true;
      return;
    }
    rapportEnCours = true;
    try {
      do {
        rapportARefaire = false;
        const liste = clesDeLaFenetre();
        // Le sort des photos remises : refusées (plus de 7, illisibles), on le
        // dit ; rangées, la liste le dit.
        const refus = [...livrees].flatMap(([cle, { fichier }]) => {
          const motif = refusDesPhotos.get(fichier);
          return motif && !liste.includes(cle) ? [{ cle, motif }] : [];
        });
        const envoi = {
          liste,
          prises: [...prises],
          refus,
          retraits: [...retraitsFaits],
          max: props.max,
        };
        if (
          !envoi.prises.length &&
          !refus.length &&
          !envoi.retraits.length &&
          maxServeur === envoi.max &&
          memeListe(liste, listeServeur)
        )
          break;
        const rep = await rapporterSeance(r.jeton, envoi);
        if (moi !== numero) return;
        if (rep === "expire") {
          expirer();
          return;
        }
        for (const c of envoi.prises) prises.delete(c);
        for (const c of envoi.retraits) retraitsFaits.delete(c);
        for (const { cle } of refus) livrees.delete(cle);
        for (const c of liste) livrees.delete(c);
        for (const [c, { t }] of livrees) if (Date.now() - t > LIVREE_MS) livrees.delete(c);
        listeServeur = rep.liste;
        maxServeur = envoi.max;
        manquantes = rep.manquantes;
        if (rep.telephone && etat() === "attente") setEtat("relie");
      } while (rapportARefaire);
    } catch {
      // Un hoquet du réseau : tout sera redit au prochain passage.
    } finally {
      rapportEnCours = false;
    }
    if (moi === numero && etat() === "relie" && manquantes.length) void envoyerVignettes(moi);
  }

  /**
   * Les vignettes des photos de la fenêtre que le téléphone n'a pas (02/12) :
   * celles du disque, celles d'une séance précédente. Seulement une fois un
   * téléphone relié — avant, personne ne les verrait.
   */
  async function envoyerVignettes(moi: number) {
    const r = relais();
    if (!r || vignettesEnCours) return;
    vignettesEnCours = true;
    try {
      for (const cle of [...manquantes]) {
        if (moi !== numero) return;
        if ((vignettesRatees.get(cle) ?? 0) > Date.now()) continue;
        const fichier = fichierDeCle(cle);
        if (!fichier) continue;
        const petite = await petiteImage(fichier);
        const posee = petite ? await envoyerVignetteSeance(r.jeton, cle, petite) : false;
        if (moi !== numero) return;
        if (posee === "expire") {
          expirer();
          return;
        }
        if (posee) manquantes = manquantes.filter((c) => c !== cle);
        else vignettesRatees.set(cle, Date.now() + 15_000);
      }
    } finally {
      vignettesEnCours = false;
    }
  }

  // La liste de la fenêtre change (une photo ajoutée, retirée, déplacée) :
  // le téléphone le voit au plus vite.
  createEffect(
    on(
      () => [clesDeLaFenetre().join("|"), props.max] as const,
      () => {
        if (relais() && (etat() === "attente" || etat() === "relie")) planifierRapport();
      },
    ),
  );

  // Repris de l'autre fenêtre (01/12 au soir) : le même code, toujours
  // ouvert, ce qui restait à dire au serveur compris (02/12). La relève
  // reprend ici, QR code et minutes comprises.
  const reprise = props.reprise?.();
  if (reprise) {
    setRelais(reprise.relais);
    setFin(reprise.fin);
    setEtat(reprise.etat);
    prises = new Set(reprise.prises);
    livrees = new Map(reprise.livrees.map(([cle, fichier, t0]) => [cle, { fichier, t: t0 }]));
    retraitsFaits = new Set(reprise.retraitsFaits);
    void dessinerQr(adresse(), numero);
    demarrerHorloge();
    planifier(numero);
  }

  // Le relais passe à l'autre fenêtre (01/12) : seulement un code vivant.
  // Le démontage qui suit ne le ferme pas.
  props.passerLaMain?.(() => {
    const r = relais();
    const e = etat();
    if (!r || (e !== "attente" && e !== "relie")) return null;
    transmis = true;
    return {
      relais: r,
      fin: fin(),
      etat: e,
      livrees: [...livrees].map(([cle, v]): [string, File, number] => [cle, v.fichier, v.t]),
      prises: [...prises],
      retraitsFaits: [...retraitsFaits],
    };
  });

  onCleanup(abandonner);

  /** « 2 photos en route… » : elles arrivent, inutile de les renvoyer. */
  const ligneEnRoute = () => (
    <Show when={enRoute() > 0}>
      <p class="mt-3 flex items-center justify-center text-sm font-medium">
        <span class="ml-spinner mr-3" aria-hidden="true" />
        {tr("ia.relais.en_route").replace("{n}", String(enRoute()))}
      </p>
    </Show>
  );

  return (
    <div class="mt-3">
      <Show when={etat() === "ferme"}>
        <button
          type="button"
          disabled={!props.disponible || props.occupe}
          onClick={demarrer}
          class="flex w-full items-center justify-center gap-3 border-2 border-ink px-5 py-3.5 font-medium transition-colors hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-ink"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            aria-hidden="true"
            class="shrink-0"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <rect x="6" y="2.5" width="12" height="19" rx="2" />
            <path d="M10.5 18.5h3" />
          </svg>
          {/* Plusieurs photos d'un coup quand la fenêtre en prend plusieurs (02/12). */}
          {tr(props.max > 1 ? "ia.relais.ouvrir_plusieurs" : "ia.relais.ouvrir")}
        </button>
        {/* Plus de phrase d'aide sous le bouton (27/11, Alexandra : « enlève
            phrase Votre photo est dans votre téléphone ? Scannez un code :
            elle arrive ici. ») : le bouton se suffit à lui-même. */}
      </Show>

      <Show when={etat() !== "ferme"}>
        <div class="border border-ink/15 bg-paper-deep/60 p-4 sm:p-5" aria-live="polite">
          {/* Plus de champ « Code du stand » (30/11, Alexandra : « enlever le
              système de code de stand, c'est chiant et inutile ! ») : le
              numéro du stand de l'adresse suffit. */}
          <Show when={etat() === "ouverture"}>
            <p class="flex items-center text-sm text-ink-soft">
              <span class="ml-spinner mr-3" aria-hidden="true" />
              {tr("ia.relais.preparation")}
            </p>
          </Show>

          {/* Le code, assez grand pour être scanné à bout de bras, et l'adresse
              pour qui préfère la taper : le code seul, en capitales espacées,
              se dicte sans ambiguïté (ni O ni 0, ni I ni 1). */}
          {/* Tout en colonne : sur la tablette, la colonne des réglages est
              étroite (l'aperçu occupe l'autre moitié), et un QR code posé à
              côté du texte l'écrasait en une lettre par ligne. */}
          <Show when={etat() === "attente" && relais()}>
            <div class="flex flex-col items-center text-center">
              <p class="font-medium">{tr("ia.relais.scanner")}</p>
              {/* 03/12 : un peu plus grand (288 px au lieu de 256, la marge
                  blanche ayant grandi), toujours blanc, et protégé des modes
                  qui recolorent la page (thème sombre forcé, contraste
                  élevé) : un QR code inversé n'est pas lu par tous les
                  téléphones. */}
              <div
                role="img"
                aria-label={tr("ia.relais.qr")}
                class="mt-3 aspect-square w-full max-w-72 bg-white [color-scheme:only_light] [forced-color-adjust:none] [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
                innerHTML={qr() ?? ""}
              />
              <p class="mt-4 text-sm text-ink-soft">{tr("ia.relais.ou_adresse")}</p>
              {/* Si l'adresse doit passer à la ligne, c'est avant le code,
                  jamais au milieu : « F4 / 96J4 » se lit comme deux codes. */}
              <p class="mt-1 max-w-full text-xl [overflow-wrap:anywhere]">
                {debutAdresse()}
                <wbr />
                <span class="font-semibold tracking-[0.12em] whitespace-nowrap">
                  {relais()!.code}
                </span>
              </p>
              <p class="mt-4 flex items-center justify-center text-sm font-medium">
                <span class="ml-spinner mr-3" aria-hidden="true" />
                {tr("ia.relais.attente_telephone")}
              </p>
              {ligneEnRoute()}
              <p class="mt-1 text-xs text-ink-soft tabular-nums">
                {tr("ia.relais.reste").replace("{minutes}", String(minutesRestantes()))}
              </p>
            </div>
            <div class="mt-4 flex flex-wrap justify-center gap-3">
              <button type="button" class={SECONDAIRE} onClick={demarrer}>
                {tr("ia.relais.nouveau_code")}
              </button>
              <button type="button" class={SECONDAIRE} onClick={fermer}>
                {tr("ia.relais.annuler")}
              </button>
            </div>
          </Show>

          {/* Le téléphone est relié (02/12) : plus de QR code, la séance
              tourne. Ce qui est choisi là-bas arrive ici, ce qui est retiré
              d'un côté l'est de l'autre. « Nouveau code » relie un autre
              téléphone ; « Fermer » coupe la séance — les photos restent. */}
          <Show when={etat() === "relie" && relais()}>
            <p class="flex items-center gap-2 font-medium">
              <span
                aria-hidden="true"
                class="inline-flex h-6 w-6 shrink-0 items-center justify-center bg-ink text-xs text-paper"
              >
                ✓
              </span>
              {tr("ia.relais.relie")}
            </p>
            <p class="mt-1 text-sm text-ink-soft">
              {tr(props.max > 1 ? "ia.relais.relie_aide" : "ia.relais.relie_aide_une")}
            </p>
            {ligneEnRoute()}
            <p class="mt-1 text-xs text-ink-soft tabular-nums">
              {tr("ia.relais.reste").replace("{minutes}", String(minutesRestantes()))}
            </p>
            <div class="mt-3 flex flex-wrap gap-3">
              <button type="button" class={SECONDAIRE} onClick={demarrer}>
                {tr("ia.relais.nouveau_code")}
              </button>
              <button type="button" class={SECONDAIRE} onClick={fermer}>
                {tr("ia.relais.fermer")}
              </button>
            </div>
          </Show>

          <Show when={etat() === "expire"}>
            <p class="text-sm">{tr("ia.relais.expire")}</p>
            <div class="mt-3 flex flex-wrap gap-3">
              <button type="button" class={SECONDAIRE} onClick={demarrer}>
                {tr("ia.relais.nouveau_code")}
              </button>
              <button type="button" class={SECONDAIRE} onClick={fermer}>
                {tr("ia.relais.fermer")}
              </button>
            </div>
          </Show>

          <Show when={message()}>
            <p
              role="alert"
              class={`${etat() === "erreur" ? "" : "mt-3"} bg-terracotta/10 px-4 py-3 text-sm text-terracotta-deep`}
            >
              {message()}
            </p>
          </Show>

          <Show when={etat() === "erreur"}>
            <div class="mt-3 flex flex-wrap gap-3">
              <button type="button" class={SECONDAIRE} onClick={demarrer}>
                {tr("ia.relais.reessayer")}
              </button>
              <button type="button" class={SECONDAIRE} onClick={fermer}>
                {tr("ia.relais.fermer")}
              </button>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  );
}
