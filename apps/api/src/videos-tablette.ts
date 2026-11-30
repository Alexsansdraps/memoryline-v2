/**
 * L'écran de veille vidéo de la tablette du stand (30/11).
 *
 * Demande d'Alexandra, pour aider Margaux à vendre au stand (« les gens ne
 * s'engagent pas trop ») : « tu peux proposer à margaux des petites vidéos à
 * mettre (sans son) avec comme un tuto tu vois, pour que les gens regardent
 * avant et quand ils touchent la tablette ça se stoppe. Ca se remet au bout de
 * 10 mn ».
 *
 * Ce module :
 *   - garde la LISTE des vidéos (table `stand_video`) : déposées au BO
 *     (MP4 ou WebM, 60 Mo au plus chacune), rangées à la main, allumées ou
 *     éteintes, archivées et restaurées. Le fichier va dans data/assets, comme
 *     tout ce que le BO dépose, et se sert par /assets/:file (en tranches,
 *     index.ts) ;
 *   - garde les RÉGLAGES (réglage « salon.veille-video ») : l'interrupteur
 *     général et le nombre de minutes sans contact avant que les vidéos se
 *     lancent (10 par défaut) ;
 *   - répond à la tablette (GET /salon/veille) : ce qu'il faut jouer, et
 *     quand. Rien de secret : ce sont des tutos.
 *
 * Pour tous les stands à la fois : un tuto parle des affiches, pas d'un
 * marché. Les routes d'écriture sont sous /admin/ : la garde d'index.ts les
 * réserve à la propriétaire connectée (un vendeur n'y lit même rien, le
 * préfixe « /admin/stand-videos » n'est pas « /admin/stands/ »).
 *
 * Côté tablette : apps/web/src/lib/veille-stand.ts.
 */
