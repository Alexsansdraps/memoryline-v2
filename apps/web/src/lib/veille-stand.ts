/// <reference lib="dom" />
/**
 * L'écran de veille vidéo de la tablette du stand (30/11).
 *
 * Alexandra, pour aider Margaux à vendre au stand (« les gens ne s'engagent
 * pas trop ») : « tu peux proposer à margaux des petites vidéos à mettre
 * (sans son) avec comme un tuto tu vois, pour que les gens regardent avant et
 * quand ils touchent la tablette ça se stoppe. Ca se remet au bout de 10 mn ».
 *
 * En mode stand seulement (<html data-stand="1">, Base.astro), jamais sur le
 * site. Après N minutes sans aucun contact (doigt, clavier, défilement,
 * saisie), la couche #ml-veille couvre tout l'écran et joue les vidéos
 * allumées au BO (BO › Ventes stand › Vidéos de la tablette), l'une après
 * l'autre, en boucle, sans son. Aucune vidéo allumée, ou l'interrupteur
 * éteint : rien ne se lance (apps/api/src/videos-tablette.ts).
 *
 * Le premier toucher l'arrête, et NE CLIQUE PAS ce qu'il y a dessous : la
 * couche garde le doigt jusqu'à ce qu'il se lève (plus un court instant), le
 * toucher est « consommé » (preventDefault, donc pas de clic simulé par le
 * navigateur), et tout clic qui arriverait encore dans la foulée est avalé.
 * La page n'est ni rechargée ni changée : le panier, la fenêtre de
 * personnalisation ouverte, un texte en cours restent tels quels. Le compte
 * des N minutes repart.
 *
 * Android et iPad : une vidéo SANS SON (muted, playsinline) peut se lancer
 * sans geste de l'utilisateur ; c'est la seule qui le peut.
 */
import { PUBLIC_API_URL, enModeStand } from "./api-navigateur.ts";

interface ReponseVeille {
  actif: boolean;
  minutes: number;
  videos: string[];
}

/** Ce qui compte comme un contact : tout ce qui dit « quelqu'un est là ». */
const CONTACTS = [
  "pointerdown",
  "touchstart",
  "mousedown",
  "keydown",
  "wheel",
  "scroll",
  "input",
] as const;

/** Après le doigt levé, la couche reste encore ce temps pour tout recevoir. */
const GARDE_APRES_LEVEE_MS = 450;
/** Si aucun « doigt levé » n'arrive (rare), la couche part quand même. */
const GARDE_MAX_MS = 4000;
/** Pendant ce temps après le retrait, un clic n'atteint pas la page. */
const CLICS_AVALES_MS = 700;

