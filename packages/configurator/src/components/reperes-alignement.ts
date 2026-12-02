/// <reference lib="dom" />
/**
 * Les repères d'alignement du glisser des lignes de texte (30/11, Alexandra :
 * « quand on balade le texte sur l'écran aussi faudrait une ligne comme sur
 * canva pour le recentrer bien facilement tu vois ? »).
 *
 * Pendant qu'on fait glisser une ligne, un trait fin magenta apparaît quand
 * le CENTRE de la ligne passe près du centre de l'affiche (en largeur — le
 * plus utile —, en hauteur) ou de l'axe d'une autre ligne ; à moins de
 * quelques pixels, la ligne s'y cale EXACTEMENT (x = 0,5 tout rond pour le
 * centre). S'en éloigner franchement la décroche. Les traits disparaissent
 * au lâcher.
 *
 * L'écran seulement : rien ne change à l'impression, seule la position
 * enregistrée (fractions 0..1 de l'affiche) prend la valeur calée — et une
 * ligne calée au centre part donc à 0,5 pile, centrée au papier comme à
 * l'écran.
 *
 * Utilisé par l'affiche tirée d'une photo (apps/web, AfficheIA.tsx), la seule
 * où l'on fait glisser les lignes ; pas par le ciel, où le glisser des textes
 * est volontairement coupé.
 */

/** En deçà (pixels d'écran), la ligne se cale sur le repère. */
export const SEUIL_CALAGE_PX = 6;
/**
 * Une fois calée, la ligne ne se décroche qu'au-delà de cette distance
 * (pixels d'écran) : sans cet écart, elle sautillerait au bord du seuil.
 */
export const SEUIL_DECROCHAGE_PX = 10;
/** La couleur des repères, le rose vif de Canva : visible sur toute photo. */
export const COULEUR_REPERE = "#ff00c8";

/** Le centre d'une ligne, en fractions de l'affiche (0..1). */
export interface CentreLigne {
  x: number;
  y: number;
}

/** Ce sur quoi la ligne s'est calée, pour garder le calage au mouvement suivant. */
export interface Calage {
  x: number | null;
  y: number | null;
  /** Où dessiner le trait vertical quand ce n'est pas l'axe de la ligne : la marge (30/11). */
  traitX?: number;
  /**
   * Les écarts verticaux égaux à montrer (02/12), chacun de son haut à son
   * bas, dessinés à la hauteur… à l'abscisse `xEcarts` (fractions).
   */
  ecartsY?: [number, number][];
  xEcarts?: number;
}

/**
 * Les places qui donnent un écart ÉGAL à un écart déjà là (02/12), sur un axe :
 * `autres` = les bords [début, fin] des autres éléments, `moi` = du centre
 * de l'élément pris à ses deux bords. Le même écart avant ou après n'importe
 * quel autre, et le milieu exact de deux voisins ; chaque place porte les
 * deux écarts égaux à montrer.
 */
export function ciblesEcartsEgaux(
  moi: { versDebut: number; versFin: number },
  autres: readonly (readonly [number, number])[],
): { pos: number; ecarts: [number, number][] }[] {
  const tries = [...autres].sort((a, b) => a[0] - b[0]);
  const MIN = 0.002;
  const cibles: { pos: number; ecarts: [number, number][] }[] = [];
  const existants: { g: number; seg: [number, number] }[] = [];
  for (let i = 0; i + 1 < tries.length; i++) {
    const g = tries[i + 1]![0] - tries[i]![1];
    if (g > MIN) existants.push({ g, seg: [tries[i]![1], tries[i + 1]![0]] });
  }
  for (const e of existants) {
    for (const o of tries) {
      cibles.push({ pos: o[1] + e.g + moi.versDebut, ecarts: [e.seg, [o[1], o[1] + e.g]] });
      cibles.push({ pos: o[0] - e.g - moi.versFin, ecarts: [e.seg, [o[0] - e.g, o[0]]] });
    }
  }
  for (let i = 0; i + 1 < tries.length; i++) {
    const a = tries[i]!;
    const b = tries[i + 1]!;
    const g = (b[0] - a[1] - moi.versDebut - moi.versFin) / 2;
    if (g > MIN) cibles.push({ pos: a[1] + g + moi.versDebut, ecarts: [[a[1], a[1] + g], [b[0] - g, b[0]]] });
  }
  return cibles;
}

/**
 * Cale une coordonnée sur le repère le plus proche. Le premier repère de la
 * liste (le centre de l'affiche) passe avant les autres dès qu'il est à
 * portée : une ligne au centre doit y être exactement, pas à l'axe d'une
 * voisine mesuré au pixel près.
 */
