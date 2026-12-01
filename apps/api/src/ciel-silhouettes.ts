/**
 * Les personnages du ciel étoilé : des ombres chinoises vues de dos, assises
 * dans l'herbe, la tête levée vers les étoiles.
 *
 * Leurs tracés sont vectorisés depuis les planches d'Alexandra
 * (ciel-ombres.ts, ciel-ombres-2.ts, générés), en CENTIMÈTRES réels, la base
 * sur y = 0, le haut vers les y négatifs. Le catalogue est dans
 * ciel-silhouettes-assises.ts ; ce fichier les pose sur la colline.
 *
 * Les silhouettes debout dessinées à la main (27/11 au matin) et les petits
 * détails autour du groupe (plaid, lanterne, lunette…) ont été retirés le
 * 27/11 au soir : plus rien ne les appelait (ils sont dans l'historique git).
 */

export interface Silhouette {
  id: string;
  /** Nom court, pour le BO et les essais (les libellés du site sont dans ui.ts). */
  nom: string;
  /** Le tracé, en centimètres, pieds sur y = 0. */
  d: string;
  /** Emprise : bords gauche et droit, haut (négatif), en centimètres. */
  gauche: number;
  droite: number;
  haut: number;
}

/* ------------------------------------------------------------------ */
/* Pose sur les collines                                                */
/* ------------------------------------------------------------------ */

/**
 * La hauteur (y) de la colline du premier plan à l'abscisse x — mêmes
 * courbes que svgDuCiel (ciel.ts) : si elles changent là-bas, les changer ici.
 */
export function hauteurColline(x: number, W: number, H: number): number {
  const seg = [
    [[0, 0.925], [0.22, 0.9], [0.45, 0.917], [0.62, 0.912]],
    [[0.62, 0.912], [0.79, 0.907], [0.88, 0.895], [1, 0.908]],
  ] as const;
  let prec: [number, number] | null = null;
  for (const [a, b, c, d] of seg) {
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const u = 1 - t;
      const px = (u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0]) * W;
      const py = (u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]) * H;
      if (prec && px >= x) {
        const f = px === prec[0] ? 0 : (x - prec[0]) / (px - prec[0]);
        return prec[1] + (py - prec[1]) * f;
      }
      prec = [px, py];
    }
  }
  return 0.908 * H;
}

export interface PoseSilhouettes {
  /** Couleur pleine des silhouettes (par défaut, celle de la colline du premier plan). */
  couleur: string;
  /** Taille de l'image (celle du fond du ciel). */
  largeur: number;
  hauteur: number;
  /** Hauteur, en pixels, d'une personne de 175 cm. Par défaut 0,145 de l'image. */
  taillePx?: number;
  /** Milieu du groupe, en fraction de la largeur. Par défaut 0,5. */
  centre?: number;
  /** Écart entre deux silhouettes, en centimètres. */
  ecart?: number;
  /**
   * Une ligne que les têtes ne passent pas (y en pixels) : une silhouette qui
   * se tient entre `x0` et `x1` (toute la largeur s'ils manquent) garde son
   * sommet sous `y`, et tout le groupe rapetisse d'autant, à la même échelle
   * (27/11, relecture : « les têtes du couple passent sur 2 NOVEMBRE 1990 »,
   * « les silhouettes coupent Passion • Détermination • Magnétisme »).
   */
  plafond?: { y: number; x0?: number; x1?: number };
  /** Le catalogue où chercher les ids (SILHOUETTES_ASSISES_PAR_ID). Un id absent est ignoré. */
  catalogue: ReadonlyMap<string, Silhouette>;
  /**
   * Le milieu de chaque scène posée à la main (01/12, Alexandra : « on peut
   * déplacer les personnages […] à la souris et au doigt SUR LA MÊME LIGNE
   * seulement, pas de haut et bas », « même si ça se chevauche ») : aligné
   * sur `choix`, en fraction de la largeur, ou null pour la place
   * automatique dans le groupe. Absent, ou sans aucun nombre : le groupe
   * d'avant, au pixel près.
   */
  milieux?: readonly (number | null | undefined)[];
  /**
   * La taille de chaque scène (01/12, Alexandra : « un curseur de taille sous
   * chaque ombre ») : alignée sur `choix`, un facteur (0,7–1,3) qui s'ajoute à
   * celui de tout le groupe (`taillePx`) ; null ou absent : 1. Tout à 1 : le
   * groupe d'avant, au pixel près.
   */
  echelles?: readonly (number | null | undefined)[];
}

