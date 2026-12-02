# À faire — Memory Line (01/12 au soir, après la mise en ligne)

Fichier de reprise, à lire en premier. **`main` fait foi** : la prod est une mise en ligne de `main` (ou, exceptionnellement, d'une étiquette `prod-…` quand `main` contenait du travail non vérifié). L'historique et le détail de chaque travail sont dans `git log` et dans les commentaires du code (versions longues de ce fichier : `git show 97c2ef9:A-FAIRE.md`, `git show 5b09d99:A-FAIRE.md`, `git show 108d185:A-FAIRE.md`).

## 0. État au 01/12 au soir

- **En prod** : tout `main` (étiquette `prod-01-12-soir`), mis en ligne le 01/12 vers 20 h 15 après la fermeture du marché, sur la demande d'Alexandra (« tu pourras mettre tout en prod dès que c'est terminé »), avec un seul mail de nouveautés (`2026-12-01-1830.md`). Ce soir-là sont partis :
  - **personnages** : repères Canva au glisser (centre de l'affiche, écarts égaux, milieu de deux voisins, traits roses), les autres figés, un ajout jamais par-dessus un autre, plus de ⇄ sur le ciel ;
  - **ciel étoilé** : chaque ombre se glisse et a son curseur de taille, « Taille des personnages » sous l'aperçu à gauche, le dessin reste au-dessus des personnages ;
  - **BO** : « 3 derniers jours » ; défilement infini (Clients, Affiches IA, Produits, Personnages) et listes lues en entier ; noms des pièces traduisibles (migration 0133) ;
  - **site** : défilement infini dans les rayons d'affiches ;
  - **montage** : l'affiche « à partir de votre photo » fait un montage de 2 à 7 photos (l'ancien mur de photos ; migration 0134, produit « Mur de photos » archivé). Une photo seule reste l'affiche IA.
- **Puis en prod** : `d5b255d` (étiquette `prod-01-12-22h30`, mail `2026-12-01-2200.md`), mis en ligne le 01/12 vers 22 h 25 sur son « met en prod après ». C'est le montage refait à sa demande (« enlève ça, permet juste d'en envoyer plus qu'une et de pouvoir supp même la premier », « faut que tout se fasse quand on selecte une image », « faut que ça soit opti ui et ux ») :
  - plus de lien « Plusieurs photos ? » : une 2e photo (disque, glisser-déposer, téléphone) ouvre le montage, et chaque photo a sa croix, même la première ;
  - dans le montage, tout se fait sur la photo choisie dans l'aperçu :
    - glisser dans son cadre = recadrer, hors de son cadre = déplacer dans un autre cadre, pincement pour zoomer ;
    - une barre au-dessus ou en dessous du cadre pour zoomer, tourner et retirer ;
    - « Photo retirée. Annuler » pendant 6 s ;
    - « + Ajouter une photo » dans un cadre vide ;
  - plus de vignettes numérotées ni de panneau « Recadrer ← → Retirer » ;
  - le relais du téléphone passe d'une fenêtre à l'autre sans rescanner.
