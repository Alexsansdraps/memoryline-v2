/**
 * Le mur de photos (30/11) : plusieurs photos du client sur une seule
 * affiche, composées par le serveur en pleine définition, SANS IA.
 *
 * Alexandra, 30/11 : « propose aussi plusieurs photos pour en faire un canva
 * comme insta les gens choisissent leur modèle t'en penses quoi ? », « vas y
 * mur de photos c bien fais », puis « simplifie au max le dev pour faire
 * vite stp ». Les modèles et la géométrie : mur-photos-modeles.ts.
 *
 * BRANCHÉ SUR LE CHEMIN DE L'AFFICHE PHOTO, sans le modifier :
 *   - les photos arrivent par POST /ia/photo (ou le relais du téléphone),
 *     réduites à 2048 px et ré-encodées — chacune rend « ia/<uuid>.jpg » ;
 *   - POST /ia/mur compose le mur et écrit une ligne `ai_generation` comme
 *     le ciel étoilé (ciel.ts) : modèle MODELE_MUR, statut « prete »,
 *     « ia/<publicId>-pleine.png » (A3 à 300 ppp) et l'aperçu filigrané
 *     « ia/<publicId>-apercu.jpg » (fabriquerApercu) ;
 *   - le site met la ligne au panier avec `aiPublicId` : le panier montre
 *     l'aperçu filigrané (apercus.ts), le paiement rattache la génération
 *     (rattacherGenerationsAuPanier), le fichier d'impression part de la
 *     pleine définition (configAImprimer, fichiers-impression.ts) — tout
 *     cela comme pour une affiche IA, sans une ligne changée.
 * Le texte (02/12, Alexandra : « il faut garder même en mur de photo, la
 * possibilité de mettre plusieurs lignes de texte ») : les trois lignes de
 * l'affiche photo, au même format dans la ligne de panier (`texts.lines`),
 * que le panier et le fichier d'impression posent par-dessus le montage
 * comme sur une affiche IA ; le mur ne leur garde qu'une bande sous les
 * photos (`bandeLignes`). La ligne unique d'avant (`texte`), dessinée ici
 * dans l'image, se lit et se compose toujours comme avant.
 * Hors de BO › Affiches IA, du plafond et des 3 essais du jour (MODELE_MUR,
 * ia.ts), comme le ciel : rien n'est payé à personne.
 */
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { POLICES_AFFICHE } from "@memoryline/types";
import { db, schema } from "./db/client.js";
import { IA_DIR, MODELE_MUR, fabriquerApercu, ipDeLaRequete, murPhotosMax } from "./ia.js";
import { compteurParMinute } from "./ciel.js";
import { clientDeLaRequete } from "./comptes.js";
import {
  FONDS_MUR,
  LARGEUR_MM_MUR,
  MESURES_MUR,
  MODELES_MUR,
  MODELES_MUR_PAR_ID,
  PAGE_MUR,
  SENS_MUR,
  SEUIL_PPP_FLOU,
  geometrieDuMur,
  modeleDansLeSens,
  pageDuMur,
  pppDansLaCase,
  type FondMur,
  type FormatMur,
  type ModeleMur,
  type SensMur,
  type ZoneMur,
} from "./mur-photos-modeles.js";

/** La partie gardée d'une photo, en fractions de la photo (tournée de `tour` quarts de tour). */
export interface CadrageMur {
  x: number;
  y: number;
  l: number;
  h: number;
  /** Quarts de tour dans le sens horaire, appliqués AVANT le cadrage. */
  tour: 0 | 1 | 2 | 3;
}

