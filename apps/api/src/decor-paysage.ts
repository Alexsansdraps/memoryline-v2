/**
 * Les décors d'avant-plan (muret, banc…) des affiches EN PAYSAGE (03/12,
 * Alexandra : « toutes celles qui ont déjà les personnages sur le banc en
 * portrait doivent l'avoir en paysage »).
 *
 * Le fichier d'impression (pdf.ts) pose le décor sur toute la largeur de la
 * feuille en gardant ses proportions. Sur une feuille couchée, √2 fois plus
 * large, le décor d'origine serait √2 fois plus haut, et le banc ne serait
 * plus sous les pieds des personnages, qui gardent leur taille du portrait.
 * Chaque décor a donc une variante étirée en largeur de √2, à hauteur
 * égale : « muret_officiel.svg » → « muret_officiel-paysage.svg ». Sur toute
 * la largeur d'une feuille en paysage, elle a exactement la hauteur du décor
 * d'origine sur la feuille en portrait. pdf.ts la lit comme n'importe quel
 * décor (data/assets) : rien n'y change, ni l'empreinte des fichiers
 * d'impression.
 *
 * La variante se fait à la première demande (GET /assets/:file, que l'aperçu
 * appelle) et au contrôle d'une affiche IA en paysage (ia-composition.ts),
 * dans data/assets, à côté du décor. Seulement pour un décor connu : le muret
 * d'office, ceux des types d'affiche et ceux des produits. Même règle de nom
 * que le module de composition (packages/configurator, decor-paysage.ts).
 */
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isNotNull } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "./db/client.js";

const ASSETS_DIR = resolve(fileURLToPath(import.meta.url), "../../../../data/assets");
const MURET = "muret_officiel.svg";
const DECOR = /^(.*?)(-paysage)?(\.(?:svg|png|jpe?g|webp))(\?.*)?$/i;

/** L'adresse (ou le nom) de la variante en paysage d'un décor. */
export function decorPaysage(url: string): string {
  const m = DECOR.exec(url);
  return m ? `${m[1]}-paysage${m[3]}${m[4] ?? ""}` : url;
}

/** « x-paysage.svg » → « x.svg » ; null si ce n'est pas le nom d'une variante. */
function nomDOrigine(fichier: string): string | null {
  const m = DECOR.exec(fichier);
  return m && m[2] && !m[4] ? `${m[1]}${m[3]}` : null;
}

/** Les décors connus, par nom de fichier : le muret d'office, ceux des types d'affiche et des produits. */
async function nomsDesDecors(): Promise<Set<string>> {
  const noms = new Set<string>([MURET]);
  // Par le schéma, pas en SQL écrit à la main : les tables s'appellent
  // « poster_view » et « product », au singulier.
  const [vues, produits] = await Promise.all([
    db
      .select({ u: schema.posterViews.foregroundUrl })
      .from(schema.posterViews)
      .where(isNotNull(schema.posterViews.foregroundUrl)),
    db
      .select({ u: schema.products.foregroundUrl })
      .from(schema.products)
      .where(isNotNull(schema.products.foregroundUrl)),
  ]);
  for (const l of [...vues, ...produits]) if (l.u) noms.add(basename(l.u.split("?")[0] ?? ""));
  return noms;
}

/** Un nombre d'attribut SVG sans unité (ou en px) ; NaN sinon (« 100% », « 10cm »). */
function nombre(v: string | null): number {
  return v !== null && /^\s*[\d.]+\s*(px)?\s*$/.test(v) ? parseFloat(v) : NaN;
}

/**
 * Un SVG étiré en largeur de √2, à hauteur égale : la largeur × √2, la même
 * viewBox (posée si elle manquait), sans garder les proportions.
 */
export function svgEtire(svg: string): string {
  const racine = /<svg\b[^>]*>/i.exec(svg);
  if (!racine) throw new Error("svg sans racine");
  let balise = racine[0];
  const attribut = (nom: string) => new RegExp(`\\s${nom}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i");
  const lire = (nom: string): string | null => {
    const m = attribut(nom).exec(balise);
    return m ? (m[2] ?? m[3] ?? "") : null;
  };
  const poser = (nom: string, valeur: string) => {
    balise = attribut(nom).test(balise)
      ? balise.replace(attribut(nom), () => ` ${nom}="${valeur}"`)
      : balise.replace(/^<svg\b/i, () => `<svg ${nom}="${valeur}"`);
  };
  let largeur = nombre(lire("width"));
  let hauteur = nombre(lire("height"));
  const vb = (lire("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || !(vb[2]! > 0 && vb[3]! > 0)) {
    // Sans viewBox, celle de la taille d'origine : sans elle, rien ne s'étire.
    if (!(largeur > 0 && hauteur > 0)) throw new Error("svg sans taille");
    poser("viewBox", `0 0 ${largeur} ${hauteur}`);
  } else {
    if (!(largeur > 0)) largeur = vb[2]!;
    if (!(hauteur > 0)) hauteur = vb[3]!;
  }
  poser("width", String(Math.round(largeur * Math.SQRT2 * 1000) / 1000));
  poser("height", String(hauteur));
  poser("preserveAspectRatio", "none");
  return svg.replace(racine[0], () => balise);
}

/** Une image étirée en largeur de √2, à hauteur égale, dans son format. */
async function imageEtiree(source: Buffer): Promise<Buffer> {
  const meta = await sharp(source).metadata();
  if (!meta.width || !meta.height) throw new Error("image sans taille");
  const etiree = sharp(source).resize({
    width: Math.round(meta.width * Math.SQRT2),
    height: meta.height,
    fit: "fill",
  });
  if (meta.format === "jpeg") return etiree.jpeg({ quality: 92 }).toBuffer();
  if (meta.format === "webp") return etiree.webp({ quality: 92 }).toBuffer();
  return etiree.png().toBuffer();
}

const enCours = new Map<string, Promise<void>>();

/**
 * La variante en paysage d'un décor existe dans data/assets, si `fichier`
 * (nom ou adresse) en est une (« x-paysage.svg ») et que « x.svg » est un
 * décor connu. Refaite si le décor a changé depuis. Sans effet sur tout le
 * reste. Ne lève jamais : au pire, l'adresse répond 404 comme avant.
 */
export async function assurerDecorPaysage(fichier: string): Promise<void> {
  const nom = basename(fichier.split("?")[0] ?? "");
  const origine = nomDOrigine(nom);
  if (!origine) return;
  const deja = enCours.get(nom);
  if (deja) return deja;
  const travail = (async () => {
    try {
      const cible = resolve(ASSETS_DIR, nom);
      const source = resolve(ASSETS_DIR, origine);
      const [s, c] = await Promise.all([stat(source).catch(() => null), stat(cible).catch(() => null)]);
      if (!s) return;
      if (c && c.mtimeMs >= s.mtimeMs) return;
      if (!(await nomsDesDecors()).has(origine)) return;
      const brut = await readFile(source);
      const variante = /\.svg$/i.test(origine)
        ? Buffer.from(svgEtire(brut.toString("utf8")), "utf8")
        : await imageEtiree(brut);
      // Écrite à côté puis renommée : jamais de fichier à moitié écrit lu
      // par l'aperçu ou par l'impression.
      const provisoire = `${cible}.${process.pid}.tmp`;
      await writeFile(provisoire, variante);
      await rename(provisoire, cible);
    } catch (e) {
      console.error(`[decor-paysage] ${nom} :`, e);
    } finally {
      enCours.delete(nom);
    }
  })();
  enCours.set(nom, travail);
  return travail;
}
