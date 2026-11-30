# À faire — Memory Line (remis au propre le 30/11)

Fichier de reprise, à lire en premier. **`main` fait foi** : la prod est une mise en ligne de `main` (ou, exceptionnellement, d'une étiquette `prod-…` quand `main` contenait du travail non vérifié). L'historique et le détail de chaque travail sont dans `git log` et dans les commentaires du code (versions longues de ce fichier : `git show 93da4f0:A-FAIRE.md`, `git show 108d185:A-FAIRE.md`). Ce que Margaux doit faire de son côté, elle le sait : ce n'est pas suivi ici.

## 0. État au 30/11 après-midi

- **En ligne** : étiquette `prod-30-11-aprem` (`32c3fbc`, 30/11 vers 14 h 30) = `dd2c0ef` (pixel Meta) + défilement infini de la page du stand (plus de plafond à 200 affiches) + **stand sans code** (adresse de la tablette inchangée `/?stand=<numéro>`) + **écran de veille vidéo** de la tablette (BO › Ventes stand › « Vidéos de la tablette », migration 0124). Faite depuis un arbre à part (`../ml-hotfix`) parce que `main` contenait du travail non vérifié.
- **Sur `main`, vérifié, PAS en ligne** (part à la prochaine mise en ligne de `main`) :
  - travail du 28/11 fini et relu (`1395354`) : « Gérer les cookies » + pas de bandeau à la tablette + en-tête 768–1280 px ; petits défauts du configurateur, emojis (avertissement non imprimable, ♥ ☀ ❄ en couleur) partout y compris photo IA et ciel ; BO « Tout traduire » d'une page ; pages légales et recherche en japonais et chinois (migration 0123, son `when` est repoussé après 0124 exprès) ; panier : rien pour un motif seul ; plein écran avec l'étape « Texte » à part sur toutes les affiches (3 étapes pour une affiche à un seul fond, accord d'Alexandra) ;
  - recadrage de la photo avant l'affiche IA ; repères d'alignement « comme sur Canva » et boutons gauche/centre/droite quand on fait glisser une ligne (fenêtre photo IA) ;
  - courrier des nouveautés envoyé à la boutique (copie à Alexandra) à chaque mise en ligne (§5) ;
  - **mur de photos** : serveur fait (4 modèles en portrait, fond blanc par défaut, composition pleine définition, produit en brouillon par la migration 0125) ; la fenêtre et sa relecture sont EN COURS le 30/11 après-midi — vérifier qu'elles sont commitées avant de mettre en ligne.
- Marché de Noël de Mulhouse : du 20/11 au 27/12, 11 h – 20 h.
- Abandonnés par Alexandra (ne plus proposer) : message rouge « crédit » ; lectures de contrôle des ventes du stand du 26/11 ; personnages refaits des affiches classiques (dossier supprimé, récupérable : `git checkout 3e005f2 -- travaux/personnages-unifies` ; **Alexandra fournira elle-même les nouveaux personnages**) ; retouche du chat de « Papa, trois enfants et un chat » ; essai réel de « Tout traduire » en local ; aperçu trop petit sur téléphone tenu en largeur ; mot de passe/jeton dans l'adresse de la tablette (risque d'intrusion accepté le 30/11 : « les gens connaissent pas l'url »).

## 0.1 Ce qui RESTE

1. **Finir le mur de photos** (fenêtre + relecture), puis à la prochaine mise en ligne : Margaux publie le produit « Mur de photos » au BO, vérifie son prix (repris de l'affiche photo) et lui met une image. Plus tard, à la demande : paysage, réglages d'arrondi et d'espace, rouvrir un mur depuis le panier (les photos d'origine sont purgées après 6 h).
2. **Mettre `main` en ligne** quand Alexandra le dit, avec le fichier `apps/api/nouveautes/<date>.md` (§5). Pendant l'ouverture du marché : seulement sur son « met en prod ».
3. **Avec la copie de la prod (PC de la maison)** : refaire en vrai les parcours vérifiés le 30/11 sur base jetable ou réponses simulées (fiches produit, motifs du stand, ja/zh). Sur le PC du bureau, la base locale `memoryline-db` n'a pas les dernières migrations : les fiches produit locales répondent 503 tant qu'on ne les y passe pas.
4. **Affiche du stand de Mulhouse, à décider** : brancher le contrôle serveur de la couleur du motif (`couleurDuMotifRefusee`, prêt et testé, PAS branché : « touche pas aux commandes ») ; la ligne 2 par défaut reste en français dans toutes les langues. Pendant le marché, masquer un motif plutôt que l'archiver.
5. **Pixel Meta, à dire à Margaux** : dans Events Manager, DÉSACTIVER la « Correspondance avancée automatique » ; ne PAS ajouter aussi le pixel dans GTM. Limites connues : pas de Purchase pour un paiement confirmé plus tard (il faudrait l'API Conversions) ; GA4 reçoit les adresses à jeton dans page_location (à masquer dans GA4) ; gtm.js se charge avant l'accord (Consent Mode, à décider).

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
- **Vidéos de la tablette** : filmer 2-3 tutos (enregistrement d'écran, 20 à 40 s, sans son), les déposer au BO › Ventes stand, allumer l'interrupteur.
- **Premier vrai essai de « Créer des fonds »** : vérifier que le modèle accepte plusieurs images et le format 1024 × 1536, juger le rendu « bâtiment / paysage », recaler le coût par image (0,25 € estimé, `ia.fondCoutParVersionCents`).
- **Nettoyer les personnages de test en prod** (BO) : coiffure « TEST » de « Femme 2 », second fauteuil de « Femme fauteuil roulant », archiver « Femme test », « emond » et « ddd », rattacher leur décor aux 6 affiches grisées, imprimer une A4 d'essai en « Taille réelle ».

## 0.7 Restés ouverts
- **Chiffres dans le PDF** (« ça met erreur, uniquement au téléchargement du PDF, pas avec toutes les polices ») : pas reproduit en local. Refaire le téléchargement qui échoue, PUIS lire les journaux de l'API de prod (accord d'Alexandra donné) avec le numéro de la commande.
- **Ventes du stand disparues** : SAL-0002, 0003, 0004 et 0007 supprimées sans trace (SAL-0001 : vente d'essai, à sa demande). À voir avec Margaux ; SAL-0002 et 0003 se restaurent (sauvegarde « avant-restauration »), 0004 et 0007 sont perdues.

## 2. Dans le code (Claude)

- **Défilement infini sur les autres écrans** (30/11, « vérifie tous les écrans ») : fait seulement pour la page du stand. Repérés, non traités : BO Clients (50 par page, API plafonnée à 200), BO IA (60 par page, API à 200), BO Personnages (pages de 6), listes du BO limitées par l'API (produits, menu, collections à 1 000 ; cartes cadeaux à 500 ; promotions à 60), `affiches-demo.ts` (`.limit(200)`), page des affiches du site (réglage « affiches par page »).
- **Affiches de démonstration (BO › Atelier)** : pas de « Reprendre les affiches de la page d'un stand » ; à ajouter si Margaux le demande (`api.stands()`, `api.page(id)`, `references` → `ex-<id>`).
- **Page /mulhouse de la tablette** : elle montre une collection de 80 affiches, pas seulement l'Alsace. Soit Margaux remplace la grille dans BO › Pages › mulhouse, soit une migration (liste de 64 dans 0101_page_mulhouse.sql).
- **Japonais et chinois, restes** : noms des pièces du module sans traduction au BO ; un texte ja/zh tapé sur l'affiche ne s'imprime pas (polices d'impression).
- **Restes de la recette du 16-17/11** : la facture PDF retire les emojis ; la vignette d'aperçu reste sur le disque après qu'on retire l'article (touchent aux commandes : ne pas corriger sans demande).
- **Chargements / PageSpeed** : passe « 4G lente » à faire ; relancer PageSpeed après le changement d'image de l'accueil (Alexandra remplace elle-même cette image). Au 17/11 : SEO, accessibilité et bonnes pratiques à 100 ; performance à 78.
- **Import Shopify** : dès qu'Alexandra dépose les deux CSV (§4).
- **« Continuer avec Google » (après le marché)** : Margaux crée l'identifiant client Google (https://claude.ai/artifact/Nvgds4ofJy18vtSGZhVLZ8) avec l'origine `https://memoryline.fr` et l'URI de redirection `https://memoryline.fr/api/compte/google/retour`. Le code est rangé (`git revert 4748977`) ; pour l'allumer : remettre le code, poser `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` dans `~/memoryline/.env` (Alexandra), puis `docker compose -f docker-compose.prod.yml up -d --force-recreate api`. Margaux ajoute la phrase sur Google à la page Confidentialité.

## 3. Pour Alexandra

- **Créer des fonds (BO › Atelier, 20/11), premier vrai essai avec Margaux** : en ligne depuis le 20/11 à 22 h 35 (migration `0111_fonds_ia`). Testé en local seulement avec le faux dessinateur (réglage `ia.fondBouchon` = 1, ignoré en production) : aucun vrai appel à OpenAI n'a encore été fait. Au premier essai : vérifier que la clé OpenAI de la prod accepte plusieurs images en entrée (photo + 2 décors d'exemple, ou version + photo en discussion) et la taille 1024 × 1536, juger le rendu avec le style « bâtiment / paysage » et, au besoin, retoucher la consigne propre aux fonds (écran, « Réglages des fonds »), puis caler le coût estimé par image (0,25 € par défaut) sur la facture OpenAI.
- **Affiches de démonstration (20/11), avant de tirer le lot du marché** : l'outil est en ligne depuis le 20/11 (migration `0110_affiches_demo`, vérifié le 21/11). Dans le BO de la prod (constats faits sur les données locales, la prod peut différer) :
  - **Personnages** : la coiffure position 503 « TEST », calée pour Femme 6 seulement, est aussi liée à Femme 2 (dos), sans calage : la retirer de Femme 2 ou lui donner un calage « hair:503 », puis renommer la pièce. « Femme fauteuil roulant » a l'accessoire 17 « Wheel Chair 1 », un second fauteuil par-dessus le sien : le lui retirer. Archiver les personnages d'essai : les trois « Femme test », « emond » et « ddd » (deux captures d'écran PNG que l'impression ne sait pas dessiner). Le tirage les écarte déjà (nom contenant « test » ou « essai », dessin qui n'est pas un SVG, tenue du BO gardée pour un « Fauteuil roulant »), mais le site les propose encore aux clients.
  - **Décors** : une affiche sans décor rattaché, dont plusieurs décors de sa ville sont à égalité en tête de liste, reste grisée dans l'outil. En local : COMPIÈGNE Beaux-monts, Beaux-monts sunset et Hotel de ville, CÔTE D'OPALE Plage #2, MONTAGNE Neige, PARIS Tour Eiffel sunset #1. Rattacher son décor sur sa fiche : aujourd'hui, le site leur présélectionne le décor d'une autre affiche de la ville.
  - **Impression** : une A4 d'essai sur l'imprimante de Margaux, en « Taille réelle », puis regarder les vignettes du lot avant d'imprimer le reste (« Refaire au hasard » pour une affiche ratée).
- **Webhook Stripe live** : passer son URL à `https://memoryline.fr/api/payments/stripe/webhook` (Stripe ne suit pas les redirections), puis BO › Réglages › Paiements › « Vérifier ».
- **Search Console** : propriété « Domaine » memoryline.fr (un TXT de plus dans la zone OVH, sans toucher au SPF) et plan du site. Ensuite, rejouer `node apps/web/scripts/verifier-anciennes-adresses.mjs https://memoryline.fr` et suivre les 404 (chaque ancienne adresse en 404 va dans BO › Redirections).
- **Redirections Shopify** : admin Shopify › Contenu › Menus › Redirections d'URL › Exporter, puis BO › Boutique en ligne › Redirections › Importer.
- **Stripe › Payment method domains** : ajouter memoryline.fr.
- **À J+7 (24/11)** : ne pas détacher le domaine de Shopify avant. Ensuite, mettre le mot de passe sur la boutique Shopify ; sur le serveur, effacer `.env.avant-domaine` et les images `secours-{api,web,admin}:avant-domaine`.
- **Sur le serveur** :
  - `rm ~/.env` : un fichier parasite dans `/home/debian`, avec une ligne MAIL_FROM. Ce n'est pas celui de `~/memoryline` ;
  - les vieilles copies du `.env`, avec d'anciens secrets : `.env.avant-20260929-135415`, `.env.avant-20260929-142119`, `.env.avant-bascule`, `.env.avant-jeu-essai`, `.env.avant-prod` (Claude ne touche pas aux `.env`) ;
  - copier les sauvegardes hors du serveur au moins une fois par semaine (la dernière ligne de `sauvegarder.sh` donne la commande). `restaurer.sh` n'existe pas. Ne jamais restaurer une sauvegarde d'avant le vidage du 17/11 à 08 h 38.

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
git -c core.autocrlf=false archive --format=tar -o ../memoryline-deploiement.tar HEAD -- . ':(exclude)data/memoryline-archive'
tar --force-local -rf ../memoryline-deploiement.tar apps/api/fonts/AnotherShabby-Regular.ttf apps/web/public/fonts/AnotherShabby-Regular.ttf
gzip -9 ../memoryline-deploiement.tar
ssh -n -i ~/.ssh/memoryline_deploiement debian@51.255.34.187 "uptime; free -m"
scp -i ~/.ssh/memoryline_deploiement ../memoryline-deploiement.tar.gz debian@51.255.34.187:~/memoryline-deploiement.tar.gz
ssh -n -i ~/.ssh/memoryline_deploiement debian@51.255.34.187 "tar -xzf ~/memoryline-deploiement.tar.gz -C ~/memoryline apps/api/scripts/mettre-en-ligne.sh && bash ~/memoryline/apps/api/scripts/mettre-en-ligne.sh"
```
- `mettre-en-ligne.sh` fait la sauvegarde, la construction, les migrations et le redémarrage. Il efface aussi du serveur les fichiers retirés du dépôt.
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
