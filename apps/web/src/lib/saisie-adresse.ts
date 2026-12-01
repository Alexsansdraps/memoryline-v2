/**
 * Les adresses proposées pendant la frappe, et ce qu'on en fait.
 *
 * 01/12, Alexandra : « c possible de normaliser les adresses des gens quand
 * ils la tapent genre ils mettent leur numéro + rue et ça lui propose le reste
 * et penser que parfois ça peut ne pas matcher ».
 *
 * La source est la Base Adresse Nationale, interrogée par l'API
 * (apps/api/src/adresses.ts) — la même que pour chercher un point relais
 * depuis chez soi. Trois usages partagent ce module : la recherche de points
 * relais de la caisse (`creerChercheur`), la ligne « Adresse » de la livraison
 * à la caisse et celle du carnet d'adresses du compte
 * (`brancherSuggestionsAdresse`, les deux).
 *
 * « Parfois ça peut ne pas matcher » : un lieu-dit que la base ignore, un
 * bâtiment, un service lent ou en panne, un autre pays. On ne bloque donc
 * JAMAIS : la saisie libre reste valable, la liste disparaît, et une phrase
 * discrète dit de continuer normalement.
 *
 * Aucun import de i18n ni de @memoryline/types : la page du carnet d'adresses
 * charge ce module seul, les textes lui sont passés.
 */
import { enteteStand, PUBLIC_API_URL } from "./api-navigateur.ts";

/** Une adresse proposée pendant la frappe. */
export interface SuggestionAdresse {
  /** « 12 Rue de la Paix 75002 Paris » */
  label: string;
  codePostal: string;
  ville: string;
  latitude: number;
  longitude: number;
  /** « 12 Rue de la Paix » ; absent d'une API pas encore mise à jour. */
  rue?: string;
  /** « housenumber », « street », « locality », « municipality ». */
  genre?: string;
}

/** La base ne couvre que la France (Monaco compris), comme pour les points relais. */
export function paysAvecSuggestions(pays: string): boolean {
  return pays === "FR" || pays === "MC";
}

/** En dessous, la base répond n'importe quoi — ou rien. */
export const MINIMUM_SUGGESTIONS = 3;

/**
 * Les adresses qui commencent comme la saisie. Une erreur si le service ne
 * répond pas (502 de l'API) : à l'appelant de ne rien bloquer.
 */
export async function chercherAdresses(
  q: string,
  signal?: AbortSignal,
): Promise<SuggestionAdresse[]> {
  const res = await fetch(`${PUBLIC_API_URL}/shipping/adresses?q=${encodeURIComponent(q)}`, {
    headers: enteteStand(),
    signal,
  });
  if (!res.ok) throw new Error(`suggestions d'adresses -> ${res.status}`);
  const liste = (await res.json()) as unknown;
  return Array.isArray(liste) ? (liste as SuggestionAdresse[]) : [];
}

/** Ce qu'une suggestion choisie écrit dans le formulaire. */
export interface ChampsAdresse {
  /** `null` : la suggestion n'est qu'une commune, la rue tapée reste. */
  line1: string | null;
  postalCode: string;
  city: string;
}

/**
 * Numéro et voie seuls (« 12 Rue de la Paix »). Repli pour une API qui ne
 * donne pas encore `rue` : le libellé sans son code postal ni sa ville.
 */
function rueDe(s: SuggestionAdresse): string {
  if (s.rue) return s.rue.trim();
  const fin = ` ${s.codePostal} ${s.ville}`.trimEnd();
  return s.label.endsWith(fin) ? s.label.slice(0, -fin.length).trim() : s.label.trim();
}

export function champsDeSuggestion(s: SuggestionAdresse): ChampsAdresse {
  const rue = rueDe(s);
  const communeSeule =
    s.genre === "municipality" || !rue || rue.toLowerCase() === s.ville.toLowerCase();
  return { line1: communeSeule ? null : rue, postalCode: s.codePostal, city: s.ville };
}

