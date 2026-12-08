-- 08/12, Alexandra : « les clés doivent être renseignées quelque part sur le
-- bo ». Les clés de « Continuer avec Google », saisies dans BO › Réglages ›
-- Connexion avec Google : une seule ligne (id 1), le code secret chiffré avec
-- les clés du serveur (apps/api/src/connexion-google.ts). Rejouable : IF NOT
-- EXISTS.
CREATE TABLE IF NOT EXISTS "connexion_google" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"client_id" text NOT NULL,
	"secret_chiffre" text NOT NULL,
	"secret_fin" text NOT NULL,
	"modifie_le" timestamp with time zone DEFAULT now() NOT NULL,
	"modifie_par" text,
	CONSTRAINT "connexion_google_une_ligne" CHECK ("id" = 1)
);
