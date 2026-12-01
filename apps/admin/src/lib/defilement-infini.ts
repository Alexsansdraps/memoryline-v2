/**
 * Le défilement infini du back-office (01/12).
 *
 * Alexandra, 30/11, après celui de l'écran du stand (site,
 * pages/[slug].astro) : « vérifie tous les écrans ». Même mécanique : un
 * lot, puis le suivant quand le bas de la liste approche de l'écran, jusqu'au
 * dernier. L'ordre, les filtres et les tris ne changent pas : seul le
 * chargement se fait par morceaux.
 *
 * Deux cas, chacun branché par des attributs dans la page :
 *
 *   - la liste vient PAR PAGES du serveur (Clients, Affiches IA) :
 *       data-infini="cle"          sur la liste (un <tbody>, une grille) ;
 *       data-infini-suite="cle"    sur le lien de la page suivante ;
 *       data-infini-masque="cle"   sur ce qui ne sert plus (flèches, « page 2 / 9 »).
 *     La page suivante est demandée au serveur, telle qu'un clic sur le lien
 *     l'ouvrirait, et ses éléments s'ajoutent sous les autres. Un élément qui
 *     porte `data-cle` n'est pas ajouté deux fois (une ligne arrivée entre deux
 *     lectures décale les pages). Sans JavaScript, ou si la lecture échoue, les
 *     liens reviennent et marchent comme avant ;
 *
 *   - tout est DÉJÀ dans la page (Produits) :
 *       data-infini-lots="50"      sur la liste.
 *     On n'en montre que les premiers, puis la suite en descendant. Les
 *     éléments cachés le sont par `style.display = "none"`, ce que les cases
 *     « tout cocher » savent déjà lire. Une liste réordonnée (tri d'une colonne)
 *     montre de nouveau ses premiers éléments, dans le nouvel ordre.
 *
 * Après chaque ajout, la liste émet « bo:suite » (qui remonte jusqu'au
 * document) : les scripts de l'écran y mettent à jour leurs compteurs et leurs
 * cases à cocher. detail = { cle, ajouts } ou { montres, total }.
 */

/**
 * La suite se charge quand le dernier élément arrive à 800 px sous le bas de
 * l'écran : on ne voit jamais le bas de la liste en attendant.
 */
const MARGE = "0px 0px 800px 0px";

function emettre(liste: HTMLElement, detail: Record<string, unknown>): void {
  liste.dispatchEvent(new CustomEvent("bo:suite", { bubbles: true, detail }));
}

/** Liste servie par pages : la page suivante s'ajoute sous la liste. */
function parPages(liste: HTMLElement): void {
  const cle = liste.dataset.infini ?? "";
  const selListe = `[data-infini="${cle}"]`;
  const selSuite = `[data-infini-suite="${cle}"]`;
  const lien = document.querySelector<HTMLAnchorElement>(selSuite);
  let suite = lien?.getAttribute("href") ?? null;
  if (!suite) return;
  const masques = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-infini-masque="${cle}"]`),
  );
  masques.forEach((m) => (m.hidden = true));

  let enCours = false;
  const guet = new IntersectionObserver(
    (entrees) => {
      if (entrees.some((e) => e.isIntersecting)) void charger();
    },
    { rootMargin: MARGE },
  );
  const guetter = () => {
    guet.disconnect();
    const dernier = liste.lastElementChild;
    if (suite && dernier) guet.observe(dernier);
  };

  async function charger(): Promise<void> {
    if (enCours || !suite) return;
    enCours = true;
    try {
      const res = await fetch(suite, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const page = new DOMParser().parseFromString(await res.text(), "text/html");
      const autre = page.querySelector(selListe);
      if (!autre) throw new Error("liste absente de la page suivante");
      const deja = new Set(
        Array.from(liste.children)
          .map((el) => (el as HTMLElement).dataset.cle)
          .filter(Boolean),
      );
      const ajouts: HTMLElement[] = [];
      for (const el of Array.from(autre.children) as HTMLElement[]) {
        if (el.dataset.cle && deja.has(el.dataset.cle)) continue;
        ajouts.push(document.importNode(el, true));
      }
      liste.append(...ajouts);
      suite = page.querySelector(selSuite)?.getAttribute("href") ?? null;
      if (lien && suite) lien.setAttribute("href", suite);
      emettre(liste, { cle, ajouts, fin: !suite });
    } catch (e) {
      // La suite ne vient pas : on s'arrête là, et les liens reviennent —
      // « page suivante » ouvre la page qui manque, comme avant.
      console.warn("[défilement infini]", e);
      suite = null;
      masques.forEach((m) => (m.hidden = false));
    } finally {
      enCours = false;
    }
    guetter();
  }

  guetter();
}

/** Liste déjà entière dans la page : on en dévoile un lot à la fois. */
function parLots(liste: HTMLElement): void {
  const lot = Math.max(1, Math.trunc(Number(liste.dataset.infiniLots)) || 50);
  let montres = lot;
  const guet = new IntersectionObserver(
    (entrees) => {
      if (entrees.some((e) => e.isIntersecting)) montrer(montres + lot);
    },
    { rootMargin: MARGE },
  );

  function montrer(n: number): void {
    const elements = Array.from(liste.children) as HTMLElement[];
    montres = Math.min(n, elements.length);
    elements.forEach((el, i) => {
      const cache = i >= montres;
      if ((el.style.display === "none") !== cache) el.style.display = cache ? "none" : "";
    });
    guet.disconnect();
    if (montres < elements.length && montres > 0) guet.observe(elements[montres - 1]!);
    emettre(liste, { montres, total: elements.length });
  }

  // Un tri de colonne (lib/tri-tableaux.ts) range les lignes autrement : les
  // premières de la liste triée se montrent, et la suite reprend de là.
  new MutationObserver(() => montrer(montres)).observe(liste, { childList: true });
  montrer(lot);
}

/** Branche toutes les listes marquées de la page. Sans IntersectionObserver : tout reste comme avant. */
export function brancherDefilementInfini(): void {
  if (!("IntersectionObserver" in window) || !("DOMParser" in window)) return;
  document.querySelectorAll<HTMLElement>("[data-infini]").forEach(parPages);
  document.querySelectorAll<HTMLElement>("[data-infini-lots]").forEach(parLots);
}

brancherDefilementInfini();