/** « 12 Rue de la Paix », « 75002 Paris » : les deux moitiés affichées. */
export function moitiesSuggestion(s: SuggestionAdresse): [string, string] {
  const c = champsDeSuggestion(s);
  const lieu = `${s.codePostal} ${s.ville}`.trim();
  return c.line1 ? [c.line1, lieu] : [lieu, ""];
}

/** Ce que donne une frappe : rien à chercher, une liste, aucune adresse, ou un service muet. */
export type EtatSuggestions = "vide" | "liste" | "rien" | "panne";

/**
 * Le rythme des suggestions, sans rien à l'écran : un quart de seconde après
 * la dernière touche, la requête précédente annulée si l'on retape, et
 * abandonnée au bout de 5 s (« panne ») — une suggestion qui arrive après que
 * le client a fini de taper ne sert plus à rien.
 */
export function creerChercheur(o: {
  surResultat: (etat: EtatSuggestions, liste: SuggestionAdresse[]) => void;
  delai?: number;
  patience?: number;
}) {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  let enCours: AbortController | null = null;
  let numero = 0;

  function annuler() {
    clearTimeout(minuterie);
    numero++;
    enCours?.abort();
    enCours = null;
  }

  function saisir(v: string) {
    annuler();
    const q = v.trim();
    if (q.length < MINIMUM_SUGGESTIONS) {
      o.surResultat("vide", []);
      return;
    }
    const moi = numero;
    minuterie = setTimeout(async () => {
      const controle = new AbortController();
      enCours = controle;
      const garde = setTimeout(() => controle.abort(), o.patience ?? 5000);
      try {
        const liste = await chercherAdresses(q, controle.signal);
        if (moi !== numero) return;
        o.surResultat(liste.length ? "liste" : "rien", liste);
      } catch {
        // Annulée parce qu'on a retapé : la frappe suivante répondra.
        if (moi !== numero) return;
        o.surResultat("panne", []);
      } finally {
        clearTimeout(garde);
        if (enCours === controle) enCours = null;
      }
    }, o.delai ?? 250);
  }

  return { saisir, annuler };
}

/**
 * Branche les suggestions sur un champ « Adresse » (ligne 1) : liste sous le
 * champ (role listbox), choix au clic, au doigt ou aux flèches + Entrée,
 * Échap pour fermer. Choisir écrit la ligne 1 normalisée, le code postal et
 * la ville par `appliquer` ; la ligne 2 (complément) n'est jamais touchée, et
 * rien ne s'écrit sans un choix : une rue retouchée après coup reste telle
 * quelle, sans qu'on lui recolle une ville.
 *
 * `conteneur` doit être en `position: relative` : la liste s'y pose en
 * absolu, la phrase « introuvable » dessous, dans le flux.
 */
