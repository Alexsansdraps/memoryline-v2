/**
 * Quel stand parle : le NUMÉRO de l'adresse de la tablette (30/11).
 *
 * Alexandra : « enlever le système de code de stand, c'est chiant et
 * inutile ! », puis « non laisse l'url comme elle est en fait ». Plus aucun
 * code à taper : l'adresse de la tablette reste « /?stand=<numéro du stand> »
 * et la tablette envoie ce numéro en en-tête X-Stand. Il dit « stand », et
 * QUEL stand, aux ventes (salon.ts), au relais photo (ia-relais.ts), à
 * l'origine des affiches IA (ia.ts) et aux pages de la tablette (cms.ts) —
 * seulement si ce stand existe et n'est pas archivé ; les refus « Le stand est
 * fermé » restent à chaque route (stand.ouvert).
 *
 * Un module à part, sans autre import que la base : cms.ts et ia.ts le lisent
 * sans charger le fichier des ventes du stand.
 */
import type { Context } from "hono";
import { and, eq, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { db, schema } from "./db/client.js";

/**
 * Le numéro de stand qui accompagne la requête : l'en-tête X-Stand, sinon le
 * paramètre `?stand=`.
 */
export function numeroFourni(c: Context): string {
  return String(c.req.header("x-stand") ?? c.req.query("stand") ?? "").trim();
}

/** Le stand de ce numéro, s'il existe et n'est pas archivé. */
export async function standDuNumero(valeur: string) {
  const propre = String(valeur ?? "").trim();
  if (!/^[1-9][0-9]{0,8}$/.test(propre)) return undefined;
  const [stand] = await db
    .select()
    .from(schema.stands)
    .where(and(eq(schema.stands.id, Number(propre)), isNull(schema.stands.archivedAt)));
  return stand;
}

/**
 * La colonne `stand.code` reste en base (NOT NULL, unique) mais ne sert plus
 * à rien depuis le 30/11 : un nouveau stand y reçoit une valeur tirée au
 * hasard, jamais montrée ni lue.
 */
export function valeurInterneDeCode(): string {
  return randomBytes(12).toString("hex");
}

/**
 * Le stand de la tablette, même quand son numéro manque ou n'est pas reconnu
 * (02/12, Alexandra : « enlève cette vérification Tablette non reconnue »,
 * « ça doit pas être écrit, faut arrêter avec ça ») : le numéro s'il est bon,
 * sinon LE stand ouvert quand il n'y en a qu'un (le cas de la boutique). Pour
 * les routes que seule la tablette appelle (/salon/*, relais ouvert au stand) :
 * jamais pour une page du site, qu'il ne faut pas faire passer pour le stand.
 */
export async function standDeLaTablette(c: Context) {
  const stand = await standDuNumero(numeroFourni(c));
  if (stand) return stand;
  const ouverts = await db
    .select()
    .from(schema.stands)
    .where(and(eq(schema.stands.ouvert, true), isNull(schema.stands.archivedAt)));
  return ouverts.length === 1 ? ouverts[0] : undefined;
}
