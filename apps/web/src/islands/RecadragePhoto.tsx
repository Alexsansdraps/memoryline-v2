/// <reference lib="dom" />
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { t, LANGUE_DEFAUT, type Langue } from "../i18n/utils.ts";

/**
 * Le recadrage de la photo, avant la création de l'affiche IA (30/11,
 * Alexandra : « pouvoir redimensionner l'image envoyée avant de générer
 * l'affiche IA, tu as compris ? »).
 *
 * La photo arrive (disque, glisser-déposer, téléphone par le relais) : au lieu
 * de partir telle quelle, elle s'ouvre ici dans un cadre aux proportions de
 * l'affiche (A, 1 × √2, en portrait ou en paysage selon le sens choisi juste
 * dessous — le cadre le suit). On la fait glisser (souris ou doigt), on zoome
 * (deux doigts, molette ou curseur), on la tourne d'un quart de tour ; elle
 * couvre toujours tout le cadre, jamais de bande vide. « Utiliser cette
 * photo » n'envoie que la partie gardée ; « Photo entière » envoie l'original
 * sans recadrage, comme avant.
 *
 * Tout se fait dans le navigateur : la photo est décodée par
 * `createImageBitmap` avec l'orientation EXIF (une photo de téléphone prise à
 * la verticale arrive debout), la partie gardée est redessinée sur une toile
 * en pleine définition, 2048 px au plus grand côté (la taille que l'API
 * garde, voir COTE_MAX dans lib/ia.ts), puis en JPEG de bonne qualité.
 */

/** Rapport largeur / hauteur d'une affiche A, debout. */
const RAPPORT_PORTRAIT = 1 / Math.SQRT2;

/** Le plus grand côté de la photo recadrée : celui que l'API garde. */
const COTE_SORTIE = 2048;

/**
 * Le zoom s'arrête quand la partie gardée descendrait sous ce nombre de
 * pixels au grand côté : en dessous, l'affiche perdrait en netteté.
 */
const COTE_MINIMUM = 1024;
const ZOOM_PLAFOND = 4;

/** La toile d'aperçu : assez fine pour l'écran, légère à déplacer. */
const COTE_APERCU = 1600;

type Tour = 0 | 1 | 2 | 3;

/** La photo décodée, debout, et ses dimensions. */
type Decodee = { image: CanvasImageSource; width: number; height: number; fermer: () => void };

/**
 * Décode la photo, orientation EXIF comprise (30/11, recadrage avant la
 * création). `createImageBitmap` d'abord ; un navigateur qui refuse l'option
 * `imageOrientation: "from-image"` (Safari un peu ancien, celui d'une tablette
 * de stand) passe par une balise <img>, que les navigateurs actuels dessinent
 * déjà debout. Sans cette seconde voie, la photo partait entière, sans cadre.
 */
