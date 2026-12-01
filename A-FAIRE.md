# À faire — Memory Line (ménage du 30/11 au soir)

Fichier de reprise, à lire en premier. **`main` fait foi** : la prod est une mise en ligne de `main` (ou, exceptionnellement, d'une étiquette `prod-…` quand `main` contenait du travail non vérifié). L'historique et le détail de chaque travail sont dans `git log` et dans les commentaires du code (versions longues de ce fichier : `git show 5b09d99:A-FAIRE.md`, `git show 93da4f0:A-FAIRE.md`, `git show 108d185:A-FAIRE.md`).

## 0. État au 30/11 au soir

- **En ligne** : tout `main` (étiquette `prod-30-11-soir`, puis la mise en ligne de 20 h 15 : plus de case « Frais de port encaissés » aux ventes du stand). Tout le travail des 28-30/11 est en prod : cookies (« Gérer les cookies », pas de bandeau à la tablette), plein écran et étape « Texte » sur toutes les affiches, petits défauts du configurateur, BO « Tout traduire », pages légales et recherche en japonais et chinois, mur de photos, texte déplaçable, taille des personnages, défilement infini de la page du stand, stand sans code, écran de veille vidéo de la tablette, pixel Meta.
- **En brouillon au BO, donc invisibles pour les clientes** (à publier quand Margaux le veut) : l'affiche du stand de Mulhouse (`mulhouse-marche-de-noel-affiche-personnalisee`, passée en brouillon le 28/11 à 10 h 09) et le mur de photos (`mur-de-photos` : vérifier son prix, repris de l'affiche photo, et lui mettre une image).
- Marché de Noël de Mulhouse : du 20/11 au 27/12, 11 h – 20 h.
- **Vérifications** (Alexandra, 30/11 : « tu fais plus les vérifs tu fais minimum c moi qui teste tout côté front ») : compiler et tests rapides seulement ; pas de parcours au navigateur ni d'agents de relecture. Alexandra teste le front.
- Abandonnés (ne plus proposer) : message rouge « crédit » ; lectures de contrôle des ventes du stand du 26/11 ; personnages refaits des affiches classiques (Alexandra fournira elle-même les nouveaux personnages ; ancien travail récupérable : `git checkout 3e005f2 -- travaux/personnages-unifies`) ; retouche du chat de « Papa, trois enfants et un chat » ; essai réel de « Tout traduire » en local ; aperçu trop petit sur téléphone tenu en largeur ; mot de passe/jeton dans l'adresse de la tablette (risque accepté le 30/11).

## 0.1 Ce qui RESTE pour Claude (code)

0. **Ciel étoilé : les ombres comme les autres personnages** (01/12 vers 17 h, arrêté par Alexandra : « arrête et mets dans à faire »). À reprendre EN PREMIER.
   - **Pas encore en prod, à mettre en ligne par Alexandra** : `main` à `d945535` (repères Canva des personnages, autres figés au glisser, ajout jamais par-dessus, plus de ⇄ sur le ciel). La prod est à `9bacd73` (`prod-01-12-17h20`).
   - **Demandé pour le ciel** (Alexandra, 01/12) : glisser chaque ombre SUR SA LIGNE seulement (souris et doigt, pas de haut/bas, chevauchement permis) ; repères comme Canva (`calerPersonnage` + `creerReperes().montrerEcarts`, déjà dans packages/configurator, reperes-alignement.ts) ; au premier glisser, les autres ombres figées à leur place ; une ombre ajoutée ne se pose jamais sur une autre (place libre la plus proche, comme `eviterLesPersonnagesPoses`, store.ts) ; un curseur de taille SOUS CHAQUE ombre de la liste (0,7–1,3) ; le curseur « Taille des personnages » à GAUCHE, sous l'aperçu, comme sur l'affiche personnalisée ; ne pas remettre le ⇄.
   - **Commencé, non commité dans le code** : `travaux/ciel-ombres/ombres-deplacables-01-12.patch` (`git apply` depuis la racine). Côté serveur seulement, inachevé et non vérifié : `milieux` par scène et `boites` rendues par `placerSilhouettes` (ciel-silhouettes.ts), début de `placesSilhouettes` dans ciel.ts.
   - **Reste** : finir l'API (validation stricte dans `lireReglagesCiel`, `echellesSilhouettes` par scène, éviter les ombres posées, prompt JSON, liste `garde` de GET reglages, boîtes dans la réponse de POST /ia/ciel, test d'empreinte « absent = rendu identique ») ; le site (poignées sur l'aperçu à partir des boîtes, fantôme, redessin au lâcher, repères, curseurs, phrase d'aide ciel.* dans toutes les langues).
