/**
 * L'écran de veille vidéo de la tablette du stand (30/11), par les vraies
 * routes.
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/videos-tablette-base.test.ts
 *
 * Alexandra : « tu peux proposer à margaux des petites vidéos à mettre (sans
 * son) avec comme un tuto tu vois, pour que les gens regardent avant et quand
 * ils touchent la tablette ça se stoppe. Ca se remet au bout de 10 mn ».
 * Ce que ces essais gardent :
 *   - le dépôt d'une vidéo MP4 ou WebM, et les refus en clair : rien reçu,
 *     mauvaise extension, faux fichier sous une bonne extension, plus de
 *     60 Mo ;
 *   - la liste du BO, l'ordre de la boucle, allumer/éteindre, archiver et
 *     restaurer ;
 *   - ce que lit la tablette (/salon/veille) : rien sans vidéo allumée ou
 *     interrupteur éteint, les minutes réglées (10 par défaut) ;
 *   - toutes les écritures sous /admin/stand-videos, que la garde d'index.ts
 *     réserve à la propriétaire connectée (un vendeur n'y a pas accès : le
 *     préfixe n'est pas « /admin/stands/ »).
 *
 * Touche la BASE LOCALE, et elle seule (`@db:5432`, hors production) : les
 * vidéos créées sont effacées à la fin, le réglage remis comme avant. Les
 * fichiers vont dans un dossier temporaire, jamais dans data/assets.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import {
  MINUTES_DEFAUT,
  REGLAGE_VEILLE,
  VIDEO_MAX_OCTETS,
  mountVideosTablette,
  reglagesLus,
  signatureVideo,
} from "../src/videos-tablette.js";

const baseLocale =
  /@db:5432\//.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

after(async () => {
  if (!baseLocale) return;
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

/** Les premiers octets d'un vrai WebM (EBML) et d'un vrai MP4 (« ftyp »). */
const WEBM = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]);
const MP4 = Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);

test("signatureVideo et reglagesLus, sans base", () => {
  assert.equal(signatureVideo(WEBM, ".webm"), true);
  assert.equal(signatureVideo(MP4, ".mp4"), true);
  assert.equal(signatureVideo(MP4, ".webm"), false);
  assert.equal(signatureVideo(WEBM, ".mp4"), false);
  assert.equal(signatureVideo(new TextEncoder().encode("<html>bonjour</html>"), ".mp4"), false);
  assert.equal(signatureVideo(new Uint8Array(), ".webm"), false);
  // Absent : allumé, 10 minutes. Hors bornes : 10 minutes.
  assert.deepEqual(reglagesLus(null), { actif: true, minutes: MINUTES_DEFAUT });
  assert.deepEqual(reglagesLus({ actif: false, minutes: 3 }), { actif: false, minutes: 3 });
  assert.deepEqual(reglagesLus({ minutes: 0 }), { actif: true, minutes: 10 });
  assert.deepEqual(reglagesLus({ minutes: 61 }), { actif: true, minutes: 10 });
  assert.deepEqual(reglagesLus({ minutes: "cinq" }), { actif: true, minutes: 10 });
  assert.deepEqual(reglagesLus({ minutes: 2.5 }), { actif: true, minutes: 10 });
});

test("les écritures sont toutes sous /admin/stand-videos, jamais sous une lecture du vendeur", () => {
  const app = new Hono();
  mountVideosTablette(app, { dossier: tmpdir() });
  const ecritures = app.routes.filter((r) => r.method !== "GET");
  assert.ok(ecritures.length >= 5);
  for (const r of ecritures) {
    assert.match(r.path, /^\/admin\/stand-videos(\/|$)/, r.path);
    // LECTURES_DU_VENDEUR (index.ts) ouvre « /admin/stands » et « /admin/stands/… ».
    assert.ok(r.path !== "/admin/stands" && !r.path.startsWith("/admin/stands/"), r.path);
  }
  // Seule la lecture de la tablette est hors /admin/.
  const publiques = app.routes.filter((r) => !r.path.startsWith("/admin/"));
  assert.deepEqual(
    publiques.map((r) => `${r.method} ${r.path}`),
    ["GET /salon/veille"],
  );
});

