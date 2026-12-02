/// <reference lib="dom" />
import { createMemo, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { t, LANGUE_DEFAUT, type CleUi, type Langue } from "../i18n/utils.ts";
import type { OrigineRelais } from "../lib/ia.ts";
import {
  annoncerPhotos,
  envoyerPhotoSeance,
  ErreurEnvoiSeance,
  garderJeton,
  jetonGarde,
  lireSeanceTelephone,
  lireVignetteSeance,
  nouvelleCle,
  petiteImage,
  relierTelephone,
  retirerPhotoSeance,
  type EchecEnvoiSeance,
  type VueTelephone,
} from "../lib/seance-photos.ts";

/**
 * La page du téléphone, SYNCHRONISÉE avec l'écran (02/12).
 *
 * Alexandra, 02/12 : « par contre il marche pas bien l'envoi par QR code, on
 * doit pouvoir synchroniser le site avec le tel, sur le tel on choisit toutes
 * les photos qu'on veut et ça les ajoute sur la tablette, si on en supprime
 * une ça la supp de la tablette, etc. »
 *
 * Le client choisit PLUSIEURS photos d'un coup dans sa galerie ; elles
 * partent une à une, réduites comme avant, et arrivent toutes sur l'écran
 * (la tablette du stand, ou l'ordinateur où il crée son affiche). Dessous, la
 * liste des photos de la séance, la même que sur l'écran et dans son ordre,
 * chacune avec sa croix : retirée ici, elle l'est là-bas ; retirée ou ajoutée
 * là-bas, la liste d'ici suit. Sept au plus quand l'écran fait un montage ;
 * une seule (elle remplace la précédente) quand il n'en prend qu'une.
 *
 * Robuste au réseau d'un marché : chaque photo a sa clé, un envoi coupé se
 * retente sans se doubler, la page repasse voir la séance toutes les deux
 * secondes tant qu'elle est à l'écran, et dès qu'elle y revient (veille,
 * autre application). Rechargée, elle se relie avec le jeton gardé dans le
 * téléphone et retrouve la liste telle quelle.
 *
 * Rien d'autre sur cette page : ni prix, ni menu, ni panier.
 */

/** Le téléphone repasse voir la séance toutes les deux secondes, tant que sa page est à l'écran. */
const SONDAGE_MS = 2000;
/** Un envoi coupé par le réseau se retente, deux fois, après ces attentes. */
const REESSAIS_MS = [2000, 6000];

type EtatPage = "liaison" | "pret" | "autre" | "inconnu" | "expire" | "injoignable";

/** Une photo choisie sur CE téléphone, tant qu'elle n'est pas arrivée sur le serveur. */
interface Locale {
  cle: string;
  fichier: File;
  etat: "attente" | "preparation" | "envoi" | "envoyee" | "echec";
  pourcent: number;
  erreur?: string;
  /** Arrivée sur le serveur, à cette heure. */
  arriveeA?: number;
  annuler?: () => void;
}

/** Une case de la liste, telle que le client la voit. */
interface Case {
  cle: string;
  /** Envoi en cours (barre), en route vers l'écran (roue), sur l'écran, ou pas partie. */
  statut: "envoi" | "route" | "ecran" | "echec";
  pourcent: number;
  erreur?: string;
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function PhotosTelephone(props: {
  langue?: Langue;
  code: string;
  /** D'où vient le code, si l'API l'a dit : les phrases du site ou du stand. */
  origine?: OrigineRelais;
  /** L'écran date d'avant le 02/12 : la page d'une photo à la fois prend le relais. */
  onSimple: () => void;
}): JSX.Element {
  const tr = t(props.langue ?? LANGUE_DEFAUT);
  const trOrigine = (cle: CleUi, cleSite: CleUi) => tr(props.origine === "site" ? cleSite : cle);

  const [etatPage, setEtatPage] = createSignal<EtatPage>("liaison");
  const [vue, setVue] = createSignal<VueTelephone | null>(null);
  const [locales, setLocales] = createSignal<Locale[]>([]);
  /** Les photos retirées d'ici : cachées aussitôt, et pour de bon. */
  const [retirees, setRetirees] = createSignal<ReadonlySet<string>>(new Set());
  /** Les vignettes, par clé (adresses locales). */
  const [apercus, setApercus] = createSignal<Record<string, string>>({});
  const [message, setMessage] = createSignal<string | null>(null);

  let jeton: string | null = null;
  let sondage: ReturnType<typeof setTimeout> | undefined;
  let sondageEnCours = false;
  /** L'heure où est partie la demande de la dernière vue reçue. */
  let vueDemandeeA = 0;
  /** Les envois, l'un après l'autre : un réseau de marché ne suit pas plus. */
  const file: string[] = [];
  let envoisEnCours = false;
  /** Les retraits pas encore acceptés par le serveur (réseau) : redits au passage suivant. */
  const retraitsAEnvoyer = new Set<string>();
  /** Les refus déjà dits (ou d'avant cette page) : on ne les redit pas. */
  const refusVus = new Set<string>();
  let premiereVue = true;
  /** Les vignettes demandées au serveur, et celles qui n'ont pas pu l'être (prochain essai). */
  const vignettesEnLecture = new Set<string>();
  const vignettesRatees = new Map<string, number>();
  /** Les photos envoyées d'ici, par leur signature (nom, poids, date) : leur clé. */
  const signatures = new Map<string, string>();
  const signature = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

  const fini = () => etatPage() === "autre" || etatPage() === "expire" || etatPage() === "inconnu";
  const max = () => vue()?.max ?? 9;

  function majLocale(cle: string, patch: Partial<Locale>) {
    setLocales((l) => l.map((x) => (x.cle === cle ? { ...x, ...patch } : x)));
  }

  function poserApercu(cle: string, url: string) {
    setApercus((a) => {
      if (a[cle]) URL.revokeObjectURL(a[cle]!);
      return { ...a, [cle]: url };
    });
  }

  /**
   * La liste vue par le client : celle de l'écran dans son ordre (sans ce
   * qu'il vient de retirer ici), puis les photos de ce téléphone qui n'y sont
   * pas encore. Une photo arrivée sur le serveur mais absente d'une vue plus
   * récente a été refusée ou retirée par l'écran : elle n'y est plus.
   */
  const cases = createMemo<Case[]>(() => {
    const masquees = retirees();
    const parCle = new Map(locales().map((l) => [l.cle, l]));
    const vues = new Set<string>();
    const sortie: Case[] = [];
    for (const p of vue()?.photos ?? []) {
      if (masquees.has(p.cle)) continue;
      vues.add(p.cle);
      const l = parCle.get(p.cle);
      if (l && l.etat !== "envoyee")
        sortie.push(
          l.etat === "echec"
            ? { cle: p.cle, statut: "echec", pourcent: 0, erreur: l.erreur }
            : { cle: p.cle, statut: "envoi", pourcent: l.etat === "envoi" ? l.pourcent : 0 },
        );
      else sortie.push({ cle: p.cle, statut: p.etat === "listee" ? "ecran" : "route", pourcent: 100 });
    }
    for (const l of locales()) {
      if (vues.has(l.cle) || masquees.has(l.cle)) continue;
      if (l.etat === "envoyee") {
        if ((l.arriveeA ?? 0) >= vueDemandeeA) sortie.push({ cle: l.cle, statut: "route", pourcent: 100 });
        continue;
      }
      sortie.push(
        l.etat === "echec"
          ? { cle: l.cle, statut: "echec", pourcent: 0, erreur: l.erreur }
          : { cle: l.cle, statut: "envoi", pourcent: l.etat === "envoi" ? l.pourcent : 0 },
      );
    }
    return sortie;
  });
  /** Les clés des cases dans l'ordre, et chaque case par sa clé : une case suit sa photo. */
  const clesDesCases = createMemo(() => cases().map((c) => c.cle));
  const caseDe = createMemo(() => new Map(cases().map((c) => [c.cle, c])));
  /** Les photos qui comptent pour le plafond (celles qui ne sont pas parties n'y comptent pas). */
  const comptees = () => cases().filter((c) => c.statut !== "echec").length;

  function terminer(e: "autre" | "expire" | "inconnu") {
    setEtatPage(e);
    clearTimeout(sondage);
    file.length = 0;
    for (const l of locales()) l.annuler?.();
  }

  /* ------------------------------------------------------------ la liaison */

  async function relier() {
    setEtatPage("liaison");
    const r = await relierTelephone(props.code, jeton ?? jetonGarde(props.code));
    if ("echec" in r) {
      if (r.echec === "simple") props.onSimple();
      else if (r.echec === "autre" || r.echec === "expire" || r.echec === "inconnu") terminer(r.echec);
      else {
        setMessage(tr(r.echec === "rafale" ? "photo.err.rafale" : "photo.err.reseau"));
        setEtatPage("injoignable");
      }
      return;
    }
    jeton = r.jeton;
    garderJeton(props.code, r.jeton);
    setMessage(null);
    vueDemandeeA = Date.now();
    appliquerVue(r.vue);
    setEtatPage("pret");
    planifier();
  }

  /* ------------------------------------------------------------- la séance */

  function planifier() {
    clearTimeout(sondage);
    if (!fini() && jeton && document.visibilityState === "visible")
      sondage = setTimeout(() => void sonder(), SONDAGE_MS);
  }

  async function sonder() {
    if (!jeton || sondageEnCours || fini()) return;
    sondageEnCours = true;
    clearTimeout(sondage);
    const demandeeA = Date.now();
    try {
      const r = await lireSeanceTelephone(props.code, jeton);
      if ("echec" in r) {
        if (r.echec === "simple") props.onSimple();
        else if (r.echec === "autre" || r.echec === "expire" || r.echec === "inconnu") terminer(r.echec);
        // Trop d'appels, pas de réseau : on repasse.
      } else {
        vueDemandeeA = demandeeA;
        appliquerVue(r);
      }
    } finally {
      sondageEnCours = false;
      planifier();
    }
    if (retraitsAEnvoyer.size) void envoyerRetraits();
  }

  function appliquerVue(v: VueTelephone) {
    setVue(v);
    const presentes = new Set(v.photos.map((p) => p.cle));

    // Les photos de ce téléphone arrivées : la vue les montre désormais.
    // Celles qu'une vue plus récente ne montre plus ont été refusées ou
    // retirées par l'écran.
    setLocales((ls) =>
      ls.filter(
        (l) => l.etat !== "envoyee" || (!presentes.has(l.cle) && (l.arriveeA ?? 0) >= vueDemandeeA),
      ),
    );

    // Des annonces d'une page précédente (rechargée au milieu d'un envoi) :
    // leurs photos ne viendront plus, l'écran ne les attend plus.
    const ici = new Set(locales().map((l) => l.cle));
    for (const p of v.photos)
      if (p.etat === "annoncee" && !ici.has(p.cle) && !retirees().has(p.cle)) retirer(p.cle);

    // Les refus de l'écran : plus de 9 photos, ou illisible.
    const nouveaux = v.refus.filter((r) => !refusVus.has(r.cle));
    nouveaux.forEach((r) => refusVus.add(r.cle));
    if (!premiereVue && nouveaux.length)
      setMessage(tr(nouveaux.some((r) => r.motif === "max") ? "mur.photos.max" : "ia.err.format").replaceAll("{n}", String(max())));
    premiereVue = false;

    // Les vignettes : demandées pour les photos qui n'en ont pas ici,
    // oubliées pour celles qui ne sont plus nulle part.
    const voulues = new Set([...presentes, ...locales().map((l) => l.cle)]);
    setApercus((a) => {
      const reste: Record<string, string> = {};
      for (const [cle, url] of Object.entries(a)) {
        if (voulues.has(cle)) reste[cle] = url;
        else URL.revokeObjectURL(url);
      }
      return reste;
    });
    for (const p of v.photos)
      if (p.vignette && !apercus()[p.cle] && !retirees().has(p.cle)) void lireVignette(p.cle);
  }

  async function lireVignette(cle: string) {
    if (!jeton || vignettesEnLecture.has(cle) || (vignettesRatees.get(cle) ?? 0) > Date.now()) return;
    vignettesEnLecture.add(cle);
    try {
      const url = await lireVignetteSeance(props.code, jeton, cle);
      if (!url) {
        vignettesRatees.set(cle, Date.now() + 5000);
        return;
      }
      // Arrivée pendant qu'on la lisait : celle d'ici (déjà là) est gardée.
      if (apercus()[cle]) URL.revokeObjectURL(url);
      else poserApercu(cle, url);
    } finally {
      vignettesEnLecture.delete(cle);
    }
  }

  /* -------------------------------------------------------------- l'envoi */

  function messageDe(cause: EchecEnvoiSeance): string {
    switch (cause) {
      case "format":
        return tr("ia.err.format");
      case "trop_lourde":
        return tr("ia.err.trop_lourde");
      case "rafale":
        return tr("photo.err.rafale");
      default:
        return tr("photo.err.reseau");
    }
  }

  /**
   * Les photos choisies dans la galerie : annoncées d'un coup (l'écran sait
   * qu'elles arrivent, dans l'ordre du choix), puis envoyées une à une.
   * Au-delà de la place qui reste, les suivantes ne partent pas, et la page
   * le dit avec la phrase du montage.
   */
  async function ajouter(liste: File[]) {
    if (!jeton || fini()) return;
    setMessage(null);
    // Une photo déjà envoyée d'ici et toujours dans la liste, rechoisie par
    // mégarde, ne se double pas.
    const enListe = new Set(clesDesCases());
    let choisies = liste.filter((f) => {
      const cle = signatures.get(signature(f));
      return !cle || !enListe.has(cle);
    });
    if (max() > 1) {
      const place = Math.max(0, max() - comptees());
      if (choisies.length > place) {
        setMessage(tr("mur.photos.max").replaceAll("{n}", String(max())));
        choisies = choisies.slice(0, place);
      }
    } else choisies = choisies.slice(0, 1);
    if (!choisies.length) return;
    const nouvelles: Locale[] = choisies.map((fichier) => ({
      cle: nouvelleCle(),
      fichier,
      etat: "attente",
      pourcent: 0,
    }));
    for (const n of nouvelles) signatures.set(signature(n.fichier), n.cle);
    setLocales((l) => [...l, ...nouvelles]);
    void apercusLocaux(nouvelles);
    await annoncerPhotos(
      props.code,
      jeton,
      nouvelles.map((n) => n.cle),
    );
    file.push(...nouvelles.map((n) => n.cle));
    void lancerEnvois();
  }

  /** Les vignettes des photos choisies ici, petites : neuf photos entières, c'est trop pour un vieux téléphone. */
  async function apercusLocaux(liste: Locale[]) {
    for (const l of liste) {
      if (apercus()[l.cle]) continue;
      const petite = await petiteImage(l.fichier, 320);
      const url = petite ? URL.createObjectURL(petite) : null;
      if (!url) continue;
      if (apercus()[l.cle] || retirees().has(l.cle)) URL.revokeObjectURL(url);
      else poserApercu(l.cle, url);
    }
  }

  async function lancerEnvois() {
    if (envoisEnCours) return;
    envoisEnCours = true;
    try {
      while (file.length && !fini()) {
        const cle = file.shift()!;
        const l = locales().find((x) => x.cle === cle);
        if (l && l.etat === "attente") await envoyerUne(l);
      }
    } finally {
      envoisEnCours = false;
    }
  }

  async function envoyerUne(l: Locale) {
    for (let essai = 0; ; essai++) {
      if (!jeton || fini() || retirees().has(l.cle)) return;
      const { promesse, annuler } = envoyerPhotoSeance(props.code, jeton, l.cle, l.fichier, (etape, p) =>
        majLocale(l.cle, { etat: etape, pourcent: p }),
      );
      majLocale(l.cle, { annuler });
      try {
        await promesse;
        majLocale(l.cle, { etat: "envoyee", pourcent: 100, arriveeA: Date.now(), annuler: undefined });
        void sonder();
        return;
      } catch (e) {
        const cause = e instanceof ErreurEnvoiSeance ? e.code : "reseau";
        if (cause === "annule") return;
        if (cause === "expire" || cause === "inconnu" || cause === "autre") {
          terminer(cause === "autre" ? "autre" : "expire");
          return;
        }
        // Le réseau a coupé : on retente, sous la même clé — si la photo
        // était arrivée quand même, le serveur le sait et ne la double pas.
        if (cause === "reseau" && essai < REESSAIS_MS.length) {
          majLocale(l.cle, { etat: "attente", pourcent: 0 });
          await attendre(REESSAIS_MS[essai]!);
          continue;
        }
        majLocale(l.cle, { etat: "echec", erreur: messageDe(cause), annuler: undefined });
        setMessage(messageDe(cause));
        // Elle ne viendra pas : l'écran ne l'attend plus.
        void retirerPhotoSeance(props.code, jeton, l.cle);
        // Trop d'envois d'affilée : les suivantes échoueraient pareil.
        if (cause === "rafale")
          for (const cle of file.splice(0))
            majLocale(cle, { etat: "echec", erreur: messageDe(cause) });
        return;
      }
    }
  }

  /** « Réessayer » sur une photo qui n'est pas partie : elle repart sous une clé neuve. */
  function reessayer(cle: string) {
    const l = locales().find((x) => x.cle === cle);
    if (!l || !jeton) return;
    const neuve: Locale = { cle: nouvelleCle(), fichier: l.fichier, etat: "attente", pourcent: 0 };
    signatures.set(signature(l.fichier), neuve.cle);
    const apercu = apercus()[cle];
    setLocales((ls) => ls.map((x) => (x.cle === cle ? neuve : x)));
    if (apercu)
      setApercus((a) => {
        const { [cle]: _ancienne, ...reste } = a;
        return { ...reste, [neuve.cle]: apercu };
      });
    setMessage(null);
    void annoncerPhotos(props.code, jeton, [neuve.cle]).then(() => {
      file.push(neuve.cle);
      void lancerEnvois();
    });
  }

  /* --------------------------------------------------------- la croix */

  /** La croix : la photo disparaît d'ici tout de suite, et de l'écran au passage suivant. */
  function retirer(cle: string) {
    setRetirees((s) => new Set(s).add(cle));
    const l = locales().find((x) => x.cle === cle);
    if (l) {
      l.annuler?.();
      setLocales((ls) => ls.filter((x) => x.cle !== cle));
      const i = file.indexOf(cle);
      if (i >= 0) file.splice(i, 1);
    }
    retraitsAEnvoyer.add(cle);
    void envoyerRetraits();
  }

  let retraitsEnCours = false;
  async function envoyerRetraits() {
    if (!jeton || retraitsEnCours) return;
    retraitsEnCours = true;
    try {
      for (const cle of [...retraitsAEnvoyer]) {
        const r = await retirerPhotoSeance(props.code, jeton, cle);
        if (r !== "reseau") retraitsAEnvoyer.delete(cle);
      }
    } finally {
      retraitsEnCours = false;
    }
  }

  /* ------------------------------------------------------ la page vit */

  // Revenue à l'écran (veille, autre application, onglet), ou le réseau
  // revenu : on repasse tout de suite, et on relance ce qui attendait.
  const reveil = () => {
    if (document.visibilityState !== "visible") {
      clearTimeout(sondage);
      return;
    }
    if (etatPage() === "injoignable") void relier();
    else if (etatPage() === "pret") {
      void sonder();
      void lancerEnvois();
    }
  };
  onMount(() => {
    document.addEventListener("visibilitychange", reveil);
    window.addEventListener("online", reveil);
    window.addEventListener("pageshow", reveil);
    void relier();
  });
  onCleanup(() => {
    document.removeEventListener("visibilitychange", reveil);
    window.removeEventListener("online", reveil);
    window.removeEventListener("pageshow", reveil);
    clearTimeout(sondage);
    for (const l of locales()) l.annuler?.();
    for (const url of Object.values(apercus())) URL.revokeObjectURL(url);
  });

  const pleine = () => max() > 1 && comptees() >= max();
  const libelleBouton = () =>
    max() > 1
      ? tr(cases().length ? "ia.ajouter_photos" : "mur.photos.bouton")
      : tr(cases().length ? "ia.changer_photo" : "photo.choisir");

  return (
    <div class="mt-8 flex flex-1 flex-col">
      <h1 class="text-center text-3xl">{tr(max() > 1 ? "photo.seance.titre" : "photo.titre")}</h1>

      <Show when={etatPage() === "liaison"}>
        <p class="mt-8 flex items-center justify-center text-ink-soft" aria-live="polite">
          <span class="ml-spinner mr-3" aria-hidden="true" />
          {tr("photo.verification")}
        </p>
      </Show>

      <Show when={etatPage() === "inconnu" || etatPage() === "expire" || etatPage() === "autre"}>
        <p role="alert" class="mt-8 bg-terracotta/10 px-5 py-4 text-center text-terracotta-deep">
          {etatPage() === "autre"
            ? trOrigine("photo.seance.autre", "photo.seance.autre_site")
            : etatPage() === "expire"
              ? trOrigine("photo.code_expire", "photo.code_expire_site")
              : tr("photo.code_inconnu")}
        </p>
      </Show>

      <Show when={etatPage() === "injoignable"}>
        <p role="alert" class="mt-8 bg-terracotta/10 px-5 py-4 text-center text-terracotta-deep">
          {message()}
        </p>
        <button
          type="button"
          onClick={() => void relier()}
          class="mt-4 w-full border-2 border-ink px-6 py-4 text-lg font-medium transition-colors hover:bg-ink hover:text-paper"
        >
          {tr("mur.photos.reessayer")}
        </button>
      </Show>

      <Show when={etatPage() === "pret"}>
        <p class="mt-3 text-center text-ink-soft">
          {max() > 1
            ? trOrigine("photo.seance.intro", "photo.seance.intro_site")
            : trOrigine("photo.intro", "photo.intro_site")}
        </p>

        {/* UN bouton, grand, JUSTE SOUS LE TEXTE (20/11, Alexandra : « le
            bouton est trop bas, il faut le mettre juste en dessous du
            texte »). `image/*` sans `capture` : le téléphone propose
            lui-même l'appareil photo OU la galerie ; `multiple` (02/12) :
            plusieurs photos d'un coup quand l'écran fait un montage. */}
        <div class="mt-6">
          <label
            class={`flex w-full items-center justify-center gap-3 px-6 py-5 text-center text-lg font-medium transition-colors ${
              pleine()
                ? "cursor-not-allowed border-2 border-ink/30 text-ink/40"
                : cases().length
                  ? "cursor-pointer border-2 border-ink hover:bg-ink hover:text-paper"
                  : "cursor-pointer bg-ink text-paper hover:bg-ink/85"
            }`}
          >
            <input
              type="file"
              accept="image/*"
              multiple={max() > 1}
              disabled={pleine()}
              class="sr-only"
              onChange={(e) => {
                const l = [...(e.currentTarget.files ?? [])];
                // Remise à zéro : rechoisir LES MÊMES photos doit fonctionner.
                e.currentTarget.value = "";
                if (l.length) void ajouter(l);
              }}
            />
            {libelleBouton()}
          </label>
        </div>

        <Show when={message()}>
          <p role="alert" class="mt-4 bg-terracotta/10 px-5 py-3 text-center text-sm text-terracotta-deep">
            {message()}
          </p>
        </Show>

        <Show when={max() > 1 && cases().length}>
          <p class="mt-5 text-center text-sm text-ink-soft tabular-nums">
            {tr("mur.photos.compte")
              .replace("{n}", String(comptees()))
              .replace("{total}", String(max()))}
          </p>
        </Show>

        {/* La liste de la séance, celle de l'écran et dans son ordre. Une
            photo pâle et sa roue : elle est en route ; nette : elle est à
            l'écran. La croix est celle du montage (MurDePhotos.tsx) : un rond
            noir de 32 px dans un bouton de 44 px, la taille d'un doigt.
            Chaque case suit SA photo (par sa clé) : une vue qui arrive toutes
            les deux secondes ne redessine pas les images. */}
        <ul class="mt-3 grid grid-cols-3 gap-2">
          <For each={clesDesCases()}>
            {(cle, i) => {
              const c = () => caseDe().get(cle) ?? { cle, statut: "route" as const, pourcent: 0 };
              return (
                <li class="relative aspect-square overflow-hidden bg-paper-deep">
                  <Show
                    when={apercus()[cle]}
                    fallback={
                      <Show when={c().statut !== "echec"}>
                        <span class="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                          <span class="ml-spinner" />
                        </span>
                      </Show>
                    }
                  >
                    <img
                      src={apercus()[cle]}
                      alt={tr("mur.photos.case").replace("{n}", String(i() + 1))}
                      class={`h-full w-full object-cover ${c().statut === "ecran" ? "" : "opacity-60"}`}
                    />
                  </Show>

                  <Show when={c().statut === "envoi"}>
                    <span class="sr-only">{tr("photo.envoi").replace("{pourcent}", String(c().pourcent))}</span>
                    <span class="absolute inset-x-0 bottom-0 h-1.5 bg-ink/15" aria-hidden="true">
                      <span
                        class="block h-full bg-ink transition-[width] duration-200"
                        style={{ width: `${Math.max(4, c().pourcent)}%` }}
                      />
                    </span>
                  </Show>

                  <Show when={c().statut === "route"}>
                    <span class="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-paper/90">
                      <span class="ml-spinner" aria-hidden="true" />
                      <span class="sr-only">{tr("photo.seance.en_route")}</span>
                    </span>
                  </Show>

                  <Show when={c().statut === "ecran"}>
                    <span
                      aria-hidden="true"
                      class="absolute bottom-1.5 left-1.5 flex h-6 w-6 items-center justify-center bg-ink text-xs text-paper"
                    >
                      ✓
                    </span>
                  </Show>

                  <Show when={c().statut === "echec"}>
                    <button
                      type="button"
                      onClick={() => reessayer(cle)}
                      class="absolute inset-x-1.5 bottom-1.5 bg-paper/95 px-2 py-2 text-xs font-medium text-terracotta-deep"
                    >
                      {tr("mur.photos.reessayer")}
                    </button>
                  </Show>

                  <button
                    type="button"
                    aria-label={tr("ia.supprimer_photo")}
                    title={tr("ia.supprimer_photo")}
                    onClick={() => retirer(cle)}
                    class="group absolute right-0 top-0 flex h-11 w-11 items-center justify-center outline-hidden [-webkit-tap-highlight-color:transparent]"
                  >
                    <span
                      aria-hidden="true"
                      class="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-lg leading-none text-paper group-hover:bg-ink/85 group-active:bg-terracotta group-focus-visible:ring-2 group-focus-visible:ring-terracotta group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-paper motion-safe:transition motion-safe:group-active:scale-95"
                    >
                      ×
                    </span>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </div>
  );
}
