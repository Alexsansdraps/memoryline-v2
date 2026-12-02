/**
 * La livraison de chaque affiche, pays par pays, pour le flux Google Merchant
 * Center (02/12, Alexandra : « Informations de livraison manquantes pour
 * certains pays — Empêche la diffusion »).
 *
 * GET /shipping/google-merchant — public, rien de personnel : ce sont les
 * prix de port que la caisse affiche à n'importe quel visiteur. Le site s'en
 * sert dans apps/web/src/pages/google-merchant.xml.ts.
 *
 * Le calcul est CELUI DE LA CAISSE, avec les mêmes fonctions partagées
 * (@memoryline/types) : `optionsLivraison` (zone du pays, tranche de poids,
 * franchise de port de la grille, points relais réservés à l'UE),
 * `seuilPortCents` (promotion « livraison offerte dès X € » ou règle qui
 * offre la livraison) et `poidsArticle` (variante → produit → collection la
 * plus lourde). Les modes retenus sont ceux que GET /shipping laisse sortir
 * (`raisonsMasquage`), moins le retrait sur place : Google ne compte pas un
 * retrait comme une livraison. Pour chaque pays, le mode le MOINS CHER pour
 * UNE affiche de ce format, seule au panier.
 *
 * Le pays tel que la caisse le lit : elle ne propose que PAYS_PROPOSES ; un
 * client d'ailleurs choisit « Autre pays » (ZZ) et paie le tarif de la zone
 * de repli, même si son pays figure dans une autre zone. C'est donc ce prix-là
 * qui est annoncé à Google : un port plus bas que celui de la caisse ferait
 * refuser l'article.
 *
 * Les pays : ceux des zones configurées au BO › Livraison, plus, si la zone
 * de repli (liste de pays vide) livre, tous ceux où Google Shopping diffuse
 * (PAYS_GOOGLE_SHOPPING). Un pays où aucun mode ne livre n'est pas cité.
 *
 * Les délais ne sont pas saisis au back-office (seule la description d'un
 * mode en parle, en texte libre) : la réponse n'en donne pas.
 *
 * La réponse est compacte : une « grille » par (format, poids, prix) distinct
 * — il y en a quelques-unes pour tout le catalogue — et, pour chaque affiche
 * et format, le numéro de sa grille.
 */
import type { Hono } from "hono";
import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  MODE_RETRAIT_STAND,
  PAYS_PROPOSES,
  optionsLivraison,
  poidsArticle,
  remisesPanier,
  seuilPortCents,
  sousTotalCents,
  type CatalogueLivraison,
  type RegleParier,
} from "@memoryline/types";
import { db, schema } from "./db/client.js";
import { enVente } from "./affiches-de-stand.js";
import { poidsDesCollections } from "./collections.js";
import { SANS_TARIF, couverturesParMode, raisonsMasquage } from "./livraison-regles.js";

/**
 * Les pays où Google Shopping diffuse (annonces Shopping et fiches gratuites),
 * en codes ISO 3166-1 alpha-2, d'après la liste des pays pris en charge par
 * Merchant Center. Sert à détailler la zone de repli « Reste du monde », qui
 * ne cite aucun pays. La Russie et la Biélorussie, suspendues, n'y sont pas.
 *
 * À compléter si Google ouvre un pays : un pays absent d'ici n'est simplement
 * pas annoncé à Google, il reste livrable sur le site (« Autre pays »).
 */
export const PAYS_GOOGLE_SHOPPING: readonly string[] = [
  // Europe
  "AT", "BE", "BG", "CH", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR",
  "GB", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "NO",
  "PL", "PT", "RO", "SE", "SI", "SK", "UA", "GE", "TR",
  // Amériques
  "AR", "BR", "CA", "CL", "CO", "CR", "DO", "EC", "GT", "MX", "NI", "PA",
  "PE", "PR", "PY", "SV", "US", "UY", "VE",
  // Asie, Océanie
  "AU", "BD", "HK", "ID", "IN", "JP", "KH", "KR", "KZ", "LK", "MM", "MY",
  "NP", "NZ", "PH", "PK", "SG", "TH", "TW", "UZ", "VN",
  // Moyen-Orient
  "AE", "BH", "IL", "JO", "KW", "LB", "OM", "SA",
  // Afrique
  "AO", "CI", "CM", "DZ", "EG", "ET", "GH", "KE", "MA", "MG", "MU", "MZ",
  "NG", "SN", "TN", "TZ", "UG", "ZA", "ZM", "ZW",
];

/** Google Merchant : 100 attributs « shipping » au plus par article. */
const PAYS_MAX = 100;

/** Le port le moins cher vers un pays, pour une affiche donnée. */
export interface PortGoogle {
  pays: string;
  /** Le nom du mode (français), lu tel quel par Google comme « service ». */
  service: string;
  cents: number;
}