async function decoder(fichier: File): Promise<Decodee> {
  if (typeof createImageBitmap === "function") {
    try {
      const b = await createImageBitmap(fichier, { imageOrientation: "from-image" });
      return { image: b, width: b.width, height: b.height, fermer: () => b.close?.() };
    } catch {
      // On essaie la balise <img>.
    }
  }
  const url = URL.createObjectURL(fichier);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("image");
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, fermer: () => img.removeAttribute("src") };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Dessine l'image tournée de `tour` quarts de tour (sens horaire), en 0,0. */
function dessinerTournee(ctx: CanvasRenderingContext2D, image: CanvasImageSource, l: number, h: number, tour: Tour) {
  if (tour === 1) {
    ctx.translate(h, 0);
    ctx.rotate(Math.PI / 2);
  } else if (tour === 2) {
    ctx.translate(l, h);
    ctx.rotate(Math.PI);
  } else if (tour === 3) {
    ctx.translate(0, l);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(image, 0, 0, l, h);
}

/**
 * La partie gardée (x0, y0, lc × hc, en pixels de l'image tournée), redessinée
 * en pleine définition — 2048 px au plus grand côté —, en JPEG. Null si le
 * navigateur n'a pas su produire l'image.
 */
async function partieEnJpeg(
  b: Decodee,
  tour: Tour,
  x0: number,
  y0: number,
  lc: number,
  hc: number,
  r: number,
): Promise<File | null> {
  const k = Math.min(1, COTE_SORTIE / Math.max(lc, hc));
  const sortie = document.createElement("canvas");
  // Le grand côté d'abord, l'autre en découle : 2048 × 1448, pas 1447.
  if (r < 1) {
    sortie.height = Math.max(1, Math.round(hc * k));
    sortie.width = Math.max(1, Math.round(sortie.height * r));
  } else {
    sortie.width = Math.max(1, Math.round(lc * k));
    sortie.height = Math.max(1, Math.round(sortie.width / r));
  }
  const ctx = sortie.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sortie.width, sortie.height);
  ctx.imageSmoothingQuality = "high";
  ctx.scale(sortie.width / lc, sortie.height / hc);
  ctx.translate(-x0, -y0);
  dessinerTournee(ctx, b.image, b.width, b.height, tour);
  const blob = await new Promise<Blob | null>((fin) => sortie.toBlob(fin, "image/jpeg", 0.92));
  if (!blob || !blob.size) return null;
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

/**
 * Le recadrage automatique (03/12, Alexandra : « simplifier à mort, les gens
 * se perdent ») : la plus grande partie de la photo aux proportions de
 * l'affiche, centrée — ce que le cadre montre à son ouverture, sans geste.
 * « Créer mon affiche » l'envoie quand personne n'a ouvert « Ajuster ».
 * Null si la photo ne se décode pas : elle part alors entière, comme avant.
 */
export async function recadrerAuCentre(fichier: File, sens: "portrait" | "paysage"): Promise<File | null> {
  let b: Decodee;
  try {
    b = await decoder(fichier);
  } catch {
    return null;
  }
  try {
    const r = sens === "paysage" ? 1 / RAPPORT_PORTRAIT : RAPPORT_PORTRAIT;
    let lc = b.width;
    let hc = lc / r;
    if (hc > b.height) {
      hc = b.height;
      lc = hc * r;
    }
    return await partieEnJpeg(b, 0, (b.width - lc) / 2, (b.height - hc) / 2, lc, hc, r);
  } catch {
    return null;
  } finally {
    b.fermer();
  }
}

/**
 * Le cadrage choisi à l'étape 1 de l'affiche IA (08/12, Alexandra : « il faut
 * permettre le cadrage avant la génération quand on a une image IA seule »,
 * « déplacer ou zoomer l'affiche doit être étape 1 en fait ») : la partie de
 * la photo que montre l'aperçu, aux proportions de l'affiche. x, y : son
 * centre, en fractions de la photo ; zoom 1 : la plus grande partie qui tient
 * dans la photo (celle de recadrerAuCentre), 2 : deux fois moins large. Mêmes
 * formules que visibleALUn (lib/ia.ts). Null si la photo ne se décode pas :
 * elle part alors entière, comme avant.
 */
export async function recadrerSelonLeCadrage(
  fichier: File,
  sens: "portrait" | "paysage",
  cadrage: { x: number; y: number; zoom: number },
): Promise<File | null> {
  let b: Decodee;
  try {
    b = await decoder(fichier);
  } catch {
    return null;
  }
  try {
    const r = sens === "paysage" ? 1 / RAPPORT_PORTRAIT : RAPPORT_PORTRAIT;
    let lc = b.width;
    let hc = lc / r;
    if (hc > b.height) {
      hc = b.height;
      lc = hc * r;
    }
    const zoom = Number.isFinite(cadrage.zoom) ? Math.max(1, cadrage.zoom) : 1;
    lc /= zoom;
    hc /= zoom;
    const x0 = Math.min(b.width - lc, Math.max(0, cadrage.x * b.width - lc / 2));
    const y0 = Math.min(b.height - hc, Math.max(0, cadrage.y * b.height - hc / 2));
    return await partieEnJpeg(b, 0, x0, y0, lc, hc, r);
  } catch {
    return null;
  } finally {
    b.fermer();
  }
}

/**
 * Le cadrage d'une case du mur de photos (30/11, Alexandra : « vas y mur de
 * photos c bien fais ») : la partie gardée en fractions de la photo déjà
 * tournée de `tour` quarts de tour (sens horaire) — ce que POST /ia/mur attend.
 */
export interface CadrageRendu {
  x: number;
  y: number;
  l: number;
  h: number;
  tour: Tour;
}

export default function RecadragePhoto(props: {
  fichier: File;
  sens: "portrait" | "paysage";
  langue?: Langue;
  /**
   * Mur de photos (30/11) : la proportion (largeur / hauteur) de la case à
   * remplir ; elle remplace celle de l'affiche que donne `sens`.
   */
  rapport?: number;
  /**
   * Mur de photos (30/11) : rendre le cadrage en fractions au lieu d'une
   * nouvelle photo. La photo, déjà envoyée une fois, ne repart pas ; « Photo
   * entière » n'a pas de sens dans une case, il disparaît.
   */
  onCadrage?: (c: CadrageRendu) => void;
  /** Mur de photos (30/11) : le cadrage déjà choisi, repris à la réouverture. */
  initial?: CadrageRendu | null;
  /** `entiere` : la personne a gardé la photo telle quelle. */
  onValider?: (fichier: File, entiere: boolean) => void;
  /**
   * L'ajustement de l'affiche photo (03/12, Alexandra : « Utiliser cette
   * photo » retiré, « Créer mon affiche » fait le découpage, l'envoi et la
   * création d'un seul appui) : plus de bouton qui valide le cadre ni de
   * phrase d'aide ; la fenêtre reçoit de quoi découper la partie montrée au
   * moment où elle en a besoin. « Photo entière » reste (onValider).
   */
  sansValider?: boolean;
  /** Donné une fois : découpe la partie montrée dans le cadre (null : pas d'image). */
  relier?: (decouper: () => Promise<File | null>) => void;
  /**
   * L'aperçu de l'affiche photo suit le cadre EN DIRECT (03/12, Alexandra :
   * « ça se met pas à jour à gauche si je déplace l'image à droite », « avec
   * la main ») : la partie montrée, en fractions de la photo tournée, à
   * chaque geste — main, pincement, molette, zoom, quart de tour ; null tant
   * que l'image n'est pas décodée, et quand le cadre se ferme.
   */
  onCadrageVu?: (c: CadrageRendu | null) => void;
  /**
   * Refermer sans rien changer (30/11) : seulement quand le cadre a été rouvert
   * par « Recadrer la photo » sur une photo déjà envoyée. Un clic de trop ne
   * doit pas obliger à renvoyer la photo, ni retirer l'affiche montrée.
   */
  onAnnuler?: () => void;
}) {
  const tr = t(props.langue ?? LANGUE_DEFAUT);
  const [image, setImage] = createSignal<Decodee | null>(null);
  const [tour, setTour] = createSignal<Tour>(0);
  const [zoom, setZoom] = createSignal(1);
  /** Le centre du cadre, en fraction de l'image tournée (0 à 1). */
  const [centre, setCentre] = createSignal({ u: 0.5, v: 0.5 });
  const [largeurDispo, setLargeurDispo] = createSignal(0);
  const [hauteurEcran, setHauteurEcran] = createSignal(typeof window === "undefined" ? 800 : window.innerHeight);
  const [preparation, setPreparation] = createSignal(false);

  let boite: HTMLDivElement | undefined;
  let initialEnAttente: CadrageRendu | null = null;
  let cadre: HTMLDivElement | undefined;
  let toile: HTMLCanvasElement | undefined;

  // Décodage, orientation EXIF comprise. Un format que le navigateur ne sait
  // pas lire part sans recadrage : `envoyerPhoto` dira s'il passe.
  createEffect(
    on(
      () => props.fichier,
      (fichier) => {
        let annule = false;
        setImage(null);
        setTour(0);
        setZoom(1);
        setCentre({ u: 0.5, v: 0.5 });
        decoder(fichier)
          .then((b) => {
            if (annule) b.fermer();
            else {
              // Mur de photos (30/11) : le quart de tour déjà choisi d'abord,
              // le zoom et le centre une fois les dimensions connues.
              const ini = props.initial;
              if (ini) {
                setTour(ini.tour);
                initialEnAttente = ini;
              }
              setImage(b);
              // Le cadre ET ses boutons en vue, sur la tablette comme sur le
              // téléphone : « Utiliser cette photo » ne doit pas rester sous le bord.
              requestAnimationFrame(() => boite?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
            }
          })
          .catch(() => {
            if (annule) return;
            // Mur de photos (30/11) : la case garde la photo centrée.
            if (props.onCadrage) props.onAnnuler?.();
            else props.onValider?.(fichier, true);
          });
        onCleanup(() => {
          annule = true;
          image()?.fermer();
        });
      },
    ),
  );

  onMount(() => {
    const mesurer = () => {
      setLargeurDispo(boite?.clientWidth ?? 0);
      setHauteurEcran(window.innerHeight);
    };
    mesurer();
    const obs = new ResizeObserver(mesurer);
    if (boite) obs.observe(boite);
    window.addEventListener("resize", mesurer);
    onCleanup(() => {
      obs.disconnect();
      window.removeEventListener("resize", mesurer);
    });
  });

  /** Dimensions de l'image tournée, en pixels d'origine. */
  const dims = createMemo(() => {
    const b = image();
    if (!b) return null;
    return tour() % 2 ? { l: b.height, h: b.width } : { l: b.width, h: b.height };
  });

  /** Le cadre à l'écran : la largeur dispo, sans dépasser la moitié de la hauteur de l'écran. */
  /** Largeur / hauteur du cadre : la case du mur (30/11), sinon l'affiche. */
  const rapportCadre = () =>
    props.rapport && props.rapport > 0 ? props.rapport : props.sens === "paysage" ? 1 / RAPPORT_PORTRAIT : RAPPORT_PORTRAIT;

  const taille = createMemo(() => {
    const r = rapportCadre();
    const hMax = Math.max(220, Math.min(hauteurEcran() * 0.5, 640));
    let l = largeurDispo() || 320;
    let h = l / r;
    if (h > hMax) {
      h = hMax;
      l = h * r;
    }
    return { l: Math.round(l), h: Math.round(h) };
  });

  /** L'échelle (écran / pixels d'origine) où l'image couvre juste le cadre. */
  const echelleCouverture = () => {
    const d = dims();
    if (!d) return 1;
    const c = taille();
    return Math.max(c.l / d.l, c.h / d.h);
  };

  /** Zoom maximal : la partie gardée garde au moins COTE_MINIMUM px au grand côté. */
  const zoomMax = createMemo(() => {
    const c = taille();
    const grandCote = Math.max(c.l, c.h) / echelleCouverture();
    // Une case du mur de photos (onCadrage) n'est qu'une partie de l'affiche :
    // 400 px y suffisent, sinon le zoom était bridé à ×1,17 (30/11, Alexandra :
    // « ils peuvent ajuster leur photo dans chaque canva aussi »).
    // 03/12 (Alexandra : « zoom marche pas ») : 1 024 px bridaient le zoom
    // dès qu'une photo de téléphone était déjà réduite — il était même tout
    // bloqué sous 1 024 px. L'IA redessine toute l'image : 400 px suffisent,
    // comme pour une case du mur.
    const minimum = props.onCadrage ? 400 : Math.min(COTE_MINIMUM, 400);
    return Math.max(1, Math.min(ZOOM_PLAFOND, grandCote / minimum));
  });

  /** Garde le centre là où l'image couvre tout le cadre. */
  function borner(u: number, v: number, z = zoom()) {
    const d = dims();
    if (!d) return { u, v };
    const s = echelleCouverture() * z;
    const c = taille();
    const du = c.l / (2 * d.l * s);
    const dv = c.h / (2 * d.h * s);
    return {
      u: Math.min(1 - du, Math.max(du, u)),
      v: Math.min(1 - dv, Math.max(dv, v)),
    };
  }

  function zoomer(z: number) {
    const nz = Math.min(zoomMax(), Math.max(1, z));
    setZoom(nz);
    const c = centre();
    setCentre(borner(c.u, c.v, nz));
  }

  function deplacer(dx: number, dy: number) {
    const d = dims();
    if (!d) return;
    const s = echelleCouverture() * zoom();
    const c = centre();
    setCentre(borner(c.u - dx / (d.l * s), c.v - dy / (d.h * s)));
  }

  // Le cadrage repris (mur de photos, 30/11) : la partie gardée redevient
  // celle qu'on voit dans le cadre.
  createEffect(
    on([dims, taille], () => {
      const ini = initialEnAttente;
      const d = dims();
      if (!ini || !d || !largeurDispo()) return;
      initialEnAttente = null;
      const lc = ini.l * d.l;
      const z = lc > 0 ? taille().l / (lc * echelleCouverture()) : 1;
      const nz = Math.min(zoomMax(), Math.max(1, z));
      setZoom(nz);
      setCentre(borner(ini.x + ini.l / 2, ini.y + ini.h / 2, nz));
    }),
  );

  // Le cadre change (sens de l'affiche, largeur, rotation) : le zoom et le
  // centre restent valables, ramenés dans les bornes.
  createEffect(
    on([taille, dims], () => {
      if (zoom() > zoomMax()) setZoom(zoomMax());
      const c = centre();
      setCentre(borner(c.u, c.v));
    }),
  );

  // L'aperçu tourné, redessiné à chaque quart de tour.
  createEffect(() => {
    const b = image();
    const d = dims();
    if (!b || !d || !toile) return;
    const k = Math.min(1, COTE_APERCU / Math.max(d.l, d.h));
    toile.width = Math.max(1, Math.round(d.l * k));
    toile.height = Math.max(1, Math.round(d.h * k));
    const ctx = toile.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(k, k);
    dessinerTournee(ctx, b.image, b.width, b.height, tour());
  });

  /** Place et taille de l'image dans le cadre, en px d'écran. */
  const placement = createMemo(() => {
    const d = dims();
    if (!d) return null;
    const s = echelleCouverture() * zoom();
    const c = taille();
    const { u, v } = centre();
    return { l: d.l * s, h: d.h * s, x: c.l / 2 - u * d.l * s, y: c.h / 2 - v * d.h * s };
  });

  // Gestes : un doigt (ou la souris) déplace, deux doigts zooment.
  const pointeurs = new Map<number, { x: number; y: number }>();
  let pince: { ecart: number; zoom: number } | null = null;
  const ecart = () => {
    const [a, b] = [...pointeurs.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  /*
   * Au doigt, les événements tactiles (touchstart/touchmove) et non plus les
   * pointeurs (03/12, Alexandra : « le zoom et recadrage marche plus sur les
   * tablettes »). Sur la tablette (Safari d'iPad surtout), le cadre est dans
   * le corps défilant de la fenêtre plein écran : le navigateur pouvait y
   * reprendre le geste pour lui (défilement, zoom de la page) malgré
   * `touch-none`, en annulant le pointeur (pointercancel /
   * lostpointercapture) — la photo ne bougeait plus, le pincement ne zoomait
   * plus. Un touchstart/touchmove NON passif dont on empêche l'action par
   * défaut garde le geste au cadre partout, Safari ancien compris. La souris
   * et le stylet gardent les pointeurs.
   */
  const ecranTactile = typeof window !== "undefined" && "ontouchstart" in window;
  let doigts = new Map<number, { x: number; y: number }>();
  let pinceDoigts: { ecart: number; zoom: number } | null = null;
  const lireDoigts = (e: TouchEvent) => {
    const m = new Map<number, { x: number; y: number }>();
    for (const t of Array.from(e.touches)) m.set(t.identifier, { x: t.clientX, y: t.clientY });
    return m;
  };
  const ecartDoigts = (m: Map<number, { x: number; y: number }>) => {
    const [a, b] = [...m.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  /** Un doigt posé ou levé : on repart des doigts présents (le pincement aussi). */
  function doigtsChangent(e: TouchEvent) {
    doigts = lireDoigts(e);
    pinceDoigts = doigts.size >= 2 ? { ecart: ecartDoigts(doigts), zoom: zoom() } : null;
  }
  function toucheDebut(e: TouchEvent) {
    if (!image()) return;
    if (e.cancelable) e.preventDefault();
    doigtsChangent(e);
  }
  function toucheMouvement(e: TouchEvent) {
    if (!image() || !doigts.size) return;
    if (e.cancelable) e.preventDefault();
    const apres = lireDoigts(e);
    // Le déplacement : celui des doigts déjà là (leur milieu à deux).
    const communs = [...apres.keys()].filter((id) => doigts.has(id)).slice(0, 2);
    if (communs.length) {
      let dx = 0;
      let dy = 0;
      for (const id of communs) {
        dx += apres.get(id)!.x - doigts.get(id)!.x;
        dy += apres.get(id)!.y - doigts.get(id)!.y;
      }
      if (pinceDoigts && apres.size >= 2) {
        const ec = ecartDoigts(apres);
        if (pinceDoigts.ecart > 0 && ec > 0) zoomer((pinceDoigts.zoom * ec) / pinceDoigts.ecart);
      }
      deplacer(dx / communs.length, dy / communs.length);
    }
    doigts = apres;
  }
  function toucheFin(e: TouchEvent) {
    doigtsChangent(e);
  }

  function auContact(e: PointerEvent) {
    // Au doigt, les événements tactiles s'en chargent (voir plus haut).
    if (e.pointerType === "touch" && ecranTactile) return;
    // La souris : le bouton gauche seulement (le droit ouvre son menu).
    if (!image() || (e.pointerType === "mouse" && e.button !== 0)) return;
    cadre?.setPointerCapture?.(e.pointerId);
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointeurs.size === 2) pince = { ecart: ecart(), zoom: zoom() };
  }
  function auMouvement(e: PointerEvent) {
    const avant = pointeurs.get(e.pointerId);
    if (!avant) return;
    e.preventDefault();
    if (pointeurs.size >= 2 && pince) {
      const centreAvant = [...pointeurs.values()];
      pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pince.ecart > 0) zoomer((pince.zoom * ecart()) / pince.ecart);
      // Le milieu des deux doigts entraîne aussi la photo.
      const apres = [...pointeurs.values()];
      const mx = (apres[0]!.x + apres[1]!.x - centreAvant[0]!.x - centreAvant[1]!.x) / 2;
      const my = (apres[0]!.y + apres[1]!.y - centreAvant[0]!.y - centreAvant[1]!.y) / 2;
      deplacer(mx, my);
      return;
    }
    pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    deplacer(e.clientX - avant.x, e.clientY - avant.y);
  }
  function auDepart(e: PointerEvent) {
    pointeurs.delete(e.pointerId);
    if (pointeurs.size < 2) pince = null;
  }

  onMount(() => {
    // La molette zoome (ordinateur). Écouteur non passif : sans quoi la
    // fenêtre défilerait en même temps.
    const molette = (e: WheelEvent) => {
      if (!image()) return;
      e.preventDefault();
      zoomer(zoom() * Math.exp(-e.deltaY * 0.0015));
    };
    cadre?.addEventListener("wheel", molette, { passive: false });
    // Safari (iPhone, iPad) : le pincement sur le cadre ne doit pas zoomer
    // la page entière (30/11) ; `touch-none` ne suffit pas partout.
    const geste = (e: Event) => e.preventDefault();
    cadre?.addEventListener("gesturestart", geste);
    cadre?.addEventListener("gesturechange", geste);
    // Non passifs : sans quoi preventDefault est ignoré (voir toucheDebut).
    cadre?.addEventListener("touchstart", toucheDebut, { passive: false });
    cadre?.addEventListener("touchmove", toucheMouvement, { passive: false });
    cadre?.addEventListener("touchend", toucheFin);
    cadre?.addEventListener("touchcancel", toucheFin);
    onCleanup(() => {
      cadre?.removeEventListener("touchstart", toucheDebut);
      cadre?.removeEventListener("touchmove", toucheMouvement);
      cadre?.removeEventListener("touchend", toucheFin);
      cadre?.removeEventListener("touchcancel", toucheFin);
      cadre?.removeEventListener("wheel", molette);
      cadre?.removeEventListener("gesturestart", geste);
      cadre?.removeEventListener("gesturechange", geste);
    });
  });

  function auClavier(e: KeyboardEvent) {
    const pas = e.shiftKey ? 40 : 12;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => deplacer(pas, 0),
      ArrowRight: () => deplacer(-pas, 0),
      ArrowUp: () => deplacer(0, pas),
      ArrowDown: () => deplacer(0, -pas),
      "+": () => zoomer(zoom() * 1.1),
      "=": () => zoomer(zoom() * 1.1),
      "-": () => zoomer(zoom() / 1.1),
    };
    const a = actions[e.key];
    if (a) {
      e.preventDefault();
      a();
    }
  }

  function pivoter() {
    setTour(((tour() + 1) % 4) as Tour);
    setZoom(1);
    setCentre({ u: 0.5, v: 0.5 });
  }

  function recommencer() {
    setTour(0);
    setZoom(1);
    setCentre({ u: 0.5, v: 0.5 });
  }

  /** La partie gardée, en pixels de l'image tournée ; null sans image. */
  function partieGardee() {
    const d = dims();
    const p = placement();
    if (!d || !p) return null;
    const s = echelleCouverture() * zoom();
    const c = taille();
    // Le cadre, en pixels de l'image tournée. Le cadre à l'écran est
    // arrondi au pixel : la partie gardée reprend la proportion EXACTE de
    // l'affiche autour du même centre, sans sortir de l'image.
    const r = rapportCadre();
    const xc = (c.l / 2 - p.x) / s;
    const yc = (c.h / 2 - p.y) / s;
    // Depuis le grand côté du cadre : l'arrondi y pèse le moins.
    let hc = r < 1 ? c.h / s : c.l / s / r;
    let lc = hc * r;
    if (lc > d.l) {
      lc = d.l;
      hc = lc / r;
    }
    if (hc > d.h) {
      hc = d.h;
      lc = hc * r;
    }
    const x0 = Math.min(d.l - lc, Math.max(0, xc - lc / 2));
    const y0 = Math.min(d.h - hc, Math.max(0, yc - hc / 2));
    return { d, r, x0, y0, lc, hc };
  }

  // La partie montrée, dite à chaque geste (onCadrageVu) : la même que la
  // découpe (partieGardee), en fractions comme pour le mur.
  createEffect(() => {
    if (!props.onCadrageVu) return;
    const g = partieGardee();
    props.onCadrageVu(
      g ? { x: g.x0 / g.d.l, y: g.y0 / g.d.h, l: g.lc / g.d.l, h: g.hc / g.d.h, tour: tour() } : null,
    );
  });
  onCleanup(() => props.onCadrageVu?.(null));

  /**
   * La partie montrée dans le cadre, en JPEG (03/12, `relier`) : null tant que
   * l'image n'est pas décodée, ou si le navigateur échoue — la fenêtre envoie
   * alors la photo entière, comme avant.
   */
  async function decouper(): Promise<File | null> {
    const b = image();
    const g = partieGardee();
    if (!b || !g) return null;
    try {
      return await partieEnJpeg(b, tour(), g.x0, g.y0, g.lc, g.hc, g.r);
    } catch {
      return null;
    }
  }
  props.relier?.(decouper);

  /** La partie gardée, en pleine définition, en JPEG. */
  async function utiliser() {
    const b = image();
    const g = partieGardee();
    if (!b || !g) return;
    setPreparation(true);
    try {
      // Mur de photos (30/11) : le cadrage seul, en fractions de la photo tournée.
      if (props.onCadrage) {
        props.onCadrage({ x: g.x0 / g.d.l, y: g.y0 / g.d.h, l: g.lc / g.d.l, h: g.hc / g.d.h, tour: tour() });
        return;
      }
      const f = await partieEnJpeg(b, tour(), g.x0, g.y0, g.lc, g.hc, g.r);
      if (!f) throw new Error("toile");
      props.onValider?.(f, false);
    } catch {
      // Le navigateur n'a pas su produire l'image : la photo part entière.
      props.onValider?.(props.fichier, true);
    } finally {
      setPreparation(false);
    }
  }

  const SECONDAIRE =
    "inline-flex min-h-10 items-center justify-center border border-ink/30 px-4 py-2 text-sm font-medium transition-colors hover:border-ink disabled:opacity-60";

  return (
    <div class="mt-4" ref={boite}>
      <Show when={!props.sansValider}>
        <p class="text-sm text-ink-soft">{tr("ia.recadrage.aide")}</p>
      </Show>
      <div
        ref={cadre}
        role="group"
        tabindex="0"
        aria-label={tr("ia.recadrage.cadre")}
        data-recadrage-cadre
        onPointerDown={auContact}
        onPointerMove={auMouvement}
        onPointerUp={auDepart}
        onPointerCancel={auDepart}
        onLostPointerCapture={auDepart}
        onKeyDown={auClavier}
        class="relative mx-auto mt-2 cursor-grab touch-none select-none overflow-hidden bg-ink/10 outline-offset-2 active:cursor-grabbing"
        style={{ width: `${taille().l}px`, height: `${taille().h}px` }}
      >
        <canvas
          ref={toile}
          aria-hidden="true"
          class="pointer-events-none absolute left-0 top-0 max-w-none"
          style={
            placement()
              ? {
                  width: `${placement()!.l}px`,
                  height: `${placement()!.h}px`,
                  transform: `translate(${placement()!.x}px, ${placement()!.y}px)`,
                }
              : { visibility: "hidden" }
          }
        />
        {/* Les tiers, discrets : une aide au cadrage, rien de plus. */}
        <div aria-hidden="true" class="pointer-events-none absolute inset-0 border border-paper/70">
          <div class="absolute inset-y-0 left-1/3 w-px bg-paper/35" />
          <div class="absolute inset-y-0 left-2/3 w-px bg-paper/35" />
          <div class="absolute inset-x-0 top-1/3 h-px bg-paper/35" />
          <div class="absolute inset-x-0 top-2/3 h-px bg-paper/35" />
        </div>
      </div>

      <div class="mt-3 flex items-center gap-3">
        <label class="flex min-w-0 flex-1 items-center gap-2 text-sm">
          <span class="shrink-0">{tr("ia.recadrage.zoom")}</span>
          <input
            type="range"
            min="1"
            max={zoomMax()}
            step="0.01"
            value={zoom()}
            disabled={!image() || zoomMax() <= 1}
            onInput={(e) => zoomer(Number(e.currentTarget.value))}
            class="min-w-0 flex-1 accent-ink"
          />
        </label>
        <button type="button" class={SECONDAIRE} disabled={!image()} onClick={pivoter} aria-label={tr("ia.recadrage.pivoter")}>
          <span aria-hidden="true" class="text-base leading-none">⟳</span>
          <span class="ml-1.5">90°</span>
        </button>
      </div>

      <div class="mt-4 flex flex-wrap items-center gap-3">
        <Show when={!props.sansValider}>
          <button
            type="button"
            disabled={!image() || preparation()}
            onClick={() => void utiliser()}
            class="rounded-full bg-ink px-8 py-3 text-paper font-medium hover:bg-ink/85 transition-colors disabled:opacity-60"
          >
            {props.onCadrage ? tr("mur.recadrage.valider") : tr("ia.recadrage.utiliser")}
          </button>
        </Show>
        {/* Plus de « Photo entière » (03/12, Alexandra : « enlève le bouton
            photo entière ») : la photo se cadre, c'est tout. */}
        {/* Écart toléré (30/11) : le bornage au chargement peut laisser le
            centre à 0,49999999…, et le bouton s'affichait sans aucun geste. */}
        <Show
          when={
            tour() !== 0 || zoom() > 1.0001 || Math.abs(centre().u - 0.5) > 1e-4 || Math.abs(centre().v - 0.5) > 1e-4
          }
        >
          <button
            type="button"
            onClick={recommencer}
            class="text-sm text-ink-soft underline underline-offset-4 hover:text-terracotta transition-colors"
          >
            {tr("ia.recadrage.recommencer")}
          </button>
        </Show>
        <Show when={props.onAnnuler}>
          <button
            type="button"
            disabled={preparation()}
            onClick={() => props.onAnnuler?.()}
            class="text-sm text-ink-soft underline underline-offset-4 hover:text-terracotta transition-colors disabled:opacity-60"
          >
            {tr("ia.recadrage.annuler")}
          </button>
        </Show>
      </div>
    </div>
  );
}
