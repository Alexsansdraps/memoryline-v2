/**
 * Le courrier des nouveautés, envoyé à la boutique après chaque mise en ligne.
 *
 * 30/11, Alexandra : « fais un petit fix qui envoie un mail à margaux à chaque
 * mise en ligne avec les nouveautés expliquées pour une personne pas dans le
 * dev ».
 *
 * Avant une mise en ligne, on écrit un fichier court dans `apps/api/nouveautes/`
 * (nom = date et heure : `2026-11-30-1430.md`), en français, au tutoiement,
 * sans jargon. À la fin de la mise en ligne, `scripts/envoyer-nouveautes.ts`
 * envoie chaque fichier pas encore envoyé, un courrier par fichier, et le note
 * envoyé en base (réglage `nouveautes.dejaEnvoyees`) SEULEMENT si le courrier
 * est parti : un envoi raté repart à la mise en ligne suivante.
 *
 * Ce module ne touche ni la base ni le disque : tout lui est passé
 * (`envoyerLesNouveautes`), ce qui le rend vérifiable sans rien envoyer
 * (tests/nouveautes.test.ts).
 */
import { gabarit, type Courrier } from "./mail.js";

/** Le réglage (table `setting`) qui garde les noms des fichiers déjà envoyés. */
export const CLE_NOUVEAUTES_ENVOYEES = "nouveautes.dejaEnvoyees";

/** `2026-11-30-1430.md` : seuls ces fichiers sont des nouveautés à envoyer. */
const MOTIF_FICHIER = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.md$/;

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/**
 * L'adresse où la boutique reçoit ses alertes : la même que l'alerte « plus de
 * crédit OpenAI » (ia.ts) et les avis de changement de mode des paiements
 * (paiements-reglages.ts), dans le même ordre — MAIL_BOUTIQUE (les avis de
 * commande), puis CONTACT_TO, MAIL_BCC, MAIL_FROM. Jamais d'adresse écrite
 * dans le code.
 */
export function adresseDeLaBoutique(env: NodeJS.ProcessEnv = process.env): string {
  for (const brut of [env.MAIL_BOUTIQUE, env.CONTACT_TO, env.MAIL_BCC, env.MAIL_FROM]) {
    const valeur = (brut ?? "").trim();
    if (!valeur) continue;
    const adresse = (valeur.match(/<([^>]+)>/)?.[1] ?? valeur).trim();
    if (adresse.includes("@")) return adresse;
  }
  // Essai local sans réglage : le courrier va de toute façon dans la boîte de test.
  return env.MAIL_TEST_URL ? "boutique@memoryline.test" : "";
}

/** Vrai pour un nom de fichier de nouveautés (`2026-11-30-1430.md`). */
export function estFichierDeNouveautes(nom: string): boolean {
  return MOTIF_FICHIER.test(nom);
}

/**
 * Les fichiers à envoyer : ceux au bon nom, pas encore envoyés, du plus
 * ancien au plus récent (le nom commence par la date : l'ordre alphabétique
 * est l'ordre chronologique).
 */
export function fichiersEnAttente(tous: readonly string[], dejaEnvoyes: readonly string[]): string[] {
  const deja = new Set(dejaEnvoyes);
  return tous.filter((n) => estFichierDeNouveautes(n) && !deja.has(n)).sort();
}

/** `2026-11-30-1430.md` → « 30 novembre ». */
export function dateDuFichier(nom: string): string {
  const m = nom.match(MOTIF_FICHIER);
  if (!m) return "";
  const mois = MOIS[Number(m[2]) - 1] ?? "";
  const jour = Number(m[3]);
  return `${jour === 1 ? "1er" : jour} ${mois}`;
}

/**
 * Un fichier déjà envoyé à la main (30/11 : le premier, envoyé par l'agent
 * principal avec l'accord d'Alexandra) porte en TOUTE PREMIÈRE ligne
 * `<!-- envoyé : 2026-11-30 -->` : le script le saute sans rien envoyer ni
 * toucher la base. Tolère « envoye » sans accent, et les espaces.
 */
const MARQUE_ENVOYE = /^﻿?\s*<!--\s*envoy[ée]\s*:[^>]*-->/i;

export function estMarqueEnvoye(markdown: string): boolean {
  return MARQUE_ENVOYE.test(markdown);
}

/** La liste des noms déjà envoyés, telle que le réglage la garde (tolère un réglage abîmé). */
export function lireDejaEnvoyes(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((v): v is string => typeof v === "string") : [];
}

function echapper(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Gras (`**…**`) et liens (`[texte](https://…)`), sur un texte déjà échappé. */
function enLigneHtml(texte: string): string {
  return echapper(texte)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" style="color:#121212">$1</a>',
    );
}

function enLigneTexte(texte: string): string {
  return texte.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)");
}

type Bloc =
  | { genre: "titre"; texte: string }
  | { genre: "intertitre"; texte: string }
  | { genre: "liste"; points: string[] }
  | { genre: "paragraphe"; lignes: string[] };

/**
 * Le peu de Markdown qu'il faut pour un courrier : `# titre`, `## intertitre`,
 * listes à tirets, paragraphes séparés par une ligne vide, gras et liens.
 */