export async function demarrerVeilleDuStand(): Promise<void> {
  if (!enModeStand()) return;
  const couche = document.getElementById("ml-veille");
  const video = couche?.querySelector("video");
  if (!couche || !video) return;

  let reponse: ReponseVeille;
  try {
    const res = await fetch(`${PUBLIC_API_URL}/salon/veille`, { cache: "no-store" });
    if (!res.ok) return;
    reponse = (await res.json()) as ReponseVeille;
  } catch {
    return; // Le serveur ne répond pas : la tablette vend, sans vidéo.
  }
  const videos = (reponse.videos ?? []).filter((u) => typeof u === "string" && u.startsWith("/assets/"));
  if (!reponse.actif || videos.length === 0) return;
  // Les minutes viennent du BO (1 à 60). Jamais moins de 5 secondes, même
  // mal réglé : la tablette doit rester utilisable.
  const delai = Math.max(5000, Number(reponse.minutes) * 60_000 || 10 * 60_000);
  const adresse = (u: string) => `${PUBLIC_API_URL}${u}`;

  // Sans son, en ligne, sans contrôles : les trois conditions d'une lecture
  // automatique acceptée par Android et iPad.
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.controls = false;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  video.setAttribute("webkit-playsinline", "");
  // La première vidéo se charge dès maintenant : elle sera prête à l'heure.
  video.preload = "auto";
  video.src = adresse(videos[0]!);
  video.load();

  let dernierContact = Date.now();
  let minuterie: number | undefined;
  /** « joue » : la couche est là ; « retrait » : elle attend le doigt levé. */
  let etat: "attente" | "joue" | "retrait" = "attente";
  let rang = 0;
  let echecsDeSuite = 0;
  /** Le numéro du dernier essai de lecture (voir suivanteApresEchec). */
  let essaiEnCours = 0;
  let enPanne = false;
  let clicsAvalesJusqua = 0;
  let finDuRetrait: number | undefined;

  const contact = () => {
    if (etat === "attente") dernierContact = Date.now();
  };
  for (const type of CONTACTS)
    window.addEventListener(type, contact, { capture: true, passive: true });

  const armer = () => {
    window.clearTimeout(minuterie);
    if (enPanne) return;
    const reste = delai - (Date.now() - dernierContact);
    minuterie = window.setTimeout(verifier, Math.max(250, reste));
  };

  function verifier() {
    if (etat !== "attente") return;
    // Onglet caché (appareil photo ouvert pour le relais photo, écran
    // éteint) : on attend son retour, qui compte comme un contact.
    // Relecture du 30/11 : sans réarmer ici — réarmée, la minuterie, déjà
    // échue, retombait toutes les 250 ms tant que l'onglet restait caché.
    // C'est « visibilitychange » (plus bas) qui la repose au retour.
    if (document.hidden) return;
    if (Date.now() - dernierContact < delai - 50) {
      armer();
      return;
    }
    lancer();
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && etat === "attente") {
      dernierContact = Date.now();
      armer();
    }
  });

  function jouer(i: number) {
    rang = ((i % videos.length) + videos.length) % videos.length;
    const voulue = adresse(videos[rang]!);
    // Une seule vidéo : elle boucle d'elle-même, sans recharger.
    video!.loop = videos.length === 1;
    // Relecture du 30/11 : une vidéo déjà en erreur (illisible dès son
    // préchargement, fichier disparu) est rechargée, pas seulement rembobinée.
    // Rembobinée, elle ne redisait jamais son erreur : l'écran restait noir
    // pour toujours, sans passer à la vidéo suivante.
    if (video!.error || video!.src !== new URL(voulue, location.href).href) video!.src = voulue;
    else video!.currentTime = 0;
    const numero = ++essaiEnCours;
    const essai = video!.play();
    if (essai)
      essai.catch(() => {
        // Lecture refusée ou fichier illisible : on passe à la suivante.
        if (etat === "joue") suivanteApresEchec(numero);
      });
  }

  /**
   * Un échec compte UNE fois par essai de lecture (relecture du 30/11) : le
   * refus de play() et l'événement « error » arrivent tous deux pour un même
   * fichier illisible, et, comptés deux fois, déclaraient « aucune ne se lit »
   * alors que la suivante était bonne. Un essai déjà dépassé est ignoré.
   */
  function suivanteApresEchec(numero: number) {
    if (numero !== essaiEnCours) return;
    echecsDeSuite++;
    if (echecsDeSuite >= videos.length) {
      // Aucune ne se lit : on n'insiste pas sur cette page, plutôt qu'un
      // écran noir. La page suivante réessaiera.
      enPanne = true;
      retirer(false);
      return;
    }
    jouer(rang + 1);
  }

  video.addEventListener("playing", () => {
    echecsDeSuite = 0;
  });
  video.addEventListener("ended", () => {
    if (etat === "joue") jouer(rang + 1);
  });
  video.addEventListener("error", () => {
    if (etat === "joue") suivanteApresEchec(essaiEnCours);
  });

  function lancer() {
    etat = "joue";
    echecsDeSuite = 0;
    couche!.classList.remove("se-retire");
    couche!.hidden = false;
    // Deux images plus tard : la transition d'opacité part de 0.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (etat === "joue") couche!.classList.add("est-visible");
      }),
    );
    jouer(0);
  }

  /**
   * Le premier toucher : la vidéo s'arrête et s'efface tout de suite, la
   * couche reste pour recevoir le doigt qui se lève, puis s'en va.
   * `attendreLevee` faux : au clavier, ou en panne, rien à attendre.
   */
  function retirer(attendreLevee: boolean) {
    if (etat !== "joue") return;
    video!.pause();
    couche!.classList.remove("est-visible");
    couche!.classList.add("se-retire");
    clicsAvalesJusqua = Date.now() + GARDE_MAX_MS + CLICS_AVALES_MS;
    if (!attendreLevee) {
      finir();
      return;
    }
    etat = "retrait";
    window.clearTimeout(finDuRetrait);
    finDuRetrait = window.setTimeout(finir, GARDE_MAX_MS);
  }

  function finir() {
    window.clearTimeout(finDuRetrait);
    couche!.hidden = true;
    couche!.classList.remove("se-retire", "est-visible");
    etat = "attente";
    clicsAvalesJusqua = Date.now() + CLICS_AVALES_MS;
    // La boucle reprendra au début, la première vidéo déjà chargée.
    if (videos.length > 1 && !enPanne) {
      video!.src = adresse(videos[0]!);
      video!.load();
    }
    dernierContact = Date.now();
    armer();
  }

  /** Le doigt s'est levé : la couche part un court instant plus tard. */
  const levee = () => {
    if (etat !== "retrait") return;
    window.clearTimeout(finDuRetrait);
    finDuRetrait = window.setTimeout(finir, GARDE_APRES_LEVEE_MS);
    clicsAvalesJusqua = Date.now() + GARDE_APRES_LEVEE_MS + CLICS_AVALES_MS;
  };

  /**
   * Tout ce qui touche la couche s'arrête à elle : ni la page ni ses
   * écouteurs ne le voient. `preventDefault` sur le toucher empêche le
   * navigateur de fabriquer ensuite un clic à cet endroit.
   */
  const consommer = (e: Event) => {
    if (etat === "attente") return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    if (e.type === "pointerdown" || e.type === "touchstart" || e.type === "mousedown")
      retirer(true);
  };
  for (const type of ["pointerdown", "touchstart", "mousedown", "pointermove", "touchmove", "contextmenu"])
    couche.addEventListener(type, consommer, { passive: false });
  for (const type of ["pointerup", "touchend", "mouseup", "pointercancel", "touchcancel"]) {
    couche.addEventListener(type, (e) => {
      consommer(e);
      levee();
    }, { passive: false });
    // Le doigt peut se lever ailleurs (glissé hors de l'écran).
    window.addEventListener(type, levee, { capture: true, passive: true });
  }

  // Un clic qui arriverait malgré tout dans la foulée du retrait n'atteint
  // pas la page (capture : avant tout écouteur du site).
  window.addEventListener(
    "click",
    (e) => {
      if (etat !== "attente" || Date.now() < clicsAvalesJusqua) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { capture: true },
  );

  // Une touche du clavier arrête aussi la vidéo, sans rien taper dans la page.
  window.addEventListener(
    "keydown",
    (e) => {
      if (etat === "attente") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      retirer(false);
    },
    { capture: true },
  );

  // Garder l'écran allumé tant que la page est là (Wake Lock, si l'appareil
  // le permet) : un écran éteint ne montrerait aucune vidéo. Sans lui, régler
  // la mise en veille de la tablette sur « Jamais » (fiche du BO).
  const garderAllume = async () => {
    try {
      const wl = (navigator as Navigator & {
        wakeLock?: { request(type: "screen"): Promise<unknown> };
      }).wakeLock;
      if (wl && !document.hidden) await wl.request("screen");
    } catch {
      /* refusé ou non pris en charge : rien à faire */
    }
  };
  void garderAllume();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void garderAllume();
  });

  armer();
}