0 bis. **« 3 derniers jours » dans les périodes des chiffres** (01/12, Alexandra : « il faut ajouter les 3 derniers jours », capture de « Chiffres de Marché de Noël Mulhouse » : Aujourd'hui / 7 / 30 / 90 derniers jours). Une ligne à ajouter dans `PERIODES` (`apps/admin/src/lib/periode-liste.ts`), entre « Aujourd'hui » et « 7 derniers jours » : `{ jours: 3, label: "3 derniers jours", compare: "aux 3 jours précédents" }`. Servi aux chiffres des commandes et du stand (`OrderStats.astro`, `OrderTable.astro`). Vérifier que l'API accepte 3 jours, et compléter `apps/admin/tests/periode-liste.test.mjs`.
1. **Défilement infini dans le BO** (30/11, « vérifie tous les écrans » : fait seulement pour la page du stand) : BO Clients (50 par page, API plafonnée à 200), BO IA (60, API à 200), BO Personnages (pages de 6), listes plafonnées par l'API (produits, menu, collections à 1 000 ; cartes cadeaux à 500 ; promotions à 60), `affiches-demo.ts` (`.limit(200)`), page des affiches du site (réglage « affiches par page »).
2. **Page /mulhouse de la tablette** : sa grille montrait une collection de 80 affiches, pas seulement l'Alsace (Neuschwanstein). À regarder avec Margaux : elle remplace la grille au BO (Pages › mulhouse), ou une migration pose la liste de 64 (0101_page_mulhouse.sql).
3. **Vitesse** : passe « 4G lente » ; relancer PageSpeed après le changement d'image de l'accueil (Alexandra la remplace elle-même). Au 17/11 : SEO, accessibilité et bonnes pratiques à 100, performance à 78.
4. **Japonais et chinois, restes** : noms des pièces du module sans traduction au BO ; un texte ja/zh tapé sur l'affiche ne s'imprime pas (polices d'impression : après le marché).
5. **À la demande seulement** : mur de photos en paysage, réglages d'arrondi et d'espace, rouvrir un mur depuis le panier ; « Reprendre les affiches de la page d'un stand » dans les affiches de démonstration ; idées en réserve (0.4).
6. **En attente d'un autre** : import Shopify (les deux CSV d'Alexandra, § 4) ; « Continuer avec Google » (identifiant client de Margaux : origine `https://memoryline.fr`, redirection `https://memoryline.fr/api/compte/google/retour`, marche à suivre https://claude.ai/artifact/Nvgds4ofJy18vtSGZhVLZ8 ; code rangé, `git revert 4748977` pour le remettre ; `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` posés par Alexandra dans `~/memoryline/.env`, puis `docker compose -f docker-compose.prod.yml up -d --force-recreate api` ; phrase sur Google dans la page Confidentialité).

## 0.1 bis À décider par Alexandra

- Affiche du stand : brancher le contrôle serveur de la couleur du motif (`couleurDuMotifRefusee`, prêt et testé, PAS branché : « touche pas aux commandes ») ; la ligne 2 par défaut reste en français dans toutes les langues. Pendant le marché, masquer un motif plutôt que l'archiver.
- Cookies : `gtm.js` se charge avant l'accord (Consent Mode de Google : rien ne mesure sans accord, mais le script est chargé).
- Touchent aux commandes, donc seulement sur demande : la facture PDF retire les emojis ; la vignette d'aperçu reste sur le disque après qu'on retire l'article.

## 0.2 Règles

- **Mise en ligne** : hors ouverture du marché (avant 11 h, après 20 h), Claude met en ligne directement en mode « hotfix ». Pendant l'ouverture : seulement sur un « met en prod » d'Alexandra pour CE changement, après avoir vérifié qu'il n'y a aucune activité (`docker compose -f docker-compose.prod.yml logs --since 15m api | grep -ciE 'cart|checkout|commande'`). Recette : § 5.
- **« Touche pas aux commandes »** (21/11) : ni données, ni logique (stand, caisse, factures, paiement, panier) sans demande explicite. On note, on ne corrige pas.
- **Empreinte d'impression** : toucher `packages/types/src/*`, `pdf.ts`, `fichiers-impression.ts` ou `couleurs-image-fichier.ts` peut régénérer tous les fichiers d'impression. À éviter.
- Aucun essai de commande ni aucun ciel créé en prod : c'est de l'argent réel, c'est Alexandra qui essaie.
- Pas de « Co-Authored-By » ni de « Generated with Claude Code » dans les commits.
- Pas de look « gabarit IA » (surtitres à filet, capitales espacées…).
- Ménager le quota d'Alexandra : peu d'agents à la fois, chantiers simples (« simplifie au max le dev pour faire vite »).

## 0.3 Environnement local

- **PC de la maison** : la pile Docker tourne sur une **copie de la prod** : service `db18` (postgres:18, conteneur `memoryline-db18`, port 5436) dans `docker-compose.override.yml` (exclu de git), base restaurée depuis un dump de prod puis neutralisée (clés de paiement effacées, relances coupées, e-mails en `@exemple.invalid`), images de prod copiées dans `data/assets`. Pour la recharger : `Documents/memory-line/copie-prod/LISEZMOI.txt`.
- **PC du bureau** : pas de copie de la prod ; base locale `memoryline-db` (ancienne, sans les dernières migrations), pas de clé OpenAI ni de boîte d'essai des courriers. Docker Desktop peut être arrêté : le relancer (`%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`).
- Site `http://localhost:8080`, BO `http://localhost:4322/bo`.
- Recette des tests sur une base JETABLE (Git Bash, racine du dépôt), conteneur `memoryline-db` (ou `memoryline-db18`) :
  ```
  URL=$(grep -oE 'postgres://memoryline:[^@"]+@db:5432/memoryline' docker-compose.yml)_essais
  docker exec memoryline-db createdb -U memoryline memoryline_essais
  docker exec -e DATABASE_URL="$URL" memoryline-api sh -c 'case "$DATABASE_URL" in *@db:5432/memoryline_essais) echo LOCALE;; *) echo AUTRE;; esac'
  MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL="$URL" -w /app/apps/api memoryline-api sh -c 'npx tsx src/db/migrate.ts'
  MSYS_NO_PATHCONV=1 docker exec -e DATABASE_URL="$URL" -w /app/apps/api memoryline-api sh -c 'npx tsx --test tests/fonds-ia-base.test.ts tests/factures-zip.test.ts tests/cartes-cadeaux-caisse.test.ts tests/ia-composition.test.ts'
  docker exec memoryline-db dropdb -U memoryline memoryline_essais
  ```
  - La troisième commande doit répondre LOCALE avant d'aller plus loin. La garde des tests (`@db:5432/` et NODE_ENV) ne les laisse jamais tourner ailleurs.
- Ciel étoilé : les ombres sont vectorisées depuis les planches de `Documents/memory-line/protos/ombres*.png` (PC de la maison) ; `apps/api/src/ciel-ombres-2.ts` est GÉNÉRÉ ; l'URL `/ia/ciel/silhouettes?v=…` doit changer de version quand les ombres changent (cache du navigateur).

## 0.4 Idées en réserve (seulement si Alexandra les demande)
- **Pour vendre plus au stand** (30/11) : tablette ouverte directement sur une affiche presque finie ; carte « Finissez chez vous » avec QR code et code promo du marché ; exemples encadrés au mur du stand avec prix ; offre limitée au marché ; deuxième affiche à prix réduit ; compteur au BO des affiches commencées et vendues au stand.
- **Le calendrier 2027 de la famille** : titre, 12 mois, personnages en bas, anniversaires marqués d'un cœur ; même mécanique que le ciel. Environ une journée.
- **« Nous au marché de Noël »** : rien à coder ; Margaux dessine les fonds et un bonnet, et crée le produit au BO.
- **Un prénom sous chaque personnage** : touche au moteur d'impression, donc après le marché.

## 0.5 Décidé
- **21/11** (Alexandra : « touche pas aux commandes ») : on ne touche à aucune commande, ni à leurs données, ni à leur logique, ni à la caisse. SAL-0006 : validée à 11 h 32 (29 €), rouverte, revalidée à 20 h 03 pour un autre client (35 €) ; la vente du matin reste hors des comptes, et une vente rouverte ne se referme pas d'elle-même. Écartées : trace de chaque suppression de vente ; suppression d'une vente payée seulement si annulée ou en test.

## 0.6 À faire avec Margaux

- **Publier** au BO l'affiche du stand et le mur de photos quand elle le veut (0, « En brouillon »).
- **Pixel Meta** : dans Events Manager, DÉSACTIVER la « Correspondance avancée automatique » ; ne PAS ajouter aussi le pixel dans GTM. Dans le Gestionnaire de publicités, chaque ensemble optimisé sur les conversions doit avoir « Site web », le pixel 1156538100082754 et l'évènement « Achat » (sinon erreur « Fenêtre d'attribution non valide… #1885533 ») ; si le pixel n'y apparaît pas, l'attribuer au compte publicitaire dans les paramètres de l'entreprise. Limites connues : pas de Purchase pour un paiement confirmé plus tard (il faudrait l'API Conversions) ; GA4 reçoit les adresses à jeton dans page_location (à masquer dans GA4).
- **Vidéos de la tablette** : filmer 2-3 tutos (enregistrement d'écran, 20 à 40 s, sans son), les déposer au BO › Ventes stand, allumer l'interrupteur.
- **Premier vrai essai de « Créer des fonds »** (BO › Atelier) : vérifier que le modèle accepte plusieurs images et le format 1024 × 1536, juger le rendu « bâtiment / paysage », recaler le coût par image (0,25 € estimé, `ia.fondCoutParVersionCents`).
- **Nettoyer les personnages de test en prod** (BO), avant un lot de démo : coiffure « TEST » (position 503) liée à « Femme 2 » ; second fauteuil (accessoire 17) de « Femme fauteuil roulant » ; archiver « Femme test », « emond » et « ddd » ; rattacher leur décor aux 6 affiches grisées (COMPIÈGNE Beaux-monts, Beaux-monts sunset et Hotel de ville, CÔTE D'OPALE Plage #2, MONTAGNE Neige, PARIS Tour Eiffel sunset #1) ; imprimer une A4 d'essai en « Taille réelle ».

## 0.7 Restés ouverts

- **Chiffres dans le PDF** (« ça met erreur, uniquement au téléchargement du PDF, pas avec toutes les polices ») : pas reproduit en local. Refaire le téléchargement qui échoue, PUIS lire les journaux de l'API de prod (accord d'Alexandra donné) avec le numéro de la commande.
- **Ventes du stand disparues le 21/11** : SAL-0002, 0003, 0004 et 0007 supprimées sans trace (SAL-0001 : vente d'essai, à sa demande). À voir avec Margaux ; SAL-0002 et 0003 se restaurent depuis la sauvegarde « avant-restauration » du 21/11 — les sauvegardes de la base sont gardées 14 jours : **plus possible après le 5/12 environ** ; 0004 et 0007 sont perdues.

## 3. Pour Alexandra

- **Webhook Stripe live** : son URL doit être `https://memoryline.fr/api/payments/stripe/webhook` (Stripe ne suit pas les redirections), puis BO › Réglages › Paiements › « Vérifier ». Et **Stripe › Payment method domains** : ajouter memoryline.fr. (Pas vérifiable d'ici : à cocher quand c'est fait.)
- **Search Console** : propriété « Domaine » memoryline.fr (un TXT de plus dans la zone OVH, sans toucher au SPF) et plan du site ; puis `node apps/web/scripts/verifier-anciennes-adresses.mjs https://memoryline.fr` et chaque ancienne adresse en 404 dans BO › Redirections.
- **Redirections Shopify** : PAS FAITES (1 seule redirection en prod le 30/11) : admin Shopify › Contenu › Menus › Redirections d'URL › Exporter, puis BO › Boutique en ligne › Redirections › Importer. Ensuite, mettre le mot de passe sur la boutique Shopify.
- **Sauvegardes** : les copier hors du serveur au moins une fois par semaine (la dernière ligne de `sauvegarder.sh` donne la commande). `restaurer.sh` n'existe pas. Ne jamais restaurer une sauvegarde d'avant le vidage du 17/11 à 08 h 38.

## 4. Import de l'historique Shopify

L'import est prêt et sûr sur la base en service (`apps/api/scripts/import-historique.ts`).
- Il lit l'export natif, ou Matrixify.
- Il ne supprime rien. Il fusionne les clientes par e-mail en complétant les fiches, sans rien écraser. Il n'abonne jamais une adresse désabonnée.
- Les numéros sont `SHOP-1001…`. Les commandes reprises restent hors des listes de travail ; l'API leur refuse facture, courriels, étiquette, encaissement et remboursement.
- Une cliente reprise choisit son mot de passe par « mot de passe oublié ».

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

## 5. Bon à savoir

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
- `mettre-en-ligne.sh` fait la sauvegarde, la construction, les migrations et le redémarrage. Il efface aussi du serveur les fichiers retirés du dépôt.
- `travaux/` (fichiers de travail, captures) ne part PAS sur le serveur depuis le 30/11 (exclu de l'archive et de `.dockerignore`) : le serveur n'en a pas besoin.
- Avant chaque mise en ligne, écrire `apps/api/nouveautes/<date>.md` (ex. `2026-11-30-1430.md` ; tutoiement, sans jargon, ce qui change pour Margaux et ses clientes et où le trouver au BO) et le commiter : `mettre-en-ligne.sh` l'envoie à la boutique à la fin (30/11). Un fichier déjà envoyé à la main commence par `<!-- envoyé : 2026-11-30 -->`. Envoi à la main sur le serveur : `cd ~/memoryline && docker compose -f docker-compose.prod.yml exec -T api sh -c 'cd /app/apps/api && npx tsx scripts/envoyer-nouveautes.ts'` (`--essai` pour seulement voir le courrier).
- Une page de maintenance s'affiche pendant environ 2 minutes. Ne pas lancer PageSpeed à ce moment-là : le 17/11, un SEO à 42 venait de là.
- La clé `~/.ssh/memoryline_deploiement` est sur le PC du bureau. Sans elle (PC de la maison), on retire `-i …` et Alexandra tape elle-même le mot de passe.

**Vérifier avant de commiter** (conteneurs Docker locaux `memoryline-*`) :
- API : `npx tsc --noEmit -p .` puis `npx tsx --test tests/*.test.ts` dans `apps/api` ; 353 tests ou plus doivent passer.
- BO : `npx astro check` dans `apps/admin`.
- Site : `npx tsc --noEmit -p .` dans `apps/web` (0 erreur attendue).
- Configurateur : `tsc` dans `packages/configurator`.
- Migrations locales : `npm run db:migrate` dans `apps/api`.
- Migration écrite à la main : son `when` dans `drizzle/meta/_journal.json` doit dépasser le plus grand `when` du journal, et son entrée va en dernier. drizzle 0.38 n'applique que les migrations dont le `when` dépasse celui de la dernière appliquée, et saute les autres sans rien dire (« ✓ Migrations appliquées » quand même) : le 20/11, une entrée glissée au milieu avec un `when` trop grand a dû être renommée et remise en fin de liste (`0110_affiches_demo`). Une autre session peut écrire une migration en même temps : relire la fin du journal juste avant.
- Essais à l'écran : Chrome sans écran piloté par script (CDP), jamais en prenant la main sur l'écran.
- Compte d'essai du BO local : le recréer avec `pnpm --filter @memoryline/api run create-admin <email> <mdp> owner`.

**Serveur**
- Il n'a que 3,8 Go de mémoire. **Ne jamais lancer de préparation en masse pendant une mise en ligne** : le 17/11 au soir, le VPS est resté une heure sans répondre.
- Le VPS n'est pas dans le compte OVH du domaine.
- Après trop de connexions SSH ratées, OpenSSH bloque l'adresse pendant environ 10 minutes : ne pas insister, réessayer une fois plus tard.
- Cache Docker : le crontab de debian lance `apps/api/scripts/vider-cache-docker.sh` chaque nuit à 1 h (heure de Paris). Il garde 3 Go. Journal : `sauvegardes/journal-cache.txt` (18/11 à 1 h : 2 Go libérés).
- Sauvegarde : chaque nuit à 3 h 30 (`sauvegarder.sh`) ; 14 jours pour la base, 7 pour les fichiers (copies liées, environ 3 Go en tout).
- Place sur le disque au 18/11 : 15 Go pris sur 40. Les visuels (`data/assets`) font 3,4 Go. Leur cache se vide tout seul de ce qui n'a pas servi depuis 60 jours ; le 18/11, 530 Mo de fonds devenus inutiles le 16/11 ont été effacés à la main. Les journaux des conteneurs sont limités à 3 × 10 Mo chacun.
- Journal de l'API : `docker compose -f docker-compose.prod.yml logs api`, dans `~/memoryline`.
- Page de maintenance à la main : `touch ~/memoryline/maintenance/ACTIVE`, puis `rm`.
- Lister les variables du `.env` sans les secrets : `grep -oE '^[A-Za-z_]+=' ~/memoryline/.env`.
- Ménage du 30/11 (accord d'Alexandra) : plus de vieilles copies du `.env` (il ne reste que `.env` et `.env.example`), plus de `~/.env` parasite, plus d'images Docker `secours-*`, plus de `travaux/` ni de copies temporaires. 18 Go libres sur 40.
- **Piège** : un copier-coller depuis une conversation change `www.memoryline.fr` en lien Markdown, jusque dans le `.env`. Contrôler avec `grep '^DOMAINE_WWW=' .env | tr '.' ' '`.

**Règles**
- Ne jamais lire ni afficher un `.env`. Les clés de prod, Alexandra les saisit elle-même.
- Ne jamais commiter `.env`, `data/`, `sauvegardes/`, les polices AnotherShabby, `.claude/launch.json` ni `docker-compose.override.yml`.
- Ne plus jamais lancer `vider-donnees-test.sh`.
- Pas de branche de travail : tout va dans `main`, et ce qui reste à faire va dans ce fichier.
- On archive d'abord. La suppression définitive ne vaut que pour un élément déjà archivé (`apps/api/src/suppression.ts`). Une commande payée ou facturée n'est jamais supprimée.
- Textes pour Margaux au tutoiement, BO au vouvoiement, textes du site dans `apps/web/src/i18n/ui.ts` en 7 langues (fr, en, de, it, es, ja, zh).
- Sous Windows, les antislashs sont mangés dans `node -e '…'` et dans certains heredocs : écrire le code dans un fichier.
- Des commentaires du code citent `AUDIT-SEO.md` (repères CNT-3, VIT-2…) ou `MISE-EN-PROD.md`. Ces fichiers ont été supprimés le 18/11 ; on les relit dans l'historique : `git show 1fdff55:AUDIT-SEO.md`.