/**
 * Où se tient une scène posée (01/12) : sa boîte, en fractions de la feuille
 * (x0 son bord gauche, x1 son bord droit, y0 le haut de la tête, y1 le bas
 * des pieds). La fiche y pose la poignée qui la déplace.
 */
export interface BoiteSilhouette {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Pose les silhouettes choisies (ids du catalogue, dans l'ordre, de gauche
 * à droite) sur la colline du premier plan : toutes à la même échelle,
 * espacées, chacune les pieds sur la pente à l'endroit où elle se tient.
 * Rend un <g> à glisser à la fin du SVG du ciel ; "" si rien n'est choisi.
 */
export function poserSilhouettes(choix: readonly string[], o: PoseSilhouettes): string {
  return placerSilhouettes(choix, o).svg;
}

/**
 * La même pose, avec la boîte de chaque scène posée (01/12), dans l'ordre de
 * `choix` (les ids inconnus en moins).
 */
export function placerSilhouettes(
  choix: readonly string[],
  o: PoseSilhouettes,
): { svg: string; boites: BoiteSilhouette[] } {
  // « id:m » = le personnage retourné en miroir (27/11, Alexandra : « pouvoir
  // inverser le sens des personnages ») : ses bords s'échangent, et il se
  // dessine avec scale(-s, s).
  const liste = choix
    .map((choisi, rang) => {
      const [id, sens] = choisi.split(":");
      const x = o.catalogue.get(id ?? "");
      if (!x) return null;
      // Le milieu et la taille demandés pour CETTE scène (01/12), lus à son
      // rang dans `choix` : un id inconnu, ignoré, emporte les siens.
      const m = o.milieux?.[rang];
      const milieu = typeof m === "number" && Number.isFinite(m) ? Math.min(1, Math.max(0, m)) : null;
      const e = o.echelles?.[rang];
      const k = typeof e === "number" && Number.isFinite(e) && e > 0 ? e : 1;
      return sens === "m"
        ? { ...x, gauche: -x.droite, droite: -x.gauche, miroir: true, milieu, k }
        : { ...x, miroir: false, milieu, k };
    })
    .filter((x): x is Silhouette & { miroir: boolean; milieu: number | null; k: number } => !!x);
  if (!liste.length) return { svg: "", boites: [] };
  // 0,145 de la hauteur (au lieu de 0,125) : un peu plus grandes, les
  // silhouettes se lisent mieux sur le tirage (27/11).
  const ecart = o.ecart ?? 14;
  // × la taille de chaque scène (01/12) : à 1, exactement les calculs d'avant.
  const total = liste.reduce((t, x) => t + (x.droite - x.gauche) * x.k, 0) + ecart * (liste.length - 1);
  const W = o.largeur;
  // Une scène au moins posée à la main (01/12) : les autres ne tombent jamais
  // dessus. Aucune : le groupe d'avant, sans rien vérifier de plus.
  const aLaMain = liste.some((x) => x.milieu !== null);
  // Chaque silhouette : où elle se tient, à l'échelle s.
  const places = (s: number) => {
    let curseur = (o.centre ?? 0.5) * W - (total * s) / 2;
    const posees = liste.map((x) => {
      // Son échelle à elle : celle du groupe × la sienne (01/12).
      const ks = x.k * s;
      let tx = curseur - x.gauche * ks;
      if (x.milieu !== null) {
        // Posée à la main (01/12) : son milieu à la place demandée, gardé dans
        // la feuille (la scène a pu grandir depuis) ; les autres gardent leur
        // place dans le groupe, comme si elle n'avait pas bougé (on déplace
        // une scène, pas ses voisines). Les pieds se reposent sur la pente à
        // leur nouvelle place, juste dessous.
        const demi = ((x.droite - x.gauche) / 2) * ks;
        const milieu = Math.min(W - demi, Math.max(demi, x.milieu * W));
        tx = milieu - ((x.gauche + x.droite) / 2) * ks;
      }
      curseur += ((x.droite - x.gauche) * x.k + ecart) * s;
      return { x, tx, ks };
    });
    if (aLaMain) eviterLesScenesPosees(posees, ecart * s, W);
    // Les pieds s'enfoncent de 3 cm dans l'herbe : posés pile sur la courbe,
    // ils sembleraient flotter là où la pente descend.
    return posees.map((p) => ({ ...p, sol: hauteurColline(p.tx, W, o.hauteur) }));
  };
  let s = (o.taillePx ?? o.hauteur * 0.145) / 175;
  // Plusieurs scènes côte à côte (27/11 au soir, jusqu'à 4, chevaux compris) :
  // le groupe tient toujours dans 92 % de la largeur.
  if (total * s > 0.92 * o.largeur) s = (0.92 * o.largeur) / total;
  // Sous un plafond (27/11) : on rapetisse jusqu'à ce que plus aucune tête
  // concernée ne le passe. Un groupe plus petit est plus étroit, et peut
  // sortir de la bande : quelques tours suffisent, l'échelle ne fait que
  // descendre.
  const p = o.plafond;
  if (p) {
    for (let tour = 0; tour < 12; tour++) {
      let permise = s;
      for (const { x, tx, sol, ks } of places(s)) {
        const g = tx + x.gauche * ks;
        const d = tx + x.droite * ks;
        if (d < (p.x0 ?? -Infinity) || g > (p.x1 ?? Infinity)) continue;
        // Sommet : sol + 3 ks + haut ks (haut < 0), à garder sous p.y.
        permise = Math.min(permise, Math.max(0.05, (sol - p.y) / (-(x.haut + 3) * x.k)));
      }
      if (permise >= s - 1e-6) break;
      s = permise;
    }
  }
  const posees = places(s);
  const chemins = posees.map(({ x, tx, sol, ks }) => {
    const ty = sol + 3 * ks;
    return `<path transform="translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${x.miroir ? `-${ks.toFixed(4)} ${ks.toFixed(4)}` : ks.toFixed(4)})" d="${x.d}"/>`;
  });
  // Les boîtes (01/12), au dix-millième de la feuille (un tiers de pixel).
  const f = (v: number) => Math.round(v * 10000) / 10000;
  const boites = posees.map(({ x, tx, sol, ks }) => {
    const ty = sol + 3 * ks;
    return {
      x0: f((tx + x.gauche * ks) / W),
      x1: f((tx + x.droite * ks) / W),
      y0: f((ty + x.haut * ks) / o.hauteur),
      y1: f(ty / o.hauteur),
    };
  });
  return { svg: `<g fill="${o.couleur}" data-silhouettes="1">${chemins.join("")}</g>`, boites };
}

/**
 * Une scène ajoutée ne se pose jamais sur une scène placée à la main (01/12,
 * Alexandra, comme pour les personnages des autres affiches :
 * eviterLesPersonnagesPoses, packages/configurator/src/store.ts). Celles
 * posées à la main gardent leur place ; les autres gardent celle du groupe,
 * SAUF si elles tombaient sur une scène déjà là : elles vont alors à la place
 * libre la plus proche, à gauche ou à droite d'elle, dans la feuille. On peut
 * ensuite les faire se chevaucher en les glissant, mais un ajout ne recouvre
 * jamais personne de lui-même. Modifie `posees` (tx, en pixels).
 */
function eviterLesScenesPosees(
  posees: { x: { gauche: number; droite: number; milieu: number | null }; tx: number; ks: number }[],
  ecartPx: number,
  W: number,
): void {
  const bords = (p: (typeof posees)[number], tx: number): [number, number] => [tx + p.x.gauche * p.ks, tx + p.x.droite * p.ks];
  const occupes: [number, number][] = posees.filter((p) => p.x.milieu !== null).map((p) => bords(p, p.tx));
  for (const p of posees) {
    if (p.x.milieu !== null) continue;
    const versGauche = -p.x.gauche * p.ks;
    const versDroite = p.x.droite * p.ks;
    const chevauche = (tx: number) => occupes.some(([a, b]) => tx - versGauche < b && tx + versDroite > a);
    if (chevauche(p.tx)) {
      const libres = occupes
        .flatMap(([a, b]) => [a - ecartPx - versDroite, b + ecartPx + versGauche])
        .map((tx) => Math.min(W - versDroite, Math.max(versGauche, tx)))
        .filter((tx) => !chevauche(tx));
      if (libres.length) p.tx = libres.reduce((m, tx) => (Math.abs(tx - p.tx) < Math.abs(m - p.tx) ? tx : m));
    }
    occupes.push(bords(p, p.tx));
  }
}
