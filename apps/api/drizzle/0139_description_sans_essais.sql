-- 03/12, Alexandra : plus de limite d'essais par jour (« il faut pas de garde
-- fou là dessus ») : la phrase « Attention, 3 essais possibles :) » de la fiche
-- « Affiche à partir de vos photos » n'est plus vraie, elle part. Seulement ce
-- paragraphe, et seulement s'il y est encore (un texte réécrit au BO n'est pas
-- touché). Rejouable : sans la phrase, rien ne change.
UPDATE "product"
SET "description" = replace("description", '<p>Attention, 3 essais possibles :)</p>', ''),
    "updated_at" = now()
WHERE "slug" = 'affiche-a-partir-de-votre-photo'
  AND "description" LIKE '%<p>Attention, 3 essais possibles :)</p>%';
