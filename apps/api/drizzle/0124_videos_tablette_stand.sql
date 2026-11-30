-- 0124_videos_tablette_stand — l'écran de veille vidéo de la tablette du
-- stand (30/11/2026), après 0123.
--
-- Demande d'Alexandra du 30/11, pour aider Margaux à vendre au stand (« les
-- gens ne s'engagent pas trop ») : « tu peux proposer à margaux des petites
-- vidéos à mettre (sans son) avec comme un tuto tu vois, pour que les gens
-- regardent avant et quand ils touchent la tablette ça se stoppe. Ca se
-- remet au bout de 10 mn ». Voir apps/api/src/videos-tablette.ts.
--
-- SCHÉMA SEULEMENT, NON DESTRUCTIF : une table neuve, rien d'écrit ni
-- d'effacé ailleurs. Rejouable (IF NOT EXISTS). Les réglages (interrupteur
-- général, minutes sans contact) vivent dans la table « setting », clé
-- « salon.veille-video » : absente = allumé, 10 minutes.
--
-- Une vidéo : son fichier dans data/assets (servi par /assets/:file, en
-- tranches), le nom du fichier déposé (pour s'y retrouver au BO), son poids,
-- sa place dans la boucle, allumée ou non, archivée ou non. Pour tous les
-- stands à la fois : un tuto parle des affiches, pas d'un marché.
CREATE TABLE IF NOT EXISTS "stand_video" (
	"id" serial PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"nom" text NOT NULL,
	"taille" integer DEFAULT 0 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
