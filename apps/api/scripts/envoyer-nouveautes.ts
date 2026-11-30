/**
 * Envoie à la boutique les nouveautés pas encore envoyées (apps/api/nouveautes/).
 *
 * 30/11, Alexandra : « fais un petit fix qui envoie un mail à margaux à chaque
 * mise en ligne avec les nouveautés expliquées pour une personne pas dans le
 * dev ». Lancé à la fin de mettre-en-ligne.sh, dans le conteneur api ; à la
 * main, sur le serveur :
 *
 *   cd ~/memoryline && docker compose -f docker-compose.prod.yml exec -T api sh -c 'cd /app/apps/api && npx tsx scripts/envoyer-nouveautes.ts'
 *
 * `--essai` : affiche les courriers qui partiraient, sans rien envoyer ni noter.
 *
 * Un fichier est noté envoyé (réglage `nouveautes.dejaEnvoyees`) seulement si
 * son courrier est parti. Un fichier qui commence par `<!-- envoyé : … -->`
 * est sauté (déjà envoyé à la main). Sort en 1 si un courrier n'est pas parti.
 */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { db, schema, sql } from "../src/db/client.js";
import { envoyer } from "../src/mail.js";
import { configPaiement } from "../src/paiements-reglages.js";
import {
  CLE_NOUVEAUTES_ENVOYEES,
  adresseDeLaBoutique,
  envoyerLesNouveautes,
  lireDejaEnvoyes,
} from "../src/nouveautes.js";

/**
 * Copie de chaque courrier des nouveautés (30/11, Alexandra : « envoie à
 * a.porhansl96@gmail.com aussi à chaque fois en copie »). Le module d'envoi
 * (mail.ts) n'a pas de « cc » : la copie part en second envoi identique,
 * juste après celui de la boutique. Une copie ratée est dite dans le journal
 * mais n'empêche pas de noter le fichier envoyé (la boutique l'a reçu : on ne
 * le lui renvoie pas).
 */
const COPIE_DES_NOUVEAUTES = "a.porhansl96@gmail.com";

const DOSSIER =fileURLToPath(new URL("../nouveautes/", import.meta.url));
const essai = process.argv.includes("--essai");

let code = 0;
try {
  // Les courriers suivent l'interrupteur « La boutique encaisse » (mail.ts) :
  // le lire d'abord, sinon un script isolé ignorerait le mode réglé au BO.
  await configPaiement();

  let noms: string[] = [];
  try {
    noms = await readdir(DOSSIER);
  } catch {
    console.log(`Nouveautés : pas de dossier ${DOSSIER} — rien à envoyer.`);
  }

  const bilan = await envoyerLesNouveautes({
    noms,
    lire: (nom) => readFile(join(DOSSIER, nom), "utf8"),
    dejaEnvoyes: async () => {
      const [ligne] = await db
        .select({ value: schema.settings.value })
        .from(schema.settings)
        .where(eq(schema.settings.key, CLE_NOUVEAUTES_ENVOYEES));
      return lireDejaEnvoyes(ligne?.value);
    },
    noterEnvoyes: async (liste) => {
      await db
        .insert(schema.settings)
        .values({ key: CLE_NOUVEAUTES_ENVOYEES, value: liste, label: "Nouveautés déjà envoyées à la boutique" })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: liste, updatedAt: new Date() } });
    },
    envoyer: async (c) => {
      if (!(await envoyer(c))) return false;
      if (!(await envoyer({ ...c, to: COPIE_DES_NOUVEAUTES })))
        console.log("Nouveautés : la copie n'est pas partie (la boutique, elle, a bien reçu le courrier).");
      return true;
    },
    destinataire: adresseDeLaBoutique(),
    essai,
    journal: (m) => console.log(m),
  });

  for (const c of bilan.apercus) {
    console.log(`\n=== ESSAI (rien n'est envoyé) ===\nÀ : ${c.to || "(aucune adresse réglée)"} (et une copie)\nSujet : ${c.subject}\n\n${c.text}\n`);
  }
  if (bilan.rates.length) code = 1;
} catch (e) {
  console.error("Nouveautés : envoi impossible :", e instanceof Error ? e.message : e);
  code = 1;
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
process.exit(code);
