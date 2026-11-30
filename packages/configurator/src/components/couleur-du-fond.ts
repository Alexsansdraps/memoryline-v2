/// <reference lib="dom" />
/*
 * La couleur du texte qui suit le fond, sur l'affiche à motifs du stand
 * (30/11, A-FAIRE § 0.1 quinquies, « petits défauts du configurateur ») :
 * le blanc par défaut se lisait mal sur les fonds clairs — Crème, Bleu ciel,
 * Neige, Aube rosée.
 *
 * On ne choisit qu'entre les deux couleurs de la charte
 * (COULEURS_TEXTE_AFFICHE) : celle qui contraste le plus avec la teinte
 * moyenne du fond. La teinte se lit dans l'image elle-même, en tout petit
 * (l'API la sert à la largeur demandée) : un fond ajouté au back-office est
 * traité comme les autres, sans réglage à tenir à jour.
 *
 * Seul le CHOIX de la couleur se fait ici. La couleur choisie s'enregistre
 * comme si la cliente l'avait prise elle-même ; l'impression reçoit, comme
 * toujours, la couleur enregistrée.
 */
import { COULEURS_TEXTE_AFFICHE, aLaLargeur } from "@memoryline/types";

/** Largeur de l'image lue : quelques pixels suffisent à une moyenne. */
const LARGEUR_LUE = 24;

const BLANC = COULEURS_TEXTE_AFFICHE.find((c) => c.id === "blanc")?.hex ?? "#FFFFFF";
const FONCE = COULEURS_TEXTE_AFFICHE.find((c) => c.id === "anthracite")?.hex ?? "#2F3436";

/** Composante sRGB (0..255) vers sa valeur linéaire (0..1). */
function lineaire(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Luminance relative (WCAG) d'une couleur « #RRGGBB ». */
function luminanceHex(hex: string): number {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return (
    0.2126 * lineaire((n >> 16) & 255) +
    0.7152 * lineaire((n >> 8) & 255) +
    0.0722 * lineaire(n & 255)
  );
}

/** La couleur de la charte qui contraste le plus avec une luminance de fond. */
export function couleurTextePourLuminance(fond: number): string {
  const contraste = (texte: number) =>
    (Math.max(texte, fond) + 0.05) / (Math.min(texte, fond) + 0.05);
  return contraste(luminanceHex(FONCE)) > contraste(luminanceHex(BLANC)) ? FONCE : BLANC;
}

const dejaLues = new Map<string, Promise<string | null>>();

/**
 * La couleur de texte qui se lit le mieux sur ce fond (adresse complète de
 * l'image). `null` si l'image ne se lit pas : l'appelant ne change rien.
 */
export function couleurTexteSelonLeFond(url: string): Promise<string | null> {
  const deja = dejaLues.get(url);
  if (deja) return deja;
  const lecture = new Promise<string | null>((ok) => {
    if (typeof document === "undefined") return ok(null);
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onerror = () => ok(null);
    image.onload = () => {
      try {
        const l = LARGEUR_LUE;
        const h = Math.max(1, Math.round((l * (image.naturalHeight || 1)) / (image.naturalWidth || 1)));
        const toile = document.createElement("canvas");
        toile.width = l;
        toile.height = h;
        const ctx = toile.getContext("2d", { willReadFrequently: true });
        if (!ctx) return ok(null);
        ctx.drawImage(image, 0, 0, l, h);
        const px = ctx.getImageData(0, 0, l, h).data;
        let somme = 0;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) {
          // Un pixel transparent ne compte pas : il n'est pas imprimé.
          if (px[i + 3]! < 128) continue;
          somme +=
            0.2126 * lineaire(px[i]!) + 0.7152 * lineaire(px[i + 1]!) + 0.0722 * lineaire(px[i + 2]!);
          n++;
        }
        ok(n === 0 ? null : couleurTextePourLuminance(somme / n));
      } catch {
        ok(null);
      }
    };
    image.src = aLaLargeur(url, LARGEUR_LUE) ?? url;
  });
  dejaLues.set(url, lecture);
  return lecture;
}