test(
  "dépôt, refus, liste, ordre, allumer, archiver, restaurer, réglages, et ce que lit la tablette",
  { skip: !baseLocale && "hors de la base locale du conteneur" },
  async () => {
    const { db, schema } = await import("../src/db/client.js");
    const { eq, inArray } = await import("drizzle-orm");
    const dossier = await mkdtemp(join(tmpdir(), "videos-tablette-"));
    const app = new Hono();
    mountVideosTablette(app, { dossier });

    const [reglageAvant] = await db.select().from(schema.settings).where(eq(schema.settings.key, REGLAGE_VEILLE));
    // Les vidéos d'avant (base jetable : en principe aucune), éteintes le temps
    // de l'essai puis remises comme elles étaient.
    const avant = await db
      .select({ id: schema.standVideos.id, active: schema.standVideos.active, archivedAt: schema.standVideos.archivedAt })
      .from(schema.standVideos);
    const dejaLa = avant.map((v) => v.id);
    const vivantesAvant = avant.filter((v) => !v.archivedAt).map((v) => v.id);
    const creees: number[] = [];

    const deposer = async (nom: string, octets: Uint8Array) => {
      const f = new FormData();
      f.append("file", new File([octets], nom));
      return app.request("/admin/stand-videos", { method: "POST", body: f });
    };
    const json = (r: Response) => r.json() as Promise<Record<string, unknown>>;
    const poster = (chemin: string, corps: unknown) =>
      app.request(chemin, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corps),
      });
    const veille = async () =>
      (await (await app.request("/salon/veille")).json()) as {
        actif: boolean;
        minutes: number;
        videos: string[];
      };

    try {
      // Une base sans réglage : 10 minutes.
      await db.delete(schema.settings).where(eq(schema.settings.key, REGLAGE_VEILLE));
      if (dejaLa.length)
        await db.update(schema.standVideos).set({ active: false }).where(inArray(schema.standVideos.id, dejaLa));
      const v0 = await veille();
      assert.equal(v0.actif, false, "aucune vidéo allumée : pas d'écran de veille");
      assert.equal(v0.minutes, 10);
      assert.deepEqual(v0.videos, []);

      // 1. Les refus.
      const sansFichier = await app.request("/admin/stand-videos", { method: "POST", body: new FormData() });
      assert.equal(sansFichier.status, 400);
      const mov = await deposer("tuto.mov", MP4);
      assert.equal(mov.status, 415);
      assert.match(String((await json(mov)).error), /\.mp4 ou \.webm/);
      const fauxMp4 = await deposer("tuto.mp4", new TextEncoder().encode("<html>pas une vidéo</html>"));
      assert.equal(fauxMp4.status, 415);
      const image = await deposer("photo.jpg", Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]));
      assert.equal(image.status, 415);
      const lourd = new Uint8Array(VIDEO_MAX_OCTETS + 1);
      lourd.set(WEBM);
      const tropLourd = await deposer("long.webm", lourd);
      assert.equal(tropLourd.status, 413);
      assert.match(String((await json(tropLourd)).error), /60 Mo/);
      // Le poids annoncé suffit à refuser, sans lire le corps.
      const annonce = await app.request("/admin/stand-videos", {
        method: "POST",
        headers: { "content-length": String(200 * 1024 * 1024), "content-type": "multipart/form-data; boundary=x" },
        body: "--x--",
      });
      assert.equal(annonce.status, 413);
      assert.deepEqual(await readdir(dossier), [], "aucun fichier écrit pour un refus");

      // 2. Trois dépôts, en fin de boucle, allumés.
      const corps = new Uint8Array(4096);
      corps.set(WEBM);
      const a = await deposer("Votre ciel étoilé en 3 gestes.webm", corps);
      assert.equal(a.status, 200, await a.clone().text());
      const corpsMp4 = new Uint8Array(4096);
      corpsMp4.set(MP4);
      const b = await deposer("Votre photo en affiche.MP4", corpsMp4);
      assert.equal(b.status, 200, await b.clone().text());
      const c = await deposer("mulhouse.webm", corps);
      assert.equal(c.status, 200);
      const [va, vb, vc] = [await json(a), await json(b), await json(c)] as {
        id: number;
        url: string;
        nom: string;
        taille: number;
        active: boolean;
      }[];
      creees.push(va!.id, vb!.id, vc!.id);
      assert.equal(va!.nom, "Votre ciel étoilé en 3 gestes.webm");
      assert.equal(va!.taille, 4096);
      assert.equal(va!.active, true);
      assert.match(va!.url, /^\/assets\/tablette-votre-ciel-etoile-en-3-gestes-[0-9a-f]{8}\.webm$/);
      assert.match(vb!.url, /\.mp4$/);
      const fichiers = await readdir(dossier);
      assert.equal(fichiers.length, 3);
      assert.ok(fichiers.includes(va!.url.replace("/assets/", "")));

      let v = await veille();
      assert.equal(v.actif, true);
      assert.deepEqual(v.videos, [va!.url, vb!.url, vc!.url]);

      // 3. La liste du BO.
      const liste = (await (await app.request("/admin/stand-videos")).json()) as {
        reglages: { actif: boolean; minutes: number };
        maxOctets: number;
        videos: { id: number }[];
      };
      assert.deepEqual(liste.reglages, { actif: true, minutes: 10 });
      assert.equal(liste.maxOctets, 60 * 1024 * 1024);
      assert.deepEqual(
        liste.videos.map((x) => x.id).filter((id) => creees.includes(id)),
        [va!.id, vb!.id, vc!.id],
      );

      // 4. L'ordre : toutes les non archivées, et elles seules.
      const vivantes = [...vivantesAvant, vc!.id, va!.id, vb!.id];
      const ordreOk = await poster("/admin/stand-videos/ordre", { ids: vivantes });
      assert.equal(ordreOk.status, 200, await ordreOk.clone().text());
      v = await veille();
      assert.deepEqual(v.videos, [vc!.url, va!.url, vb!.url]);
      assert.equal((await poster("/admin/stand-videos/ordre", { ids: [vc!.id, va!.id] })).status, 409);
      assert.equal((await poster("/admin/stand-videos/ordre", { ids: [vc!.id, vc!.id] })).status, 400);
      assert.equal((await poster("/admin/stand-videos/ordre", {})).status, 400);

      // 5. Éteindre, archiver, restaurer.
      const eteinte = await json(await poster(`/admin/stand-videos/${va!.id}/toggle`, {}));
      assert.equal(eteinte.active, false);
      assert.deepEqual((await veille()).videos, [vc!.url, vb!.url]);
      assert.equal((await poster("/admin/stand-videos/999999999/toggle", {})).status, 404);
      const archivee = await json(await poster(`/admin/stand-videos/${vc!.id}/archive`, {}));
      assert.ok(archivee.archivedAt);
      assert.deepEqual((await veille()).videos, [vb!.url]);
      const apres = (await (await app.request("/admin/stand-videos")).json()) as {
        videos: { id: number; archivedAt: string | null }[];
      };
      assert.equal(apres.videos.at(-1)?.id, vc!.id, "les archivées viennent après");
      const restauree = await json(await poster(`/admin/stand-videos/${vc!.id}/archive`, { archive: false }));
      assert.equal(restauree.archivedAt, null);
      assert.equal(restauree.active, false, "restaurée, elle revient éteinte");
      assert.deepEqual((await veille()).videos, [vb!.url]);
      await poster(`/admin/stand-videos/${vc!.id}/toggle`, {});
      assert.deepEqual((await veille()).videos, [vb!.url, vc!.url], "restaurée : en fin de boucle");

      // 6. Les réglages.
      assert.equal((await poster("/admin/stand-videos/reglages", { actif: true, minutes: 0 })).status, 400);
      assert.equal((await poster("/admin/stand-videos/reglages", { actif: true, minutes: 61 })).status, 400);
      assert.equal((await poster("/admin/stand-videos/reglages", { actif: true, minutes: 2.5 })).status, 400);
      const r = await poster("/admin/stand-videos/reglages", { actif: true, minutes: 3 });
      assert.equal(r.status, 200);
      v = await veille();
      assert.equal(v.minutes, 3);
      assert.equal(v.actif, true);
      await poster("/admin/stand-videos/reglages", { actif: false, minutes: 3 });
      v = await veille();
      assert.equal(v.actif, false, "interrupteur éteint : pas d'écran de veille");
      assert.deepEqual(v.videos, []);
    } finally {
      if (creees.length) await db.delete(schema.standVideos).where(inArray(schema.standVideos.id, creees));
      for (const x of avant)
        await db.update(schema.standVideos).set({ active: x.active }).where(eq(schema.standVideos.id, x.id));
      await db.delete(schema.settings).where(eq(schema.settings.key, REGLAGE_VEILLE));
      if (reglageAvant) await db.insert(schema.settings).values(reglageAvant);
      await rm(dossier, { recursive: true, force: true });
    }
  },
);
