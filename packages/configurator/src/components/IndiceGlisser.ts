/// <reference lib="dom" />
import { createEffect, createMemo, on, onCleanup } from "solid-js";

/**
 * Montrer que les lignes de texte se déplacent (01/12, Alexandra : « montrer
 * qu'on peut bouger les textes »). Partagé par les quatre fenêtres où l'on
 * glisse le texte : le configurateur (PosterPreview), l'affiche photo et le
 * ciel étoilé (AfficheIA), le mur de photos (MurDePhotos).
 *
 * Deux choses, à l'écran SEULEMENT — rien de tout ça n'est dans l'affiche
 * enregistrée ni dans le fichier d'impression (pdf.ts lit les places, pas
 * l'aperçu) :
 *   - un contour pointillé fin sur chaque ligne déplaçable (CLASSE_LIGNE_GLISSABLE ; au survol à la souris,
 *     en permanence sur tablette et téléphone — « en v tablette aussi ») ;
 *   - la première fois, sur cet appareil, une ligne qui glisse de quelques
 *     pixels puis revient, et une petite étiquette posée près d'elle. Elle
 *     laisse passer le doigt (pointer-events: none) et s'efface au premier
 *     geste ou au bout de quatre secondes.
 */

/**
 * La classe d'une ligne qu'on peut attraper (01/12, Alexandra : « montrer
 * qu'on peut bouger les textes », puis « en v tablette aussi ») : curseur
 * « move », et un contour pointillé fin de la couleur du texte (lisible sur
 * un fond clair comme sur une photo sombre).
 *   - à la souris : le contour au survol ;
 *   - sur tablette et téléphone (pas de survol, doigt) : le contour EN
 *     PERMANENCE, tant que l'aperçu est à l'écran — tablette du stand comprise.
 * Un `outline` ne prend aucune place : la ligne ne bouge pas d'un pixel.
 * La classe n'est posée que dans l'aperçu où l'on glisse ; l'affiche du
 * panier et l'impression ne la voient jamais.
 */
export const CLASSE_LIGNE_GLISSABLE = "ml-ligne-glissable";

const FEUILLE_GLISSABLE = `
.${CLASSE_LIGNE_GLISSABLE} {
  cursor: move;
  outline: 1px dashed transparent;
  outline-offset: 3px;
}
@media (hover: hover) and (pointer: fine) {
  .${CLASSE_LIGNE_GLISSABLE}:hover { outline-color: currentColor; }
}
@media (hover: none), (pointer: coarse) {
  .${CLASSE_LIGNE_GLISSABLE} { outline-color: currentColor; }
}
.${CLASSE_LIGNE_GLISSABLE}:focus-visible { outline: 2px solid #9c1616; }
`;

/** Pose la feuille de la classe ci-dessus, une fois par page. */
export function poserStyleGlissable(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById("ml-style-ligne-glissable")) return;
  const feuille = document.createElement("style");
  feuille.id = "ml-style-ligne-glissable";
  feuille.textContent = FEUILLE_GLISSABLE;
  document.head.appendChild(feuille);
}

const PREFIXE_CLE = "ml-indice-glisser-";

function dejaVu(cle: string): boolean {
  try {
    return localStorage.getItem(PREFIXE_CLE + cle) === "1";
  } catch {
    return false;
  }
}

function retenirVu(cle: string): void {
  try {
    localStorage.setItem(PREFIXE_CLE + cle, "1");
  } catch {
    /* navigation privée : l'indice reviendra, tant pis */
  }
}

