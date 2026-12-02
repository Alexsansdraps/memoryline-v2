// La livraison (<g:shipping>) suit BO › Livraison : zones, modes, grilles et franchises, calculés par l'API comme à la caisse (GET /shipping/google-merchant).
import type { APIRoute } from "astro";
import { libelleFormat } from "@memoryline/types";
import { LANGUE_DEFAUT, LOCALE_COMPLETE, lien, t } from "../i18n/utils.ts";
import { api, assetUrl, promotion, type ProductDetail } from "../lib/api.ts";
import { RAYONS_FUSIONNES } from "../lib/anciennes-adresses.ts";
import { htmlSur } from "../lib/html-sur.ts";
import { planDuSite } from "../lib/referencement.ts";
import {
  nommeDejaUneAffiche,
  referencementDeFiche,
  sansPhraseSeo,
  texteBrut,
} from "../lib/textes-seo.ts";

/**
 * Le flux produits de Google Merchant Center (02/12, Alexandra : nouveau
 * compte Merchant Center, dont les fiches importées de l'ancien Shopify
 * restaient « Prix du produit manquant »).
 *
 * Servi à /google-merchant.xml, en RSS 2.0 avec l'espace de noms g: de Google
 * Shopping, en français. Un <item> par affiche ET par format vendu, avec
 * EXACTEMENT les données des offres du JSON-LD de la fiche
 * (pages/[...lang]/affiches/[slug].astro) : même référence (sku
 * « ML-<id>-<format> », ou celle saisie au back-office), même nom, même prix,
 * même adresse — Google rapproche ainsi chaque article de sa page.
 *
 * Ne figurent que les affiches EN VENTE sur le site : celles que liste le
 * plan du site (statut « active » : ni brouillon, ni cachée, ni archivée),
 * moins celles réservées à un stand. Les cartes cadeaux et les affiches de
 * démonstration ne sont pas des affiches du catalogue : elles n'y sont pas.
 * Un format sans prix n'est pas proposé.
 *
 * Lecture seule, rien de personnel : ce sont les fiches que tout le monde
 * peut ouvrir. Le flux est gardé une heure en mémoire (le robot de Google le
 * relit au plus une fois par jour) ; une seule construction à la fois.
 */
export const prerender = false;

/** Combien de fiches lues en même temps auprès de l'API. */
const LECTURES_SIMULTANEES = 6;
const CACHE_MS = 60 * 60 * 1000;
/** Google Merchant : 5 000 caractères au plus pour la description. */
const DESCRIPTION_MAX = 5000;
/** Posters, Prints, & Visual Artwork (taxonomie Google). */
const CATEGORIE_GOOGLE = "500044";

let cache: { a: number; base: string; xml: string; articles: number } | null = null;
let enCours: Promise<{ xml: string; articles: number }> | null = null;

