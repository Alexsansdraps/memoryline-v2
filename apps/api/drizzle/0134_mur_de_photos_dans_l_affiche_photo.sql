-- 0134_mur_de_photos_dans_l_affiche_photo — le mur de photos devient le
-- montage de l'affiche « à partir de votre photo » (01/12/2026), après 0133.
--
-- Alexandra, 01/12 : « enlever le produit mur de photo pour le mettre dans
-- image à partir de votre photo (si la personne ajoute plusieurs photos ça
-- fait un montage en gros) et max 7 jcrois comme dans mur ».
--
-- NON DESTRUCTIF, rejouable, rien d'effacé :
-- 1. l'affiche « à partir de votre photo » propose aussi le montage de 2 à 7
--    photos (`photo_wall_enabled`, lu par la fiche : AffichePhoto.tsx, et
--    par POST /ia/mur). Une photo seule reste l'affiche IA de toujours ;
-- 2. le produit « Mur de photos » (0125, resté en brouillon, jamais en vente)
--    est ARCHIVÉ : il disparaît des listes du BO, ne se vend pas, et se
--    désarchive au BO si besoin. Ses fiches, prix et rayons restent tels quels.
UPDATE "product" SET "photo_wall_enabled" = true
WHERE "slug" = 'affiche-a-partir-de-votre-photo' AND "photo_wall_enabled" = false;--> statement-breakpoint

UPDATE "product" SET "status" = 'archived'
WHERE "slug" = 'mur-de-photos' AND "status" <> 'archived';
