import { COULEURS_TEXTE_AFFICHE, POLICES_AFFICHE } from "@memoryline/types";

/**
 * Libellés du configurateur, fournis par l'application hôte.
 *
 * Le paquet ne connaît pas les langues du site : il reçoit un dictionnaire
 * déjà traduit. Les valeurs par défaut sont en français, si bien qu'un hôte
 * qui ne passe rien obtient le comportement d'avant.
 */
export interface MessagesConfigurateur {
  titre: string;
  etapeFond: string;
  etapePersonnages: string;
  etapeFormat: string;
  /** Le sens de l'affiche, à l'étape Format (03/12) : titre et choix. */
  sensAffiche: string;
  sensPortrait: string;
  sensPaysage: string;
  /**
   * Les deux premières étapes d'une affiche à motifs (28/11, Alexandra :
   * « Faut faire un 2. texte ») : « Motif et fond », puis « Texte ».
   */
  etapeMotifFond: string;
  etapeTexte: string;
  /**
   * 30/11 : « Fond » seul, la première des quatre étapes d'une affiche
   * classique qui propose plusieurs fonds (le texte a désormais la sienne).
   */
  etapeFondSeul: string;
  /** Libellé de chaque ligne de texte, dans l'ordre (« Ligne 1 »…). */
  champsLignes: string[];
  /** 27/11 : libellé du choix de taille d'une ligne, et ses trois positions. */
  tailleLigne: string;
  taillesLigne: string[];
  /** Exemple montré en filigrane dans chaque champ, dans l'ordre. */
  exemplesLignes: string[];
  /**
   * Le compteur d'exemplaires. Il a quitté le module pour la fiche produit
   * (on décide combien avant de composer, comme pour une affiche prête à
   * imprimer) : ces trois libellés ne sont donc lus par personne
   * aujourd'hui. Ils restent traduits par l'hôte, parce que ce dictionnaire
   * est PARTIEL : une clé laissée de côté retombe sur le français ci-dessous
   * dans les cinq langues, et le jour où le compteur revient — au stand, par
   * exemple — le français reviendrait avec lui, sans que rien ne le signale.
   */
  quantite: string;
  quantiteMoins: string;
  quantitePlus: string;
  couleurTexte: string;
  choisirFond: string;
  personnages: string;
  nouveauPersonnage: string;
  modifier: string;
  retirer: string;
  monter: string;
  descendre: string;
  retour: string;
  continuer: string;
  /** Sur l'aperçu, le temps que le fond arrive (17/11). */
  chargementApercu: string;
  validerAffiche: string;
  validerPersonnage: string;
  personnalisation: string;
  choixPersonnage: string;
  choixCouleur: string;
  vetements: string;
  pantalon: string;
  coupes: string;
  accessoires: string;
  aucun: string;
  cadre: string;
  sansCadre: string;
  /** Sur la poignée de chaque ligne : dit ce que le geste fait. */
  reordonnerAide: string;
  /** Sur l'icône de copie d'un personnage. */
  dupliquer: string;
  /** Libellé d'une ligne de texte au-delà de `champsLignes` ; `{n}` = son rang. */
  ligneN: string;
  /**
   * Flèches des listes qui défilent de côté (galeries, catégories, cadres,
   * polices) : infobulle et lecteur d'écran.
   */
  precedent: string;
  suivant: string;
  /** Flèches ˄ ˅ des listes qui défilent de haut en bas (grille des personnages). */
  defilerHaut: string;
  defilerBas: string;
  /** La pastille arc-en-ciel qui ouvre le sélecteur de couleur libre. */
  couleurPerso: string;
  /**
   * Le bouton qui remet les couleurs du dessin, sous les pastilles d'une
   * pièce ou du personnage ; il ne paraît que lorsqu'une couleur a changé.
   */
  remettreCouleurs: string;
  /**
   * Le même, pour le lecteur d'écran : `{partie}` nomme l'emplacement
   * (« Vêtements », « Personnage »), pour qu'un bouton se distingue de l'autre.
   */
  remettreCouleursDe: string;
  /**
   * La pastille de tête d'une rangée, quand la couleur portée n'est pas dans
   * le nuancier (la couleur du dessin, le plus souvent) : infobulle et
   * lecteur d'écran. `{couleur}` = la couleur, en « #RRGGBB ».
   */
  couleurActuelle: string;
  /** Catégorie des personnages qui n'en ont pas au back-office. */
  autres: string;
  /** Personnage absent du catalogue (archivé…) ; `{id}` = son identifiant. */
  personnageN: string;
  /** Nom de repli d'un personnage sur l'aperçu de l'affiche. */
  personnage: string;
  /** Personnage déplaçable sur l'aperçu ; `{nom}` = son nom. */
  deplacerAide: string;
  /** Deuxième ligne d'exemple sur l'affiche, tant qu'aucun texte n'est saisi. */
  exempleAffiche: string;
  /** Aperçu encadré, pour le lecteur d'écran ; `{cadre}` = le nom du cadre. */
  apercuCadre: string;
  /** Le même, pour un cadre sans nom. */
  apercuCadreSansNom: string;
  /**
   * Nom montré de chaque police, par identifiant. L'identifiant reste celui
   * qui est enregistré ; une police absente garde son nom français.
   */
  libellesPolices: Record<string, string>;
  /** Nom montré de chaque couleur de texte, par identifiant (même règle). */
  libellesCouleursTexte: Record<string, string>;
  /**
   * Locale de mise en forme des montants et des dimensions (« fr-FR »,
   * « en-GB »…). Seul l'affichage en dépend, jamais ce qui est enregistré.
   */
  locale: string;
  /**
   * Le titre des réglages d'un personnage (couleurs, vêtements,
   * accessoires), sous la grille des personnages.
   */
  personnaliserPerso: string;
  /**
   * L'invitation à descendre de l'éditeur de personnage, au-dessus de la
   * barre du bas ; `{parties}` = ce qui reste caché dessous, déjà mis en
   * liste à la manière de la langue (« couleurs, vêtements et cheveux »).
   */
  plusBas: string;
  /**
   * Les mots de cette liste, un par partie des réglages, tels qu'ils se
   * lisent au milieu d'une phrase (en minuscules, sauf en allemand).
   */
  partieCouleurs: string;
  partieVetements: string;
  partieCheveux: string;
  partieAccessoires: string;
  /**
   * Taille du groupe de personnages (30/11, Alexandra : « il peut agrandir ou
   * rétrécir au doigt le groupement de personnage ») : le curseur sous
   * l'aperçu, ses deux boutons, et l'aide montrée la première fois (au doigt,
   * puis à la souris).
   */
  tailleGroupe: string;
  tailleGroupeMoins: string;
  tailleGroupePlus: string;
  tailleGroupeAideDoigt: string;
  tailleGroupeAideSouris: string;
  /** L'affiche au mur (26/11) : le bouton sous l'aperçu, puis la fenêtre. */
  /** 30/11 : glisser et aligner une ligne de texte sur l'aperçu. */
  alignerGauche: string;
  alignerCentre: string;
  alignerDroite: string;
  deplacerLigneAide: string;
  /**
   * 01/12, Alexandra : « montrer qu'on peut bouger les textes » — l'étiquette
   * posée la première fois près de la ligne (IndiceGlisser.ts), et la phrase
   * qui reste sous les champs de l'étape Texte.
   */
  indiceGlisserTexte: string;
  astuceGlisserTexte: string;
  /** 02/12 : la petite croix qui vide un champ de texte. */
  viderTexte: string;
  murVoir: string;
  murTitre: string;
  murFermer: string;
  murSalon: string;
  murChambre: string;
  murEntree: string;
  murPhoto: string;
  murPhotoChoisir: string;
  murPhotoAutre: string;
  murPhotoAide: string;
  murPhotoPrivee: string;
  murTaille: string;
  /** Sous la pièce ; `{affiche}` = « A3 · 29,7 × 42 cm », `{meuble}` = sa largeur. */
  murEchelle: string;
  /**
   * L'affiche à motifs (28/11, stand de Mulhouse) : le choix du motif et son
   * aide, sa couleur, et la place du texte (en haut ou en bas).
   */
  motif: string;
  motifAide: string;
  couleurMotif: string;
  textePlace: string;
  texteHaut: string;
  texteBas: string;
  /**
   * Sous une ligne, quand un emoji tapé ne sera pas imprimé (28/11, A-FAIRE
   * § 2 : « les emojis plus récents que Twemoji 15.0 disparaissent du papier
   * sans avertissement ») : `{emojis}` = le ou les emojis en cause.
   */
  emojiNonImprime: string;
  emojisNonImprimes: string;
}