export interface DemandeMur {
  modele: ModeleMur;
  /** Noms dans data/assets/ia (« <uuid>.jpg »), dans l'ordre des cases. */
  photos: string[];
  /** Un cadrage par case ; null = la photo centrée qui couvre la case. */
  cadrages: (CadrageMur | null)[];
  fond: FondMur;
  /**
   * x, y : le centre de la ligne en fractions de la page (30/11, Alexandra :
   * « faut que le texte soit bougeable aussi en desktop … tout le temps, pas
   * de restriction ») ; absents, la ligne reste dans sa bande sous les photos.
   */
  texte: { texte: string; police: string; x?: number; y?: number } | null;
  /**
   * 02/12, Alexandra : « il faut garder même en mur de photo, la possibilité
   * de mettre plusieurs lignes de texte donc faut rien changer ». Le montage
   * reçoit les trois lignes de l'affiche photo (polices, tailles, couleur,
   * places), qui partent avec la ligne de panier (`texts.lines`) comme sur
   * l'affiche photo : le panier et le fichier d'impression les posent
   * par-dessus le montage (TexteAfficheIA.tsx, pdf.ts), le serveur ne les
   * dessine pas. Il leur laisse seulement cette bande sous les photos, en
   * fraction du petit côté (comme MESURES_MUR.bandeTexte). Absente ou 0 :
   * aucune ; toujours 0 avec `texte`, la ligne d'avant, qui a sa bande.
   */
  bandeLignes?: number;
  /**
   * 02/12, Alexandra : « pouvoir moduler soi-même le "mur" par rapport au
   * blanc, au doigt/souris » : le bloc de photos placé par le client sur la
   * page (ZoneMur, fractions). Absente : la place de départ, comme avant.
   */
  zone?: ZoneMur;
  /**
   * 02/12, Alexandra : « penser qu'on peut avoir envie d'un mur de photos en
   * paysage » : la page couchée (PAGE_MUR_PAYSAGE) et les cases de paysage
   * du modèle. Absent : « portrait », exactement comme avant (lireDemandeMur
   * le donne toujours).
   */
  sens?: SensMur;
  format: FormatMur;
}

/** Une photo déposée par /ia/photo : « <uuid>.jpg », rien d'autre. */
const NOM_PHOTO = /^(?:ia\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg)$/;

