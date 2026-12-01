/// <reference lib="dom" />
import { Show, createEffect, createSignal, on, onCleanup, type JSX } from "solid-js";
import type { MessagesConfigurateur } from "../messages";

/**
 * Taille du groupe de personnages, à la dernière étape (30/11, Alexandra :
 * « quand l'utilisateur a fini sa personnalisation, avant de valider
 * l'affiche, il peut agrandir ou rétrécir au doigt le groupement de
 * personnage s'il en a mis un (faut une petite animation ou qqqch pour lui
 * montrer que c'est possible) mais que ça reste bien bas quand même »).
 *
 * Trois façons de faire, pour la même valeur :
 *   - pincer l'aperçu à deux doigts (téléphone, tablette) ;
 *   - Ctrl + molette, qui est aussi le pincement d'un pavé tactile ;
 *   - le curseur et ses boutons − / +, sous l'aperçu (souris, clavier).
 * La molette seule fait toujours défiler la page.
 *
 * Le calcul (au sol, bornes) est dans store.ts : ici, seulement le geste.
 */

/** Ne remontre pas l'aide à qui l'a déjà vue (confort, jamais indispensable). */
const CLE_AIDE_VUE = "ml-cfg-aide-taille-groupe";
function aideDejaVue(): boolean {
  try {
    return localStorage.getItem(CLE_AIDE_VUE) === "1";
  } catch {
    return false;
  }
}
function retenirAideVue(): void {
  try {
    localStorage.setItem(CLE_AIDE_VUE, "1");
  } catch {
    /* navigation privée : l'aide reviendra, tant pis */
  }
}

/**
 * Les seuls libellés dont l'aide et le curseur ont besoin : le ciel étoilé
 * (apps/web, AfficheIA, 01/12) les passe sans le reste du configurateur.
 */
export type MessagesTailleGroupe = Pick<
  MessagesConfigurateur,
  "tailleGroupe" | "tailleGroupeMoins" | "tailleGroupePlus" | "tailleGroupeAideDoigt" | "tailleGroupeAideSouris"
>;

export interface TailleGroupeOptions {
  /** Le réglage est-il proposé (dernière étape, au moins un personnage) ? */
  actif: () => boolean;
  /** Taille appliquée (store.ts, tailleGroupeEffective). */
  valeur: () => number;
  bornes: () => { min: number; max: number };
  /** Écrit la taille dans l'état (déjà bornée et arrondie ici). */
  poser: (k: number) => void;
}

export function createTailleGroupe(o: TailleGroupeOptions) {
  const [aide, setAide] = createSignal(false);
  /** La taille d'avant la « respiration » de l'aide, rendue telle quelle après. */
  let avantRespiration: number | null = null;
  let anim = 0;

  function borner(k: number): number {
    const { min, max } = o.bornes();
    return Math.round(Math.min(max, Math.max(min, k)) * 100) / 100;
  }

  function arreterRespiration(): void {
    if (anim) cancelAnimationFrame(anim);
    anim = 0;
    if (avantRespiration !== null) o.poser(avantRespiration);
    avantRespiration = null;
  }

  /** Premier geste : l'aide s'efface, et ne revient plus. */
  function fermerAide(): void {
    arreterRespiration();
    if (aide()) retenirAideVue();
    setAide(false);
  }

  function regler(k: number): void {
    fermerAide();
    o.poser(borner(k));
  }

  /** Le groupe grandit un peu puis revient : on voit que ça bouge. */
  function respirer(): void {
    const depart = o.valeur();
    const haut = Math.min(o.bornes().max, depart + 0.08);
    if (haut <= depart) return;
    avantRespiration = depart;
    const t0 = performance.now();
    const DUREE = 1400;
    const pas = (t: number) => {
      const u = Math.min(1, (t - t0) / DUREE);
      // Monte puis redescend, en douceur.
      o.poser(depart + (haut - depart) * Math.sin(Math.PI * u));
      if (u < 1) anim = requestAnimationFrame(pas);
      else arreterRespiration();
    };
    anim = requestAnimationFrame(pas);
  }

  // L'aide se montre en arrivant à l'étape avec des personnages, la première fois.
  createEffect(
    on(o.actif, (actif) => {
      if (!actif) {
        arreterRespiration();
        setAide(false);
        return;
      }
      if (aideDejaVue()) return;
      setAide(true);
      window.setTimeout(() => aide() && respirer(), 500);
    }),
  );
  onCleanup(arreterRespiration);

  /** Branche le pincement et Ctrl + molette sur l'élément de l'aperçu. */
  function brancher(el: HTMLElement): void {
    let depart: { ecart: number; k: number } | null = null;
    const ecart = (t: TouchList) =>
      Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    // 01/12 (tablettes) : l'écoute non passive de touchmove n'est posée
    // QUE pendant un pincement. Posée en permanence, elle faisait attendre
    // le script à chaque défilement commencé sur l'aperçu.
    const debut = (e: TouchEvent) => {
      if (!o.actif() || e.touches.length !== 2) return;
      fermerAide();
      depart = { ecart: ecart(e.touches) || 1, k: o.valeur() };
      el.addEventListener("touchmove", geste, { passive: false });
    };
    const geste = (e: TouchEvent) => {
      if (!depart || e.touches.length !== 2) return;
      // Le pincement agrandit les personnages, pas la page.
      if (e.cancelable) e.preventDefault();
      regler((depart.k * ecart(e.touches)) / depart.ecart);
    };
    const fin = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        depart = null;
        el.removeEventListener("touchmove", geste);
      }
    };
    const molette = (e: WheelEvent) => {
      if (!o.actif() || !e.ctrlKey) return;
      e.preventDefault();
      regler(o.valeur() * Math.exp(-e.deltaY * 0.01));
    };
    // passive: false — sans lui, preventDefault est ignoré et la page zoome.
    el.addEventListener("touchstart", debut, { passive: true });
    el.addEventListener("touchend", fin);
    el.addEventListener("touchcancel", fin);
    el.addEventListener("wheel", molette, { passive: false });
    onCleanup(() => {
      el.removeEventListener("touchstart", debut);
      el.removeEventListener("touchmove", geste);
      el.removeEventListener("touchend", fin);
      el.removeEventListener("touchcancel", fin);
      el.removeEventListener("wheel", molette);
    });
  }

  return { aide, regler, brancher, arreterRespiration };
}