import type { Hono } from "hono";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { resolve, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { db, schema } from "./db/client.js";

/** La clé du réglage dans la table `setting` (« salon. » : jamais dans /settings public). */
export const REGLAGE_VEILLE = "salon.veille-video";

export interface ReglagesVeille {
  /** L'interrupteur général « Écran de veille vidéo ». */
  actif: boolean;
  /** Minutes sans aucun contact avant que les vidéos se lancent. */
  minutes: number;
}

export const MINUTES_DEFAUT = 10;
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 60;
/** 60 Mo : 20 à 40 s d'enregistrement d'écran en pèsent bien moins. */
export const VIDEO_MAX_OCTETS = 60 * 1024 * 1024;
export const EXT_VIDEOS = [".mp4", ".webm"] as const;

const DOSSIER_ASSETS = resolve(fileURLToPath(import.meta.url), "../../../../data/assets");

type LigneVideo = typeof schema.standVideos.$inferSelect;

/** Les réglages lus, ou ceux par défaut (allumé, 10 minutes). */
export function reglagesLus(v: unknown): ReglagesVeille {
  const r = (v ?? {}) as Partial<ReglagesVeille>;
  const m = Number(r.minutes);
  return {
    actif: r.actif !== false,
    minutes: Number.isInteger(m) && m >= MINUTES_MIN && m <= MINUTES_MAX ? m : MINUTES_DEFAUT,
  };
}

async function lireReglages(): Promise<ReglagesVeille> {
  const [ligne] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(eq(schema.settings.key, REGLAGE_VEILLE));
  return reglagesLus(ligne?.value);
}

/**
 * Le fichier est-il vraiment une vidéo du type annoncé ? L'extension seule se
 * change d'un clic : on lit les premiers octets. MP4 : une boîte « ftyp » en
 * tête (octets 4 à 8). WebM : la signature EBML 1A 45 DF A3.
 */
export function signatureVideo(debut: Uint8Array, ext: string): boolean {
  if (ext === ".mp4")
    return (
      debut.length >= 8 &&
      String.fromCharCode(debut[4]!, debut[5]!, debut[6]!, debut[7]!) === "ftyp"
    );
  if (ext === ".webm")
    return (
      debut.length >= 4 &&
      debut[0] === 0x1a &&
      debut[1] === 0x45 &&
      debut[2] === 0xdf &&
      debut[3] === 0xa3
    );
  return false;
}

/** Le nom sûr du fichier : celui d'origine réduit à [a-z0-9-], suffixé au hasard. */
function nomDeFichier(origine: string, ext: string): string {
  const base =
    basename(origine, extname(origine))
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "video";
  return `tablette-${base}-${randomBytes(4).toString("hex")}${ext}`;
}

/** Les vidéos non archivées, dans l'ordre de la boucle. */
async function videosRangees(): Promise<LigneVideo[]> {
  return db
    .select()
    .from(schema.standVideos)
    .where(isNull(schema.standVideos.archivedAt))
    .orderBy(asc(schema.standVideos.position), asc(schema.standVideos.id));
}

async function dernierePlace(): Promise<number> {
  const [d] = await db
    .select({ max: sql<number>`coalesce(max(${schema.standVideos.position}), 0)` })
    .from(schema.standVideos)
    .where(isNull(schema.standVideos.archivedAt));
  return Number(d?.max ?? 0);
}

/**
 * `dossier` : où ranger les fichiers (data/assets ; un dossier temporaire
 * dans les essais, pour ne rien écrire parmi les vrais fichiers).
 */
export function mountVideosTablette(app: Hono, options: { dossier?: string } = {}): void {
  const dossier = options.dossier ?? DOSSIER_ASSETS;

  /**
   * Ce que la tablette doit jouer. `actif` n'est vrai que si l'interrupteur
   * est allumé ET qu'au moins une vidéo est allumée : aucune vidéo, pas
   * d'écran de veille. Une base qui n'a pas encore la table (migration 0124
   * pas passée) répond « rien » plutôt qu'une erreur : la tablette vend.
   */
  app.get("/salon/veille", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      const reglages = await lireReglages();
      const videos = (await videosRangees()).filter((v) => v.active).map((v) => v.url);
      return c.json({
        actif: reglages.actif && videos.length > 0,
        minutes: reglages.minutes,
        videos: reglages.actif ? videos : [],
      });
    } catch (e) {
      console.warn("[veille] lecture impossible", String(e));
      return c.json({ actif: false, minutes: MINUTES_DEFAUT, videos: [] });
    }
  });

  /** Tout pour le BO : réglages, vidéos rangées, puis archivées. */
  app.get("/admin/stand-videos", async (c) => {
    const vivantes = await videosRangees();
    const archivees = await db
      .select()
      .from(schema.standVideos)
      .where(isNotNull(schema.standVideos.archivedAt))
      .orderBy(asc(schema.standVideos.archivedAt));
    return c.json({
      reglages: await lireReglages(),
      maxOctets: VIDEO_MAX_OCTETS,
      videos: [...vivantes, ...archivees],
    });
  });

  /**
   * Dépose une vidéo (multipart, champ « file ») : en fin de boucle, allumée.
   * Refus en clair : rien reçu (400), pas une vidéo MP4/WebM (415), plus de
   * 60 Mo (413). Le poids annoncé est lu AVANT d'analyser le corps : un
   * fichier de 500 Mo n'est pas monté en mémoire pour rien.
   */
  app.post("/admin/stand-videos", async (c) => {
    const annonce = Number(c.req.header("content-length") ?? "");
    // Un peu de marge : le multipart ajoute ses frontières au fichier.
    if (Number.isFinite(annonce) && annonce > VIDEO_MAX_OCTETS + 1024 * 1024)
      return c.json({ error: "Vidéo trop lourde : 60 Mo au plus." }, 413);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || !file.size)
      return c.json({ error: "Aucune vidéo reçue." }, 400);
    const ext = extname(file.name).toLowerCase();
    if (!(EXT_VIDEOS as readonly string[]).includes(ext))
      return c.json({ error: "Format refusé : une vidéo .mp4 ou .webm seulement." }, 415);
    if (file.size > VIDEO_MAX_OCTETS)
      return c.json({ error: "Vidéo trop lourde : 60 Mo au plus." }, 413);
    const octets = new Uint8Array(await file.arrayBuffer());
    if (!signatureVideo(octets.subarray(0, 16), ext))
      return c.json(
        { error: "Ce fichier n'est pas une vidéo " + ext.slice(1).toUpperCase() + " lisible." },
        415,
      );
    const nom = nomDeFichier(file.name, ext);
    await mkdir(dossier, { recursive: true });
    await writeFile(resolve(dossier, nom), octets);
    const [ligne] = await db
      .insert(schema.standVideos)
      .values({
        url: `/assets/${nom}`,
        nom: file.name.slice(0, 200),
        taille: file.size,
        position: (await dernierePlace()) + 1,
      })
      .returning();
    return c.json(ligne);
  });

  /** L'ordre de la boucle : { ids }, toutes les vidéos non archivées et elles seules. */
  app.post("/admin/stand-videos/ordre", async (c) => {
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as { ids?: unknown };
    const ids = Array.isArray(b.ids) ? b.ids.map(Number) : [];
    if (!ids.length || ids.some((x) => !Number.isInteger(x) || x <= 0) || new Set(ids).size !== ids.length)
      return c.json({ error: "Ordre illisible. Rechargez la page." }, 400);
    const attendus = new Set((await videosRangees()).map((v) => v.id));
    if (ids.length !== attendus.size || ids.some((x) => !attendus.has(x)))
      return c.json({ error: "La liste a changé entre-temps : rechargez la page." }, 409);
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries())
        await tx
          .update(schema.standVideos)
          .set({ position: i + 1 })
          .where(and(eq(schema.standVideos.id, id), inArray(schema.standVideos.id, [...attendus])));
    });
    return c.json({ ok: true });
  });

  /** Allume ou éteint une vidéo, sans rien changer d'autre. */
  app.post("/admin/stand-videos/:id/toggle", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.notFound();
    const [ligne] = await db
      .update(schema.standVideos)
      .set({ active: sql`not ${schema.standVideos.active}` })
      .where(eq(schema.standVideos.id, id))
      .returning();
    if (!ligne) return c.json({ error: "Vidéo introuvable." }, 404);
    return c.json(ligne);
  });

  /**
   * Archive une vidéo, ou la restaure ({ archive: false }) : elle revient en
   * fin de boucle, éteinte. Le fichier reste dans data/assets.
   */
  app.post("/admin/stand-videos/:id/archive", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.notFound();
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as { archive?: unknown };
    const valeurs: Partial<LigneVideo> =
      b.archive === false
        ? { archivedAt: null, active: false, position: (await dernierePlace()) + 1 }
        : { archivedAt: new Date() };
    const [ligne] = await db
      .update(schema.standVideos)
      .set(valeurs)
      .where(eq(schema.standVideos.id, id))
      .returning();
    if (!ligne) return c.json({ error: "Vidéo introuvable." }, 404);
    return c.json(ligne);
  });

  /** L'interrupteur général et les minutes sans contact. */
  app.post("/admin/stand-videos/reglages", async (c) => {
    const b = ((await c.req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const minutes = Number(b.minutes);
    if (!Number.isInteger(minutes) || minutes < MINUTES_MIN || minutes > MINUTES_MAX)
      return c.json(
        { error: `Entre ${MINUTES_MIN} et ${MINUTES_MAX} minutes sans contact.` },
        400,
      );
    const valeur: ReglagesVeille = { actif: b.actif === true, minutes };
    await db
      .insert(schema.settings)
      .values({
        key: REGLAGE_VEILLE,
        value: valeur,
        label: "Tablette du stand : écran de veille vidéo",
        group: "salon",
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { value: valeur, updatedAt: new Date() },
      });
    return c.json({ reglages: valeur });
  });
}