/** Lit et contrôle le corps de POST /ia/mur. Exportée pour les essais. */
export function lireDemandeMur(b: Record<string, unknown>): { ok: true; demande: DemandeMur } | { ok: false; error: string } {
  const modele = MODELES_MUR_PAR_ID.get(String(b.modele ?? ""));
  if (!modele) return { ok: false, error: "Modèle inconnu" };
  if (!Array.isArray(b.photos) || b.photos.length !== modele.nombre)
    return { ok: false, error: `Ce modèle attend ${modele.nombre} photos` };
  const photos: string[] = [];
  for (const p of b.photos) {
    const nom = NOM_PHOTO.exec(String(p ?? "").split("?")[0] ?? "")?.[1];
    if (!nom) return { ok: false, error: "Photo invalide : renvoyez-la d'abord à /ia/photo" };
    photos.push(nom);
  }
  const brutsCadrages = Array.isArray(b.cadrages) ? b.cadrages : [];
  if (brutsCadrages.length > modele.nombre) return { ok: false, error: "Trop de cadrages" };
  const cadrages: (CadrageMur | null)[] = [];
  for (let i = 0; i < modele.nombre; i++) {
    const c = brutsCadrages[i] as Record<string, unknown> | null | undefined;
    if (c == null) {
      cadrages.push(null);
      continue;
    }
    const [x, y, l, h] = [c.x, c.y, c.l, c.h].map(Number) as [number, number, number, number];
    const tour = Number(c.tour ?? 0);
    const e = 1e-3;
    if (
      ![x, y, l, h].every(Number.isFinite) ||
      x < -e || y < -e || l <= 0.01 || h <= 0.01 || x + l > 1 + e || y + h > 1 + e ||
      ![0, 1, 2, 3].includes(tour)
    )
      return { ok: false, error: `Cadrage invalide (photo ${i + 1})` };
    cadrages.push({ x: Math.max(0, x), y: Math.max(0, y), l: Math.min(l, 1), h: Math.min(h, 1), tour: tour as CadrageMur["tour"] });
  }
  const fond = FONDS_MUR.find((f) => f.id === (b.fond ?? "blanc"))?.id;
  if (!fond) return { ok: false, error: "Fond inconnu" };
  const format: FormatMur = b.format === "A4" ? "A4" : "A3";
  // Le sens de la page (02/12) : absent, portrait ; toute autre valeur est refusée.
  const sens = b.sens == null ? "portrait" : SENS_MUR.find((s) => s === b.sens);
  if (!sens) return { ok: false, error: "Sens inconnu" };
  let texte: DemandeMur["texte"] = null;
  const t = b.texte as Record<string, unknown> | null | undefined;
  if (t && typeof t === "object") {
    const valeur = String(t.texte ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
    if (valeur.length > MESURES_MUR.caracteresMax) return { ok: false, error: "Texte trop long" };
    // Relecture du 30/11 : les polices d'impression n'ont rien au-delà de
    // U+24FF ; un emoji ou un caractère japonais ou chinois sortait en petites
    // cases sur le mur imprimé. Le site les retire à la frappe (MurDePhotos.tsx).
    if (/[^\u0000-⓿]/u.test(valeur)) return { ok: false, error: "Caractères non imprimables dans le texte" };
    const police = POLICES_AFFICHE.find((p) => p.id === t.police)?.id ?? POLICES_AFFICHE[0]!.id;
    // La place choisie en glissant la ligne (30/11) : fractions 0..1, facultatives.
    const place: { x?: number; y?: number } = {};
    for (const k of ["x", "y"] as const) {
      if (t[k] == null) continue;
      const v = Number(t[k]);
      if (!Number.isFinite(v) || v < 0 || v > 1) return { ok: false, error: "Place du texte invalide" };
      place[k] = v;
    }
    if (valeur) texte = { texte: valeur, police, ...place };
  }
  // La bande des lignes de l'affiche (02/12), facultative ; ignorée avec la
  // ligne d'avant, qui a sa bande à elle.
  let bandeLignes = 0;
  if (b.bandeLignes != null) {
    const v = Number(b.bandeLignes);
    if (!Number.isFinite(v) || v < 0 || v > MESURES_MUR.bandeLignesMax + 1e-6)
      return { ok: false, error: "Place du texte invalide" };
    bandeLignes = Math.min(v, MESURES_MUR.bandeLignesMax);
  }
  // Le bloc de photos placé par le client (02/12), facultatif : quatre
  // nombres, dans la page, aucun côté sous MESURES_MUR.zoneMin.
  let zone: ZoneMur | null = null;
  if (b.zone != null) {
    const z = b.zone as Record<string, unknown>;
    if (typeof z !== "object" || Array.isArray(z)) return { ok: false, error: "Place des photos invalide" };
    const vals = [z.x, z.y, z.l, z.h];
    if (!vals.every((v) => typeof v === "number" && Number.isFinite(v)))
      return { ok: false, error: "Place des photos invalide" };
    const [x, y, l, h] = vals as [number, number, number, number];
    const e = 1e-4;
    const min = MESURES_MUR.zoneMin - e;
    if (x < -e || y < -e || l < min || h < min || x + l > 1 + e || y + h > 1 + e)
      return { ok: false, error: "Place des photos invalide" };
    const zx = Math.max(0, x);
    const zy = Math.max(0, y);
    zone = { x: zx, y: zy, l: Math.min(l, 1 - zx), h: Math.min(h, 1 - zy) };
  }
  return {
    ok: true,
    demande: {
      modele,
      photos,
      cadrages,
      fond,
      texte,
      ...(texte || !bandeLignes ? {} : { bandeLignes }),
      ...(zone ? { zone } : {}),
      sens,
      format,
    },
  };
}

const enXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Une case remplie : la partie gardée, à la taille exacte de la case, coins arrondis. */
async function remplirCase(
  photo: Buffer,
  cadrage: CadrageMur | null,
  l: number,
  h: number,
  rayon: number,
): Promise<{ image: Buffer; largeurGardee: number }> {
  const tour = cadrage?.tour ?? 0;
  // En PNG sans compression, pas en JPEG (relecture du 30/11) : une photo
  // tournée ne doit pas perdre en qualité avant même d'être posée.
  const tournee = tour ? await sharp(photo).rotate(tour * 90).png({ compressionLevel: 0 }).toBuffer() : photo;
  const meta = await sharp(tournee).metadata();
  const W = meta.width ?? 1;
  const H = meta.height ?? 1;
  let zone: { left: number; top: number; width: number; height: number };
  if (cadrage) {
    const left = Math.min(W - 1, Math.round(cadrage.x * W));
    const top = Math.min(H - 1, Math.round(cadrage.y * H));
    zone = {
      left,
      top,
      width: Math.max(1, Math.min(W - left, Math.round(cadrage.l * W))),
      height: Math.max(1, Math.min(H - top, Math.round(cadrage.h * H))),
    };
  } else {
    // Sans cadrage : la plus grande partie centrée aux proportions de la case.
    const r = l / h;
    const width = Math.min(W, Math.round(H * r));
    const height = Math.min(H, Math.round(W / r));
    zone = { left: Math.round((W - width) / 2), top: Math.round((H - height) / 2), width, height };
  }
  const masque = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}"><rect width="${l}" height="${h}" rx="${rayon}" ry="${rayon}" fill="#fff"/></svg>`,
  );
  const image = await sharp(tournee)
    .extract(zone)
    // « cover » : un cadrage aux proportions un peu fausses (arrondis du
    // navigateur) remplit quand même la case, sans bande ni déformation.
    .resize({ width: l, height: h, fit: "cover", kernel: "lanczos3" })
    .ensureAlpha()
    .composite([{ input: masque, blend: "dest-in" }])
    .png()
    .toBuffer();
  return { image, largeurGardee: zone.width };
}

