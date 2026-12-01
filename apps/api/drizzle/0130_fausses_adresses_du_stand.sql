-- 01/12, Alexandra : « nettoyer les clients qui ont un nom n'importe comment
-- qui vient du marché de Noël », « mais surtout tu les nettoies si c'est des
-- fausses adresses », puis « Effacer l'adresse ».
-- 58 fiches tapées sur la tablette du stand, relevées en lecture seule le
-- 01/12 : domaine inexistant ou sans serveur de courrier (« ggh.hh »,
-- « test.com »…), ou adresse tapée au hasard sur un domaine parqué. L'adresse
-- est vidée et la lettre d'information décochée ; la fiche, son nom et sa
-- vente au stand restent (chiffre d'affaires inchangé). Les commandes ne sont
-- pas touchées. Garde-fous : jamais une fiche avec un compte, ni une fiche
-- qui a commandé sur le site (une vraie personne).
UPDATE "customer" c
SET "email" = NULL,
    "accepts_marketing" = false
WHERE c."id" IN (98,99,100,101,102,103,104,105,108,109,113,114,115,116,117,118,119,120,121,122,123,124,125,126,127,129,130,131,132,133,134,136,137,138,139,142,143,144,145,146,147,148,149,150,151,152,156,157,158,159,161,162,163,164,165,166,167,169)
  AND c."password_hash" IS NULL
  AND c."email" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "order" o
    WHERE o."customer_id" = c."id" AND o."channel" = 'web' AND o."status" <> 'draft'
  );
