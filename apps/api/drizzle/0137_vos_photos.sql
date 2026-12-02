-- 02/12, Alexandra : « change votre photo en vos photos parce qu'on peut faire
-- un mur ». L'affiche « à partir de votre photo » prend aussi 2 à 7 photos (le
-- montage) : son nom et l'entrée du menu passent au pluriel. L'adresse de la
-- fiche (affiche-a-partir-de-votre-photo) ne change pas. Seulement si les
-- textes sont encore ceux d'origine (un nom retouché au BO n'est pas écrasé).
UPDATE "product"
SET "name" = 'Affiche à partir de vos photos',
    "translations" = jsonb_set(jsonb_set(jsonb_set(jsonb_set(
      "translations",
      '{en,name}', '"Poster from your photos"'),
      '{de,name}', '"Poster aus Ihren Fotos"'),
      '{it,name}', '"Poster dalle tue foto"'),
      '{es,name}', '"Lámina a partir de tus fotos"'),
    "updated_at" = now()
WHERE "slug" = 'affiche-a-partir-de-votre-photo'
  AND "name" = 'Affiche à partir de votre photo'
  AND "translations" ? 'en' AND "translations" ? 'de' AND "translations" ? 'it' AND "translations" ? 'es';

UPDATE "menu_item"
SET "label" = 'Vos photos en affiche',
    "translations" = jsonb_set(jsonb_set(jsonb_set(jsonb_set(
      "translations",
      '{en,label}', '"Your photos as a poster"'),
      '{de,label}', '"Ihre Fotos als Poster"'),
      '{it,label}', '"Le tue foto in un poster"'),
      '{es,label}', '"Tus fotos en un póster"')
WHERE "label" = 'Votre photo en affiche'
  AND "translations" ? 'en' AND "translations" ? 'de' AND "translations" ? 'it' AND "translations" ? 'es';
