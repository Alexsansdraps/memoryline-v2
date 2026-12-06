-- 0140_comptes_openai — les comptes OpenAI de la boutique (06/12/2026), après 0139.
--
-- Alexandra, 06/12 : « prévoir un compte de sauvetage », « pouvoir ajouter un
-- 3ème compte et qu'elle mette la clé dedans », « celle qui est déjà en place
-- c l'adresse est : agence.glowup@gmail.com », « margaux.rd@hotmail.fr la
-- deuxième ».
--
-- NON DESTRUCTIF, rejouable : une table neuve (openai-comptes.ts) avec les deux
-- comptes de départ et leur adresse ; le BO en ajoute d'autres. Aucune clé ici : celle du compte 1 reste
-- dans le .env du serveur (OPENAI_API_KEY) tant qu'on n'en colle pas une au
-- BO, où elle est gardée chiffrée.
CREATE TABLE IF NOT EXISTS "openai_compte" (
  "id" integer PRIMARY KEY,
  "email" text DEFAULT '' NOT NULL,
  "cle_chiffree" text,
  "teste_le" timestamp with time zone,
  "test_ok" boolean,
  "test_message" text,
  "supprime" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "openai_compte_id_check" CHECK ("id" >= 1)
);--> statement-breakpoint

INSERT INTO "openai_compte" ("id", "email") VALUES
  (1, 'agence.glowup@gmail.com'),
  (2, 'margaux.rd@hotmail.fr')
ON CONFLICT ("id") DO NOTHING;