function mouvementReduit(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * Pose l'indice sur `ligne`, l'étiquette dans `conteneur` (un élément
 * positionné qui contient la ligne). Une seule fois par appareil et par
 * `cle`. Rend de quoi tout retirer.
 */
export function montrerIndiceGlisser(o: {
  cle: string;
  ligne: Element;
  conteneur: HTMLElement;
  texte: string;
  /**
   * Ce qui glisse, si ce n'est pas `ligne` (le mur de photos : la poignée
   * est transparente, le texte est dans le SVG), et de combien, dans ses
   * unités à lui (un SVG a les siennes). Par défaut : `ligne`, 8 px.
   */
  animee?: Element;
  pas?: number;
}): () => void {
  if (dejaVu(o.cle) || !o.texte) return () => {};
  retenirVu(o.cle);

  const etiquette = document.createElement("div");
  etiquette.setAttribute("role", "status");
  etiquette.textContent = o.texte;
  const styles: Record<string, string> = {
    position: "absolute",
    left: "0",
    top: "0",
    "z-index": "400",
    padding: "5px 10px",
    background: "rgba(27, 26, 24, 0.9)",
    color: "#fff",
    "border-left": "3px solid #9c1616",
    "border-radius": "0",
    "font-family": "var(--font-sans, system-ui, sans-serif)",
    "font-size": "13px",
    "font-weight": "500",
    "line-height": "1.25",
    "font-style": "normal",
    "letter-spacing": "0",
    "text-align": "left",
    "white-space": "nowrap",
    "pointer-events": "none",
    visibility: "hidden",
  };
  for (const [nom, valeur] of Object.entries(styles)) etiquette.style.setProperty(nom, valeur);
  o.conteneur.appendChild(etiquette);

  // Sous la ligne, centrée sur elle, sans sortir du conteneur ; au-dessus
  // si la place manque en bas.
  const cadre = o.conteneur.getBoundingClientRect();
  const l = o.ligne.getBoundingClientRect();
  const e = etiquette.getBoundingClientRect();
  const marge = 4;
  const gauche = Math.min(
    Math.max(l.left + l.width / 2 - e.width / 2 - cadre.left, marge),
    Math.max(marge, cadre.width - e.width - marge),
  );
  let haut = l.bottom - cadre.top + 10;
  if (haut + e.height > cadre.height - marge) haut = l.top - cadre.top - e.height - 10;
  etiquette.style.left = `${gauche}px`;
  etiquette.style.top = `${Math.max(marge, haut)}px`;
  etiquette.style.visibility = "visible";

  const reduit = mouvementReduit();
  if (!reduit) {
    etiquette.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "both" });
  }
  // La ligne glisse un peu à gauche puis revient, deux fois. `translate`
  // (et non `transform`) : une ligne posée garde son translate(-50%, -50%).
  const glisse = reduit
    ? null
    : (o.animee ?? o.ligne).animate?.(
        [
          { translate: "0 0" },
          { translate: `${-(o.pas ?? 8)}px 0`, offset: 0.4 },
          { translate: "0 0" },
        ],
        { duration: 800, iterations: 2, easing: "ease-in-out", delay: 150 },
      ) ?? null;

  let fini = false;
  const retirer = () => {
    if (fini) return;
    fini = true;
    window.clearTimeout(minuterie);
    window.removeEventListener("pointerdown", retirer, true);
    window.removeEventListener("wheel", retirer, true);
    glisse?.cancel();
    etiquette.remove();
  };
  const minuterie = window.setTimeout(retirer, 4000);
  // Le premier geste, où qu'il soit, efface l'indice — sans l'arrêter :
  // l'appui qui attrape la ligne continue son chemin. Pas le clavier : on
  // est souvent en train de taper la ligne quand l'indice arrive.
  window.addEventListener("pointerdown", retirer, true);
  window.addEventListener("wheel", retirer, true);
  return retirer;
}

/** La ligne est-elle vraiment à l'écran (pas cachée, pas hors de la fenêtre) ? */
function aLEcran(el: Element): boolean {
  if (!el.isConnected || el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

/**
 * À brancher dans un composant : tant que `actif()` est vrai (du texte
 * déplaçable à l'aperçu), on guette la ligne que rend `trouver` ; dès
 * qu'elle est vraiment à l'écran (polices chargées, aperçu dessiné, pas
 * cachée par une étape), l'indice se pose, une seule fois. Pose aussi la
 * feuille du contour pointillé (CLASSE_LIGNE_GLISSABLE).
 */
export function createIndiceGlisser(o: {
  cle: string;
  actif: () => boolean;
  trouver: () =>
    | { ligne: Element; conteneur: HTMLElement; animee?: Element; pas?: number }
    | null
    | undefined;
  texte: () => string;
}): void {
  poserStyleGlissable();
  // Un seul signal par changement vrai/faux : taper une lettre ne relance
  // pas l'indice (et n'efface pas celui qui est à l'écran).
  const actifSansDoublon = createMemo(() => !!o.actif());
  createEffect(
    on(actifSansDoublon, (actif) => {
      if (!actif || typeof window === "undefined" || dejaVu(o.cle)) return;
      let retirer: (() => void) | null = null;
      let essais = 0;
      // Guetté tant que le texte est là : l'aperçu peut n'arriver à l'écran
      // que plus tard (téléphone, autre étape). Un coup d'œil par demi-seconde.
      const guet = window.setInterval(() => {
        if (dejaVu(o.cle)) {
          window.clearInterval(guet);
          return;
        }
        if (++essais < 2) return; // un court instant d'abord (~1 s)
        // 01/12 : au bout de 30 s sans ligne à l'écran, on cesse de guetter.
        if (essais > 60) {
          window.clearInterval(guet);
          return;
        }
        const t = o.trouver();
        if (!t || !aLEcran(t.ligne)) return;
        window.clearInterval(guet);
        retirer = montrerIndiceGlisser({ cle: o.cle, ...t, texte: o.texte() });
      }, 500);
      onCleanup(() => {
        window.clearInterval(guet);
        retirer?.();
      });
    }),
  );
}
