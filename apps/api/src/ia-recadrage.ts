/**
 * Le recadrage d'une affiche IA déjà créée (06/12).
 *
 * Alexandra, 06/12 : « l'ajustement doit se faire à l'étape 2 pour IA »,
 * option A confirmée : à l'étape 2 (« Votre affiche »), le client recadre
 * l'affiche DÉJÀ créée par l'IA — il déplace et zoome l'image dans le format
 * de l'affiche — sans rien recréer ni payer. Le bouton « Ajuster » de
 * l'étape 1 (qui découpait la photo AVANT l'envoi à l'IA) disparaît.
 *
 * POST /ia/recadrer lit la pleine définition de la génération montrée à
 * l'étape 2, la découpe aux proportions de l'affiche (portrait ou paysage,
 * rapport √2) autour du centre choisi, la remet à la taille que l'impression
 * utilise déjà (la plus grande zone aux proportions de l'affiche, ce que fait
 * aujourd'hui le « cover » centré), et écrit une NOUVELLE ligne
 * `ai_generation` : modèle MODELE_RECADRAGE, gratuite (coût 0), sans OpenAI,
 * avec sa pleine définition et son aperçu filigrané (fabriquerApercu).
 *
 * Le panier, le paiement, les commandes et l'impression ne changent pas : la
 * ligne de panier porte simplement le nouvel `aiPublicId`, exactement comme
 * une affiche IA. Le ciel étoilé et le mur de photos ne passent pas par ici.
 */
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db, schema } from "./db/client.js";
import {
  IA_DIR,
  MODELE_CIEL,
  MODELE_MUR,
  MODELE_RECADRAGE,
  REPERE_MUR_STYLISE,
  REPERE_TUILE_MUR,
  cheminDisque,
  fabriquerApercu,
  ipDeLaRequete,
  origineDeLaDemande,
} from "./ia.js";
import { compteurParMinute } from "./ciel.js";
import { aTourDeRole } from "./mur-photos.js";
import { clientDeLaRequete } from "./comptes.js";

export type CadrageIA = { x: number; y: number; zoom: number };
export type SensAffiche = "portrait" | "paysage";

/** Recadrer coûte une à deux secondes de processeur : 20 par minute et par adresse, comme les murs. */
export const RECADRAGES_PAR_MINUTE = 20;
const tropDeRecadrages = compteurParMinute(RECADRAGES_PAR_MINUTE);

export const ZOOM_MAX = 4;

const arrondi4 = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Le cadrage envoyé par le site : x, y = centre de la zone gardée en
 * fractions de l'IMAGE (0..1), zoom de 1 (la plus grande zone aux
 * proportions de l'affiche) à 4. null : invalide (400). Un centre un peu trop
 * près du bord n'est pas une erreur : zoneDuRecadrage le ramène dedans.
 * Pure, testée.
 */
export function lireCadrage(v: unknown): CadrageIA | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const x = o.x, y = o.y, zoom = o.zoom;
  if (typeof x !== "number" || typeof y !== "number" || typeof zoom !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom)) return null;
  if (zoom < 1 || zoom > ZOOM_MAX) return null;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: arrondi4(x), y: arrondi4(y), zoom: arrondi4(zoom) };
}

const borner = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

/**
 * La zone gardée d'une image largeur × hauteur pour une affiche `sens`, et la
 * taille de sortie (sortieL × sortieH) : la zone du zoom 1, c'est-à-dire la
 * définition aux proportions de l'affiche que l'impression utilise déjà.
 * Les mêmes formules que bornerCadrage du site (apps/web/src/lib/ia.ts).
 * Pure, testée.
 */
export function zoneDuRecadrage(
  largeur: number,
  hauteur: number,
  sens: SensAffiche,
  cadrage: CadrageIA,
): { left: number; top: number; width: number; height: number; sortieL: number; sortieH: number } {
  const r = sens === "paysage" ? Math.SQRT2 : 1 / Math.SQRT2;
  let W1: number, H1: number;
  if (largeur / hauteur > r) {
    H1 = hauteur;
    W1 = Math.min(largeur, Math.max(1, Math.round(hauteur * r)));
  } else {
    W1 = largeur;
    H1 = Math.min(hauteur, Math.max(1, Math.round(largeur / r)));
  }
  const zoom = borner(cadrage.zoom, 1, ZOOM_MAX);
  const cw = W1 / zoom;
  const ch = H1 / zoom;
  const width = borner(Math.round(cw), 1, largeur);
  const height = borner(Math.round(ch), 1, hauteur);
  const left = borner(Math.round(borner(cadrage.x * largeur - cw / 2, 0, largeur - cw)), 0, largeur - width);
  const top = borner(Math.round(borner(cadrage.y * hauteur - ch / 2, 0, hauteur - ch)), 0, hauteur - height);
  return { left, top, width, height, sortieL: W1, sortieH: H1 };
}

/**
 * La génération peut-elle être recadrée ? Une affiche IA prête, de CE
 * produit et de CE panier (un recadrage ne se fait pas sur l'affiche d'un
 * autre), ni un fond de la boutique, ni un ciel, ni un mur (assemblé ou
 * passé en style Memory Line), ni une tuile de mur. Une affiche déjà
 * recadrée (ligne rouverte par ?edit=) peut l'être de nouveau. Pure, testée.
 */