- **Puis en prod** : `bec1635` (étiquette `prod-02-12-09h40`, mail `2026-12-02-0935.md`), mis en ligne le 02/12 vers 9 h 40 sur sa demande (« tout est prêt à mettre en ligne ? Si oui mets en ligne »). C'est le texte du montage, comme partout (« garder même en mur de photo la possibilité de mettre plusieurs lignes de texte ») : la même étape Texte que l'affiche photo (3 lignes, polices, tailles, couleur, glisser avec repères), lignes au format `texts.lines` imprimées par le même chemin que l'affiche photo ; le serveur garde une bande vide sous les photos (`bandeLignes`) ; montages d'avant inchangés. À tester : un montage avec 1 à 3 lignes, glisser une ligne, le panier, « Modifier » depuis le panier ; les 9 clés `mur.texte.*` de ui.ts ne servent plus (laissées).
- **À tester par Alexandra** : rien n'a été essayé au navigateur. Compilé ; 670 tests de l'API sur 685 passent sur base jetable, et les 3 échecs viennent de la base vide et du conteneur.
  - Ciel : glisser une ombre sur la tablette ; « Modifier » depuis le panier.
  - BO › Clients : cocher et exporter des lignes arrivées en descendant. BO › Produits : un tri de colonne.
  - Montage :
    - une 2e photo ajoutée du disque, par glisser-déposer, puis du téléphone ; la croix de la première ;
    - toucher une photo, la glisser dans un autre cadre, la recadrer, la pincer ;
    - la barre (zoom, tourner, retirer) et « Annuler » ;
    - téléphone tenu en largeur (la barre passe sur deux rangées) ;
    - au stand, le téléphone reste connecté dans les deux sens, et « Créer l'affiche avec cette seule photo » ;
    - « Modifier » d'un montage depuis le panier (il faut remettre les photos).
- **Mis en ligne le 01/12 après-midi** (détail dans `git log`) :
  - **Site** :
    - SEO : pages par lieu, textes des fiches et des rayons, rayon Accessoires masqué, fichier de validation Search Console.
    - Style « papeterie » sur le site.
    - Personnalisation : la fenêtre et le bandeau de promo restent comme avant ; les étapes sont des cases droites, noire pour l'étape en cours, sur toutes les affiches.
    - Ciel étoilé : le dessin se glisse ; plus de « texte en haut / en bas » ; taille des personnages au curseur et au pincement ; « Nuit de Noël » en bouton simple.
    - Textes : plus de boutons d'alignement ; une ligne déplacée fige les autres.
    - Personnages des autres affiches : glissés de gauche à droite sur l'aperçu, plus de ⠿ dans la liste.
    - Tablettes plus fluides (un redessin par image, plus de rectangles pointillés au doigt).
    - Suggestions d'adresse à la caisse et dans le carnet.
  - **BO** :
    - BO › Livraison condensé.
    - Clients : « Tous » sans les fiches tapées au stand, 58 fausses adresses du stand vidées (migration 0130), clic sur la ligne pour cocher.
    - BO › Pages : un écran ouvert avant un changement des affiches ne peut plus les écraser (page du stand remise, migrations 0131 et 0132).
  - **SendCloud** :
    - Bordereaux réels (référence unique par demande).
    - Suivi des colis : webhook signé, commandes passées seules à Envoyée puis Livrée, mails « expédié », « point relais », « livré ».
    - Margaux a activé le suivi, et le premier avis est arrivé (commande 202, en transit).
