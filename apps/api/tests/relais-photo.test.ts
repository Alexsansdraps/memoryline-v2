/**
 * Le relais photo ouvert depuis le site, pas seulement au stand (21/11).
 *
 *   MSYS_NO_PATHCONV=1 docker exec -w /app/apps/api memoryline-api npx tsx --test tests/relais-photo.test.ts
 *
 * Alexandra : « tu peux mettre le module de qr code pour envoyer une image sur
 * le site classique aussi pas que en mode stand ». Un relais ouvert SANS
 * en-tête X-Stand est un relais « site » (stand_id nul), sous ses garde-fous
 * propres ; un en-tête présent, même vide ou faux, reste sur le chemin du
 * stand, refusé. (30/11 : le numéro du stand, en-tête X-Stand, remplace le
 * code du stand, supprimé — Alexandra : « enlever le système de code de
 * stand, c'est chiant et inutile ! », puis « non laisse l'url comme elle est
 * en fait ».)
 *
 * Sans base : la règle qui choisit le chemin, le frein, et les refus du stand
 * qui tombent avant la première lecture (pas un numéro). Sur la BASE LOCALE, et
 * elle seule : la vraie application, de l'ouverture à la confirmation, avec
 * un stand d'essai « TEST-RELAIS-… » et des relais dont tous les codes sont
 * notés, effacés à la fin avec leurs photos. Hors de la base du conteneur
 * local (`@db:5432`), cette partie ne s'exécute pas.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { Hono } from "hono";
import sharp from "sharp";
import {
  frein,
  freinDesEchecs,
  mountRelaisPhotoRoutes,
  origineDeLOuverture,
} from "../src/ia-relais.js";
import {
  ANNONCE_MS,
  PRISE_MS,
  annoncer,
  appliquerRapport,
  deposer,
  fichiersDeLaSeance,
  lireRapport,
  lireSeance,
  nouvelleSeance,
  photoAPrendre,
  poserVignette,
  retirerDuTelephone,
  vuePourLEcran,
  vuePourLeTelephone,
  type RapportEcran,
} from "../src/ia-relais-seance.js";

/**
 * Une adresse IP neuve à chaque requête : les freins vivent en mémoire, pour
 * tout le module, et ce ne sont pas eux qu'on éprouve ici (sauf exprès).
 */
let numeroIp = 0;
const marqueIp = randomBytes(1)[0]!;
function ipNeuve(): string {
  numeroIp++;
  return `10.${marqueIp}.${Math.floor(numeroIp / 250)}.${(numeroIp % 250) + 1}`;
}

/* ------------------------------------------------------------------------ */
/*  Sans base                                                                */
/* ------------------------------------------------------------------------ */

// 30/11 : plus de code du stand (Alexandra : « enlever le système de code de
// stand, c'est chiant et inutile ! ») ; le numéro du stand, en-tête X-Stand,
// le remplace.
test("aucun en-tête X-Stand → site ; un en-tête présent, même vide, → stand", () => {
  assert.equal(origineDeLOuverture(undefined), "site");
  assert.equal(origineDeLOuverture(""), "stand");
  assert.equal(origineDeLOuverture("  "), "stand");
  assert.equal(origineDeLOuverture("3"), "stand");
});

test("le frein laisse passer `max` passages par clé, puis refuse", () => {
  const depasse = frein(2, 60_000);
  assert.equal(depasse("a"), false);
  assert.equal(depasse("a"), false);
  assert.equal(depasse("a"), true);
  // Une autre adresse n'en pâtit pas.
  assert.equal(depasse("b"), false);
});

/* ------------------------------------------------------------------------ */
/*  La séance synchronisée (02/12), sans base                                */
/* ------------------------------------------------------------------------ */

// Alexandra, 02/12 : « on doit pouvoir synchroniser le site avec le tel, sur
// le tel on choisit toutes les photos qu'on veut et ça les ajoute sur la
// tablette, si on en supprime une ça la supp de la tablette, etc. »

const rapport = (r: Partial<RapportEcran>): RapportEcran => ({
  liste: [],
  prises: [],
  refus: [],
  retraits: [],
  max: 7,
  ...r,
});