export function sourceRecadrable(
  g:
    | {
        status: string | null;
        productId: number | null;
        cartId: string | null;
        model: string | null;
        prompt: string | null;
        fondId: number | null;
        fullPath: string | null;
      }
    | undefined,
  productId: number,
  cartId: string,
): boolean {
  const prompt = g?.prompt ?? "";
  return (
    !!g &&
    g.status === "prete" &&
    g.productId === productId &&
    !!cartId &&
    g.cartId === cartId &&
    g.fondId == null &&
    g.model !== MODELE_CIEL &&
    g.model !== MODELE_MUR &&
    !prompt.includes(REPERE_TUILE_MUR) &&
    !prompt.includes(REPERE_MUR_STYLISE) &&
    !!g.fullPath
  );
}

const INTROUVABLE = "Affiche introuvable : créez-la de nouveau";

export function mountIaRecadrageRoutes(app: Hono): void {
  /**
   * POST /ia/recadrer { productId, cartId, publicId, cadrage: { x, y, zoom },
   *                     orientation?: "portrait"|"paysage" }
   * → { publicId, status: "prete", apercu, largeur, hauteur } (06/12).
   * Sans OpenAI, sans plafond ni essai du jour : rien n'est payé à personne.
   */
  app.post(
    "/ia/recadrer",
    bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ error: "Demande trop lourde" }, 413) }),
    async (c: Context) => {
      const ip = ipDeLaRequete(c);
      if (tropDeRecadrages(ip))
        return c.json({ error: "Trop de demandes d'affilée, réessayez dans une minute" }, 429);
      const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!b || typeof b !== "object") return c.json({ error: "Demande invalide" }, 400);
      const productId = Number(b.productId);
      const cartId = typeof b.cartId === "string" ? b.cartId.trim().slice(0, 100) : "";
      const source = typeof b.publicId === "string" ? b.publicId.trim().slice(0, 100) : "";
      if (!Number.isInteger(productId) || !cartId || !source) return c.json({ error: "Demande invalide" }, 400);
      if (b.orientation !== undefined && b.orientation !== "portrait" && b.orientation !== "paysage")
        return c.json({ error: "Demande invalide" }, 400);
      const cadrage = lireCadrage(b.cadrage);
      if (!cadrage) return c.json({ error: "Cadrage invalide" }, 400);

      const [produit] = await db
        .select({ id: schema.products.id, status: schema.products.status })
        .from(schema.products)
        .where(eq(schema.products.id, productId));
      if (!produit || produit.status === "archived") return c.json({ error: "Affiche introuvable" }, 404);

      const [g] = await db
        .select({
          publicId: schema.aiGenerations.publicId,
          productId: schema.aiGenerations.productId,
          cartId: schema.aiGenerations.cartId,
          status: schema.aiGenerations.status,
          model: schema.aiGenerations.model,
          prompt: schema.aiGenerations.prompt,
          fondId: schema.aiGenerations.fondId,
          fullPath: schema.aiGenerations.fullPath,
        })
        .from(schema.aiGenerations)
        .where(eq(schema.aiGenerations.publicId, source));
      if (!sourceRecadrable(g, produit.id, cartId)) return c.json({ error: INTROUVABLE }, 404);
      const chemin = cheminDisque(g!.fullPath);
      let pleine: Buffer;
      try {
        if (!chemin) throw new Error("pleine définition absente");
        pleine = await readFile(chemin);
      } catch {
        return c.json({ error: INTROUVABLE }, 404);
      }

      const publicId = randomUUID();
      try {
        const debut = Date.now();
        const meta = await sharp(pleine).metadata();
        const l = meta.width ?? 0;
        const h = meta.height ?? 0;
        if (!l || !h) throw new Error("dimensions illisibles");
        const sens: SensAffiche =
          b.orientation === "portrait" || b.orientation === "paysage"
            ? b.orientation
            : l > h
              ? "paysage"
              : "portrait";
        const zone = zoneDuRecadrage(l, h, sens, cadrage);
        const fait = await aTourDeRole(async () => {
          const png = await sharp(pleine)
            .extract({ left: zone.left, top: zone.top, width: zone.width, height: zone.height })
            .resize(zone.sortieL, zone.sortieH, { fit: "fill", kernel: "lanczos3" })
            .png()
            .toBuffer();
          await writeFile(resolve(IA_DIR, `${publicId}-pleine.png`), png);
          return fabriquerApercu(png, `${publicId}-apercu.jpg`);
        });
        if (!fait) return c.json({ error: "Trop d'affiches en préparation, réessayez dans un instant" }, 503);
        const client = await clientDeLaRequete(c);
        const provenance = await origineDeLaDemande(c);
        await db.insert(schema.aiGenerations).values({
          publicId,
          productId: produit.id,
          cartId,
          customerId: client?.id ?? null,
          sourcePath: null,
          prompt: JSON.stringify({ recadrage: true, de: source, cadrage, sens }),
          model: MODELE_RECADRAGE,
          size: `${zone.sortieL}x${zone.sortieH}`,
          status: "prete",
          previewPath: fait.valeur,
          fullPath: `ia/${publicId}-pleine.png`,
          // Gratuite : l'affiche d'origine a déjà été payée à OpenAI.
          costCents: 0,
          ip,
          origine: provenance.origine,
          standId: provenance.standId,
        });
        console.log(`[recadrage] ${publicId} de ${source} (${cadrage.zoom}) en ${Date.now() - debut} ms`);
        return c.json({
          publicId,
          status: "prete",
          apercu: `/ia/apercu/${publicId}`,
          largeur: zone.sortieL,
          hauteur: zone.sortieH,
        });
      } catch (e) {
        console.error("[recadrage] impossible :", e instanceof Error ? e.message : e);
        return c.json({ error: "Le recadrage n'a pas pu être fait, réessayez." }, 500);
      }
    },
  );
}
