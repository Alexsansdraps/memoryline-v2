# Ciel étoilé : les ombres comme les autres personnages (01/12 au soir)

Chantier « ciel » de A-FAIRE § 1, point 1. Rien n'est commité ni mis en ligne. Pas de migration.

## Fait

**API** (`apps/api/src/ciel.ts`, `ciel-silhouettes.ts`) — le patch `travaux/ciel-ombres/ombres-deplacables-01-12.patch` est appliqué et terminé :
- `placesSilhouettes` (milieu de chaque ombre, 0..1, ou null) et `echellesSilhouettes` (taille de chaque ombre, 0,7–1,3, ou null) ;
- validation stricte dans `lireReglagesCiel` : tableau, pas plus long que les personnages, chaque case null ou un nombre dans les bornes, sinon refus (400) ; alignés sur les personnages gardés ;
- une ombre sans place ne se pose jamais sur une ombre placée : place libre la plus proche, dans la feuille ;
- une ombre placée reste dans la feuille ;
- ces deux champs sont gardés dans le prompt JSON et dans la liste `garde` de GET `/ia/ciel/reglages` ;
- POST `/ia/ciel` et GET `reglages` rendent `boitesSilhouettes`, la boîte de chaque ombre ;
- le dessin glissé trop bas remonte : son bas, légende comprise, reste au-dessus de la bande des personnages (`positionDessinBornee`). C'est cette place qui est enregistrée.

**Site** (`AfficheIA.tsx`, `CielEtoile.tsx`, clés `ciel.silh.*` de `ui.ts` en 7 langues) :
- chaque ombre se glisse sur l'aperçu, de gauche à droite seulement, à la souris, au doigt et aux flèches ← → ;
- les repères roses viennent de `calerPersonnage` et `montrerEcarts` : centre de l'affiche, écarts égaux, milieu de deux voisines ;
- un fantôme de la forme de l'ombre la suit, puis reste visible jusqu'au nouveau dessin ;
- au lâcher, les autres ombres sont figées à leur place et le ciel se redessine (400 ms après le lâcher) ;
- un curseur de taille (0,7–1,3) sous chaque ombre de la liste, avec un redessin au lâcher ;
- « Taille des personnages » est déplacé à gauche, sous l'aperçu (étapes Personnages et Format) ;
- une phrase d'aide sous l'aperçu : « Faites glisser chaque personnage de gauche à droite sur l'aperçu. » ;
- le glisser du dessin est borné au-dessus de la bande des personnages, comme côté API.

**Tests** : `apps/api/tests/ciel-ombres.test.ts` (6 tests). Il contient l'empreinte « absent = rendu identique » : 9 ciels (nuit, signe, couple, sans cercle, mises en page d'avant et centrée), avec des SHA-256 relevés sur le code d'avant (`7573556`), et ils sont identiques.

**Vérifications** : `tsc` API et site à 0 erreur. `tests/ciel*.test.ts` : 26 sur 26.

## Pas fait

- Aucun essai au navigateur (consigne).
- Le patch `travaux/ciel-ombres/ombres-deplacables-01-12.patch` est intégré : à retirer au commit (`git rm`).
- Nouveautés pour Margaux à écrire à la mise en ligne. Phrase possible : « Sur le ciel étoilé, chaque personnage se glisse maintenant de gauche à droite sur l'aperçu, et a son propre curseur de taille. »
- Un ciel créé entre 17 h 20 et cette mise en ligne avec le dessin glissé sous les collines garde son image. Il ne remonte qu'au prochain redessin.

## À tester (Alexandra)

1. Ciel étoilé avec 2 ou 3 ombres. Glisser une ombre sur l'aperçu (souris, puis doigt sur tablette) :
   - elle ne va que de gauche à droite ;
   - les traits roses se montrent au centre et aux écarts égaux ;
   - au lâcher, le ciel se redessine avec l'ombre à cet endroit, et les autres n'ont pas bougé.
2. Ajouter une ombre après un glisser : elle ne se pose sur aucune autre.
3. Le curseur sous une ombre change sa taille seule. Le curseur « Taille des personnages » sous l'aperçu les change toutes.
4. Glisser le dessin tout en bas : il s'arrête au-dessus des personnages, et la ville et les coordonnées restent visibles.
5. Panier, puis « Modifier » : les ombres sont à leur place et se glissent encore.
6. Un ciel sans rien de nouveau doit être dessiné comme avant.
