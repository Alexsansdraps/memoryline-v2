/**
 * Le décor d'avant-plan (muret, banc…) d'une affiche EN PAYSAGE (03/12,
 * Alexandra : « toutes celles qui ont déjà les personnages sur le banc en
 * portrait doivent l'avoir en paysage »).
 *
 * Le fichier d'impression (pdf.ts) pose le décor sur toute la largeur de la
 * feuille, en gardant ses proportions. Sur une feuille couchée, √2 fois plus
 * large, le décor d'origine serait √2 fois plus haut, et le banc ne serait
 * plus sous les pieds des personnages, qui gardent leur taille du portrait.
 * Le serveur sert donc, à côté de chaque décor, une variante étirée en
 * largeur de √2 à hauteur égale (apps/api, decor-paysage.ts) :
 * « muret.svg » → « muret-paysage.svg ». Sur toute la largeur d'une feuille
 * en paysage, elle a la hauteur du décor d'origine sur le portrait.
 *
 * Même règle de nom que le serveur. Sans effet sur une adresse qui n'est pas
 * une image, ni sur une variante déjà faite.
 */
const DECOR = /^(.*?)(-paysage)?(\.(?:svg|png|jpe?g|webp))(\?.*)?$/i;

export function decorPaysage(url: string): string {
  const m = DECOR.exec(url);
  return m ? `${m[1]}-paysage${m[3]}${m[4] ?? ""}` : url;
}

/** Le muret que le fichier d'impression pose d'office sur une affiche de dos sans décor (pdf.ts). */
export const MURET_OFFICIEL = "/assets/muret_officiel.svg";

/**
 * Le décor à figer dans la configuration d'une affiche qu'on ajoute au
 * panier. En portrait, celui qu'elle a. En paysage, sa variante — y compris
 * celle du muret que pdf.ts poserait d'office sur une affiche de dos, qui
 * serait sinon celui du portrait.
 */
export function decorAFiger(config: {
  orientation?: string | null;
  view?: string | null;
  foregroundUrl?: string | null;
}): string | null | undefined {
  if (config.orientation !== "paysage") return config.foregroundUrl;
  const decor = config.foregroundUrl || (config.view === "back" ? MURET_OFFICIEL : "");
  return decor ? decorPaysage(decor) : config.foregroundUrl;
}
