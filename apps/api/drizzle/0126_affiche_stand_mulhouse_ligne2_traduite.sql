-- 0126_affiche_stand_mulhouse_ligne2_traduite — la ligne 2 proposée d'office
-- sur l'affiche éphémère du stand de Mulhouse, dans la langue de la page
-- (30/11/2026, après 0121 et 0122).
--
-- Demande d'Alexandra du 30/11 : « traduis la ligne par défaut, mais laisse
-- les couleurs renseignées dans le BO ! ». La ligne 2 (« Marché de Noël de
-- Mulhouse », colonne default_subtitle) restait en français sur la fiche
-- anglaise, allemande… Sa traduction se range dans translations.<langue>,
-- avec le français qu'elle traduit : GET /products/:slug ne la montre que
-- tant que la ligne française du produit est encore celle-là (index.ts,
-- ligne2ParDefaut).
--
-- Japonais et chinois : rien d'écrit, ils retombent sur l'anglais comme le
-- reste de la fiche — les polices d'impression du serveur n'ont pas leurs
-- caractères, la ligne sortirait en petites cases sur l'affiche imprimée.
--
-- Rien d'autre ne bouge : ni la colonne française, ni les couleurs des
-- motifs (réglées au back-office), ni les lignes déjà enregistrées au panier.
-- Rejouable, et une traduction déjà présente l'emporte (le JSON existant est
-- placé APRÈS celui-ci dans la fusion) : la migration n'écrase rien.

UPDATE "product"
SET "translations" =
  jsonb_set(jsonb_set(jsonb_set(jsonb_set(coalesce("translations", '{}'::jsonb),
    '{en}', jsonb_build_object('defaultSubtitle', 'Mulhouse Christmas Market',
      'defaultSubtitleFr', 'Marché de Noël de Mulhouse') || coalesce("translations" -> 'en', '{}'::jsonb)),
    '{de}', jsonb_build_object('defaultSubtitle', 'Weihnachtsmarkt Mulhouse',
      'defaultSubtitleFr', 'Marché de Noël de Mulhouse') || coalesce("translations" -> 'de', '{}'::jsonb)),
    '{it}', jsonb_build_object('defaultSubtitle', 'Mercatino di Natale di Mulhouse',
      'defaultSubtitleFr', 'Marché de Noël de Mulhouse') || coalesce("translations" -> 'it', '{}'::jsonb)),
    '{es}', jsonb_build_object('defaultSubtitle', 'Mercado de Navidad de Mulhouse',
      'defaultSubtitleFr', 'Marché de Noël de Mulhouse') || coalesce("translations" -> 'es', '{}'::jsonb)),
  "updated_at" = now()
WHERE "slug" = 'mulhouse-marche-de-noel-affiche-personnalisee'
  AND NOT coalesce(
    "translations" -> 'en' ? 'defaultSubtitle' AND "translations" -> 'de' ? 'defaultSubtitle'
    AND "translations" -> 'it' ? 'defaultSubtitle' AND "translations" -> 'es' ? 'defaultSubtitle',
    false);