test("séance : l'annonce garde l'ordre du choix, un envoi répété ne double rien", () => {
  const s = nouvelleSeance();
  const t = 1_000_000;
  assert.deepEqual(annoncer(s, ["photoAAAA", "photoBBBB", "photoAAAA"], t), { ajoutees: 2 });
  // La seconde monte plus vite que la première : l'ordre reste celui du choix.
  assert.equal(deposer(s, "photoBBBB", "ia/relais-b.jpg", "ia/relais-b-v.jpg", t + 1), "ajoutee");
  assert.equal(deposer(s, "photoBBBB", "ia/relais-b2.jpg", null, t + 2), "deja");
  assert.equal(deposer(s, "photoAAAA", "ia/relais-a.jpg", "ia/relais-a-v.jpg", t + 3), "ajoutee");
  // Une photo d'une page d'avant, sans annonce : au bout.
  assert.equal(deposer(s, "sAncienne1", "ia/relais-c.jpg", null, t + 4), "ajoutee");
  assert.deepEqual(
    s.photos.map((p) => [p.cle, p.etat]),
    [
      ["photoAAAA", "deposee"],
      ["photoBBBB", "deposee"],
      ["sAncienne1", "deposee"],
    ],
  );
  assert.equal(photoAPrendre(s, "photoBBBB"), "ia/relais-b.jpg");
  const vue = vuePourLEcran(s, t + 5);
  assert.deepEqual(vue.arrivees.map((a) => a.cle), ["photoAAAA", "photoBBBB", "sAncienne1"]);
  assert.equal(vue.telephone, false);
});

test("séance : la croix du téléphone — pas encore arrivée, elle disparaît ; à l'écran, c'est un retrait", () => {
  const s = nouvelleSeance();
  const t = 2_000_000;
  annoncer(s, ["photoAAAA", "photoBBBB"], t);
  deposer(s, "photoBBBB", "ia/relais-b.jpg", "ia/relais-b-v.jpg", t);
  // Retirée avant d'arriver : partie, et son dépôt tardif est jeté.
  retirerDuTelephone(s, "photoAAAA");
  assert.equal(deposer(s, "photoAAAA", "ia/relais-a.jpg", null, t + 1), "retiree");
  // Déposée : l'écran peut l'avoir prise, il la retirera lui-même.
  retirerDuTelephone(s, "photoBBBB");
  assert.deepEqual(s.retraits, ["photoBBBB"]);
  assert.deepEqual(vuePourLEcran(s, t + 2).arrivees, []);
  assert.deepEqual(vuePourLEcran(s, t + 2).retraits, ["photoBBBB"]);
  assert.deepEqual(vuePourLeTelephone(s, t + 2).photos, []);
  // L'écran ne l'avait pas prise : il confirme le retrait, elle quitte la séance.
  const { aEffacer } = appliquerRapport(s, rapport({ retraits: ["photoBBBB"] }), t + 3);
  assert.deepEqual(aEffacer.sort(), ["ia/relais-b-v.jpg", "ia/relais-b.jpg"]);
  assert.deepEqual(s.photos, []);
  assert.deepEqual(s.retraits, []);
  assert.equal(deposer(s, "photoBBBB", "ia/relais-b3.jpg", null, t + 4), "retiree");
});

test("séance : le rapport de l'écran — prises, sa liste dans son ordre, ses photos sans vignette, ses refus", () => {
  const s = nouvelleSeance();
  s.telephone = "empreinte";
  const t = 3_000_000;
  annoncer(s, ["photoAAAA", "photoBBBB", "photoCCCC"], t);
  for (const cle of ["photoAAAA", "photoBBBB", "photoCCCC"])
    deposer(s, cle, `ia/relais-${cle}.jpg`, `ia/relais-${cle}-v.jpg`, t);

  // L'écran prend les trois ; le montage n'en a encore rangé qu'une, avec
  // une photo de son disque : les deux autres ne sont PAS refusées.
  let r = appliquerRapport(
    s,
    rapport({ liste: ["ecranDisque1", "photoBBBB"], prises: ["photoAAAA", "photoBBBB", "photoCCCC"] }),
    t + 1,
  );
  assert.deepEqual(r.aEffacer.sort(), [
    "ia/relais-photoAAAA.jpg",
    "ia/relais-photoBBBB.jpg",
    "ia/relais-photoCCCC.jpg",
  ]);
  assert.deepEqual(r.manquantes, ["ecranDisque1"]);
  assert.deepEqual(
    vuePourLeTelephone(s, t + 1).photos.map((p) => [p.cle, p.origine, p.etat, p.vignette]),
    [
      ["ecranDisque1", "ecran", "listee", false],
      ["photoBBBB", "telephone", "listee", true],
      ["photoAAAA", "telephone", "prise", true],
      ["photoCCCC", "telephone", "prise", true],
    ],
  );
  assert.deepEqual(vuePourLEcran(s, t + 1).arrivees, []);

  // La vignette de la photo du disque, envoyée par l'écran.
  assert.deepEqual(poserVignette(s, "ecranDisque1", "ia/relais-e-v.jpg"), { aEffacer: [], posee: true });
  // Celle d'une photo qui n'est plus dans sa liste est jetée.
  assert.deepEqual(poserVignette(s, "inconnue1", "ia/relais-x-v.jpg"), {
    aEffacer: ["ia/relais-x-v.jpg"],
    posee: false,
  });

  // Le montage range A, refuse C (plus de 7) et retire la photo du disque :
  // l'ordre de l'écran fait foi.
  r = appliquerRapport(
    s,
    rapport({ liste: ["photoAAAA", "photoBBBB"], refus: [{ cle: "photoCCCC", motif: "max" }] }),
    t + 2,
  );
  assert.deepEqual(r.aEffacer.sort(), ["ia/relais-e-v.jpg", "ia/relais-photoCCCC-v.jpg"]);
  assert.deepEqual(r.manquantes, []);
  const vue = vuePourLeTelephone(s, t + 2);
  assert.deepEqual(vue.photos.map((p) => p.cle), ["photoAAAA", "photoBBBB"]);
  assert.deepEqual(vue.refus, [{ cle: "photoCCCC", motif: "max" }]);
  assert.deepEqual(fichiersDeLaSeance(s).sort(), [
    "ia/relais-photoAAAA-v.jpg",
    "ia/relais-photoBBBB-v.jpg",
  ]);
});