- **En brouillon au BO, donc invisible pour les clients** (à publier quand Margaux le veut) : l'affiche du stand de Mulhouse (`mulhouse-marche-de-noel-affiche-personnalisee`).
- Marché de Noël de Mulhouse : du 20/11 au 27/12, 11 h – 20 h.
- **Vérifications** (Alexandra, 30/11 et 01/12 : « c'est moi qui vérifie », « non relis rien ») : compiler et tests rapides seulement, sans parcours au navigateur ni agents de relecture. Alexandra teste le front.
- **Abandonnés** (ne plus proposer) :
  - le message rouge « crédit » ;
  - les lectures de contrôle des ventes du stand du 26/11 ;
  - les personnages refaits des affiches classiques : Alexandra fournira elle-même les nouveaux (ancien travail : `git checkout 3e005f2 -- travaux/personnages-unifies`) ;
  - la retouche du chat de « Papa, trois enfants et un chat » ;
  - l'essai réel de « Tout traduire » en local ;
  - l'aperçu trop petit sur téléphone tenu en largeur ;
  - le jeton dans l'adresse de la tablette (risque accepté le 30/11).

## 1. Ce qui RESTE pour Claude (code)

Tout ce qui était prévu le 01/12 après-midi est fait et en prod depuis le 01/12 au soir (§ 0). Reste :

1. **Page /mulhouse de la tablette** : sa liste a été remise le 01/12 depuis la sauvegarde du 30/11 au soir (200 affiches, dont 196 visibles). Une affiche créée depuis ne s'y trouve pas : Margaux l'ajoute au BO (Pages › mulhouse).
2. **Vitesse** : passe « 4G lente » ; relancer PageSpeed après le changement d'image de l'accueil, qu'Alexandra fait elle-même. Au 17/11 : SEO, accessibilité et bonnes pratiques à 100, performance à 78.
3. **Japonais et chinois** : un texte ja/zh tapé sur l'affiche ne s'imprime pas (polices d'impression : après le marché).
4. **Non demandés, pas faits** : la recherche du site reste en pages ; le tableau de bord du BO garde 7/30/90 jours (sans « 3 derniers jours ») ; les tablettes du stand partagent sans doute la même adresse, donc le même compteur `CIELS_PAR_MINUTE` (120 par minute).
   - **Restes connus du montage** (relecture du 01/12 au soir, laissés tels quels) :
     - un relais transmis que la fenêtre suivante n'affiche jamais reste ouvert jusqu'à son expiration, 15 min au plus ;
     - Suppr et Alt + flèches n'agissent que si le focus est sur la photo, pas sur un bouton de la barre ;
     - les boutons secondaires du relais font 42 px de haut, pas 44 ;
     - des branches mortes dans `ajouterFichiers` (`remplacer`/`cible`) et `echanger` (cadre vide) ;
     - l'indice « glissez » repose sur le préfixe privé `ml-indice-glisser-` d'IndiceGlisser.
5. **À la demande seulement** :
   - montage de l'affiche photo (l'ancien mur de photos) : paysage, réglages d'arrondi et d'espace ; « Modifier » depuis le panier rouvre le format et le nombre, pas les photos (effacées du serveur au bout de 6 h) ;
   - « Reprendre les affiches de la page d'un stand » dans les affiches de démonstration ;
   - un bouton « Replacer automatiquement » les personnages (`replacerAutomatiquement` existe dans le module, sans bouton) ;
   - les idées en réserve (§ 4).
6. **En attente d'un autre** :
   - import Shopify (les deux CSV d'Alexandra, § 7) ;
   - « Continuer avec Google » :
     - identifiant client de Margaux : origine `https://memoryline.fr`, redirection `https://memoryline.fr/api/compte/google/retour`, marche à suivre https://claude.ai/artifact/Nvgds4ofJy18vtSGZhVLZ8 ;
     - code rangé, `git revert 4748977` pour le remettre ;
     - `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` posés par Alexandra dans `~/memoryline/.env`, puis `docker compose -f docker-compose.prod.yml up -d --force-recreate api` ;
     - une phrase sur Google dans la page Confidentialité.

## 2. À décider par Alexandra

- **Affiche du stand** :
  - brancher le contrôle serveur de la couleur du motif : `couleurDuMotifRefusee` est prêt et testé, mais PAS branché (« touche pas aux commandes ») ;
  - la ligne 2 par défaut reste en français dans toutes les langues ;
  - pendant le marché, masquer un motif plutôt que l'archiver.
- **Montagne, Forêt, Plage** en pages de lieu, comme les villes : oui ou non.
- **Cookies** : `gtm.js` se charge avant l'accord. Avec le Consent Mode de Google, rien ne mesure sans accord, mais le script est chargé.
- **Touchent aux commandes, donc seulement sur demande** : la facture PDF retire les emojis ; la vignette d'aperçu reste sur le disque après qu'on retire l'article.

## 3. Règles

- **Mise en ligne** : seulement sur un « mets en prod » d'Alexandra pour CE lot, À TOUTE HEURE (plus de « hotfix » direct le soir), jamais déduit d'un « vas-y » ou d'un « dépêche ». Le 01/12, une mise en ligne sans ce mot a été bloquée par le garde-fou, et Alexandra a dit vers 19 h 45 : « Tu mets pas des trucs en prod n'importe comment, là, ça va pas. »
  - Avant : lui dire ce qui part et ce qui a été vérifié.
  - Un seul mail de nouveautés par mise en ligne : fondre les fichiers pas encore envoyés en un seul.
  - Pendant l'ouverture du marché, vérifier d'abord qu'il n'y a aucune activité : `docker compose -f docker-compose.prod.yml logs --since 15m api | grep -iE 'cart|checkout|commande' | grep -vc '\[sendcloud\]'`. Les avis SendCloud contiennent « commande » mais ne sont pas des achats.
  - Recette : § 8.
- **« Touche pas aux commandes »** (21/11) : ni données, ni logique (stand, caisse, factures, paiement, panier) sans demande explicite. On note, on ne corrige pas.
- **Données de prod** : lecture seule par SSH, et seulement avec son accord. Une modification passe par une migration ciblée qu'elle a demandée, jamais par un SQL direct.
- **Empreinte d'impression** : toucher `packages/types/src/*`, `pdf.ts`, `fichiers-impression.ts` ou `couleurs-image-fichier.ts` peut régénérer tous les fichiers d'impression. À éviter.
- Aucun essai de commande ni aucun ciel créé en prod : c'est de l'argent réel, c'est Alexandra qui essaie.
- Pas de « Co-Authored-By » ni de « Generated with Claude Code » dans les commits.
- **Style** : pas de look « gabarit IA » (surtitres à filet, capitales espacées…).
- **Mots** : dire « clients », jamais « clientes », partout.
- **Quota** : ménager celui d'Alexandra, avec peu d'agents à la fois et des chantiers simples (« simplifie au max le dev pour faire vite »).
- **Agents** : deux agents ne modifient jamais le même fichier en même temps. Un agent de workflow à qui l'on écrit en cours de route se dédouble : l'arrêter et le relancer.

## 4. Idées en réserve (seulement si Alexandra les demande)

- **Pour vendre plus au stand** (30/11) :
  - tablette ouverte directement sur une affiche presque finie ;
  - carte « Finissez chez vous » avec QR code et code promo du marché ;
  - exemples encadrés au mur du stand, avec prix ;
  - offre limitée au marché ;
  - deuxième affiche à prix réduit ;
  - compteur au BO des affiches commencées et vendues au stand.
- **Le calendrier 2027 de la famille** : titre, 12 mois, personnages en bas, anniversaires marqués d'un cœur ; même mécanique que le ciel. Environ une journée.
- **« Nous au marché de Noël »** : rien à coder ; Margaux dessine les fonds et un bonnet, et crée le produit au BO.
- **Un prénom sous chaque personnage** : touche au moteur d'impression, donc après le marché.

## 5. À faire avec Margaux

- **Publier** au BO l'affiche du stand quand elle le veut (§ 0, « En brouillon »).
- **Pixel Meta** :
  - dans Events Manager, DÉSACTIVER la « Correspondance avancée automatique » ;
  - ne PAS ajouter aussi le pixel dans GTM ;
  - dans le Gestionnaire de publicités, chaque ensemble optimisé sur les conversions doit avoir « Site web », le pixel 1156538100082754 et l'évènement « Achat ». Sinon : erreur « Fenêtre d'attribution non valide… #1885533 » ;
  - si le pixel n'y apparaît pas, l'attribuer au compte publicitaire dans les paramètres de l'entreprise.

  Limites connues :
  - pas de Purchase pour un paiement confirmé plus tard (il faudrait l'API Conversions) ;
  - GA4 reçoit les adresses à jeton dans page_location (à masquer dans GA4).
- **Vidéos de la tablette** : filmer 2-3 tutos (enregistrement d'écran, 20 à 40 s, sans son), les déposer au BO › Ventes stand, allumer l'interrupteur.
- **Premier vrai essai de « Créer des fonds »** (BO › Atelier) :
  - vérifier que le modèle accepte plusieurs images et le format 1024 × 1536 ;
  - juger le rendu « bâtiment / paysage » ;
  - recaler le coût par image (0,25 € estimé, `ia.fondCoutParVersionCents`).
- **Nettoyer les personnages de test en prod** (BO), avant un lot de démo :
  - la coiffure « TEST » (position 503), liée à « Femme 2 » ;
  - le second fauteuil (accessoire 17) de « Femme fauteuil roulant » ;
  - archiver « Femme test », « emond » et « ddd » ;
  - rattacher leur décor aux 6 affiches grisées : COMPIÈGNE Beaux-monts, Beaux-monts sunset et Hotel de ville, CÔTE D'OPALE Plage #2, MONTAGNE Neige, PARIS Tour Eiffel sunset #1 ;
  - imprimer une A4 d'essai en « Taille réelle ».
- **Une adresse en « @1gmail.com »** sur une fiche du stand (sans doute « @gmail.com ») : Margaux la corrige si elle connaît la personne.

## 6. Restés ouverts

- **Chiffres dans le PDF** (« ça met erreur, uniquement au téléchargement du PDF, pas avec toutes les polices ») : pas reproduit en local. Refaire le téléchargement qui échoue, PUIS lire les journaux de l'API de prod avec le numéro de la commande (accord d'Alexandra donné).
- **Ventes du stand disparues le 21/11** :
  - SAL-0002, 0003, 0004 et 0007 ont été supprimées sans trace (SAL-0001 : vente d'essai, à sa demande). À voir avec Margaux.
  - SAL-0002 et 0003 se restaurent depuis la sauvegarde « avant-restauration » du 21/11. Les sauvegardes de la base sont gardées 14 jours : **plus possible après le 5/12 environ**.
  - 0004 et 0007 sont perdues.

## 7. Pour Alexandra

- **Webhook Stripe live** : son URL doit être `https://memoryline.fr/api/payments/stripe/webhook`, car Stripe ne suit pas les redirections. Puis BO › Réglages › Paiements › « Vérifier ».

  Dans **Stripe › Payment method domains**, ajouter memoryline.fr. Pas vérifiable d'ici : à cocher quand c'est fait.
- **Search Console** : validée le 01/12 par le fichier `apps/web/public/google085bf728f0919f61.html`, à garder. Plan du site : `https://memoryline.fr/sitemap.xml`. Ensuite, lancer `node apps/web/scripts/verifier-anciennes-adresses.mjs https://memoryline.fr` et reprendre chaque ancienne adresse en 404 dans BO › Redirections.
- **Redirections Shopify** : PAS FAITES (une seule redirection en prod le 30/11). Dans l'admin Shopify, Contenu › Menus › Redirections d'URL › Exporter, puis BO › Boutique en ligne › Redirections › Importer. Ensuite, mettre le mot de passe sur la boutique Shopify.
- **Sauvegardes** :
  - les copier hors du serveur au moins une fois par semaine (la dernière ligne de `sauvegarder.sh` donne la commande) ;
  - `restaurer.sh` n'existe pas ;
  - ne jamais restaurer une sauvegarde d'avant le vidage du 17/11 à 08 h 38.

### Import de l'historique Shopify

L'import est prêt et sûr sur la base en service (`apps/api/scripts/import-historique.ts`).
- Il lit l'export natif, ou Matrixify.
- Il ne supprime rien. Il fusionne les clients par e-mail en complétant les fiches, sans rien écraser. Il n'abonne jamais une adresse désabonnée.
- Les numéros sont `SHOP-1001…`. Les commandes reprises restent hors des listes de travail ; l'API leur refuse facture, courriels, étiquette, encaissement et remboursement.
- Un client repris choisit son mot de passe par « mot de passe oublié ».

**Procédure :**
1. Les CSV (Clients › Exporter › Tous les clients ; Commandes › Exporter › Toutes les commandes) vont dans `data/exports/shopify/`.
2. `scp -r data/exports/shopify debian@…:~/import-shopify`.
3. Sur le serveur : `docker compose -f docker-compose.prod.yml cp ~/import-shopify api:/tmp/import-shopify`.
4. Aperçu : `docker compose -f docker-compose.prod.yml exec -w /app/apps/api -e IMPORT_DIR=/tmp/import-shopify api npx tsx scripts/import-historique.ts`.
5. `bash apps/api/scripts/sauvegarder.sh`.
6. La même commande que l'aperçu, avec `--pour-de-bon`.
7. Effacer `~/import-shopify` et `/tmp/import-shopify` (données personnelles).

**À trancher en lisant l'aperçu** :
- les commandes pending ou authorized de Shopify sont reprises hors ventes ;
- les payées non expédiées sont marquées traitées (à envoyer depuis Shopify) ;
- le taux de transformation sera gonflé sur les périodes Shopify.

## 8. Bon à savoir

**Mettre en ligne** (Git Bash, à la racine du dépôt ; seul ce qui est commité part) :
```
rm -f ../memoryline-deploiement.tar ../memoryline-deploiement.tar.gz
git -c core.autocrlf=false archive --format=tar -o ../memoryline-deploiement.tar HEAD -- . ':(exclude)data/memoryline-archive' ':(exclude)travaux'
tar --force-local -rf ../memoryline-deploiement.tar apps/api/fonts/AnotherShabby-Regular.ttf apps/web/public/fonts/AnotherShabby-Regular.ttf
gzip -9 ../memoryline-deploiement.tar
ssh -n -i ~/.ssh/memoryline_deploiement debian@51.255.34.187 "uptime; free -m"
scp -i ~/.ssh/memoryline_deploiement ../memoryline-deploiement.tar.gz debian@51.255.34.187:~/memoryline-deploiement.tar.gz
ssh -n -i ~/.ssh/memoryline_deploiement debian@51.255.34.187 "tar -xzf ~/memoryline-deploiement.tar.gz -C ~/memoryline apps/api/scripts/mettre-en-ligne.sh && bash ~/memoryline/apps/api/scripts/mettre-en-ligne.sh; rm -f ~/memoryline-deploiement.tar.gz"
```
- **Ce que fait `mettre-en-ligne.sh`** : la sauvegarde, la construction, les migrations et le redémarrage. Il efface aussi du serveur les fichiers retirés du dépôt.
- **Après chaque mise en ligne**, étiqueter le commit (`git tag prod-JJ-MM-HHhMM <commit> && git push origin <étiquette>`).
- **`travaux/`** (fichiers de travail, captures) ne part PAS sur le serveur depuis le 30/11 : il est exclu de l'archive et de `.dockerignore`. Les dossiers « à faire » (`a-faire-01-12`, `finir-a-faire`) ont été supprimés le 01/12 à la demande d'Alexandra ; le générateur de la liste des emojis est passé dans `packages/configurator/scripts`.
- **Nouveautés** : avant chaque mise en ligne, écrire `apps/api/nouveautes/AAAA-MM-JJ-HHMM.md` et le commiter. Il est au tutoiement, sans jargon, et dit ce qui change pour Margaux et ses clients et où le trouver au BO. Si elle a une action à faire, elle va en tête et en gras.
  - `mettre-en-ligne.sh` l'envoie à la boutique à la fin, avec une copie à Alexandra.
  - Un fichier déjà envoyé à la main commence par `<!-- envoyé : 2026-11-30 -->`.
  - Envoi à la main sur le serveur : `cd ~/memoryline && docker compose -f docker-compose.prod.yml exec -T api sh -c 'cd /app/apps/api && npx tsx scripts/envoyer-nouveautes.ts'` (`--essai` pour seulement voir le courrier).
- **Maintenance** : une page s'affiche pendant environ 2 minutes. Ne pas lancer PageSpeed à ce moment-là : le 17/11, un SEO à 42 venait de là.
- **Clé SSH** : `~/.ssh/memoryline_deploiement` est sur le PC du bureau. Sans elle (PC de la maison), on retire `-i …` et Alexandra tape elle-même le mot de passe.

**Vérifier avant de commiter** (conteneurs Docker locaux `memoryline-*`) :
- **Commandes** :
  - API : `npx tsc --noEmit -p .` puis `npx tsx --test tests/*.test.ts` dans `apps/api` ; 353 tests ou plus doivent passer.
  - BO : `npx astro check` dans `apps/admin`.
  - Site : `npx tsc --noEmit -p .` dans `apps/web` (0 erreur attendue).
  - Configurateur : `tsc` dans `packages/configurator`.
  - Migrations locales : `npm run db:migrate` dans `apps/api`.
- **Migration écrite à la main** :
  - son `when` dans `drizzle/meta/_journal.json` doit dépasser le plus grand `when` du journal, et son entrée va en dernier ;
  - drizzle 0.38 n'applique que les migrations dont le `when` dépasse celui de la dernière appliquée, et saute les autres sans rien dire (« ✓ Migrations appliquées » quand même). Le 20/11, une entrée glissée au milieu avec un `when` trop grand a dû être renommée et remise en fin de liste (`0110_affiches_demo`) ;
  - une autre session peut écrire une migration en même temps : relire la fin du journal juste avant. La dernière est la 0134.
- **Essais à l'écran** : Chrome sans écran piloté par script (CDP), jamais en prenant la main sur l'écran.
- **Compte d'essai du BO local** : le recréer avec `pnpm --filter @memoryline/api run create-admin <email> <mdp> owner`.

**Environnement local**
- **Les deux PC** font tourner la pile Docker sur une **copie de la prod** neutralisée : clés de paiement effacées, relances coupées, e-mails en `@exemple.invalid`, téléphones vidés.
  - Le service `db18` (postgres:18, conteneur `memoryline-db18`) est déclaré dans `docker-compose.override.yml` (exclu de git).
  - Les images de prod sont copiées dans `data/assets`.
  - PC de la maison : pour recharger la copie, voir `Documents/memory-line/copie-prod/LISEZMOI.txt`.
- **Docker Desktop** peut être arrêté : le relancer, puis `docker start memoryline-db18` si la base n'est pas démarrée (puis `docker restart memoryline-api` si le site répond 503).
- **Mémoire de Docker (PC du bureau)** : plafonnée à 4 Go par `C:\Users\Porhansl\.wslconfig` (02/12, « il faudrait que docker prenne moins de ram » ; 2 Go d'échange, mémoire inutilisée rendue à Windows). Prend effet après `wsl --shutdown`. Pour revenir en arrière : supprimer le fichier, puis `wsl --shutdown`.
- **Adresses** : site `http://localhost:8080`, BO `http://localhost:4322/bo`.
- **Recette des tests** sur une base JETABLE (Git Bash, racine du dépôt), conteneur `memoryline-db` (ou `memoryline-db18`) :
  ```
  URL=$(grep -oE 'postgres://memoryline:[^@"]+@db:5432/memoryline' docker-compose.yml)_essais
  docker exec memoryline-db createdb -U memoryline memoryline_essais
  docker exec -e DATABASE_URL="$URL" memoryline-api sh -c 'case "$DATABASE_URL" in *@db:5432/memoryline_essais) echo LOCALE;; *) echo AUTRE;; esac'
  MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL="$URL" -w /app/apps/api memoryline-api sh -c 'npx tsx src/db/migrate.ts'
  MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL="$URL" -w /app/apps/api memoryline-api sh -c 'npx tsx --test tests/fonds-ia-base.test.ts tests/factures-zip.test.ts tests/cartes-cadeaux-caisse.test.ts tests/ia-composition.test.ts'
  docker exec memoryline-db dropdb -U memoryline memoryline_essais
  ```
  - La troisième commande doit répondre LOCALE avant d'aller plus loin. La garde des tests (`@db:5432/` et NODE_ENV) ne les laisse jamais tourner ailleurs.
- **Ciel étoilé** :
  - les ombres sont vectorisées depuis les planches de `Documents/memory-line/protos/ombres*.png` (PC de la maison) ;
  - `apps/api/src/ciel-ombres-2.ts` est GÉNÉRÉ ;
  - l'URL `/ia/ciel/silhouettes?v=…` doit changer de version quand les ombres changent (cache du navigateur).

**Serveur**
- **Mémoire** : il n'a que 3,8 Go. **Ne jamais lancer de préparation en masse pendant une mise en ligne** : le 17/11 au soir, le VPS est resté une heure sans répondre.
- Le VPS n'est pas dans le compte OVH du domaine.
- **SSH** : après trop de connexions ratées, OpenSSH bloque l'adresse pendant environ 10 minutes. Ne pas insister, réessayer une fois plus tard.
- **Cache Docker** : le crontab de debian lance `apps/api/scripts/vider-cache-docker.sh` chaque nuit à 1 h (heure de Paris). Il garde 3 Go. Journal : `sauvegardes/journal-cache.txt`.
- **Sauvegarde** : chaque nuit à 3 h 30 et à chaque mise en ligne (`sauvegarder.sh`). Une seule copie de la base par jour (la dernière de la journée écrase les autres), gardée 14 jours ; 7 jours pour les fichiers.
- **Disque** : 18 Go libres sur 40 au 30/11.
  - Les visuels (`data/assets`) font environ 3,5 Go. Leur cache se vide tout seul de ce qui n'a pas servi depuis 60 jours.
  - Les journaux des conteneurs sont limités à 3 × 10 Mo chacun.
- **Journal de l'API** : `docker compose -f docker-compose.prod.yml logs api`, dans `~/memoryline`. Il est perdu à chaque mise en ligne (conteneur recréé).
- **Page de maintenance à la main** : `touch ~/memoryline/maintenance/ACTIVE`, puis `rm`.
- **Variables du `.env`** : pour les lister sans les secrets, `grep -oE '^[A-Za-z_]+=' ~/memoryline/.env`.
- **Piège** : un copier-coller depuis une conversation change `www.memoryline.fr` en lien Markdown, jusque dans le `.env`. Contrôler avec `grep '^DOMAINE_WWW=' .env | tr '.' ' '`.

**Règles du dépôt**
- Ne jamais lire ni afficher un `.env`. Les clés de prod, Alexandra les saisit elle-même.
- **Fichiers à ne jamais commiter** : `.env`, `data/`, `sauvegardes/`, les polices AnotherShabby, `.claude/`, `docker-compose.override.yml`, les PNG de la racine.
- Ne plus jamais lancer `vider-donnees-test.sh`.
- **Pas de branche de travail** : tout va dans `main`. Ce qui reste à faire va dans ce fichier, et un travail commencé mais pas fini va en patch dans `travaux/`.
- **Suppression** : on archive d'abord. La suppression définitive ne vaut que pour un élément déjà archivé (`apps/api/src/suppression.ts`). Une commande payée ou facturée n'est jamais supprimée.
- **Langues** : textes pour Margaux au tutoiement, BO au vouvoiement, textes du site dans `apps/web/src/i18n/ui.ts` en 7 langues (fr, en, de, it, es, ja, zh).
- **Windows** : les antislashs sont mangés dans `node -e '…'` et dans certains heredocs. Écrire le code dans un fichier.
- **Fichiers supprimés** : des commentaires du code citent `AUDIT-SEO.md` (repères CNT-3, VIT-2…) ou `MISE-EN-PROD.md`. Ces fichiers ont été supprimés le 18/11 ; on les relit dans l'historique : `git show 1fdff55:AUDIT-SEO.md`.