/**
 * Compose le mur en pleine définition (A3, 300 ppp), en PNG. `photos` : les
 * fichiers déjà lus, dans l'ordre des cases. Rend aussi, case par case, si
 * la photo risque d'être floue au format choisi. Exportée pour les essais.
 */
export async function composerMur(
  d: DemandeMur,
  photos: Buffer[],
): Promise<{ png: Buffer; largeur: number; hauteur: number; flous: number[] }> {
  // La feuille couchée et les cases de paysage pour un montage en paysage (02/12).
  const sens = d.sens ?? "portrait";
  const { largeur, hauteur } = pageDuMur(sens);
  // Les lignes de l'affiche (02/12) : leur bande, vide ici, sous les photos.
  // Le bloc de photos placé par le client (02/12), sinon la place de départ.
  const g = geometrieDuMur(modeleDansLeSens(d.modele, sens), d.texte != null, largeur, hauteur, d.bandeLignes ?? 0, d.zone ?? null);
  const fond = FONDS_MUR.find((f) => f.id === d.fond)!;
  const calques: { input: Buffer; left: number; top: number }[] = [];
  const flous: number[] = [];
  for (let i = 0; i < g.cases.length; i++) {
    const c = g.cases[i]!;
    const { image, largeurGardee } = await remplirCase(photos[i]!, d.cadrages[i] ?? null, c.l, c.h, g.rayon);
    calques.push({ input: image, left: c.x, top: c.y });
    if (pppDansLaCase(largeurGardee, c.l, d.format) < SEUIL_PPP_FLOU) flous.push(i);
  }
  if (d.texte && g.texte) {
    const police = POLICES_AFFICHE.find((p) => p.id === d.texte!.police) ?? POLICES_AFFICHE[0]!;
    const encre = fond.sombre ? "#ffffff" : "#121212";
    const ligne = (corps: number, l: number, base: number = g.texte!.base, h: number = hauteur, cx: number = l / 2) =>
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${l}" height="${h}">` +
          `<text x="${cx}" y="${base}" text-anchor="middle" font-family="${enXml(police.famille)}, serif" ` +
          `font-size="${corps}" fill="${encre}">${enXml(d.texte!.texte)}</text></svg>`,
      );
    // Une ligne trop longue pour tenir entre les marges est rendue plus
    // petite, jamais coupée (relecture du 30/11 : 60 « M » sortaient de la
    // feuille des deux côtés). Mesurée sur une toile trois fois plus large.
    const largeurMax = largeur - 2 * MESURES_MUR.marge * Math.min(largeur, hauteur);
    let corps = g.texte.corps;
    try {
      const mesure = ligne(corps, largeur * 3, Math.round(corps * 1.2), Math.ceil(corps * 1.6));
      const { info } = await sharp(mesure).trim({ threshold: 1 }).toBuffer({ resolveWithObject: true });
      if (info.width > largeurMax) corps = Math.max(8, Math.floor((corps * largeurMax) / info.width));
    } catch {
      // Rien à mesurer : le corps prévu.
    }
    // La ligne glissée à sa place (30/11) : son centre en x, y (fractions de
    // la page), la ligne de base un peu sous le centre, comme l'aperçu du site.
    const cx = d.texte.x != null ? d.texte.x * largeur : largeur / 2;
    const base = d.texte.y != null ? Math.round(d.texte.y * hauteur + corps * 0.35) : g.texte.base;
    calques.push({ input: ligne(corps, largeur, base, hauteur, cx), left: 0, top: 0 });
  }
  const png = await sharp({ create: { width: largeur, height: hauteur, channels: 3, background: fond.couleur } })
    .composite(calques)
    .withMetadata({ density: 300 })
    .png({ compressionLevel: 6 })
    .toBuffer();
  return { png, largeur, hauteur, flous };
}

