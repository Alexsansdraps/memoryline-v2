/// <reference lib="dom" />
import { createSignal, onMount, Show, type JSX } from "solid-js";
import type { PosterConfig } from "@memoryline/types";
import { PUBLIC_API_URL, getCartId } from "../lib/api.ts";
import { lirePanier } from "../lib/api-navigateur.ts";
import AfficheIA, { type AfficheIAProps } from "./AfficheIA.tsx";
import MurDePhotos from "./MurDePhotos.tsx";

/** Au plus 7 photos dans un montage, comme le plus grand modèle (mur-photos-modeles.ts). */
const PHOTOS_MONTAGE_MAX = 7;

/**
 * L'affiche « à partir de votre photo », avec son MONTAGE (01/12).
 *
 * Alexandra, 01/12 : « enlever le produit mur de photo pour le mettre dans
 * image à partir de votre photo (si la personne ajoute plusieurs photos ça
 * fait un montage en gros) et max 7 jcrois comme dans mur ».
 *
 * Une photo : l'affiche IA de toujours (AfficheIA.tsx). Plusieurs photos
 * choisies d'un coup, ou le lien « Plusieurs photos ? » : la fenêtre du
 * montage (MurDePhotos.tsx, l'ancien mur de photos), ouverte d'emblée avec
 * ces photos ; son lien « Une seule photo ? » ramène à l'affiche IA. Une seule
 * des deux fenêtres est montée à la fois. Le panier et la caisse ne changent
 * pas : un montage part comme le mur de photos partait (aiPublicId), sur la
 * ligne de cette affiche.
 *
 * Rouverte depuis le panier (`?edit=`), la fiche demande d'abord au serveur si
 * la ligne est un montage (GET /ia/generations/:id, `mur`), puis monte la
 * bonne fenêtre : chacune lit `?edit=` en arrivant.
 */
export default function AffichePhoto(props: AfficheIAProps): JSX.Element {
  const editId = new URLSearchParams(window.location.search).get("edit");
  const [mode, setMode] = createSignal<"ia" | "montage" | null>(editId ? null : "ia");
  const [depart, setDepart] = createSignal<File[]>([]);
  const [ouvrirDEmblee, setOuvrirDEmblee] = createSignal(false);

  onMount(async () => {
    if (!editId) return;
    let montage = false;
    try {
      type LignePanier = { id: number; config?: PosterConfig | null };
      const panier = await lirePanier<{ status?: string | null; items: LignePanier[] }>(getCartId());
      const id = panier?.items.find((i) => String(i.id) === editId)?.config?.aiPublicId;
      if (id) {
        const r = await fetch(`${PUBLIC_API_URL}/ia/generations/${encodeURIComponent(id)}`);
        if (r.ok) montage = ((await r.json()) as { mur?: boolean }).mur === true;
      }
    } catch {
      // Panier ou serveur injoignable : l'affiche IA, comme avant le 01/12.
    }
    setMode(montage ? "montage" : "ia");
  });

  /**
   * Passée d'une fenêtre à l'autre, la fiche oublie la ligne du panier
   * qu'elle rouvrait : l'autre fenêtre ne la relit pas comme la sienne (une
   * affiche IA n'est pas un montage). La nouvelle création s'ajoute au panier.
   */
  function oublierLaLigne() {
    const u = new URL(window.location.href);
    if (!u.searchParams.has("edit")) return;
    u.searchParams.delete("edit");
    history.replaceState(history.state, "", u);
  }

  return (
    <>
      <Show when={mode() === "ia"}>
        <AfficheIA
          {...props}
          montage
          ouvrirDEmblee={ouvrirDEmblee()}
          onMontage={(fichiers) => {
            oublierLaLigne();
            setDepart(fichiers.slice(0, PHOTOS_MONTAGE_MAX));
            setOuvrirDEmblee(true);
            setMode("montage");
          }}
        />
      </Show>
      <Show when={mode() === "montage"}>
        <MurDePhotos
          langue={props.langue}
          product={props.product}
          formats={props.formats}
          sansPrix={props.sansPrix}
          stand={props.stand}
          photosDeDepart={depart()}
          ouvrirDEmblee={ouvrirDEmblee()}
          onUnePhoto={() => {
            oublierLaLigne();
            setDepart([]);
            setOuvrirDEmblee(true);
            setMode("ia");
          }}
        />
      </Show>
    </>
  );
}