function blocs(md: string): Bloc[] {
  const out: Bloc[] = [];
  let courant: Bloc | null = null;
  const fermer = () => {
    if (courant) out.push(courant);
    courant = null;
  };
  // Les commentaires HTML (dont la marque « envoyé ») ne s'affichent pas.
  for (const brute of md.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split("\n")) {
    const ligne = brute.trim();
    if (!ligne) {
      fermer();
      continue;
    }
    const titre = ligne.match(/^(#{1,6})\s+(.*)$/);
    if (titre) {
      fermer();
      out.push({ genre: titre[1] === "#" ? "titre" : "intertitre", texte: titre[2]!.trim() });
      continue;
    }
    const point = ligne.match(/^[-*•]\s+(.*)$/);
    if (point) {
      if (courant?.genre !== "liste") {
        fermer();
        courant = { genre: "liste", points: [] };
      }
      courant.points.push(point[1]!);
      continue;
    }
    if (courant?.genre !== "paragraphe") {
      fermer();
      courant = { genre: "paragraphe", lignes: [] };
    }
    courant.lignes.push(ligne);
  }
  fermer();
  return out;
}

/**
 * Le courrier d'un fichier de nouveautés : sujet « Memory Line : les
 * nouveautés du 30 novembre », l'habillage des autres courriers de la
 * boutique (`gabarit`), et une partie texte pour les messageries sans HTML.
 * Le premier `# titre` du fichier devient le titre du courrier.
 */
export function courrierNouveautes(nom: string, markdown: string, destinataire: string): Courrier {
  const date = dateDuFichier(nom);
  const tous = blocs(markdown);
  const premier = tous.findIndex((b) => b.genre === "titre");
  const titre = premier >= 0 ? (tous[premier] as { texte: string }).texte : `Les nouveautés du ${date}`;
  const corps = tous.filter((_, i) => i !== premier);

  const html = corps
    .map((b) => {
      switch (b.genre) {
        case "titre":
        case "intertitre":
          return `<h2 style="font-size:17px;font-weight:600;margin:24px 0 8px">${enLigneHtml(b.texte)}</h2>`;
        case "liste":
          return `<ul style="margin:0 0 14px;padding-left:22px">${b.points
            .map((p) => `<li style="margin:0 0 4px">${enLigneHtml(p)}</li>`)
            .join("")}</ul>`;
        case "paragraphe":
          return `<p style="margin:0 0 14px">${b.lignes.map(enLigneHtml).join("<br />")}</p>`;
      }
    })
    .join("\n");

  const texte = [
    titre.toUpperCase(),
    ...corps.map((b) => {
      switch (b.genre) {
        case "titre":
        case "intertitre": {
          const t = enLigneTexte(b.texte);
          return `${t}\n${"-".repeat(Math.min(t.length, 60))}`;
        }
        case "liste":
          return b.points.map((p) => `• ${enLigneTexte(p)}`).join("\n");
        case "paragraphe":
          return b.lignes.map(enLigneTexte).join("\n");
      }
    }),
  ].join("\n\n");

  return {
    to: destinataire,
    subject: `Memory Line : les nouveautés du ${date}`,
    html: gabarit(titre, html),
    text: texte,
  };
}

/** Ce dont l'envoi a besoin, passé par le script (ou simulé par les tests). */
export interface OutilsNouveautes {
  /** Les noms des fichiers du dossier `nouveautes/`. */
  noms: string[];
  lire(nom: string): Promise<string>;
  dejaEnvoyes(): Promise<string[]>;
  /** Remplace la liste des envoyés par celle-ci. */
  noterEnvoyes(noms: string[]): Promise<void>;
  envoyer(c: Courrier): Promise<boolean>;
  destinataire: string;
  /** `--essai` : on montre le courrier, on n'envoie rien, on ne note rien. */
  essai: boolean;
  journal(message: string): void;
}

export interface BilanNouveautes {
  envoyes: string[];
  rates: string[];
  /** En essai : les courriers qui seraient partis. */
  apercus: Courrier[];
}

/**
 * Envoie les nouveautés en attente, une par courrier, de la plus ancienne à
 * la plus récente. Chaque fichier n'est noté envoyé qu'après un envoi réussi.
 * Aucun fichier en attente : rien.
 */
export async function envoyerLesNouveautes(o: OutilsNouveautes): Promise<BilanNouveautes> {
  const bilan: BilanNouveautes = { envoyes: [], rates: [], apercus: [] };
  const deja = await o.dejaEnvoyes();
  const attente = fichiersEnAttente(o.noms, deja);
  if (attente.length === 0) {
    o.journal("Nouveautés : rien à envoyer.");
    return bilan;
  }
  const notes = [...deja];
  for (const nom of attente) {
    const markdown = await o.lire(nom);
    if (estMarqueEnvoye(markdown)) {
      o.journal(`Nouveautés : « ${nom} » porte la marque « envoyé » : sauté.`);
      continue;
    }
    // Vu après la marque « envoyé » (30/11, relecture) : un fichier déjà
    // envoyé à la main ne doit pas compter comme raté faute d'adresse.
    if (!o.essai && !o.destinataire) {
      o.journal(`Nouveautés : aucune adresse de la boutique (MAIL_BOUTIQUE…) — « ${nom} » n'est pas parti.`);
      bilan.rates.push(nom);
      continue;
    }
    const courrier = courrierNouveautes(nom, markdown, o.destinataire);
    if (o.essai) {
      bilan.apercus.push(courrier);
      continue;
    }
    if (!(await o.envoyer(courrier))) {
      o.journal(`Nouveautés : « ${nom} » n'est pas parti (il repartira à la prochaine mise en ligne).`);
      bilan.rates.push(nom);
      continue;
    }
    notes.push(nom);
    await o.noterEnvoyes(notes);
    bilan.envoyes.push(nom);
    o.journal(`Nouveautés : « ${nom} » envoyé à ${o.destinataire}.`);
  }
  return bilan;
}