/** Écran tactile ? Décide de la phrase d'aide. */
function auDoigt(): boolean {
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

/**
 * L'aide, posée sur l'aperçu : deux points qui s'écartent et une phrase
 * courte. Elle laisse passer le doigt (pointer-events: none).
 */
export function AideTailleGroupe(props: { messages: MessagesTailleGroupe }): JSX.Element {
  const doigt = auDoigt();
  return (
    <div
      class="ml-cfg-aide-groupe"
      role="status"
      style={{
        position: "absolute",
        left: "50%",
        bottom: "6%",
        transform: "translateX(-50%)",
        "z-index": "40",
        display: "flex",
        "align-items": "center",
        gap: "8px",
        padding: "6px 12px 6px 8px",
        "border-radius": "999px",
        background: "rgba(17, 24, 39, 0.82)",
        color: "#fff",
        "font-size": "13px",
        "line-height": "1.25",
        "white-space": "nowrap",
        "max-width": "92%",
        "pointer-events": "none",
      }}
    >
      <style>{`
        @keyframes ml-cfg-doigt-g { 0%,100% { transform: translate(0,0) } 50% { transform: translate(-5px,5px) } }
        @keyframes ml-cfg-doigt-d { 0%,100% { transform: translate(0,0) } 50% { transform: translate(5px,-5px) } }
        @media (prefers-reduced-motion: reduce) { .ml-cfg-aide-groupe circle { animation: none !important } }
      `}</style>
      <Show when={doigt}>
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
          <circle cx="10" cy="16" r="3.2" fill="#fff" style={{ animation: "ml-cfg-doigt-g 1.4s ease-in-out infinite" }} />
          <circle cx="16" cy="10" r="3.2" fill="#fff" style={{ animation: "ml-cfg-doigt-d 1.4s ease-in-out infinite" }} />
        </svg>
      </Show>
      <span style={{ overflow: "hidden", "text-overflow": "ellipsis" }}>
        {doigt ? props.messages.tailleGroupeAideDoigt : props.messages.tailleGroupeAideSouris}
      </span>
    </div>
  );
}

/** Le curseur − / +, sous l'aperçu. */
export function CurseurTailleGroupe(props: {
  valeur: number;
  min: number;
  max: number;
  onChange: (k: number) => void;
  messages: MessagesTailleGroupe;
}): JSX.Element {
  const bouton = (signe: -1 | 1): JSX.Element => (
    <button
      type="button"
      aria-label={signe < 0 ? props.messages.tailleGroupeMoins : props.messages.tailleGroupePlus}
      disabled={signe < 0 ? props.valeur <= props.min : props.valeur >= props.max}
      onClick={() => props.onChange(props.valeur + signe * 0.05)}
      style={{
        width: "32px",
        height: "32px",
        "flex-shrink": "0",
        border: "1px solid #d1d5db",
        "border-radius": "8px",
        background: "#fff",
        color: "#1f2937",
        "font-size": "18px",
        "line-height": "1",
        cursor: "pointer",
      }}
    >
      {signe < 0 ? "−" : "+"}
    </button>
  );
  return (
    <div class="ml-cfg-taille-groupe" style={{ "margin-top": "10px" }}>
      <div style={{ "font-size": "13px", "font-weight": "600", color: "#374151", "margin-bottom": "4px" }}>
        {props.messages.tailleGroupe}
      </div>
      <div style={{ display: "flex", "align-items": "center", gap: "8px" }}>
        {bouton(-1)}
        <input
          type="range"
          aria-label={props.messages.tailleGroupe}
          min={props.min}
          max={props.max}
          step="0.01"
          value={props.valeur}
          onInput={(e) => props.onChange(Number(e.currentTarget.value))}
          style={{ flex: "1", "min-width": "0", "accent-color": "#4f46e5" }}
        />
        {bouton(1)}
      </div>
    </div>
  );
}