export const MESSAGES_DEFAUT: MessagesConfigurateur = {
  titre: "Composez votre affiche",
  etapeFond: "Fond & texte",
  etapePersonnages: "Personnages",
  etapeFormat: "Format",
  sensAffiche: "Sens",
  sensPortrait: "Portrait",
  sensPaysage: "Paysage",
  etapeMotifFond: "Motif et fond",
  etapeTexte: "Texte",
  etapeFondSeul: "Fond",
  champsLignes: ["Ligne 1", "Ligne 2", "Ligne 3"],
  tailleLigne: "Taille du texte",
  taillesLigne: ["Petit", "Moyen", "Grand"],
  exemplesLignes: ["MERS-LES-BAINS", "la maison bleue", "été 2019"],
  quantite: "Nombre d'exemplaires",
  quantiteMoins: "Un exemplaire de moins",
  quantitePlus: "Un exemplaire de plus",
  couleurTexte: "Couleur du texte",
  choisirFond: "Choisir un fond",
  personnages: "Personnages",
  nouveauPersonnage: "+ Ajouter un personnage",
  modifier: "Modifier",
  retirer: "Retirer",
  monter: "Monter",
  descendre: "Descendre",
  retour: "Retour",
  continuer: "Continuer",
  chargementApercu: "Chargement de l'affiche…",
  validerAffiche: "Valider l'affiche",
  validerPersonnage: "Valider mon personnage",
  personnalisation: "PERSONNALISATION",
  choixPersonnage: "Choix du personnage",
  choixCouleur: "CHOIX DE LA COULEUR",
  vetements: "Vêtements",
  pantalon: "Pantalon",
  coupes: "Coupes de cheveux",
  accessoires: "Accessoires",
  aucun: "Aucun",
  cadre: "Cadre (option)",
  sansCadre: "Sans cadre",
  reordonnerAide: "Glissez pour changer l'ordre des personnages",
  dupliquer: "Dupliquer ce personnage",
  ligneN: "Ligne {n}",
  precedent: "Précédent",
  suivant: "Suivant",
  defilerHaut: "Faire défiler vers le haut",
  defilerBas: "Faire défiler vers le bas",
  couleurPerso: "Couleur personnalisée",
  remettreCouleurs: "Remettre les couleurs d'origine",
  remettreCouleursDe: "Remettre les couleurs d'origine : {partie}",
  couleurActuelle: "Couleur actuelle : {couleur}",
  autres: "Autres",
  personnageN: "Personnage {id}",
  personnage: "Personnage",
  deplacerAide:
    "{nom} : glissez-le pour le déplacer sur l'affiche, ou utilisez les flèches",
  exempleAffiche: "Votre ville, votre histoire",
  apercuCadre: "Aperçu de l'affiche dans un {cadre}",
  apercuCadreSansNom: "Aperçu de l'affiche dans un cadre",
  // Les noms français vivent avec les polices et les couleurs elles-mêmes.
  libellesPolices: Object.fromEntries(
    POLICES_AFFICHE.map((p) => [p.id, p.libelle]),
  ),
  libellesCouleursTexte: Object.fromEntries(
    COULEURS_TEXTE_AFFICHE.map((c) => [c.id, c.libelle]),
  ),
  locale: "fr-FR",
  personnaliserPerso: "Personnaliser ce personnage",
  plusBas: "Plus bas : {parties}",
  partieCouleurs: "couleurs",
  partieVetements: "vêtements",
  partieCheveux: "cheveux",
  partieAccessoires: "accessoires",
  tailleGroupe: "Taille des personnages",
  tailleGroupeMoins: "Personnages plus petits",
  tailleGroupePlus: "Personnages plus grands",
  tailleGroupeAideDoigt: "Pincez pour agrandir les personnages",
  tailleGroupeAideSouris: "Agrandissez les personnages avec le curseur",
  alignerGauche: "Aligner à gauche",
  alignerCentre: "Centrer",
  alignerDroite: "Aligner à droite",
  deplacerLigneAide: "Glissez le texte pour le placer",
  indiceGlisserTexte: "Faites glisser le texte pour le déplacer",
  astuceGlisserTexte: "Astuce : faites glisser le texte sur l'affiche pour le placer où vous voulez.",
  viderTexte: "Effacer le texte",
  murVoir: "Voir sur un mur",
  murTitre: "Votre affiche au mur",
  murFermer: "Fermer",
  murSalon: "Salon",
  murChambre: "Chambre d'enfant",
  murEntree: "Entrée",
  murPhoto: "Mon mur",
  murPhotoChoisir: "Prendre ou choisir une photo de votre mur",
  murPhotoAutre: "Autre photo",
  // Raccourcis comme cfg.mur.* dans ui.ts (27/11, Alexandra : « supprimer les
  // phrases côté client qui sont inutiles »).
  murPhotoAide: "Glissez l'affiche pour la placer.",
  murPhotoPrivee: "Votre photo reste sur votre appareil.",
  murTaille: "Taille",
  murEchelle: "Affiche {affiche}, meuble de {meuble} cm de large.",
  motif: "Motif",
  motifAide: "Son nom s'écrit sur la ligne 1 ; vous pouvez le changer.",
  couleurMotif: "Couleur du motif",
  textePlace: "Place du texte",
  texteHaut: "En haut",
  texteBas: "En bas",
  emojiNonImprime:
    "Cet emoji ne sera pas imprimé sur l'affiche : {emojis}. Vous pouvez en choisir un autre.",
  emojisNonImprimes:
    "Ces emojis ne seront pas imprimés sur l'affiche : {emojis}. Vous pouvez en choisir d'autres.",
};

/** Complète un dictionnaire partiel par les valeurs françaises. */
export function messagesAvecDefauts(
  partiel?: Partial<MessagesConfigurateur>,
): MessagesConfigurateur {
  return { ...MESSAGES_DEFAUT, ...(partiel ?? {}) };
}