/** Composer un mur coûte une à deux secondes de processeur : 20 par minute et par adresse. */
export const MURS_PAR_MINUTE = 20;
const tropDeMurs = compteurParMinute(MURS_PAR_MINUTE);

/**
 * Relecture du 30/11 : au plus DEUX murs composés à la fois. Chacun prend
 * quelques secondes de processeur et une centaine de Mo de mémoire (feuille
 * A3 à 300 ppp) ; dix clients au même moment ne doivent pas faire tomber
 * l'API. Les suivants attendent leur tour (dix au plus, sinon 503 : le site
 * dit « réessayez dans un instant »). La place libérée passe directement au
 * suivant, sans fenêtre où un troisième se glisserait.
 */
export const MURS_EN_MEME_TEMPS = 2;
const MURS_EN_ATTENTE_MAX = 10;
let mursEnCours = 0;
const mursEnAttente: (() => void)[] = [];

/** Lance `f` quand une place se libère ; null si la file est déjà pleine. Exportée pour les essais. */
export async function aTourDeRole<T>(f: () => Promise<T>): Promise<{ ok: true; valeur: T } | null> {
  if (mursEnCours >= MURS_EN_MEME_TEMPS) {
    if (mursEnAttente.length >= MURS_EN_ATTENTE_MAX) return null;
    await new Promise<void>((tour) => mursEnAttente.push(tour));
  } else mursEnCours++;
  try {
    return { ok: true, valeur: await f() };
  } finally {
    const suivant = mursEnAttente.shift();
    if (suivant) suivant();
    else mursEnCours--;
  }
}