function calerUnAxe(
  brut: number,
  reperes: number[],
  taillePx: number,
  precedent: number | null,
): number | null {
  if (taillePx <= 0) return null;
  // Déjà calée : on y reste tant qu'on ne s'en éloigne pas franchement.
  if (precedent !== null && Math.abs(brut - precedent) * taillePx <= SEUIL_DECROCHAGE_PX) return precedent;
  const [centre, ...autres] = reperes;
  if (centre !== undefined && Math.abs(brut - centre) * taillePx <= SEUIL_CALAGE_PX) return centre;
  let meilleur: number | null = null;
  let ecart = Infinity;
  for (const r of autres) {
    const d = Math.abs(brut - r) * taillePx;
    if (d <= SEUIL_CALAGE_PX && d < ecart) {
      meilleur = r;
      ecart = d;
    }
  }
  return meilleur;
}

/**
 * La position calée d'une ligne : le centre de l'affiche (0,5) et les axes
 * des autres lignes sont les repères. Renvoie la position à enregistrer et
 * le calage à repasser au mouvement suivant.
 */
export function calerSurLesReperes(
  brut: CentreLigne,
  autres: CentreLigne[],
  largeurPx: number,
  hauteurPx: number,
  precedent: Calage = { x: null, y: null },
  /**
   * Les marges de la zone de texte (30/11, Alexandra : « et centré gauche,
   * milieu, droite aussi c bien ») : la demi-largeur de la ligne et la marge
   * (MARGE_DU_TEXTE), en fractions de la largeur de l'affiche. Données, le
   * bord gauche de la ligne se cale aussi sur la marge gauche et son bord
   * droit sur la marge droite ; le trait se dessine alors sur la marge.
   */
  bords?: { demiLargeur: number; marge: number },
  /**
   * 02/12, Alexandra (« il faut prendre ce qu'il y a entre LAPINOU et ooooo
   * et pouvoir caler Ouiii sur le même intervalle ») : les bords haut et bas
   * de la ligne prise (depuis son centre) et ceux des autres lignes, en
   * fractions de la hauteur. Donnés, la ligne se cale aussi à un écart
   * vertical égal à celui de deux autres lignes, ou au milieu de deux.
   */
  verticaux?: { moi: { versHaut: number; versBas: number }; autres: readonly (readonly [number, number])[] },
): { position: CentreLigne; calage: Calage } {
  const ciblesX = [0.5];
  const traitX = new Map<number, number>();
  if (bords && bords.marge + bords.demiLargeur < 0.5) {
    const g = xAligne("gauche", bords.demiLargeur, bords.marge);
    const d = xAligne("droite", bords.demiLargeur, bords.marge);
    ciblesX.push(g, d);
    traitX.set(g, bords.marge);
    traitX.set(d, 1 - bords.marge);
  }
  ciblesX.push(...autres.map((a) => a.x));
  const x = calerUnAxe(brut.x, ciblesX, largeurPx, precedent.x);
  const egaux = verticaux
    ? ciblesEcartsEgaux({ versDebut: verticaux.moi.versHaut, versFin: verticaux.moi.versBas }, verticaux.autres)
    : [];
  const y = calerUnAxe(
    brut.y,
    [0.5, ...autres.map((a) => a.y), ...egaux.map((c) => c.pos)],
    hauteurPx,
    precedent.y,
  );
  const ecartsY = y !== null && y !== 0.5 && !autres.some((a) => a.y === y) ? egaux.find((c) => c.pos === y)?.ecarts : undefined;
  const xFinal = x ?? brut.x;
  return {
    position: { x: xFinal, y: y ?? brut.y },
    calage: {
      x,
      // Calé sur un écart égal : pas de trait horizontal, les deux écarts se montrent.
      y: ecartsY ? null : y,
      ...(x !== null && traitX.has(x) ? { traitX: traitX.get(x)! } : {}),
      ...(ecartsY ? { ecartsY, xEcarts: xFinal } : {}),
    },
  };
}

/**
 * Où poser le CENTRE d'une ligne pour l'aligner à gauche, au centre ou à
 * droite de la zone de texte (30/11, Alexandra : « et centré gauche, milieu,
 * droite aussi c bien ») : bord gauche sur la marge gauche, 0,5 exact, bord
 * droit sur la marge droite. `demiLargeur` et `marge` en fractions de la
 * largeur de l'affiche. Une ligne aussi large que la zone reste au centre.
 */
export function xAligne(cote: "gauche" | "centre" | "droite", demiLargeur: number, marge: number): number {
  if (cote === "centre" || marge + demiLargeur >= 0.5) return 0.5;
  return cote === "gauche" ? marge + demiLargeur : 1 - marge - demiLargeur;
}

