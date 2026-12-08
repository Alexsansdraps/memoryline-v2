-- 08/12, Alexandra : « la connexion/inscription avec google faudrait mettre ça
-- en place ». L'identifiant Google du compte (le « sub » d'OpenID Connect),
-- posé à la première connexion avec Google (apps/api/src/connexion-google.ts).
-- Un compte Google ne mène qu'à un seul compte : index unique (les null, eux,
-- ne se gênent pas). Rejouable : IF NOT EXISTS.
ALTER TABLE "customer" ADD COLUMN IF NOT EXISTS "google_sub" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_google_sub_uniq" ON "customer" USING btree ("google_sub");
