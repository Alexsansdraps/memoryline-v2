/// <reference lib="dom" />
import { createSignal, onMount, Show, type JSX } from "solid-js";
import type { PosterConfig } from "@memoryline/types";
import { PUBLIC_API_URL, getCartId } from "../lib/api.ts";
import { lirePanier } from "../lib/api-navigateur.ts";
import AfficheIA, { type AfficheIAProps } from "./AfficheIA.tsx";
import MurDePhotos from "./MurDePhotos.tsx";
import type { RelaisTransmis } from "./RelaisPhoto.tsx";

/**
 * L'affiche « à partir de votre photo », avec son MONTAGE (01/12).
 *
 * Alexandra, 01/12 : « enlever le produit mur de photo pour le mettre dans
 * image à partir de votre photo (si la personne ajoute plusieurs photos ça
 * fait un montage en gros) et max 7 jcrois comme dans mur ».
 *
 * Une photo : l'affiche IA de toujours (AfficheIA.tsx). Plus d'une en tout —
 * choisies d'un coup, ou ajoutées à celle déjà choisie (01/12 au soir : plus
 * de lien « Plusieurs photos ? », « permet juste d'en envoyer plus qu'une ») :
 * la fenêtre du montage (MurDePhotos.tsx, l'ancien mur de photos), ouverte
 * d'emblée avec TOUTES ces photos — au-delà de 7, c'est le montage qui dit
 * que les suivantes n'ont pas été ajoutées. Quand il n'en reste qu'une,
 * « Créer l'affiche avec cette seule photo » la rapporte à l'affiche IA, qui
 * la reçoit comme si le client venait de la choisir. Une seule des deux
 * fenêtres est montée à la fois. Le panier et la caisse ne changent pas : un
 * montage part comme le mur de photos partait (aiPublicId), sur la ligne de
 * cette affiche.
 *
 * 02/12 (Alexandra : « style de l'affiche : il faut en ajouter un avec mur
 * de photos et là ça met direct en mur, les autres ne l'autorisent pas ! »,
 * « max 9 photos », puis « Montage, puis IA sur le tout ») : le montage
 * devient le STYLE « Mur de photos » de l'affiche IA. Le choisir ouvre le
 * montage (jusqu'à 9 photos) ; « Changer de style » y ramène (onStyles,
 * avec la première photo). Les autres styles n'en prennent qu'une :
 * plusieurs photos n'ouvrent plus le montage d'office, l'affiche IA le
 * propose. Le montage composé part ensuite une fois, en entier, à l'IA.
 *
 * Rouverte depuis le panier (`?edit=`), la fiche demande d'abord au serveur si
 * la ligne est un montage (GET /ia/generations/:id, `mur`), puis monte la
 * bonne fenêtre : chacune lit `?edit=` en arrivant.
 */
export default function AffichePhoto(props: AfficheIAProps): JSX.Element {
  const editId = new URLSearchParams(window.location.search).get("edit");
  const [mode, setMode] = createSignal<"ia" | "montage" | null>(editId ? null : "ia");
  const [depart, setDepart] = createSignal<File[]>([]);
  /** La seule photo qui reste d'un montage, rendue à l'affiche IA (01/12 au soir). */
  const [photoDeDepart, setPhotoDeDepart] = createSignal<File | null>(null);
  /**
   * Le relais du téléphone resté ouvert dans la fenêtre qu'on quitte (01/12
   * au soir, de l'affiche photo au montage par une photo du téléphone ; le
   * 01/12, par des photos du disque aussi, et dans l'autre sens par « Créer
   * l'affiche avec cette seule photo ») : l'autre fenêtre le reprend sur le
   * même code au lieu d'en ouvrir un, et le client ne rescanne rien.
   */
  const [relaisDeDepart, setRelaisDeDepart] = createSignal<RelaisTransmis | null>(null);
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
          photoDeDepart={photoDeDepart()}
          relaisDeDepart={relaisDeDepart()}
          onMontage={(fichiers, relais) => {
            oublierLaLigne();
            setPhotoDeDepart(null);
            setRelaisDeDepart(relais ?? null);
            setDepart(fichiers);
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
          relaisDeDepart={relaisDeDepart()}
          ouvrirDEmblee={ouvrirDEmblee()}
          onUnePhoto={(fichier, relais) => {
            oublierLaLigne();
            setDepart([]);
            setRelaisDeDepart(relais ?? null);
            setPhotoDeDepart(fichier);
            setOuvrirDEmblee(true);
            setMode("ia");
          }}
          onStyles={(premiere, relais) => {
            oublierLaLigne();
            setDepart([]);
            setRelaisDeDepart(relais ?? null);
            setPhotoDeDepart(premiere);
            setOuvrirDEmblee(true);
            setMode("ia");
          }}
        />
      </Show>
    </>
  );
}