/**
 * Les repères du glisser d'un PERSONNAGE, sur sa ligne (01/12, Alexandra :
 * « repérer les px entre 2 persos et aide pour le 3e pour être proche pareil
 * tu vois le délire ? », « faut toutes les règles comme Canva », « c'est pour
 * tous les personnages même les ombres »). Le personnage ne va que de gauche
 * à droite ; il se cale :
 *   - son centre sur le centre de l'affiche (trait vertical) ;
 *   - à la même distance d'un voisin que celle qui sépare déjà deux autres
 *     personnages, à gauche ou à droite de n'importe lequel (les deux écarts
 *     égaux se montrent) ;
 *   - au milieu exact de deux voisins (les deux écarts égaux se montrent).
 * Les bords sont ceux du DESSIN, pas du cadre. Toutes les valeurs en
 * fractions de la largeur de l'affiche (0..1). Pur calcul : le configurateur
 * (PosterPreview) et le ciel étoilé (AfficheIA) l'utilisent tous les deux.
 */
export interface CalagePersonnage {
  /** Le centre où poser le personnage (calé ou non). */
  x: number;
  /** La cible retenue, à repasser au mouvement suivant (null : rien de calé). */
  cible: number | null;
  /** Calé sur le centre de l'affiche : le trait vertical se montre. */
  centre: boolean;
  /** Les écarts égaux à montrer, chacun de son bord gauche à son bord droit. */
  ecarts: [number, number][];
}

export function calerPersonnage(
  brut: number,
  /** Du centre du personnage glissé aux bords de son dessin. */
  moi: { versGauche: number; versDroite: number },
  /** Les bords [gauche, droite] du dessin des autres personnages. */
  autres: readonly (readonly [number, number])[],
  largeurPx: number,
  precedent: number | null = null,
): CalagePersonnage {
  const tries = [...autres].sort((a, b) => a[0] - b[0]);
  const MIN = 0.002;
  const cibles: { x: number; ecarts: [number, number][] }[] = [];
  // Les écarts qui existent déjà entre deux voisins.
  const existants: { g: number; seg: [number, number] }[] = [];
  for (let i = 0; i + 1 < tries.length; i++) {
    const g = tries[i + 1]![0] - tries[i]![1];
    if (g > MIN) existants.push({ g, seg: [tries[i]![1], tries[i + 1]![0]] });
  }
  // Le même écart, à droite ou à gauche de n'importe quel personnage.
  for (const e of existants) {
    for (const o of tries) {
      cibles.push({ x: o[1] + e.g + moi.versGauche, ecarts: [e.seg, [o[1], o[1] + e.g]] });
      cibles.push({ x: o[0] - e.g - moi.versDroite, ecarts: [e.seg, [o[0] - e.g, o[0]]] });
    }
  }
  // Au milieu exact de deux voisins.
  for (let i = 0; i + 1 < tries.length; i++) {
    const a = tries[i]!;
    const b = tries[i + 1]!;
    const g = (b[0] - a[1] - moi.versGauche - moi.versDroite) / 2;
    if (g > MIN)
      cibles.push({ x: a[1] + g + moi.versGauche, ecarts: [[a[1], a[1] + g], [b[0] - g, b[0]]] });
  }
  const x = calerUnAxe(brut, [0.5, ...cibles.map((c) => c.x)], largeurPx, precedent);
  if (x === null) return { x: brut, cible: null, centre: false, ecarts: [] };
  return {
    x,
    cible: x,
    centre: x === 0.5,
    ecarts: x === 0.5 ? [] : (cibles.find((c) => c.x === x)?.ecarts ?? []),
  };
}

/**
 * Les deux traits (vertical, horizontal) posés au-dessus de l'affiche, dans
 * `conteneur` (positionné, il porte déjà les calques du texte). De simples
 * éléments du DOM, ajoutés au premier glisser et retirés au lâcher : aucun
 * repère n'existe hors du geste.
 */
