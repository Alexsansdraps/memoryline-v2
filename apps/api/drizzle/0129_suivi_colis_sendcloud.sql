-- 0129_suivi_colis_sendcloud — l'état du colis renvoyé par SendCloud (01/12/2026), après 0128.
--
-- Alexandra, 01/12 : « c possible que sendcloud renvoie les états de la
-- commande ? », puis « oui » : la commande passe toute seule à Expédiée puis
-- Livrée, et la cliente reçoit « Colis expédié », « Disponible au point
-- relais » et « Livré » (apps/api/src/sendcloud-suivi.ts).
--
-- NON DESTRUCTIF, rejouable : des colonnes neuves sur `bordereau`, vides ou à
-- « [] » partout (aucun bordereau existant ne change de sens), et un index
-- pour retrouver le bordereau d'un avis par le numéro du colis. Rien
-- d'effacé, rien de modifié ailleurs.
--
--   suivi_etape       : l'étape lue (« en_transit », « point_relais », « livre »…)
--   suivi_libelle     : la même, en français, pour la fiche commande
--   suivi_statut_id   : le numéro d'état SendCloud du dernier avis appliqué
--   suivi_message     : son message SendCloud, tel quel (anglais)
--   suivi_at          : l'heure de cet avis chez SendCloud
--   suivi_historique  : les derniers états (20 au plus), le plus récent d'abord
--   suivi_courriers   : ce qui est déjà parti pour ce colis (« point_relais »,
--                       « livre », « alerte_retour »…) : un courrier par étape
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_etape" text;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_libelle" text;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_statut_id" integer;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_message" text;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_historique" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "bordereau" ADD COLUMN IF NOT EXISTS "suivi_courriers" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "bordereau_parcel_idx" ON "bordereau" USING btree ("parcel_id");