export function brancherSuggestionsAdresse(
  champ: HTMLInputElement,
  o: {
    conteneur: HTMLElement;
    /** Code pays ISO en cours (« FR »). */
    pays: () => string;
    appliquer: (c: ChampsAdresse) => void;
    textes: { liste: string; introuvable: string };
  },
): { fermer: () => void; detruire: () => void } {
  const id = `ml-adresse-${Math.random().toString(36).slice(2, 8)}`;
  let liste: SuggestionAdresse[] = [];
  let active = -1;

  const ul = document.createElement("ul");
  ul.id = id;
  ul.setAttribute("role", "listbox");
  ul.setAttribute("aria-label", o.textes.liste);
  // Coins droits, filet d'encre : le style des champs du site.
  ul.className =
    "absolute left-0 right-0 top-full z-20 -mt-px border border-ink/30 bg-paper text-sm shadow-[0_6px_16px_-8px_rgba(0,0,0,0.25)]";
  ul.hidden = true;

  const aide = document.createElement("p");
  aide.className = "mt-1 text-xs text-ink-soft";
  aide.setAttribute("role", "status");
  aide.hidden = true;
  aide.textContent = o.textes.introuvable;

  o.conteneur.append(ul, aide);

  champ.setAttribute("role", "combobox");
  champ.setAttribute("aria-autocomplete", "list");
  champ.setAttribute("aria-controls", id);
  champ.setAttribute("aria-expanded", "false");

  function marquer(i: number) {
    active = i;
    ul.querySelectorAll("li").forEach((li, j) => {
      const oui = j === i;
      li.setAttribute("aria-selected", String(oui));
      li.classList.toggle("bg-paper-deep", oui);
    });
    if (i >= 0) champ.setAttribute("aria-activedescendant", `${id}-${i}`);
    else champ.removeAttribute("aria-activedescendant");
  }

  function fermer() {
    liste = [];
    ul.hidden = true;
    ul.replaceChildren();
    champ.setAttribute("aria-expanded", "false");
    marquer(-1);
  }

  function choisir(s: SuggestionAdresse) {
    chercheur.annuler();
    fermer();
    aide.hidden = true;
    o.appliquer(champsDeSuggestion(s));
  }

  function montrer(etat: EtatSuggestions, l: SuggestionAdresse[]) {
    // Le champ a perdu la main entre-temps (pays changé, autre champ) : rien.
    if (document.activeElement !== champ || !paysAvecSuggestions(o.pays())) {
      fermer();
      return;
    }
    aide.hidden = etat !== "rien" && etat !== "panne";
    if (etat !== "liste") {
      fermer();
      return;
    }
    liste = l;
    ul.replaceChildren(
      ...l.map((s, i) => {
        const li = document.createElement("li");
        li.id = `${id}-${i}`;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        li.className = "cursor-pointer px-4 py-3 hover:bg-paper-deep";
        const [rue, lieu] = moitiesSuggestion(s);
        li.append(rue);
        if (lieu) {
          const fin = document.createElement("span");
          fin.className = "text-ink-soft";
          fin.textContent = `, ${lieu}`;
          li.append(fin);
        }
        // mousedown plutôt que click : il passe avant la perte de focus du
        // champ (et le doigt sur téléphone le déclenche aussi).
        li.addEventListener("mousedown", (e) => {
          e.preventDefault();
          choisir(s);
        });
        return li;
      }),
    );
    ul.hidden = false;
    champ.setAttribute("aria-expanded", "true");
    marquer(-1);
  }

  const chercheur = creerChercheur({ surResultat: montrer });

  const surSaisie = () => {
    if (!paysAvecSuggestions(o.pays())) {
      chercheur.annuler();
      fermer();
      aide.hidden = true;
      return;
    }
    // Une phrase « introuvable » d'avant ne vaut plus pour ce qu'on tape.
    if (champ.value.trim().length < MINIMUM_SUGGESTIONS) aide.hidden = true;
    chercheur.saisir(champ.value);
  };

  const surTouche = (e: KeyboardEvent) => {
    const n = liste.length;
    if (e.key === "ArrowDown" && n) {
      e.preventDefault();
      marquer((active + 1) % n);
    } else if (e.key === "ArrowUp" && n) {
      e.preventDefault();
      marquer(active <= 0 ? n - 1 : active - 1);
    } else if (e.key === "Escape" && n) {
      e.preventDefault();
      chercheur.annuler();
      fermer();
    } else if (e.key === "Enter" && n && active >= 0) {
      // Entrée sans suggestion surlignée : le formulaire fait comme avant.
      e.preventDefault();
      choisir(liste[active]!);
    }
  };

  // Le temps d'un clic sur une suggestion avant de fermer la liste.
  let minuterieSortie: ReturnType<typeof setTimeout> | undefined;
  const surSortie = () => {
    minuterieSortie = setTimeout(() => {
      chercheur.annuler();
      fermer();
      aide.hidden = true;
    }, 150);
  };

  champ.addEventListener("input", surSaisie);
  champ.addEventListener("keydown", surTouche);
  champ.addEventListener("blur", surSortie);

  return {
    fermer: () => {
      chercheur.annuler();
      fermer();
      aide.hidden = true;
    },
    detruire: () => {
      chercheur.annuler();
      clearTimeout(minuterieSortie);
      champ.removeEventListener("input", surSaisie);
      champ.removeEventListener("keydown", surTouche);
      champ.removeEventListener("blur", surSortie);
      ul.remove();
      aide.remove();
    },
  };
}
