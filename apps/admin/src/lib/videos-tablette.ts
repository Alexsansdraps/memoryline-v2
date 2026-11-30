/**
 * Les gestes de la section « Vidéos de la tablette » de BO › Ventes stand
 * (30/11). Alexandra : « tu peux proposer à margaux des petites vidéos à
 * mettre (sans son) avec comme un tuto tu vois, pour que les gens regardent
 * avant et quand ils touchent la tablette ça se stoppe. Ca se remet au bout
 * de 10 mn ».
 *
 * Faits côté serveur par la page (ventes-salon.astro), comme ses autres
 * formulaires. Seul le DÉPÔT d'une vidéo part du navigateur, directement vers
 * l'API (60 Mo ne transitent pas par la page) : composants/VideosTablette.astro.
 */
import type { adminApi } from "./api.ts";

export const ACTIONS_VIDEOS = [
  "video_ordre",
  "video_toggle",
  "video_archiver",
  "video_restaurer",
  "video_reglages",
] as const;

type Api = ReturnType<typeof adminApi>;

/** Fait le geste, et rend la phrase à afficher en haut de la page. */
export async function faireActionVideo(
  action: string,
  champs: FormData,
  api: Api,
): Promise<string> {
  const texte = (nom: string) => String(champs.get(nom) ?? "").trim();
  const id = Number(texte("id"));
  const nom = texte("libelle") || "La vidéo";
  const avecId = () => {
    if (!Number.isInteger(id) || id <= 0) throw new Error("Vidéo introuvable. Rechargez la page.");
    return id;
  };
  switch (action) {
    case "video_ordre": {
      const ids = texte("ordre")
        .split(",")
        .map(Number)
        .filter((x) => Number.isInteger(x) && x > 0);
      await api.ordreVideosTablette(ids);
      return "Ordre enregistré : les vidéos passent dans cet ordre sur la tablette.";
    }
    case "video_toggle": {
      const v = await api.basculerVideoTablette(avecId());
      return v.active
        ? `« ${nom} » est allumée : elle passe sur la tablette.`
        : `« ${nom} » est éteinte : elle reste ici, mais ne passe plus sur la tablette.`;
    }
    case "video_archiver":
      await api.archiverVideoTablette(avecId(), true);
      return `« ${nom} » est archivée. Vous pouvez la restaurer plus bas.`;
    case "video_restaurer":
      await api.archiverVideoTablette(avecId(), false);
      return `« ${nom} » est restaurée, éteinte, en fin de liste : allumez-la pour qu'elle passe.`;
    case "video_reglages": {
      const { reglages } = await api.reglagesVeilleTablette({
        actif: texte("actif") === "1",
        minutes: Number(texte("minutes")),
      });
      return reglages.actif
        ? `Écran de veille vidéo allumé : les vidéos se lancent après ${reglages.minutes} minute${reglages.minutes > 1 ? "s" : ""} sans contact.`
        : "Écran de veille vidéo éteint : la tablette ne lance plus de vidéo.";
    }
    default:
      throw new Error("Geste inconnu. Rechargez la page.");
  }
}

/** « 12,4 Mo » : le poids d'une vidéo, lisible. */
export function poidsLisible(octets: number): string {
  const mo = octets / (1024 * 1024);
  return `${mo.toLocaleString("fr-FR", { maximumFractionDigits: mo < 10 ? 1 : 0 })} Mo`;
}
