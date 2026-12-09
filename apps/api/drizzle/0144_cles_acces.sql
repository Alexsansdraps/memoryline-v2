-- 09/12, Alexandra : « clé d'accès c bien en + ». Les clés d'accès des
-- comptes clients (Face ID, empreinte, code du téléphone), voir
-- apps/api/src/cles-acces.ts. Seule la clé publique est gardée. Rejouable :
-- IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS "cle_acces" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"identifiant" text NOT NULL,
	"cle_publique" text NOT NULL,
	"algorithme" integer NOT NULL,
	"compteur" bigint DEFAULT 0 NOT NULL,
	"transports" text,
	"nom" text,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	"utilise_le" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "cle_acces" ADD CONSTRAINT "cle_acces_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cle_acces_identifiant_uniq" ON "cle_acces" USING btree ("identifiant");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cle_acces_customer_idx" ON "cle_acces" USING btree ("customer_id");