test("séance : une annonce sans dépôt et une prise jamais rangée se périment", () => {
  const s = nouvelleSeance();
  const t = 4_000_000;
  annoncer(s, ["photoAAAA", "photoBBBB"], t);
  deposer(s, "photoBBBB", "ia/relais-b.jpg", "ia/relais-b-v.jpg", t);
  appliquerRapport(s, rapport({ prises: ["photoBBBB"] }), t + 1);
  // Un dépôt rafraîchit les annonces du lot : A n'est pas encore périmée.
  assert.equal(vuePourLEcran(s, t + ANNONCE_MS - 1).arrivees.length, 1);
  assert.deepEqual(vuePourLeTelephone(s, t + PRISE_MS + 2).photos.map((p) => p.cle), ["photoAAAA"]);
  const { aEffacer } = appliquerRapport(s, rapport({}), t + ANNONCE_MS + 1);
  assert.deepEqual(aEffacer, ["ia/relais-b-v.jpg"]);
  assert.deepEqual(s.photos, []);
});

test("séance : ce qui vient de la base ou de l'écran est lu sans lui faire confiance", () => {
  assert.equal(lireSeance(null), null);
  assert.equal(lireSeance("texte"), null);
  const s = lireSeance({ photos: [{ cle: "court" }, { cle: "photoAAAA", etat: "bizarre" }, null], max: 99 });
  assert.ok(s);
  assert.deepEqual(s.photos.map((p) => [p.cle, p.etat]), [["photoAAAA", "listee"]]);
  assert.equal(s.max, 7);
  assert.equal(lireRapport({ prises: [] }), null);
  const r = lireRapport({
    liste: ["photoAAAA", "photoAAAA", "../../etc", 3],
    prises: "non",
    refus: [{ cle: "photoBBBB", motif: "autre" }],
    max: 0,
  });
  assert.deepEqual(r, {
    liste: ["photoAAAA"],
    prises: [],
    refus: [{ cle: "photoBBBB", motif: "max" }],
    retraits: [],
    max: 7,
  });
});

test("le frein des échecs ne compte que les échecs, et bloque avant la base", () => {
  const f = freinDesEchecs(2, 60_000);
  assert.equal(f.bloque("a"), false);
  f.compter("a");
  assert.equal(f.bloque("a"), false);
  f.compter("a");
  assert.equal(f.bloque("a"), true);
  assert.equal(f.bloque("b"), false);
});

test("un X-Stand vide, ou qui n'est pas un numéro (ancien code court), est refusé (403), sans glisser vers le site", async () => {
  // standDuNumero répond sans lire la base pour ce qui n'a pas la forme d'un
  // numéro : ces refus tournent partout.
  const app = new Hono();
  mountRelaisPhotoRoutes(app);
  for (const valeur of ["", "   ", "0", "-1", "apercu", "K7M2QX"]) {
    const res = await app.request("/ia/relais", {
      method: "POST",
      headers: { "X-Stand": valeur, "X-Forwarded-For": ipNeuve() },
    });
    assert.equal(res.status, 403, `X-Stand « ${valeur} »`);
  }
});

/* ------------------------------------------------------------------------ */
/*  Sur la base locale                                                       */
/* ------------------------------------------------------------------------ */

// Le service de base s'appelle « db » en production aussi, et l'image de
// production contient les tests : NODE_ENV=production les en écarte.
const baseLocale =
  /@db:5432\//.test(process.env.DATABASE_URL ?? "") && process.env.NODE_ENV !== "production";

after(async () => {
  if (!baseLocale) return;
  const { sql } = await import("../src/db/client.js");
  await sql.end({ timeout: 5 });
});

type Ouverture = {
  code: string;
  jeton: string;
  chemin: string;
  adresse: string;
  expireA: string;
  resteSecondes: number;
  origine: "stand" | "site";
};

