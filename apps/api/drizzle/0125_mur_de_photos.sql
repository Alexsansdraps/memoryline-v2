-- 0125_mur_de_photos — l'affiche « Mur de photos » (30/11/2026), après 0124.
--
-- Alexandra, 30/11, avec la capture d'une affiche faite de sept photos de
-- famille en grille à coins arrondis : « propose aussi plusieurs photos pour
-- en faire un canva comme insta les gens choisissent leur modèle t'en penses
-- quoi ? », puis « vas y mur de photos c bien fais ».
--
-- NON DESTRUCTIF, rejouable : une colonne neuve (fausse partout par défaut :
-- aucune affiche existante ne change), puis un produit neuf, seulement si son
-- adresse n'existe pas encore et si l'affiche « à partir de votre photo »
-- existe (base de développement vide : rien n'est fait). Rien d'effacé, rien
-- de modifié ailleurs.
--
-- 1. `photo_wall_enabled` : la fiche de cette affiche propose un modèle et
--    plusieurs photos (apps/api/src/mur-photos.ts). Va avec `ai_enabled`,
--    comme le ciel étoilé (0116) : la suite — panier, aperçu filigrané,
--    impression — est celle des affiches IA. /ia/generer le refuse : aucun
--    appel à OpenAI pour lui.
-- 2. Le produit « Mur de photos », en BROUILLON (« draft ») : Margaux le
--    publiera et fixera son prix au BO. Copie de l'affiche « à partir de votre
--    photo » : mêmes formats et prix de départ, mêmes rayons (sans effet tant
--    qu'il n'est pas en vente). Pas de visuel : à déposer au BO.
-- 3. Ses textes en anglais, allemand, italien, espagnol, japonais et chinois
--    simplifié, comme les autres fiches (0094, 0099).
ALTER TABLE "product" ADD COLUMN IF NOT EXISTS "photo_wall_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint

INSERT INTO "product" (
  "slug", "name", "description", "kind", "category_id", "ai_enabled", "sky_enabled", "photo_wall_enabled",
  "ordre_affichage", "ordre_catalogue", "weight_grams", "base_price_cents", "status",
  "default_view", "vendor", "product_type", "tags", "translations"
)
SELECT
  'mur-de-photos',
  'Mur de photos',
  'Vos plus belles photos réunies sur une seule affiche. Choisissez un modèle de 2 à 7 photos, placez et recadrez chacune, choisissez la couleur du fond et ajoutez une ligne de texte si vous le souhaitez.',
  p."kind", p."category_id", true, false, true,
  p."ordre_affichage", p."ordre_catalogue", p."weight_grams", p."base_price_cents", 'draft',
  p."default_view", p."vendor", p."product_type", p."tags",
  '{
    "en": {"name": "Photo wall", "description": "Your best photos together on a single poster. Choose a layout of 2 to 7 photos, place and crop each one, choose the background colour and add a line of text if you wish."},
    "de": {"name": "Fotowand", "description": "Ihre schönsten Fotos vereint auf einem einzigen Poster. Wählen Sie ein Layout mit 2 bis 7 Fotos, platzieren und beschneiden Sie jedes Foto, wählen Sie die Hintergrundfarbe und fügen Sie auf Wunsch eine Textzeile hinzu."},
    "it": {"name": "Muro di foto", "description": "Le Sue foto più belle riunite in un unico poster. Scelga un modello da 2 a 7 foto, posizioni e ritagli ciascuna, scelga il colore dello sfondo e aggiunga, se lo desidera, una riga di testo."},
    "es": {"name": "Muro de fotos", "description": "Sus fotos más bonitas reunidas en un solo póster. Elija un modelo de 2 a 7 fotos, coloque y recorte cada una, elija el color del fondo y, si lo desea, añada una línea de texto."},
    "ja": {"name": "フォトウォール", "description": "お気に入りの写真を1枚のポスターにまとめます。2枚から7枚までのレイアウトを選び、写真ごとに配置とトリミングを行い、背景色を選べます。お好みで1行のテキストも追加できます。"},
    "zh": {"name": "照片墙", "description": "将您最美的照片汇集在一张海报上。选择 2 至 7 张照片的版式，逐张摆放并裁剪，选择背景颜色，还可以按需添加一行文字。"}
  }'::jsonb
FROM "product" p
WHERE p."slug" = 'affiche-a-partir-de-votre-photo'
  AND NOT EXISTS (SELECT 1 FROM "product" WHERE "slug" = 'mur-de-photos');--> statement-breakpoint

INSERT INTO "variant" (
  "product_id", "format", "price_cents", "width_mm", "height_mm", "weight_grams",
  "compare_at_cents", "cost_cents", "stock_qty", "stock_policy"
)
SELECT c."id", v."format", v."price_cents", v."width_mm", v."height_mm", v."weight_grams",
  v."compare_at_cents", v."cost_cents", v."stock_qty", v."stock_policy"
FROM "variant" v
JOIN "product" p ON p."id" = v."product_id" AND p."slug" = 'affiche-a-partir-de-votre-photo'
JOIN "product" c ON c."slug" = 'mur-de-photos'
WHERE NOT EXISTS (SELECT 1 FROM "variant" WHERE "product_id" = c."id");--> statement-breakpoint

INSERT INTO "product_collection" ("product_id", "collection_id", "position")
SELECT c."id", pc."collection_id", pc."position"
FROM "product_collection" pc
JOIN "product" p ON p."id" = pc."product_id" AND p."slug" = 'affiche-a-partir-de-votre-photo'
JOIN "product" c ON c."slug" = 'mur-de-photos'
WHERE NOT EXISTS (SELECT 1 FROM "product_collection" WHERE "product_id" = c."id");