export function mountLivraisonGoogle(app: Hono): void {
  app.get("/shipping/google-merchant", async (c) => {
    const maintenant = new Date();
    const [zones, tousModes, tarifs, regles, produits] = await Promise.all([
      db.select().from(schema.shippingZones),
      db
        .select()
        .from(schema.shippingMethods)
        .where(
          and(eq(schema.shippingMethods.active, true), isNull(schema.shippingMethods.archivedAt)),
        ),
      db.select().from(schema.shippingRates).where(isNull(schema.shippingRates.archivedAt)),
      db.select().from(schema.promoRules),
      db
        .select({
          id: schema.products.id,
          basePriceCents: schema.products.basePriceCents,
          weightGrams: schema.products.weightGrams,
        })
        .from(schema.products)
        .where(enVente(maintenant)),
    ]);

    // Les modes que la caisse propose (même règle que GET /shipping), sans
    // aucun retrait sur place : ni « Retrait au stand », ni lieu de retrait.
    const couvertures = couverturesParMode(tarifs);
    const modes = tousModes.filter(
      (m) =>
        m.kind !== "pickup" &&
        m.slug !== MODE_RETRAIT_STAND &&
        raisonsMasquage(m, 0, couvertures.get(m.id) ?? SANS_TARIF).length === 0,
    );
    const catalogue: CatalogueLivraison = { zones, modes, tarifs };

    // Les pays à annoncer : ceux des zones, et tous les autres si la zone de
    // repli existe — parmi ceux où Google diffuse seulement (Monaco, Andorre,
    // l'Islande… ne sont pas des pays de vente Merchant Center, et chaque
    // ligne compte dans la limite de 100). Un pays sans aucun mode est écarté
    // plus bas, au calcul.
    const cites = new Set(
      zones.flatMap((z) => (z.countries ?? []).map((p) => p.trim().toUpperCase())),
    );
    const repli = zones.some((z) => (z.countries ?? []).length === 0);
    const pays = PAYS_GOOGLE_SHOPPING.filter((p) => repli || cites.has(p)).slice(0, PAYS_MAX);

    // Le poids de chaque affiche et format, comme le pèse la caisse.
    const ids = produits.map((p) => p.id);
    const [variantes, rangements] = ids.length
      ? await Promise.all([
          db
            .select({
              productId: schema.variants.productId,
              format: schema.variants.format,
              priceCents: schema.variants.priceCents,
              weightGrams: schema.variants.weightGrams,
            })
            .from(schema.variants)
            .where(inArray(schema.variants.productId, ids)),
          db
            .select({
              productId: schema.productCollections.productId,
              defaultWeightGrams: schema.collections.defaultWeightGrams,
            })
            .from(schema.productCollections)
            .innerJoin(
              schema.collections,
              eq(schema.productCollections.collectionId, schema.collections.id),
            )
            .where(inArray(schema.productCollections.productId, ids)),
        ])
      : [[], []];
    const poidsCollections = new Map<number, (number | null)[]>();
    for (const r of rangements) {
      const liste = poidsCollections.get(r.productId) ?? [];
      liste.push(r.defaultWeightGrams);
      poidsCollections.set(r.productId, liste);
    }

    // Une grille par (format, poids, prix) : le calcul pays par pays ne se
    // fait qu'une fois pour toutes les affiches qui la partagent.
    const grilles: PortGoogle[][] = [];
    const numeroDe = new Map<string, number>();
    const grille = (format: string, poids: number, prixCents: number): number => {
      const cle = `${format}|${poids}|${prixCents}`;
      const deja = numeroDe.get(cle);
      if (deja !== undefined) return deja;
      // Une affiche seule au panier, sans cadre ni code : c'est ce que voit
      // le client qui arrive de Google.
      const lignes = [{ unitPriceCents: prixCents, quantity: 1, format, cadreCents: 0 }];
      const apresRemise = Math.max(
        0,
        sousTotalCents(lignes) - remisesPanier(lignes, regles as RegleParier[], maintenant, []).remiseCents,
      );
      const seuil = seuilPortCents(lignes, regles as RegleParier[], maintenant, []);
      const ports: PortGoogle[] = [];
      for (const p of pays) {
        const commeLaCaisse = PAYS_PROPOSES.includes(p) ? p : "ZZ";
        const moinsCher = optionsLivraison(catalogue, commeLaCaisse, apresRemise, poids, seuil)
          .sort((a, b) => a.fraisCents - b.fraisCents)
          .at(0);
        if (moinsCher)
          ports.push({ pays: p, service: moinsCher.mode.name, cents: moinsCher.fraisCents });
      }
      grilles.push(ports);
      numeroDe.set(cle, grilles.length - 1);
      return grilles.length - 1;
    };

    // « <id>:<format> » → numéro de grille ; « <id>: » pour une affiche sans
    // format tarifé, vendue à son prix de base (pesée comme un A4, comme à
    // la caisse).
    const articles: Record<string, number> = {};
    for (const produit of produits) {
      const collection = poidsDesCollections(poidsCollections.get(produit.id) ?? []);
      const siennes = variantes.filter((v) => v.productId === produit.id);
      const poidsDu = (format: string) =>
        poidsArticle({
          varianteGrammes: siennes.find((v) => v.format === format)?.weightGrams ?? null,
          produitGrammes: produit.weightGrams,
          collectionGrammes: collection,
        });
      for (const v of siennes)
        if (v.priceCents > 0)
          articles[`${produit.id}:${v.format}`] = grille(v.format, poidsDu(v.format), v.priceCents);
      if (produit.basePriceCents > 0)
        articles[`${produit.id}:`] = grille("A4", poidsDu("A4"), produit.basePriceCents);
    }

    return c.json({ pays, grilles, articles });
  });
}