/** Échappe un texte pour le XML, caractères de contrôle interdits retirés. */
function echapper(texte: string): string {
  return texte
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Coupe un texte à `max` caractères, à la fin d'un mot, avec « … ». */
function couper(texte: string, max: number): string {
  const propre = texte.replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  const coupe = propre.slice(0, max - 1);
  const espace = coupe.lastIndexOf(" ");
  return `${(espace > max * 0.8 ? coupe.slice(0, espace) : coupe).trimEnd()}…`;
}

/** Lit toutes les fiches, quelques-unes à la fois ; une fiche illisible est sautée. */
async function lireFiches(slugs: string[]): Promise<ProductDetail[]> {
  const fiches: (ProductDetail | null)[] = new Array(slugs.length).fill(null);
  let suivant = 0;
  const lecteur = async () => {
    while (suivant < slugs.length) {
      const i = suivant++;
      fiches[i] = await api.product(slugs[i]!, LANGUE_DEFAUT).catch(() => null);
    }
  };
  await Promise.all(Array.from({ length: LECTURES_SIMULTANEES }, lecteur));
  return fiches.filter((f): f is ProductDetail => !!f);
}

type LivraisonGoogle = Awaited<ReturnType<typeof api.livraisonGoogle>>;

/**
 * Les <g:shipping> d'une affiche à un format : un par pays où le site livre,
 * au prix du mode le moins cher de la caisse (retraits sur place exclus).
 * Aucune donnée de livraison (API muette) : rien, plutôt qu'un port inventé.
 */
function livraisons(livraison: LivraisonGoogle | null, cle: string): string[] {
  const numero = livraison?.articles[cle];
  const ports = numero === undefined ? [] : (livraison?.grilles[numero] ?? []);
  return ports.map(
    (p) =>
      `      <g:shipping><g:country>${echapper(p.pays)}</g:country><g:service>${echapper(
        couper(p.service, 100),
      )}</g:service><g:price>${(p.cents / 100).toFixed(2)} EUR</g:price></g:shipping>`,
  );
}

/** Les <item> d'une affiche : un par format tarifé, comme les offres du JSON-LD. */
function articlesDeLaFiche(
  product: ProductDetail,
  base: string,
  livraison: LivraisonGoogle | null,
): string[] {
  const langue = LANGUE_DEFAUT;
  const tr = t(langue);
  const locale = LOCALE_COMPLETE[langue];
  // Le nom, calculé comme sur la fiche : « VIEUX MOULIN – Affiche personnalisée ».
  const cleanName = product.name.replace(/\s*[-–]\s*Affiche.*$/i, "");
  const natureAuNom = nommeDejaUneAffiche(cleanName)
    ? null
    : product.kind === "personnalisable"
      ? tr("seo.nature.personnalisable")
      : tr("seo.nature.prete_a_imprimer");
  const nomComplet = natureAuNom ? `${cleanName} – ${natureAuNom}` : cleanName;

  // La description, comme celle du JSON-LD (en français, la fiche l'est
  // toujours) : le texte de la fiche sans HTML, à défaut celle de la page.
  const texteDescription = texteBrut(htmlSur(sansPhraseSeo(product.description)));
  const repli = referencementDeFiche(
    product,
    {
      naturePersonnalisable: tr("seo.nature.personnalisable"),
      naturePrete: tr("seo.nature.prete_a_imprimer"),
      reprisPersonnalisable: tr("produit.meta_repli.personnalisable"),
      reprisPrete: tr("produit.meta_repli.prete_a_imprimer"),
      introIa: product.skyEnabled ? tr("ciel.meta_repli") : tr("ia.intro"),
    },
    { francais: true, traduite: true },
    texteDescription,
  ).description;
  const description = couper(texteDescription || repli, DESCRIPTION_MAX);

  const absolue = (chemin: string) => new URL(chemin, base + "/").toString();
  // L'adresse canonique de la fiche : la fiche ne lit pas de format dans
  // l'adresse, il n'y en a donc pas.
  const urlFiche = absolue(lien(langue, `/affiches/${product.slug}`));
  const images = product.images
    .map((i) => assetUrl(i, 1400))
    .filter((u): u is string => !!u)
    .map(absolue);
  // Le rayon du menu, quand il est simple (un rayon fondu redirige ailleurs).
  const rayon =
    product.rayonPrincipal && !RAYONS_FUSIONNES[product.rayonPrincipal.slug]
      ? product.rayonPrincipal.name
      : null;

  const formatsTarifes = product.variants.filter((v) => v.priceCents > 0);
  const offres: { format: string; priceCents: number; compareAtCents?: number | null; sku?: string | null }[] =
    formatsTarifes.length
      ? formatsTarifes
      : product.basePriceCents > 0
        ? [{ format: "", priceCents: product.basePriceCents }]
        : [];

  return offres.map((v) => {
    const sku = v.sku?.trim() || `ML-${product.id}${v.format ? `-${v.format}` : ""}`;
    const titre = v.format ? `${nomComplet} – ${libelleFormat(v.format, locale)}` : nomComplet;
    const remise = promotion(v.priceCents, v.compareAtCents);
    const euros = (c: number) => `${(c / 100).toFixed(2)} EUR`;
    const champ = (nom: string, valeur: string) => `      <g:${nom}>${echapper(valeur)}</g:${nom}>`;
    return [
      "    <item>",
      champ("id", sku),
      champ("item_group_id", `ML-${product.id}`),
      champ("title", couper(titre, 150)),
      champ("description", description),
      champ("link", urlFiche),
      ...(images[0] ? [champ("image_link", images[0])] : []),
      ...images.slice(1, 3).map((u) => champ("additional_image_link", u)),
      // Le prix de la fiche ; en promotion, le prix barré devient le prix
      // normal et celui de la fiche le prix soldé, comme Google les lit.
      ...(remise
        ? [champ("price", euros(remise.avantCents)), champ("sale_price", euros(v.priceCents))]
        : [champ("price", euros(v.priceCents))]),
      // Imprimée à la commande : toujours disponible, toujours neuve.
      champ("availability", "in_stock"),
      champ("condition", "new"),
      champ("brand", "Memory Line"),
      champ("identifier_exists", "no"),
      ...(v.format ? [champ("size", v.format)] : []),
      champ("google_product_category", CATEGORIE_GOOGLE),
      ...(rayon ? [champ("product_type", rayon)] : []),
      ...livraisons(livraison, `${product.id}:${v.format}`),
      "    </item>",
    ].join("\n");
  });
}

async function construire(base: string): Promise<{ xml: string; articles: number }> {
  const plan = await planDuSite();
  // Les affiches réservées à un stand ont une fiche, mais ne se vendent pas
  // sur le site.
  const slugs = plan.produits.filter((p) => !p.stand).map((p) => p.slug);
  // Le port, calculé une fois pour tout le catalogue par l'API.
  const [lues, livraison] = await Promise.all([
    lireFiches(slugs),
    api.livraisonGoogle().catch(() => null),
  ]);
  // Sans livraison, Google refuserait chaque article : mieux vaut servir le
  // flux précédent (ou un 503, que le robot retente) qu'un flux sans port.
  if (!livraison) throw new Error("Livraison illisible");
  const fiches = lues.filter((f) => !f.masque);
  const items = fiches.flatMap((f) => articlesDeLaFiche(f, base, livraison));
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "  <channel>",
    "    <title>Memory Line</title>",
    `    <link>${echapper(base + "/")}</link>`,
    "    <description>Affiches personnalisées et affiches prêtes à imprimer Memory Line</description>",
    "    <language>fr</language>",
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
  return { xml, articles: items.length };
}

export const GET: APIRoute = async ({ site }) => {
  const base = (site?.toString() ?? "https://memoryline.fr").replace(/\/$/, "");
  // Le serveur de test ne doit rien faire indexer.
  const enTest = import.meta.env.PUBLIC_NOINDEX === "true";

  let flux: { xml: string; articles: number };
  if (cache && cache.base === base && Date.now() - cache.a < CACHE_MS) {
    flux = cache;
  } else {
    enCours ??= construire(base).finally(() => {
      enCours = null;
    });
    try {
      flux = await enCours;
      // Un flux vide (API muette sur les fiches) n'est pas gardé.
      if (flux.articles > 0) cache = { a: Date.now(), base, ...flux };
    } catch {
      if (cache) flux = cache;
      else
        return new Response("Flux momentanément indisponible.\n", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "300" },
        });
    }
  }

  return new Response(flux.xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      ...(enTest ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
    },
  });
};