export function mountMurPhotosRoutes(app: Hono): void {
  /**
   * GET /ia/mur/modeles → les modèles (cases en fractions), les fonds, les
   * mesures fixes, et `max` : le plus grand mur permis (« ia.murPhotosMax »,
   * BO › Affiches IA, 02/12), seuls les modèles jusqu'à lui étant proposés.
   * Gardé une minute seulement (une heure avant le 02/12) : un maximum
   * changé au BO s'applique vite sur le site.
   */
  app.get("/ia/mur/modeles", async (c: Context) => {
    const max = await murPhotosMax();
    return c.json(
      {
        modeles: MODELES_MUR.filter((m) => m.nombre <= max),
        max,
        fonds: FONDS_MUR,
        mesures: MESURES_MUR,
        page: PAGE_MUR,
        // 02/12 : la page couchée ; les cases de chaque modèle y sont dans `paysage`.
        pagePaysage: pageDuMur("paysage"),
        largeurMm: LARGEUR_MM_MUR,
        seuilPppFlou: SEUIL_PPP_FLOU,
      },
      200,
      { "Cache-Control": "public, max-age=60" },
    );
  });

  /**
   * POST /ia/mur { productId, cartId, modele, photos: ["ia/<uuid>.jpg", …],
   *                cadrages?: [{ x, y, l, h, tour? } | null, …],
   *                fond?: "blanc"|"creme"|"noir", texte?: { texte, police, x?, y? },
   *                bandeLignes?: number (02/12), zone?: { x, y, l, h } (02/12),
   *                sens?: "portrait"|"paysage" (02/12),
   *                format?: "A4"|"A3" }
   * → { publicId, status: "prete", apercu, flous: [indices des cases] } —
   * la même réponse que /ia/generer et /ia/ciel, plus les photos qui
   * risquent d'être floues au format choisi.
   */
  app.post(
    "/ia/mur",
    bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: "Demande trop lourde" }, 413) }),
    async (c: Context) => {
      const ip = ipDeLaRequete(c);
      if (tropDeMurs(ip)) return c.json({ error: "Trop de demandes d'affilée, réessayez dans une minute" }, 429);
      const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      const lue = lireDemandeMur(b);
      if (!lue.ok) return c.json({ error: lue.error }, 400);
      const d = lue.demande;
      // Le maximum réglé au BO (02/12, « bloquer ») : au-delà, refusé.
      const max = await murPhotosMax();
      if (d.photos.length > max)
        return c.json({ error: `Un mur de photos en prend ${max} au plus` }, 400);

      const productId = Number(b.productId);
      const [produit] = Number.isFinite(productId)
        ? await db.select().from(schema.products).where(eq(schema.products.id, productId))
        : [];
      if (!produit) return c.json({ error: "Affiche introuvable" }, 404);
      // 01/12 : `photoWallEnabled` est porté par l'affiche « à partir de votre
      // photo » (son montage, 0134) ; l'ancien « Mur de photos » est archivé.
      if (!produit.photoWallEnabled || produit.status === "archived")
        return c.json({ error: "Cette affiche n'est pas un mur de photos" }, 400);
      // Relecture du 30/11 : sans panier, le mur ne se rattacherait jamais à
      // sa commande au paiement (rattacherGenerationsAuPanier) et la pleine
      // définition ne serait jamais servie. Le site l'envoie toujours.
      const cartId = typeof b.cartId === "string" ? b.cartId.trim().slice(0, 100) : "";
      if (!cartId) return c.json({ error: "Panier manquant" }, 400);

      let photos: Buffer[];
      try {
        photos = await Promise.all(d.photos.map((n) => readFile(resolve(IA_DIR, n))));
      } catch {
        return c.json({ error: "Photo introuvable : renvoyez-la d'abord à /ia/photo" }, 404);
      }

      const publicId = randomUUID();
      const client = await clientDeLaRequete(c);
      try {
        const debut = Date.now();
        const fait = await aTourDeRole(async () => {
          const r = await composerMur(d, photos);
          await writeFile(resolve(IA_DIR, `${publicId}-pleine.png`), r.png);
          const apercu = await fabriquerApercu(r.png, `${publicId}-apercu.jpg`);
          return { apercu, largeur: r.largeur, hauteur: r.hauteur, flous: r.flous };
        });
        if (!fait) return c.json({ error: "Trop de murs en préparation, réessayez dans un instant" }, 503);
        const { apercu, largeur, hauteur, flous } = fait.valeur;
        const nomPleine = `${publicId}-pleine.png`;
        await db.insert(schema.aiGenerations).values({
          publicId,
          productId: produit.id,
          cartId,
          customerId: client?.id ?? null,
          // Les photos ne sont plus relues une fois le mur composé : la purge
          // horaire les efface comme toute photo inutilisée (ia.ts).
          sourcePath: null,
          // Ce qui a servi à la composition, lisible au BO comme celle d'un ciel.
          prompt: JSON.stringify({
            mur: true,
            modele: d.modele.id,
            photos: d.photos,
            cadrages: d.cadrages,
            fond: d.fond,
            texte: d.texte,
            ...(d.bandeLignes ? { bandeLignes: d.bandeLignes } : {}),
            ...(d.zone ? { zone: d.zone } : {}),
            ...(d.sens === "paysage" ? { sens: d.sens } : {}),
            format: d.format,
          }),
          model: MODELE_MUR,
          // « 4961x3508 » pour un montage en paysage (02/12), comme le ciel du
          // couple : la taille dit le sens de la génération.
          size: `${largeur}x${hauteur}`,
          status: "prete",
          previewPath: apercu,
          fullPath: `ia/${nomPleine}`,
          costCents: 0,
          ip,
        });
        console.log(`[mur] ${publicId} : ${d.modele.id}, ${d.fond}, en ${Date.now() - debut} ms`);
        return c.json({ publicId, status: "prete", apercu: `/ia/apercu/${publicId}`, flous });
      } catch (e) {
        console.error("Mur de photos : composition impossible :", e instanceof Error ? e.message : e);
        return c.json({ error: "Le mur n'a pas pu être composé, réessayez." }, 500);
      }
    },
  );
}