export function creerReperes(conteneur: HTMLElement) {
  let vertical: HTMLDivElement | null = null;
  let horizontal: HTMLDivElement | null = null;
  /** Les écarts égaux entre personnages (01/12) : des traits courts à bouts. */
  let ecarts: HTMLDivElement[] = [];
  const effacerEcarts = () => {
    for (const e of ecarts) e.remove();
    ecarts = [];
  };
  const trait = (sens: "vertical" | "horizontal"): HTMLDivElement => {
    const t = document.createElement("div");
    t.setAttribute("aria-hidden", "true");
    t.dataset.repereAlignement = sens;
    Object.assign(t.style, {
      position: "absolute",
      background: COULEUR_REPERE,
      "pointer-events": "none",
      "z-index": "400",
      display: "none",
    });
    if (sens === "vertical") Object.assign(t.style, { top: "0", bottom: "0", width: "1px" });
    else Object.assign(t.style, { left: "0", right: "0", height: "1px" });
    conteneur.appendChild(t);
    return t;
  };
  return {
    /** Montre les traits du calage en cours (rien de calé : rien de montré). */
    montrer(calage: Calage) {
      vertical ??= trait("vertical");
      horizontal ??= trait("horizontal");
      // Le trait (1 px) centré sur l'axe : la moitié de part et d'autre.
      vertical.style.display = calage.x === null ? "none" : "block";
      if (calage.x !== null) vertical.style.left = `calc(${(calage.traitX ?? calage.x) * 100}% - 0.5px)`;
      horizontal.style.display = calage.y === null ? "none" : "block";
      if (calage.y !== null) horizontal.style.top = `calc(${calage.y * 100}% - 0.5px)`;
      // Les écarts verticaux égaux (02/12) : des traits courts, debout, à côté du texte.
      effacerEcarts();
      if (calage.ecartsY && typeof calage.xEcarts === "number") {
        for (const [h, b] of calage.ecartsY) {
          if (!(b > h)) continue;
          const t = document.createElement("div");
          t.setAttribute("aria-hidden", "true");
          t.dataset.repereAlignement = "ecart";
          Object.assign(t.style, {
            position: "absolute",
            top: `${h * 100}%`,
            height: `${(b - h) * 100}%`,
            left: `calc(${calage.xEcarts * 100}% - 5px)`,
            width: "10px",
            "border-top": `1px solid ${COULEUR_REPERE}`,
            "border-bottom": `1px solid ${COULEUR_REPERE}`,
            background: `linear-gradient(${COULEUR_REPERE}, ${COULEUR_REPERE}) center / 1px 100% no-repeat`,
            "pointer-events": "none",
            "z-index": "400",
            "box-sizing": "border-box",
          });
          conteneur.appendChild(t);
          ecarts.push(t);
        }
      }
    },
    /**
     * Les écarts égaux (01/12), à la hauteur `y` (fraction de la hauteur) :
     * un trait horizontal de chaque bord à l'autre, avec un petit butoir à
     * chaque bout, comme Canva. Une liste vide les retire.
     */
    montrerEcarts(segments: readonly (readonly [number, number])[], y: number) {
      effacerEcarts();
      for (const [g, d] of segments) {
        if (!(d > g)) continue;
        const t = document.createElement("div");
        t.setAttribute("aria-hidden", "true");
        t.dataset.repereAlignement = "ecart";
        Object.assign(t.style, {
          position: "absolute",
          left: `${g * 100}%`,
          width: `${(d - g) * 100}%`,
          top: `calc(${y * 100}% - 5px)`,
          height: "10px",
          "border-left": `1px solid ${COULEUR_REPERE}`,
          "border-right": `1px solid ${COULEUR_REPERE}`,
          background: `linear-gradient(${COULEUR_REPERE}, ${COULEUR_REPERE}) center / 100% 1px no-repeat`,
          "pointer-events": "none",
          "z-index": "400",
          "box-sizing": "border-box",
        });
        conteneur.appendChild(t);
        ecarts.push(t);
      }
    },
    /** Au lâcher : les traits s'en vont. */
    effacer() {
      vertical?.remove();
      horizontal?.remove();
      vertical = horizontal = null;
      effacerEcarts();
    },
  };
}

/**
 * Les bords haut et bas, à l'écran, de la ligne prise et des autres lignes
 * de `conteneur` (02/12, écarts verticaux égaux) : en fractions de la hauteur
 * du conteneur. Les lignes sont les éléments `[data-rang-texte]` ; celle de
 * rang `rang` est la ligne prise (mesurée sur `cible`).
 */
export function mesurerVerticaux(
  conteneur: HTMLElement,
  cible: HTMLElement,
  rang: number,
): { moi: { versHaut: number; versBas: number }; autres: [number, number][] } | undefined {
  const boite = conteneur.getBoundingClientRect();
  if (boite.height <= 0) return undefined;
  const f = (v: number) => (v - boite.top) / boite.height;
  const r = cible.getBoundingClientRect();
  const centre = (r.top + r.height / 2 - boite.top) / boite.height;
  const vus = new Set<number>([rang]);
  const autres: [number, number][] = [];
  conteneur.querySelectorAll<HTMLElement>("[data-rang-texte]").forEach((el) => {
    const n = Number(el.dataset.rangTexte);
    if (vus.has(n) || el.getClientRects().length === 0) return;
    vus.add(n);
    const b = el.getBoundingClientRect();
    if (b.height > 0) autres.push([f(b.top), f(b.bottom)]);
  });
  return { moi: { versHaut: centre - f(r.top), versBas: f(r.bottom) - centre }, autres };
}