test(
  "site et stand : ouverture, origine, refus, plafond du site, dépôt, relève et confirmation",
  { skip: !baseLocale && "hors de la base locale du conteneur" },
  async () => {
    const { db, schema } = await import("../src/db/client.js");
    const { and, eq, gt, inArray, isNull, sql: raw } = await import("drizzle-orm");
    const { cheminDisque } = await import("../src/ia.js");
    const relais = schema.aiPhotoRelays;

    const marque = `TEST-RELAIS-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
    // La colonne `code` du stand ne sert plus (30/11) mais reste unique et
    // obligatoire : une valeur au hasard. La tablette, elle, envoie le NUMÉRO.
    const tirer = () => `TEST-${randomBytes(12).toString("hex")}`;
    let numeroStand = "";
    const codesOuverts: string[] = [];
    let standId: number | null = null;
    let standFermeId: number | null = null;
    let standArchiveId: number | null = null;

    // Le plafond du site, réglé juste au-dessus de ce qui est déjà ouvert sur
    // cette base : trois relais « site » le remplissent.
    const [deja] = await db
      .select({ n: raw<number>`count(*)::int` })
      .from(relais)
      .where(and(isNull(relais.standId), gt(relais.expiresAt, new Date())));
    const plafondSite = (deja?.n ?? 0) + 3;
    const app = new Hono();
    mountRelaisPhotoRoutes(app, { plafondSite });

    const ouvrir = (entetes: Record<string, string> = {}, chemin = "/ia/relais") =>
      app.request(chemin, {
        method: "POST",
        headers: { "X-Forwarded-For": ipNeuve(), ...entetes },
      });
    const lu = async (res: Response) => {
      const corps = (await res.json()) as Ouverture;
      if (res.status === 201) codesOuverts.push(corps.code);
      return corps;
    };
    const ligneDu = async (code: string) =>
      (await db.select().from(relais).where(eq(relais.code, code)))[0];

    try {
      const [stand] = await db
        .insert(schema.stands)
        .values({ code: tirer(), nom: marque, ouvert: true, actif: false })
        .returning({ id: schema.stands.id });
      standId = stand!.id;
      numeroStand = String(standId);
      const [ferme] = await db
        .insert(schema.stands)
        .values({ code: tirer(), nom: `${marque}-ferme`, ouvert: false, actif: false })
        .returning({ id: schema.stands.id });
      standFermeId = ferme!.id;
      const [archive] = await db
        .insert(schema.stands)
        .values({ code: tirer(), nom: `${marque}-archive`, ouvert: true, actif: false, archivedAt: new Date() })
        .returning({ id: schema.stands.id });
      standArchiveId = archive!.id;
      // Un numéro qu'aucun stand ne porte : au-delà du plus grand.
      const [plus] = await db.select({ n: raw<number>`coalesce(max(id), 0)::int` }).from(schema.stands);
      const numeroInconnu = String((plus?.n ?? 0) + 1000);

      // 1. Le site, sans code : 201, origine « site », stand_id nul.
      const resSite = await ouvrir();
      assert.equal(resSite.status, 201);
      const site = await lu(resSite);
      assert.equal(site.origine, "site");
      assert.match(site.code, /^[A-Z2-9]{6}$/);
      assert.equal(site.chemin, `/photo/${site.code}`);
      assert.ok(site.adresse.endsWith(site.chemin));
      assert.ok(site.jeton.length >= 40);
      assert.ok(site.resteSecondes > 14 * 60 && site.resteSecondes <= 15 * 60);
      assert.equal((await ligneDu(site.code))?.standId, null);

      // 2. La tablette d'un stand ouvert, avec son numéro (X-Stand) : 201,
      //    origine « stand », rattaché au stand. Plus de code (30/11).
      const resStand = await ouvrir({ "X-Stand": numeroStand });
      assert.equal(resStand.status, 201);
      const tablette = await lu(resStand);
      assert.equal(tablette.origine, "stand");
      assert.equal((await ligneDu(tablette.code))?.standId, standId);

      // 3. Le numéro d'aucun stand, celui d'un stand fermé ou archivé : 403 ;
      //    l'ancien en-tête X-Salon-Code seul : un relais du site — rien
      //    d'inscrit au nom d'un stand.
      const avant = await db.select({ n: raw<number>`count(*)::int` }).from(relais);
      assert.equal((await ouvrir({ "X-Stand": numeroInconnu })).status, 403);
      assert.equal((await ouvrir({ "X-Stand": String(standFermeId) })).status, 403);
      assert.equal((await ouvrir({ "X-Stand": String(standArchiveId) })).status, 403);
      // L'ancien en-tête X-Salon-Code ne veut plus rien dire : un relais du
      // site, sans stand (effacé aussitôt, pour garder le plafond plus bas).
      const resAncien = await ouvrir({ "X-Salon-Code": "K7M2QX" });
      assert.equal(resAncien.status, 201);
      const ancien = await lu(resAncien);
      assert.equal(ancien.origine, "site");
      assert.equal((await ligneDu(ancien.code))?.standId, null);
      await db.delete(relais).where(eq(relais.code, ancien.code));
      const apres = await db.select({ n: raw<number>`count(*)::int` }).from(relais);
      assert.equal(apres[0]!.n, avant[0]!.n);

      // 4. Le téléphone lit l'origine du code.
      const consulter = (code: string) =>
        app.request(`/ia/relais/${code.toLowerCase()}`, {
          headers: { "X-Forwarded-For": ipNeuve() },
        });
      const vuSite = await consulter(site.code);
      assert.equal(vuSite.status, 200);
      // `synchro` (02/12) : un relais ouvert sans X-Relais-Seance reste celui
      // d'avant, une photo à la fois.
      assert.deepEqual(
        { ...((await vuSite.json()) as Record<string, unknown>), resteSecondes: 0 },
        { resteSecondes: 0, envois: 0, origine: "site", synchro: false },
      );
      const vuStand = await consulter(tablette.code);
      assert.equal(vuStand.status, 200);
      assert.equal(((await vuStand.json()) as { origine: string }).origine, "stand");

      // 5. Le dépôt d'une photo sur le relais du site, puis la relève par le
      //    jeton et la confirmation : comme au stand.
      const image = await sharp({
        create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 40, b: 60 } },
      })
        .png()
        .toBuffer();
      const formulaire = new FormData();
      formulaire.append("photo", new File([new Uint8Array(image)], "essai.png", { type: "image/png" }));
      const depot = await app.request(`/ia/relais/${site.code}/photo`, {
        method: "POST",
        body: formulaire,
        headers: { "X-Forwarded-For": ipNeuve() },
      });
      assert.equal(depot.status, 200, await depot.clone().text());
      assert.deepEqual(await depot.json(), { ok: true, envois: 1 });
      const deposee = (await ligneDu(site.code))!.photoPath;
      assert.ok(deposee?.startsWith("ia/relais-"));
      const fichier = cheminDisque(deposee)!;
      assert.ok(existsSync(fichier));

      const releve = await app.request("/ia/relais", {
        headers: { "X-Relais-Jeton": site.jeton, "X-Relais-Confirmation": "1" },
      });
      assert.equal(releve.status, 200);
      assert.equal(releve.headers.get("content-type"), "image/jpeg");
      assert.equal(releve.headers.get("x-relais-envoi"), "1");
      const recue = await sharp(Buffer.from(await releve.arrayBuffer())).metadata();
      assert.equal(recue.format, "jpeg");
      // Confirmée : la photo quitte le serveur, le code reste ouvert.
      const confirmation = await app.request("/ia/relais/recue", {
        method: "POST",
        headers: { "X-Relais-Jeton": site.jeton, "Content-Type": "application/json" },
        body: JSON.stringify({ envoi: 1 }),
      });
      assert.equal(confirmation.status, 200);
      assert.deepEqual(await confirmation.json(), { ok: true, autre: false });
      assert.equal((await ligneDu(site.code))!.photoPath, null);
      assert.equal(existsSync(fichier), false);
      const vide = await app.request("/ia/relais", { headers: { "X-Relais-Jeton": site.jeton } });
      assert.equal(vide.status, 204);

      // 6. Le plafond global du site : il reste deux places, la troisième
      //    demande est refusée (429, au format des autres freins). La
      //    tablette, elle, n'y est pas soumise.
      for (let i = 0; i < 2; i++) {
        const res = await ouvrir();
        assert.equal(res.status, 201);
        assert.equal((await lu(res)).origine, "site");
      }
      const refus = await ouvrir();
      assert.equal(refus.status, 429);
      const corpsRefus = (await refus.json()) as Record<string, unknown>;
      assert.deepEqual(Object.keys(corpsRefus), ["error"]);
      assert.equal(typeof corpsRefus.error, "string");
      const tabletteMalgre = await ouvrir({ "X-Stand": numeroStand });
      assert.equal(tabletteMalgre.status, 201);
      assert.equal((await lu(tabletteMalgre)).origine, "stand");
      // Un relais fermé libère sa place.
      const fermeture = await app.request("/ia/relais", {
        method: "DELETE",
        headers: { "X-Relais-Jeton": site.jeton },
      });
      assert.equal(fermeture.status, 200);
      const libere = await ouvrir();
      assert.equal(libere.status, 201);
      assert.equal((await lu(libere)).origine, "site");

      // 7. Un code expiré dit encore son origine (410).
      const expire = await consulter(site.code);
      assert.equal(expire.status, 410);
      assert.equal(((await expire.json()) as { origine: string }).origine, "site");

      // 8. Le frein du site, plus serré que celui des tablettes : une même
      //    adresse IP est arrêtée au septième code du site en dix minutes.
      //    Le plafond global est rendu large ici pour ne pas le confondre.
      const appFrein = new Hono();
      mountRelaisPhotoRoutes(appFrein, { plafondSite: 1_000_000 });
      const memeIp = ipNeuve();
      const statuts: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await appFrein.request("/ia/relais", {
          method: "POST",
          headers: { "X-Forwarded-For": memeIp },
        });
        statuts.push(res.status);
        if (res.status === 201) await lu(res);
      }
      assert.deepEqual(statuts, [201, 201, 201, 201, 201, 201, 429]);
      // Chaque chemin n'use que son frein (relecture du 21/11) : la tablette
      // qui sort par la MÊME adresse ouvre toujours le sien.
      const tabletteMemeIp = await appFrein.request("/ia/relais", {
        method: "POST",
        headers: { "X-Forwarded-For": memeIp, "X-Stand": numeroStand },
      });
      assert.equal(tabletteMemeIp.status, 201);
      assert.equal((await lu(tabletteMemeIp)).origine, "stand");

      // 9. Une page d'un autre site ne peut pas ouvrir de relais « site ».
      const croise = await appFrein.request("/ia/relais", {
        method: "POST",
        headers: { "X-Forwarded-For": ipNeuve(), "Sec-Fetch-Site": "cross-site" },
      });
      assert.equal(croise.status, 403);
    } finally {
      // Tout ce que l'essai a créé : relais (et leurs photos), puis stands.
      if (codesOuverts.length) {
        const lignes = await db
          .select({ photoPath: relais.photoPath })
          .from(relais)
          .where(inArray(relais.code, codesOuverts));
        for (const l of lignes) {
          const chemin = cheminDisque(l.photoPath);
          if (chemin) await rm(chemin, { force: true });
        }
        await db.delete(relais).where(inArray(relais.code, codesOuverts));
      }
      for (const id of [standId, standFermeId, standArchiveId])
        if (id !== null) await db.delete(schema.stands).where(eq(schema.stands.id, id));
      const restes = await db
        .select({ id: schema.stands.id })
        .from(schema.stands)
        .where(eq(schema.stands.nom, marque));
      assert.equal(restes.length, 0);
    }
  },
);

/* ------------------------------------------------------------------------ */
/*  La séance synchronisée (02/12), sur la base locale                       */
/* ------------------------------------------------------------------------ */

test(
  "séance synchronisée : téléphone relié (un seul), lot, dépôt sans doublon, prise, liste, vignettes, retraits, fermeture",
  { skip: !baseLocale && "hors de la base locale du conteneur" },
  async () => {
    const { db, schema } = await import("../src/db/client.js");
    const { eq, inArray } = await import("drizzle-orm");
    const { cheminDisque } = await import("../src/ia.js");
    const relais = schema.aiPhotoRelays;
    const app = new Hono();
    mountRelaisPhotoRoutes(app, { plafondSite: 1_000_000 });
    const codes: string[] = [];
    const ip = () => ({ "X-Forwarded-For": ipNeuve() });
    const image = (couleur: number) =>
      sharp({ create: { width: 80, height: 60, channels: 3, background: { r: couleur, g: 90, b: 40 } } })
        .png()
        .toBuffer();
    const fichiersDu = async (code: string) => {
      const [l] = await db.select({ seance: relais.seance }).from(relais).where(eq(relais.code, code));
      const s = lireSeance(l?.seance);
      return s ? fichiersDeLaSeance(s) : [];
    };

    try {
      // 1. L'écran ouvre un relais À SÉANCE ; le téléphone l'apprend en
      //    vérifiant le code.
      const ouverture = await app.request("/ia/relais", {
        method: "POST",
        headers: { ...ip(), "X-Relais-Seance": "1" },
      });
      assert.equal(ouverture.status, 201);
      const { code, jeton: jetonEcran, synchro } = (await ouverture.json()) as {
        code: string;
        jeton: string;
        synchro: boolean;
      };
      codes.push(code);
      assert.equal(synchro, true);
      const verifie = await app.request(`/ia/relais/${code}`, { headers: ip() });
      assert.equal(((await verifie.json()) as { synchro: boolean }).synchro, true);
      const ecran = { "X-Relais-Jeton": jetonEcran };
      const vueEcran = async () =>
        (await (await app.request("/ia/relais/ecran", { headers: ecran })).json()) as {
          telephone: boolean;
          liste: { cle: string; vignette: boolean }[];
          arrivees: { cle: string; pret: boolean }[];
          retraits: string[];
        };
      const rapporter = async (r: Partial<RapportEcran>) => {
        const res = await app.request("/ia/relais/ecran", {
          method: "POST",
          headers: { ...ecran, "Content-Type": "application/json" },
          body: JSON.stringify({ liste: [], prises: [], refus: [], retraits: [], max: 7, ...r }),
        });
        assert.equal(res.status, 200);
        return (await res.json()) as { telephone: boolean; liste: string[]; manquantes: string[] };
      };

      // 2. Le premier téléphone se relie ; un autre est refusé ; le même, son
      //    jeton en main (page rechargée), retrouve la séance.
      assert.equal((await vueEcran()).telephone, false);
      const lien = await app.request(`/ia/relais/${code}/seance/telephone`, {
        method: "POST",
        headers: ip(),
      });
      assert.equal(lien.status, 200);
      const { jeton: jetonTel } = (await lien.json()) as { jeton: string };
      assert.ok(jetonTel.length >= 40);
      const autre = await app.request(`/ia/relais/${code}/seance/telephone`, {
        method: "POST",
        headers: ip(),
      });
      assert.equal(autre.status, 409);
      assert.equal(((await autre.json()) as { autre: boolean }).autre, true);
      const tel = { "X-Relais-Telephone": jetonTel };
      const retour = await app.request(`/ia/relais/${code}/seance/telephone`, {
        method: "POST",
        headers: { ...ip(), ...tel },
      });
      assert.equal(retour.status, 200);
      assert.equal(((await retour.json()) as { jeton: string }).jeton, jetonTel);
      assert.equal((await vueEcran()).telephone, true);
      // La liste ne se lit pas sans le jeton du téléphone.
      assert.equal((await app.request(`/ia/relais/${code}/seance`, { headers: ip() })).status, 403);
      const vueTel = async () => {
        const res = await app.request(`/ia/relais/${code}/seance`, { headers: { ...ip(), ...tel } });
        assert.equal(res.status, 200);
        return (await res.json()) as {
          photos: { cle: string; origine: string; etat: string; vignette: boolean }[];
          refus: { cle: string; motif: string }[];
        };
      };

      // 3. Deux photos choisies d'un coup : annoncées, puis envoyées une à une ;
      //    la seconde, renvoyée (réponse perdue), ne se double pas.
      const lot = await app.request(`/ia/relais/${code}/seance/lot`, {
        method: "POST",
        headers: { ...ip(), ...tel, "Content-Type": "application/json" },
        body: JSON.stringify({ cles: ["telPhotoA1", "telPhotoB2"] }),
      });
      assert.equal(lot.status, 200);
      assert.deepEqual((await vueEcran()).arrivees, [
        { cle: "telPhotoA1", pret: false },
        { cle: "telPhotoB2", pret: false },
      ]);
      const envoyer = async (cle: string, couleur: number) => {
        const f = new FormData();
        f.append("cle", cle);
        f.append("photo", new File([new Uint8Array(await image(couleur))], "p.png", { type: "image/png" }));
        const res = await app.request(`/ia/relais/${code}/seance/photo`, {
          method: "POST",
          body: f,
          headers: { ...ip(), ...tel },
        });
        assert.equal(res.status, 200, await res.clone().text());
        return (await res.json()) as Record<string, unknown>;
      };
      assert.deepEqual(await envoyer("telPhotoB2", 120), { ok: true });
      assert.deepEqual(await envoyer("telPhotoB2", 120), { ok: true, deja: true });
      const [compte] = await db.select({ envois: relais.envois }).from(relais).where(eq(relais.code, code));
      assert.equal(compte?.envois, 1);
      assert.deepEqual((await vueEcran()).arrivees, [
        { cle: "telPhotoA1", pret: false },
        { cle: "telPhotoB2", pret: true },
      ]);

      // 4. L'écran prend la photo, la range après une photo de son disque, et
      //    dit lesquelles n'ont pas de vignette.
      const prise = await app.request("/ia/relais/ecran/photo/telPhotoB2", { headers: ecran });
      assert.equal(prise.status, 200);
      assert.equal(prise.headers.get("content-type"), "image/jpeg");
      assert.equal((await sharp(Buffer.from(await prise.arrayBuffer())).metadata()).format, "jpeg");
      const avantPrise = await fichiersDu(code);
      assert.equal(avantPrise.length, 2);
      const r1 = await rapporter({ liste: ["ecranDisque01", "telPhotoB2"], prises: ["telPhotoB2"] });
      assert.deepEqual(r1.manquantes, ["ecranDisque01"]);
      // La photo entière a quitté le serveur ; sa vignette reste, pour le téléphone.
      const apresPrise = await fichiersDu(code);
      assert.equal(apresPrise.length, 1);
      assert.ok(apresPrise[0]!.endsWith("-v.jpg"));
      for (const f of avantPrise.filter((x) => !apresPrise.includes(x)))
        assert.equal(existsSync(cheminDisque(f)!), false);
      assert.deepEqual(
        (await vueTel()).photos.map((p) => [p.cle, p.origine, p.etat, p.vignette]),
        [
          ["ecranDisque01", "ecran", "listee", false],
          ["telPhotoB2", "telephone", "listee", true],
          ["telPhotoA1", "telephone", "annoncee", false],
        ],
      );
      const vignetteTel = await app.request(`/ia/relais/${code}/seance/vignette/telPhotoB2`, {
        headers: { ...ip(), ...tel },
      });
      assert.equal(vignetteTel.status, 200);
      assert.equal(
        (await app.request(`/ia/relais/${code}/seance/vignette/telPhotoB2`, { headers: ip() })).status,
        403,
      );

      // 5. L'écran envoie la vignette de sa photo ; le téléphone la voit.
      const petite = await sharp(await image(30)).jpeg().toBuffer();
      const pose = await app.request("/ia/relais/ecran/vignette/ecranDisque01", {
        method: "PUT",
        headers: { ...ecran, "Content-Type": "image/jpeg" },
        body: new Uint8Array(petite),
      });
      assert.equal(pose.status, 200);
      assert.deepEqual(await pose.json(), { ok: true });
      assert.equal((await vueTel()).photos[0]?.vignette, true);

      // 6. La croix du téléphone sur une photo de l'écran : un retrait, que
      //    l'écran fait puis confirme ; ses fichiers partent.
      // La vignette de la photo du téléphone, seule restée après la prise.
      const vignetteB = apresPrise;
      const croix = await app.request(`/ia/relais/${code}/seance/photo/telPhotoB2`, {
        method: "DELETE",
        headers: { ...ip(), ...tel },
      });
      assert.equal(croix.status, 200);
      assert.deepEqual(
        (await vueTel()).photos.map((p) => p.cle),
        ["ecranDisque01", "telPhotoA1"],
      );
      assert.deepEqual((await vueEcran()).retraits, ["telPhotoB2"]);
      await rapporter({ liste: ["ecranDisque01"], retraits: ["telPhotoB2"] });
      assert.deepEqual((await vueEcran()).retraits, []);
      assert.deepEqual((await vueEcran()).liste.map((e) => e.cle), ["ecranDisque01"]);
      for (const f of vignetteB) assert.equal(existsSync(cheminDisque(f)!), false);

      // 7. Une photo retirée pendant qu'elle montait est jetée à l'arrivée.
      const croixAvant = await app.request(`/ia/relais/${code}/seance/photo/telPhotoA1`, {
        method: "DELETE",
        headers: { ...ip(), ...tel },
      });
      assert.equal(croixAvant.status, 200);
      assert.deepEqual(await envoyer("telPhotoA1", 200), { ok: true, retiree: true });
      assert.deepEqual((await vueEcran()).arrivees, []);

      // 8. Une page de téléphone d'avant le 02/12 (sans clé, sans jeton) : sa
      //    photo s'ajoute à la séance, prête à prendre.
      const ancienne = new FormData();
      ancienne.append("photo", new File([new Uint8Array(await image(60))], "a.png", { type: "image/png" }));
      const depotAncien = await app.request(`/ia/relais/${code}/photo`, {
        method: "POST",
        body: ancienne,
        headers: ip(),
      });
      assert.equal(depotAncien.status, 200);
      const arrivees = (await vueEcran()).arrivees;
      assert.equal(arrivees.length, 1);
      assert.equal(arrivees[0]!.pret, true);

      // 9. L'écran ferme : photos et vignettes effacées, le téléphone lit « expiré ».
      const restants = (await fichiersDu(code)).map((f) => cheminDisque(f)!);
      assert.ok(restants.length >= 2);
      assert.ok(restants.every((f) => existsSync(f)));
      const fermeture = await app.request("/ia/relais", { method: "DELETE", headers: ecran });
      assert.equal(fermeture.status, 200);
      assert.ok(restants.every((f) => !existsSync(f)));
      const apres = await app.request(`/ia/relais/${code}/seance`, { headers: { ...ip(), ...tel } });
      assert.equal(apres.status, 410);
    } finally {
      if (codes.length) {
        const lignes = await db
          .select({ seance: relais.seance, photoPath: relais.photoPath })
          .from(relais)
          .where(inArray(relais.code, codes));
        for (const l of lignes) {
          const s = lireSeance(l.seance);
          for (const f of [l.photoPath, ...(s ? fichiersDeLaSeance(s) : [])]) {
            const chemin = cheminDisque(f);
            if (chemin) await rm(chemin, { force: true });
          }
        }
        await db.delete(relais).where(inArray(relais.code, codes));
      }
    }
  },
);
