-- 07/12, Alexandra : « supprime tout ce qui concerne "Affiches de démonstration" »,
-- données comprises (« oui, tout effacer »). L'écran, ses routes et sa
-- fabrication sont retirés du code ; ses deux tables (migration 0110) partent
-- ici, avec leurs lots et leurs tirages. Les PDF rangés dans
-- data/assets/cache/affiches-demo sont effacés par l'API à son démarrage
-- (index.ts). La sauvegarde faite par mettre-en-ligne.sh, juste avant les
-- migrations, garde les tables. Rejouable : IF EXISTS.
DROP TABLE IF EXISTS "affiche_demo";
--> statement-breakpoint
DROP TABLE IF EXISTS "lot_affiches_demo";
