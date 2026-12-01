/// <reference lib="dom" />
import { Show, type JSX } from "solid-js";

/**
 * Couleurs de l'habillage (01/12) : l'encre, le rouge maison pour l'état
 * choisi, le papier chaud. Les mêmes que les jetons du site (global.css).
 */
export const ENCRE = "#1b1a18";
export const ROUGE = "#9c1616";
export const PAPIER = "#fbf9f5";
/** Police des titres de l'habillage (01/12), servie par le site. */
export const TITRE = "inherit"; // 01/12 : retour à la police du site (Inter), à la demande d'Alexandra

/** Bouton autonome (styles en ligne) : plein à l'encre, ou lien souligné. */
export function Button(props: {
  children: JSX.Element;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  type?: "button" | "submit";
  class?: string;
  /**
   * L'infobulle, et ce que lit un lecteur d'écran.
   *
   * Un bouton dont le contenu est un dessin — la copie d'un personnage, par
   * exemple — n'a aucun texte à annoncer : sans ces deux-là, il se lit
   * « bouton » et rien d'autre.
   */
  title?: string;
  "aria-label"?: string;
}) {
  const variant = () => props.variant ?? "primary";
  // 01/12 (direction « papeterie », validée par Alexandra) : UN bouton plein,
  // rectangulaire, à l'encre ; « Retour » et les autres actions secondaires
  // deviennent des liens soulignés. Plus d'indigo ni de gris Tailwind. La
  // cible garde 44 px de haut : le stand se joue au doigt sur une tablette.
  const cls = () => {
    const base =
      "ml-cfg-btn inline-flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed";
    const v =
      variant() === "primary"
        ? "ml-cfg-btn-plein"
        : variant() === "secondary"
          ? "ml-cfg-btn-lien"
          : "ml-cfg-btn-discret";
    return `${base} ${v} ${props.class ?? ""}`;
  };
  const primaire = () => variant() === "primary";
  return (
    <button
      type={props.type ?? "button"}
      class={cls()}
      title={props.title}
      aria-label={props["aria-label"]}
      disabled={props.disabled}
      onClick={() => props.onClick?.()}
      style={{
        background: primaire() ? ENCRE : "transparent",
        color: primaire() ? PAPIER : ENCRE,
        border: "none",
        "border-radius": "0",
        "min-height": "44px",
        padding: primaire() ? "10px 22px" : "10px 6px",
        "font-family": "inherit",
        "font-size": "15px",
        "font-weight": "500",
        "text-decoration": variant() === "secondary" ? "underline" : "none",
        "text-underline-offset": "5px",
        "text-decoration-thickness": "1px",
        cursor: props.disabled ? "not-allowed" : "pointer",
        opacity: props.disabled ? "0.5" : "1",
      }}
    >
      {props.children}
    </button>
  );
}

/**
 * Anneau posé autour de la couleur choisie : un liseré clair, puis le rouge
 * des choix faits (01/12, l'indigo est parti). Le liseré sépare l'anneau de
 * la pastille — sans lui, un rouge choisi se fondrait dans son contour.
 */
export const ANNEAU_COULEUR_CHOISIE = "0 0 0 2px #fbf9f5, 0 0 0 4px #9c1616";

/**
 * Vrai si une coche sombre se lit mieux qu'une blanche sur cette couleur.
 *
 * Luminance relative au sens WCAG : vers 0,18, le contraste avec le blanc et
 * celui avec l'encre se valent. Au-dessus (peau claire, jaune, blanc), la
 * coche est sombre ; en dessous (bleu, bordeaux, noir), elle est blanche. Une
 * valeur illisible est traitée comme claire : une coche sombre sur fond
 * inconnu reste visible sur le fond clair du panneau.
 */
export function couleurClaire(hex: string): boolean {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return true;
  let h = m[1]!;
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const lineaire = (debut: number) => {
    const c = parseInt(h.slice(debut, debut + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * lineaire(0) + 0.7152 * lineaire(2) + 0.0722 * lineaire(4);
  return luminance > 0.18;
}

/** Coche dessinée sur une couleur, dans la teinte qui s'y lit le mieux. */
export function CocheCouleur(props: { fond: string }) {
  const claire = () => couleurClaire(props.fond);
  return (
    <svg
      viewBox="0 0 20 20"
      width="22"
      height="22"
      aria-hidden="true"
      style={{
        display: "block",
        // Un halo de la teinte opposée : sur une couleur moyenne, la coche
        // garde un bord net quelle que soit la teinte retenue.
        filter: claire()
          ? "drop-shadow(0 0 1px rgba(255,255,255,.9))"
          : "drop-shadow(0 0 1px rgba(0,0,0,.6))",
      }}
    >
      <polyline
        points="4.5 10.5 8.5 14.5 15.5 6"
        fill="none"
        stroke={claire() ? "#1b1a18" : "#ffffff"}
        stroke-width="2.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

/**
 * Pastille de couleur cliquable — la même partout : couleur du texte à
 * l'étape 1, peau, cheveux, accessoires et vêtements des personnages.
 *
 * 40 px : c'est la taille minimale d'une cible au doigt, et le stand se tient
 * sur une tablette. À 22 px, les pastilles des personnages se touchaient à
 * côté et se voyaient à peine (retour cliente). Le contour est assez sombre
 * pour qu'une pastille BLANCHE se détache du panneau blanc, et la couleur
 * choisie porte une coche en plus de son anneau : un anneau seul se perd sur
 * une rangée de couleurs vives.
 */
export function PastilleCouleur(props: {
  couleur: string;
  actif: boolean;
  /** Nom de la couleur, ou sa valeur : infobulle et lecteur d'écran. */
  libelle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => props.onClick()}
      aria-pressed={props.actif}
      aria-label={props.libelle}
      title={props.libelle}
      // Un choix, donc un item que le bord bas peut couper en deux
      // (cf. la règle de la demi-rangée, Defilement.tsx).
      data-item
      style={{
        flex: "0 0 auto",
        width: "40px",
        height: "40px",
        "border-radius": "9999px",
        background: props.couleur,
        border: "1px solid rgba(17, 24, 39, 0.32)",
        "box-shadow": props.actif ? ANNEAU_COULEUR_CHOISIE : "none",
        cursor: "pointer",
        padding: "0",
        display: "inline-flex",
        "align-items": "center",
        "justify-content": "center",
      }}
    >
      <Show when={props.actif}>
        <CocheCouleur fond={props.couleur} />
      </Show>
    </button>
  );
}

export function Field(props: { label: string; children: JSX.Element }) {
  return (
    <label
      class="ml-cfg-field"
      style={{ display: "block", "margin-bottom": "12px" }}
    >
      <span
        style={{
          display: "block",
          "font-size": "13px",
          "font-weight": "600",
          color: "#1b1a18",
          "margin-bottom": "4px",
        }}
      >
        {props.label}
      </span>
      {props.children}
    </label>
  );
}
