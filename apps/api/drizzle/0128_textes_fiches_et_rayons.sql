-- 0128_textes_fiches_et_rayons — les textes « À propos » des 59 fiches qui n'en
-- avaient pas, le texte des rayons « Villes » et « Thèmes & paysages », la
-- faute de « noel original » et le rayon « Accessoires » masqué (01/12/2026).
--
-- Demande d'Alexandra du 01/12 : « écrire des textes pour les 59 fiches qui
-- n'en ont pas, en commençant par Lyon, Marseille, Bordeaux…, et pour les
-- rayons Villes et Thèmes & paysages ; corriger « Idée cadeau de noel
-- original » en « Idée cadeau de Noël originale » ; fermer le rayon
-- Accessoires, qui ne contient que des affiches de villes ».
--
-- 1. LES 59 FICHES. Leur texte, importé de Shopify, ne valait que
--    « <p><img></p> » (une à trois balises vides, ou NULL) : la fiche
--    n'affichait aucun « À propos » et Google recevait la phrase de repli.
--    Chacune reçoit un texte à elle (le lieu, puis l'affiche : la famille en
--    personnages, les prénoms, une date, l'idée cadeau), et une description
--    pour Google (155 caractères au plus) :
--    - le texte, SEULEMENT s'il vaut encore l'une de ces coquilles vides ;
--    - la description Google, SEULEMENT si elle est vide et que le texte est
--      encore la coquille vide ou celui posé ici.
--    Un texte ou une description saisis par Margaux au BO ne bougent pas.
--    Seul le français est écrit : les traductions (« <p><img></p> » elles
--    aussi) ne sont pas touchées.
--
-- 2. LES RAYONS « VILLES » ET « THÈMES & PAYSAGES ». Un texte de
--    présentation, avec ses traductions, SEULEMENT si le rayon n'a pas encore
--    de texte. Les traductions sont posées en même temps que le français :
--    un rayon dont le texte français n'a pas de traduction sort de l'index
--    dans les autres langues (referencement.ts, languesDeLaCollection). Une
--    traduction déjà saisie l'emporte (le JSON existant passe APRÈS dans la
--    fusion).
--
-- 3. L'AFFICHE À PARTIR D'UNE PHOTO. « Idée cadeau de noel original » devient
--    « Idée cadeau de Noël originale » dans sa description Google, et
--    seulement là où la phrase fautive est encore écrite.
--
-- 4. LE RAYON « ACCESSOIRES » est masqué (active = false, l'interrupteur
--    « Visible / Masquée » du BO) : ni supprimé, ni archivé. Ses 27 affiches
--    sont toutes dans un autre rayon ouvert (Villes, À partir de photos,
--    Affiches prêtes à imprimer) ; aucun menu ni aucune page n'y mène.
--    Le rayon « Cuisine » n'est pas touché.
--
-- Rejouable : chaque UPDATE ne trouve plus rien à faire la seconde fois.

UPDATE "product" AS p
SET "description" = CASE
      WHEN coalesce(p."description", '') IN ('', '<p><img></p>', '<p><img><img></p>', '<p><img><img><img></p>') THEN v.texte
      ELSE p."description" END,
    "seo_description" = CASE
      WHEN coalesce(trim(p."seo_description"), '') = ''
       AND (coalesce(p."description", '') IN ('', '<p><img></p>', '<p><img><img></p>', '<p><img><img><img></p>') OR p."description" = v.texte)
      THEN v.meta
      ELSE p."seo_description" END,
    "updated_at" = now()
FROM (VALUES
  ('lyon-affiche-personnalisee',
   '<p>Lyon, ses deux fleuves, ses quais et ses collines : une ville où l''on aime se promener, et où beaucoup de familles ont leurs souvenirs, d''un dimanche sur les berges du Rhône à une montée à Fourvière.</p><p>Sur cette affiche, ajoutez votre famille en personnages, choisissez vos prénoms et une date, puis regardez l''aperçu avant de commander. Pour une crémaillère, une naissance ou un départ, c''est une idée cadeau qui parle aux Lyonnais de naissance comme de cœur.</p>',
   'Affiche personnalisée de Lyon : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Lyonnais de cœur, en A4 ou A3.'),
  ('marseille-vieux-port-affiche-personnalisee',
   '<p>Le Vieux-Port de Marseille, ses bateaux amarrés le long des quais et Notre-Dame-de-la-Garde qui veille sur la ville du haut de sa colline. C''est le cœur de Marseille, là où l''on vient flâner au soleil.</p><p>Sur cette affiche, vous ajoutez votre famille en personnages, vos prénoms et une date qui compte. Un souvenir de vacances ou un clin d''œil à votre ville : c''est une idée cadeau pour tous ceux qui ont Marseille au cœur. Vous voyez le résultat avant de commander.</p>',
   'Le Vieux-Port de Marseille en affiche personnalisée : ajoutez votre famille en personnages, vos prénoms et une date. Une idée cadeau, en A4 ou A3.'),
  ('bordeaux-porte-affiche-personnalisee',
   '<p>Bordeaux et ses vieilles pierres blondes : cette affiche s''arrête devant l''une des portes anciennes de la ville, entre les ruelles du centre et les quais de la Garonne.</p><p>Placez-y votre famille en personnages, écrivez vos prénoms et la date de votre choix : une installation, une naissance, un week-end. Vous voyez le résultat avant de commander, en A4 ou en A3. Une idée cadeau pour les Bordelais d''adoption comme de naissance.</p>',
   'Une porte ancienne de Bordeaux en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau, en A4 ou A3.'),
  ('bordeaux-porte-sunset-affiche-personnalisee',
   '<p>Une porte ancienne de Bordeaux au coucher du soleil, quand la pierre prend des tons chauds et que la ville ralentit. Une version plus douce, pour ceux qui gardent de Bordeaux un souvenir de fin de journée sur les quais.</p><p>Ajoutez vos personnages, un pour chaque membre de la famille, puis vos prénoms et une date. Accrochée dans l''entrée ou offerte à des amis qui ont quitté Bordeaux, c''est un cadeau qui leur rappelle la ville à chaque passage.</p>',
   'Bordeaux au coucher du soleil en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les amoureux de Bordeaux.'),
  ('lille-grand-place-affiche-personnalisee',
   '<p>La Grand-Place de Lille, ses façades flamandes et la Vieille Bourse : le point de rendez-vous de toute la ville, qu''on y passe pour un café, un marché ou une soirée entre amis.</p><p>Composez votre affiche en ajoutant votre famille en personnages, vos prénoms et une date. Pour des Lillois installés ailleurs, des étudiants qui y ont passé leurs plus belles années ou un couple qui s''y est rencontré, c''est une idée cadeau simple et personnelle.</p>',
   'La Grand-Place de Lille en affiche personnalisée : ajoutez votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Lillois.'),
  ('lille-noel-affiche-personnalisee',
   '<p>Lille en hiver, quand la ville s''habille pour Noël : les lumières, le marché, les vitrines, et cette ambiance qui donne envie de sortir malgré le froid.</p><p>Ajoutez votre famille en personnages, vos prénoms et l''année, par exemple celle d''un premier Noël à quatre. Glissée sous le sapin, l''affiche devient un souvenir qu''on ressort chaque décembre. Une idée cadeau de Noël, imprimée en A4 ou en A3, que vous voyez avant de commander.</p>',
   'Lille à Noël en affiche personnalisée : votre famille en personnages, vos prénoms et l''année. Une idée cadeau de Noël, en A4 ou A3.'),
  ('lille-vieux-lille-affiche-personnalisee',
   '<p>Le Vieux-Lille, ses rues pavées, ses briques et ses façades sculptées : le quartier où l''on se perd volontiers entre deux boutiques et une terrasse.</p><p>Sur l''affiche, vous mettez votre famille en personnages, vos prénoms et une date qui vous ressemble. Un premier appartement dans le quartier, une rencontre, un anniversaire : c''est une idée cadeau pour ceux qui ont gardé un bout de cœur à Lille. Vous voyez le résultat avant de commander.</p>',
   'Le Vieux-Lille en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour ceux qui ont un bout de cœur à Lille.'),
  ('nice-promenade-affiche-personnalisee',
   '<p>La promenade des Anglais longe la baie des Anges sur des kilomètres : la mer d''un côté, les palmiers et les façades de l''autre. C''est là que Nice se promène, à pied, à vélo ou en roller.</p><p>Ajoutez-y votre famille en personnages, vos prénoms et la date de vos vacances ou de votre installation. Vous voyez l''aperçu avant de commander. Une idée cadeau pour garder un peu de la Côte d''Azur chez soi, ou pour l''offrir à des Niçois partis loin de la mer.</p>',
   'La promenade des Anglais à Nice en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau, en A4 ou A3.'),
  ('mont-saint-michel-affiche-personnalisee',
   '<p>Le Mont-Saint-Michel et son abbaye posée sur le rocher, au milieu de la baie que la mer recouvre et découvre au fil des marées. On ne s''en lasse pas, qu''on le voie pour la première fois ou la dixième.</p><p>Sur cette affiche, votre famille prend place en personnages, avec vos prénoms et la date de votre visite. C''est un souvenir de vacances à accrocher chez soi, et une idée cadeau pour ceux qui ont fait la traversée avec vous.</p>',
   'Le Mont-Saint-Michel en affiche personnalisée : votre famille en personnages, vos prénoms et la date de votre visite. Une idée cadeau, en A4 ou A3.'),
  ('etretat-affiche-personnalisee',
   '<p>Étretat, ses falaises blanches et ses arches taillées par la mer, au-dessus des galets de la plage. Un des paysages les plus connus de la côte normande, qu''on découvre souvent en famille, le temps d''une balade sur les hauteurs.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre passage. L''affiche se commande en A4 ou en A3, et vous la voyez avant de commander. C''est une idée cadeau pour les amoureux de la Normandie.</p>',
   'Les falaises d''Étretat en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les amoureux de la Normandie.'),
  ('honfleur-affiche-personnalisee',
   '<p>Honfleur et son Vieux Bassin, bordé de hautes maisons étroites aux façades d''ardoise et de bois, avec les bateaux au milieu. Le petit port qui a tant inspiré les peintres, à l''embouchure de la Seine.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date : un week-end en amoureux, des vacances, un anniversaire de mariage. Vous voyez le résultat avant de commander. Une idée cadeau pour tous ceux qui aiment la Normandie.</p>',
   'Honfleur et son Vieux Bassin en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau normande.'),
  ('deauville-les-planches-affiche-personnalisee',
   '<p>Les Planches de Deauville, la promenade en bois qui longe la plage, avec ses cabines et ses parasols colorés. Un air de vacances qui revient chaque été sur la côte normande.</p><p>Placez votre famille en personnages sur l''affiche, ajoutez vos prénoms et la date de votre séjour. C''est un souvenir de vacances à accrocher chez soi, et une idée cadeau pour ceux qui y retournent chaque année. Imprimée en A4 ou en A3.</p>',
   'Les Planches de Deauville en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un souvenir de vacances à offrir.'),
  ('trouville-affiche-personnalisee',
   '<p>Trouville et son front de mer, ses villas et sa plage, juste en face de Deauville, de l''autre côté de la Touques. La ville garde un charme de station balnéaire d''autrefois.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date, puis choisissez le format A4 ou A3. Un souvenir de week-end ou de vacances d''été, et une idée cadeau pour ceux qui ont leurs habitudes sur la côte Fleurie. Vous voyez le résultat avant de commander.</p>',
   'Le front de mer de Trouville en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les fidèles de la côte Fleurie.'),
  ('le-havre-affiche-personnalisee',
   '<p>Le Havre et son port, avec ses conteneurs colorés empilés le long des quais. Une ville tournée vers la mer, reconstruite par Auguste Perret et inscrite au patrimoine mondial de l''Unesco.</p><p>Ajoutez vos personnages, vos prénoms et une date sur l''affiche. Pour des Havrais, des gens du port ou simplement ceux qui aiment cette ville à part, c''est une idée cadeau qui sort de l''ordinaire. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Le port du Havre et ses conteneurs en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les Havrais.'),
  ('paris-arc-de-triomphe-affiche-personnalisee',
   '<p>L''Arc de triomphe, en haut des Champs-Élysées, au milieu de la place de l''Étoile. Le monument que l''on reconnaît au premier coup d''œil, et un passage obligé quand on fait découvrir Paris.</p><p>Sur l''affiche, ajoutez votre famille en personnages, vos prénoms et une date : un voyage, une demande en mariage, une installation à Paris. Vous voyez le résultat avant de commander. Une idée cadeau pour les Parisiens et pour ceux qui rêvent de l''être.</p>',
   'L''Arc de triomphe en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau parisienne, en A4 ou A3.'),
  ('paris-jardin-du-luxembourg-affiche-personnalisee',
   '<p>Le jardin du Luxembourg, ses allées, son grand bassin et ses chaises vertes où l''on s''installe au soleil. Un coin de Paris où l''on vient lire, jouer ou se promener en famille.</p><p>Ajoutez vos personnages, vos prénoms et une date à l''affiche. Pour des étudiants du Quartier latin, des parents qui y ont promené une poussette ou un couple qui s''y donnait rendez-vous, c''est une idée cadeau tendre et personnelle, en A4 ou en A3.</p>',
   'Le jardin du Luxembourg en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau tendre pour les amoureux de Paris.'),
  ('reims-affiche-personnalisee',
   '<p>La cathédrale de Reims, où furent sacrés les rois de France, avec sa façade sculptée et ses deux tours. Le grand monument de la Champagne, et la fierté de toute la ville.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date. Un mariage, un baptême, des années d''études à Reims : l''affiche en garde le souvenir. Vous la voyez avant de commander, en A4 ou en A3. Une idée cadeau pour les Rémois et ceux qui le sont restés de cœur.</p>',
   'La cathédrale de Reims en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Rémois.'),
  ('rouen-porte-affiche-personnalisee',
   '<p>Rouen, son centre historique, ses maisons à colombages et ses ruelles. L''affiche s''arrête devant l''une des portes de la ville aux cent clochers.</p><p>Ajoutez vos personnages, un pour chaque membre de la famille, puis vos prénoms et une date. Un souvenir de Normandie pour les Rouennais partis ailleurs, ou une idée cadeau pour ceux qui y ont grandi. Vous voyez le résultat avant de commander.</p>',
   'Rouen, la ville aux cent clochers, en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les Rouennais.'),
  ('metz-affiche-personnalisee',
   '<p>Metz, sa cathédrale Saint-Étienne et sa pierre de Jaumont qui donne à la ville sa couleur dorée. Une ville de Moselle qu''on découvre au fil de l''eau, des ponts et des places.</p><p>Sur l''affiche, votre famille prend place en personnages, avec vos prénoms et une date. Une naissance, un mariage, un déménagement : c''est une idée cadeau pour les Messins et pour ceux qui y ont un souvenir. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Metz en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Messins, en A4 ou A3.'),
  ('nancy-place-stanislas-affiche-personnalisee',
   '<p>La place Stanislas, à Nancy, ses grilles dorées, ses fontaines et ses façades claires. L''une des plus belles places de France, inscrite au patrimoine mondial de l''Unesco.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date, puis regardez l''aperçu avant de commander. Pour des Nancéiens, des étudiants qui y ont passé quelques années ou des amoureux de la Lorraine, c''est une idée cadeau élégante, en A4 ou en A3.</p>',
   'La place Stanislas de Nancy en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau lorraine.'),
  ('grenoble-affiche-personnalisee',
   '<p>Grenoble au pied des montagnes, avec la Bastille qui domine la ville et le téléphérique dont les bulles montent au-dessus de l''Isère. Une ville où l''on voit les sommets depuis presque chaque rue.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date à l''affiche. Une idée cadeau pour les Grenoblois, pour les anciens étudiants qui y ont fait leurs années de fac ou pour ceux qui aiment la montagne. Vous voyez le résultat avant de commander.</p>',
   'Grenoble en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Grenoblois, en A4 ou A3.'),
  ('besancon-affiche-personnalisee',
   '<p>Besançon, nichée dans la boucle du Doubs et dominée par la citadelle de Vauban. Une ville de pierre grise et bleutée, entourée de collines et de verdure.</p><p>Sur cette affiche, ajoutez votre famille en personnages, vos prénoms et une date. Pour une installation, une naissance ou un retour aux sources en Franche-Comté, c''est une idée cadeau qui fait plaisir. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Besançon en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau franc-comtoise, en A4 ou A3.'),
  ('beziers-affiche-personnalisee',
   '<p>Béziers et sa cathédrale Saint-Nazaire, perchée au-dessus de l''Orb, avec les toits de la vieille ville en dessous. Une ville du Sud, entre les vignes, le canal du Midi et le soleil.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre choix. Pour des Biterrois de cœur, des amis de passage ou un souvenir de vacances dans l''Hérault, c''est une idée cadeau chaleureuse. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Béziers en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les Biterrois et les amoureux du Sud.'),
  ('toulouse-pont-neuf-affiche-personnalisee',
   '<p>Le Pont-Neuf de Toulouse enjambe la Garonne avec ses arches de brique, en plein cœur de la ville rose. Sur les quais voisins, on vient s''asseoir au bord de l''eau quand la journée se termine.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date, puis choisissez le format A4 ou A3. Une idée cadeau pour les Toulousains, et pour ceux qui ont laissé un morceau de leur cœur au bord de la Garonne.</p>',
   'Le Pont-Neuf de Toulouse en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour la ville rose.'),
  ('berlin-affiche-personnalisee',
   '<p>Berlin, capitale où l''on passe de la porte de Brandebourg aux quartiers animés en quelques stations de métro. Une capitale qu''on visite volontiers entre amis ou en famille.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre voyage sur l''affiche. Un city-trip, un séjour d''études, une famille franco-allemande : c''est une idée cadeau originale, que vous voyez avant de commander.</p>',
   'Berlin en affiche personnalisée : vos personnages, vos prénoms et la date de votre voyage. Une idée cadeau originale, en A4 ou A3.'),
  ('madrid-affiche-personnalisee',
   '<p>Madrid, la capitale espagnole, ses grandes avenues, ses places animées et ses soirées qui commencent tard. Une ville joyeuse, qu''on visite en famille ou entre amis.</p><p>Sur l''affiche, ajoutez votre famille en personnages, avec vos prénoms et une date. Un voyage, des racines espagnoles, une année d''Erasmus : c''est une idée cadeau qui rappelle de beaux souvenirs. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Madrid en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour un voyage ou des racines espagnoles.'),
  ('londres-noel-affiche-personnalisee',
   '<p>Londres à Noël, ses rues illuminées, ses vitrines décorées et ses bus rouges qui passent sous les guirlandes. Chaque mois de décembre, la ville prend des airs de fête.</p><p>Ajoutez votre famille en personnages, vos prénoms et l''année de votre voyage. C''est un souvenir pour ceux qui y ont passé les fêtes, et une idée cadeau de Noël à glisser sous le sapin, imprimée en A4 ou en A3. Vous voyez le résultat avant de commander.</p>',
   'Londres à Noël en affiche personnalisée : votre famille en personnages, vos prénoms et l''année. Une idée cadeau de Noël, en A4 ou A3.'),
  ('venise-affiche-personnalisee',
   '<p>Venise, ses canaux, ses gondoles et ses ponts de pierre, avec les façades colorées qui se reflètent dans l''eau. Une ville où l''on se déplace en bateau ou à pied, jamais en voiture.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre séjour sur l''affiche. Un voyage de noces, un anniversaire de mariage, des vacances en Italie : c''est une idée cadeau romantique, à offrir ou à s''offrir. Vous la voyez avant de commander.</p>',
   'Venise en affiche personnalisée : vos personnages, vos prénoms et la date de votre séjour. Une idée cadeau romantique, en A4 ou A3.'),
  ('italie-positano-affiche-personnalisee',
   '<p>Positano, sur la côte amalfitaine, avec ses maisons colorées accrochées à la falaise qui descendent jusqu''à la mer. Un village d''Italie qu''on croirait peint, surtout en plein été.</p><p>Ajoutez votre famille en personnages, vos prénoms et la date de vos vacances. Vous voyez l''aperçu avant de commander. Pour un voyage de noces ou un été en Italie qu''on n''oublie pas, c''est une idée cadeau qui sent le soleil.</p>',
   'Positano en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un souvenir d''Italie à offrir, en A4 ou A3.'),
  ('grece-santorin-affiche-personnalisee',
   '<p>Santorin, ses maisons blanches, ses dômes bleus et la mer Égée à perte de vue depuis les hauteurs de l''île. L''image même des vacances en Grèce.</p><p>Ajoutez vos personnages, vos prénoms et une date à l''affiche : un voyage de noces, une demande en mariage, des vacances en famille. C''est un souvenir à accrocher chez soi et une idée cadeau pour les amoureux des îles grecques. Vous voyez le résultat avant de commander.</p>',
   'Santorin en affiche personnalisée : vos personnages, vos prénoms et une date. Un souvenir de Grèce et une idée cadeau, en A4 ou A3.'),
  ('barcelone-segrada-familia-affiche-personnalisee',
   '<p>Barcelone et la Sagrada Família, la basilique imaginée par Gaudí, avec ses tours qui montent vers le ciel. Le monument que tout le monde veut voir en arrivant dans la ville.</p><p>Ajoutez votre famille en personnages, vos prénoms et la date de votre voyage. Pour un souvenir de vacances en Catalogne ou un week-end entre amis, c''est une idée cadeau pleine de couleurs. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Barcelone et la Sagrada Família en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau de voyage.'),
  ('las-vegas-affiche-personnalisee',
   '<p>Las Vegas, ses néons, ses casinos et sa grande avenue qui ne dort jamais, au milieu du désert du Nevada. Souvent une étape d''un road-trip dans l''Ouest américain.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre voyage sur l''affiche. Un road-trip entre amis, un mariage sur un coup de tête, des vacances aux États-Unis : c''est une idée cadeau pleine de souvenirs. Vous voyez le résultat avant de commander.</p>',
   'Las Vegas en affiche personnalisée : vos personnages, vos prénoms et la date du voyage. Une idée cadeau pour un road-trip à ne pas oublier.'),
  ('egypte-affiche-personnalisee',
   '<p>L''Égypte, ses pyramides, le Nil et le désert à perte de vue : un voyage dont on revient avec des images plein la tête.</p><p>Sur cette affiche, ajoutez votre famille en personnages, vos prénoms et la date de votre séjour. C''est un souvenir de vacances à accrocher au mur, et une idée cadeau pour ceux qui ont fait le voyage avec vous ou qui en rêvent encore. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Un souvenir d''Égypte en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau de voyage, en A4 ou A3.'),
  ('belgique-lennik-affiche-personnalisee',
   '<p>Lennik, commune du Brabant flamand, au cœur du Pajottenland, à quelques kilomètres de Bruxelles. Une campagne belge faite de villages, de champs et de petites routes.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date. Pour des racines belges, une maison de famille ou un souvenir d''enfance, c''est une idée cadeau très personnelle. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Lennik, en Belgique, en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau très personnelle.'),
  ('bretagne-plage-affiche-personnalisee',
   '<p>Une plage de Bretagne, le sable, les rochers et la mer qui change de couleur avec le ciel. Le décor de tant de vacances en famille, entre baignades fraîches et goûters sur la serviette.</p><p>Ajoutez vos personnages, vos prénoms et l''été qui compte pour vous. C''est un souvenir de vacances à accrocher chez soi, et une idée cadeau pour ceux qui retournent en Bretagne chaque année. Vous voyez le résultat avant de commander.</p>',
   'Une plage de Bretagne en affiche personnalisée : vos personnages, vos prénoms et une date. Un souvenir de vacances et une idée cadeau.'),
  ('cayeux-sur-mer-affiche-personnalisee',
   '<p>Cayeux-sur-Mer, sa plage de galets et ses cabines colorées alignées le long du chemin des planches, au bord de la Manche, tout près de la baie de Somme.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date à l''affiche. Pour les habitués des vacances en baie de Somme, une maison de famille ou un premier été au bord de la mer, c''est une idée cadeau qui rappelle le bruit des galets. Vous voyez le résultat avant de commander.</p>',
   'Cayeux-sur-Mer en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les fidèles de la baie de Somme.'),
  ('chamonix-gare-affiche-personnalisee',
   '<p>La gare de Chamonix, au pied du massif du Mont-Blanc, où l''on arrive pour les vacances d''hiver comme pour les randonnées d''été. Les sommets enneigés ne sont jamais loin.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre séjour. Une semaine de ski, une première course en montagne, des vacances en famille : c''est une idée cadeau pour les amoureux des Alpes. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'La gare de Chamonix en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les amoureux des Alpes.'),
  ('choisy-au-bac-affiche-personnalisee',
   '<p>Choisy-au-Bac, dans l''Oise, là où l''Aisne rejoint l''Oise, à l''orée de la forêt de Compiègne. Un village où l''on se promène au bord de l''eau et sous les arbres.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date sur l''affiche. Pour ceux qui y ont grandi, qui s''y sont installés ou qui y reviennent en famille, c''est une idée cadeau proche de chez soi. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Choisy-au-Bac en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau proche de chez soi, dans l''Oise.'),
  ('corse-bastia-affiche-personnalisee',
   '<p>Le vieux port de Bastia, ses façades hautes et colorées, ses bateaux de pêche et l''église Saint-Jean-Baptiste qui domine les quais. Le cœur de la ville, côté mer.</p><p>Ajoutez votre famille en personnages, vos prénoms et la date de vos vacances. C''est un souvenir de Corse à accrocher chez soi, ou une idée cadeau pour des Bastiais partis sur le continent. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Le vieux port de Bastia en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un souvenir de Corse à offrir.'),
  ('corse-calvi-affiche-personnalisee',
   '<p>Calvi et sa citadelle, posée sur son promontoire au-dessus de la baie, avec la plage et la pinède en contrebas. Une des images les plus connues de la Balagne.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre séjour. Vous voyez le résultat avant de commander, en A4 ou en A3. Pour des vacances en Corse qu''on n''oublie pas, c''est une idée cadeau qui sent le maquis et la mer.</p>',
   'Calvi et sa citadelle en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les amoureux de la Corse.'),
  ('corse-piana-affiche-personnalisee',
   '<p>Piana, village de Corse au-dessus du golfe de Porto, connu pour ses calanches de granit rouge qui tombent dans la mer. En fin de journée, la roche prend des couleurs étonnantes.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date à l''affiche. Un tour de l''île, un voyage de noces, des vacances en famille : c''est une idée cadeau pour garder un morceau de Corse chez soi. Vous voyez le résultat avant de commander.</p>',
   'Piana et ses calanches en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un morceau de Corse à offrir.'),
  ('corse-porto-vecchio-affiche-personnalisee',
   '<p>Porto-Vecchio, dans le sud de la Corse, et ses plages de sable clair à l''eau transparente. La destination des étés en famille, entre baignades, pins et petites criques.</p><p>Ajoutez vos personnages, vos prénoms et la date de vos vacances. C''est un souvenir à accrocher dans le salon et une idée cadeau pour ceux qui comptent les jours avant de repartir. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Porto-Vecchio en affiche personnalisée : vos personnages, vos prénoms et la date de vos vacances. Un souvenir de Corse et une idée cadeau.'),
  ('dune-du-pilat-affiche-personnalisee',
   '<p>La dune du Pilat, la plus haute d''Europe, entre la forêt et l''océan, à l''entrée du bassin d''Arcachon. On grimpe, on souffle, et la vue sur l''océan récompense l''effort.</p><p>Ajoutez votre famille en personnages, vos prénoms et la date de vos vacances. Vous voyez l''aperçu avant de commander, en A4 ou en A3. C''est une idée cadeau pour garder le souvenir d''un été sur la côte atlantique, et de cette montée dans le sable.</p>',
   'La dune du Pilat en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un souvenir d''été à offrir, en A4 ou A3.'),
  ('la-provence-lavandes-affiche-personnalisee',
   '<p>La Provence en été, ses champs de lavande en rangées violettes, le chant des cigales et la lumière du Sud. Un paysage qui sent bon les vacances.</p><p>Ajoutez vos personnages, vos prénoms et une date sur l''affiche. Pour un mariage en Provence, des vacances au mas ou des racines dans le Sud, c''est une idée cadeau qu''on a plaisir à accrocher. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Les lavandes de Provence en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau qui sent l''été, en A4 ou A3.'),
  ('le-sud-les-calanques-affiche-personnalisee',
   '<p>Les calanques près de Cassis, ces criques d''eau turquoise entre les falaises blanches, que l''on rejoint à pied ou en bateau. Un coin du Sud qu''on n''oublie pas.</p><p>Ajoutez votre famille en personnages, vos prénoms et la date de vos vacances. C''est un souvenir d''été à accrocher chez soi, et une idée cadeau pour les marcheurs et les amoureux de la Méditerranée. Vous voyez le résultat avant de commander.</p>',
   'Les calanques de Cassis en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Un souvenir du Sud à offrir.'),
  ('les-gorges-du-verdon-affiche-personnalisee',
   '<p>Les gorges du Verdon, leurs falaises vertigineuses et leur eau turquoise, entre les Alpes-de-Haute-Provence et le Var. On y vient en pédalo, en canoë ou à pied, sur les sentiers.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre séjour à l''affiche. C''est une idée cadeau pour garder le souvenir de vacances en Provence, en famille ou entre amis. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Les gorges du Verdon en affiche personnalisée : vos personnages, vos prénoms et une date. Un souvenir de vacances et une idée cadeau.'),
  ('moustiers-sainte-marie-affiche-personnalisee',
   '<p>Moustiers-Sainte-Marie, village accroché à la falaise, avec son étoile suspendue entre deux rochers au-dessus des toits. Un des plus beaux villages de France, aux portes du Verdon.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date. Un vœu, un mariage, des vacances en Provence : c''est une idée cadeau qui a une jolie histoire, comme l''étoile du village. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Moustiers-Sainte-Marie et son étoile en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau.'),
  ('noyon-bibliotheque-affiche-personnalisee',
   '<p>La bibliothèque du chapitre de Noyon, une maison à pans de bois blottie près de la cathédrale. Un trésor discret de l''Oise, que les Noyonnais connaissent bien.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date à l''affiche. Pour ceux qui ont grandi à Noyon, qui y vivent ou qui y ont un souvenir, c''est une idée cadeau proche de chez eux. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'La bibliothèque du chapitre de Noyon en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau.'),
  ('rethondes-affiche-personnalisee',
   '<p>Rethondes, village de l''Oise au bord de l''Aisne, à la lisière de la forêt de Compiègne. Un coin calme, entre la rivière et les sous-bois.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date. Pour des habitants de toujours, une nouvelle maison ou un mariage au village, c''est une idée cadeau très personnelle. Vous voyez le résultat avant de commander, en A4 ou en A3, puis l''affiche est imprimée pour vous.</p>',
   'Rethondes en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau très personnelle, en A4 ou A3.'),
  ('rethondes-armistice-affiche-personnalisee',
   '<p>La clairière de l''Armistice, en forêt de Compiègne, près de Rethondes, où fut signé l''armistice du 11 novembre 1918. Un lieu de mémoire, au calme, au milieu des arbres.</p><p>Ajoutez vos personnages, vos prénoms et une date sur l''affiche. Pour des passionnés d''histoire, des familles de la région ou le souvenir d''une visite, c''est une idée cadeau qui a du sens. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'La clairière de l''Armistice de Rethondes en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau qui a du sens.'),
  ('roadtrip-van-plage-affiche-personnalisee',
   '<p>Un van garé au bord de la plage, la mer devant et la route derrière : l''affiche des road-trips, des étés en liberté et des nuits à la belle étoile.</p><p>Ajoutez votre équipe en personnages, vos prénoms et l''année du voyage. Pour un couple qui a fait le tour de la côte, des amis partis à l''aventure ou une famille qui vit en van l''été, c''est une idée cadeau qui donne envie de repartir. Vous voyez le résultat avant de commander.</p>',
   'Un road-trip en van en affiche personnalisée : vos personnages, vos prénoms et l''année du voyage. Une idée cadeau pour les aventuriers.'),
  ('saint-quentin-hotel-de-ville-affiche-personnalisee',
   '<p>L''hôtel de ville de Saint-Quentin, sa façade gothique et ses arcades, sur la place de l''Hôtel-de-Ville. Un monument de l''Aisne que les Saint-Quentinois reconnaissent tout de suite.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date. Un mariage célébré à la mairie, une naissance, un départ : c''est une idée cadeau qui garde la ville près de soi. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'L''hôtel de ville de Saint-Quentin en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau.'),
  ('saint-tropez-quai-affiche-personnalisee',
   '<p>Les quais de Saint-Tropez, les voiliers amarrés devant les façades colorées et les terrasses au soleil. Tout l''air des vacances sur la Côte d''Azur.</p><p>Ajoutez vos personnages, vos prénoms et la date de votre séjour. Vous voyez le résultat avant de commander, en A4 ou en A3. C''est une idée cadeau pour les habitués du Var comme pour ceux qui y ont passé un été inoubliable.</p>',
   'Les quais de Saint-Tropez en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau qui sent les vacances.'),
  ('saint-tropez-vieux-port-affiche-personnalisee',
   '<p>Le vieux port de Saint-Tropez, ses bateaux, ses maisons ocre et rose, et le clocher du village qui dépasse des toits. Un village de pêcheurs devenu célèbre, qui garde tout son charme hors saison.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date à l''affiche. Un anniversaire de mariage, des vacances, un souvenir d''enfance : c''est une idée cadeau ensoleillée à offrir aux amoureux de la Provence. Vous voyez le résultat avant de commander.</p>',
   'Le vieux port de Saint-Tropez en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau ensoleillée.'),
  ('saint-valery-ruelles-affiche-personnalisee',
   '<p>Les ruelles de Saint-Valery-sur-Somme, ses maisons de pêcheurs fleuries et ses petites rues qui montent vers la ville haute, au bord de la baie de Somme.</p><p>Ajoutez vos personnages, vos prénoms et une date. Pour un week-end en baie de Somme, une maison de famille ou des souvenirs d''enfance, c''est une idée cadeau qui a le goût du large. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Les ruelles de Saint-Valery-sur-Somme en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau de la baie.'),
  ('soissons-affiche-personnalisee',
   '<p>Soissons, dans l''Aisne, sa cathédrale et les hautes flèches de l''abbaye Saint-Jean-des-Vignes. Une ville chargée d''histoire, posée au bord de la rivière.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date sur l''affiche. Pour des Soissonnais, une installation dans la région ou un anniversaire, c''est une idée cadeau personnelle. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Soissons en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Une idée cadeau pour les Soissonnais, en A4 ou A3.'),
  ('thourotte-affiche-personnalisee',
   '<p>Thourotte, au bord de l''Oise, entre Compiègne et Noyon. Une ville de la vallée, avec ses promenades le long de l''eau.</p><p>Ajoutez vos personnages, vos prénoms et une date à l''affiche. Pour ceux qui y ont leurs racines, leurs amis ou leur maison, c''est une idée cadeau proche de chez soi, que l''on accroche dans l''entrée ou le salon. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Thourotte en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau proche de chez soi, dans l''Oise.'),
  ('venette-eglise-affiche-personnalisee',
   '<p>L''église de Venette, commune voisine de Compiègne, au bord de l''Oise. Un clocher de village qu''on aperçoit en rentrant chez soi.</p><p>Ajoutez votre famille en personnages, vos prénoms et une date : un mariage, un baptême, une installation. C''est une idée cadeau pour ceux qui habitent Venette ou qui ont un souvenir dans cette église. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'L''église de Venette en affiche personnalisée : votre famille en personnages, vos prénoms et une date. Pour un mariage, un baptême, un cadeau.'),
  ('villers-cotterets-affiche-personnalisee',
   '<p>Villers-Cotterêts, son château où fut signée l''ordonnance de 1539 sur la langue française, et la forêt de Retz tout autour. Une ville de l''Aisne qui a vu naître Alexandre Dumas.</p><p>Ajoutez vos personnages, vos prénoms et une date sur l''affiche. C''est une idée cadeau pour les habitants, les amoureux d''histoire et ceux qui ont un lien avec la ville. Vous voyez le résultat avant de commander, en A4 ou en A3.</p>',
   'Villers-Cotterêts en affiche personnalisée : vos personnages, vos prénoms et une date. Une idée cadeau pour les habitants et les curieux d''histoire.')
) AS v(slug, texte, meta)
WHERE p."slug" = v.slug
  AND p."kind" = 'personnalisable'
  AND (
    coalesce(p."description", '') IN ('', '<p><img></p>', '<p><img><img></p>', '<p><img><img><img></p>')
    OR (coalesce(trim(p."seo_description"), '') = '' AND p."description" = v.texte)
  );--> statement-breakpoint

UPDATE "collection"
SET "description" = '<p>Votre ville, votre quartier, le village de vos vacances : chaque affiche de ce rayon montre un lieu dessiné dans le style Memory Line, de Paris à Lille, de la Corse à la baie de Somme. Ajoutez votre famille en personnages, vos prénoms et une date, et voyez le résultat avant de commander. Une idée cadeau pour une crémaillère, une naissance ou un souvenir de voyage, imprimée en A4 ou en A3.</p>',
    "translations" =
  jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(coalesce("translations", '{}'::jsonb),
    '{en}', jsonb_build_object('description', '<p>Your town, your neighbourhood, the village where you spend your holidays: each poster in this collection shows a place drawn in the Memory Line style, from Paris to Lille, from Corsica to the Bay of the Somme. Add your family as characters, your names and a date, and see the result before you order. A gift idea for a housewarming, a birth or a trip to remember, printed in A4 or A3.</p>')
      || coalesce("translations" -> 'en', '{}'::jsonb)),
    '{de}', jsonb_build_object('description', '<p>Ihre Stadt, Ihr Viertel, das Dorf Ihrer Ferien: Jedes Poster in dieser Kategorie zeigt einen Ort im Memory-Line-Stil, von Paris bis Lille, von Korsika bis zur Somme-Bucht. Fügen Sie Ihre Familie als Figuren hinzu, dazu Ihre Vornamen und ein Datum, und sehen Sie das Ergebnis, bevor Sie bestellen. Eine Geschenkidee zum Einzug, zur Geburt oder als Reiseerinnerung, gedruckt in A4 oder A3.</p>')
      || coalesce("translations" -> 'de', '{}'::jsonb)),
    '{it}', jsonb_build_object('description', '<p>La tua città, il tuo quartiere, il paese delle tue vacanze: ogni poster di questa sezione mostra un luogo disegnato nello stile Memory Line, da Parigi a Lille, dalla Corsica alla baia della Somme. Aggiungi la tua famiglia come personaggi, i vostri nomi e una data, e vedi il risultato prima di ordinare. Un''idea regalo per una casa nuova, una nascita o il ricordo di un viaggio, stampata in A4 o A3.</p>')
      || coalesce("translations" -> 'it', '{}'::jsonb)),
    '{es}', jsonb_build_object('description', '<p>Tu ciudad, tu barrio, el pueblo de tus vacaciones: cada lámina de esta sección muestra un lugar dibujado al estilo Memory Line, de París a Lille, de Córcega a la bahía del Somme. Añade a tu familia como personajes, vuestros nombres y una fecha, y ve el resultado antes de pedirla. Una idea de regalo para estrenar casa, celebrar un nacimiento o recordar un viaje, impresa en A4 o A3.</p>')
      || coalesce("translations" -> 'es', '{}'::jsonb)),
    '{ja}', jsonb_build_object('description', '<p>あなたの街、住んでいる地区、休暇を過ごした村。このコレクションのポスターは、パリからリール、コルシカ島からソンム湾まで、Memory Lineのスタイルで描いた場所です。ご家族をキャラクターとして加え、お名前と日付を入れて、ご注文前に仕上がりを確認できます。新居祝い、出産祝い、旅の思い出の贈り物に。A4またはA3でプリント。</p>')
      || coalesce("translations" -> 'ja', '{}'::jsonb)),
    '{zh}', jsonb_build_object('description', '<p>您的城市、您的街区、您度假的小镇：这个系列的每一张海报，都以Memory Line的风格描绘一个地方，从巴黎到里尔，从科西嘉到索姆湾。加入以人物形象出现的家人、你们的名字和一个日期，下单前即可看到效果。适合作为乔迁、出生或旅行纪念的礼物，提供A4或A3印刷。</p>')
      || coalesce("translations" -> 'zh', '{}'::jsonb))
WHERE "slug" = 'villes'
  AND coalesce(trim("description"), '') = '';--> statement-breakpoint

UPDATE "collection"
SET "description" = '<p>La mer, la montagne, la forêt, la ferme ou un Noël sous la neige : des paysages sans adresse précise, pour ceux qui ne veulent pas choisir une seule ville. Ajoutez votre famille en personnages, vos prénoms et une date, puis voyez l''affiche avant de commander. Une idée cadeau pour une naissance, un anniversaire ou des vacances qu''on veut garder, en A4 ou en A3.</p>',
    "translations" =
  jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(coalesce("translations", '{}'::jsonb),
    '{en}', jsonb_build_object('description', '<p>The sea, the mountains, the forest, the farm or a snowy Christmas: landscapes with no particular address, for those who would rather not pick just one town. Add your family as characters, your names and a date, then see the poster before you order. A gift idea for a birth, a birthday or holidays you want to remember, in A4 or A3.</p>')
      || coalesce("translations" -> 'en', '{}'::jsonb)),
    '{de}', jsonb_build_object('description', '<p>Das Meer, die Berge, der Wald, der Bauernhof oder Weihnachten im Schnee: Landschaften ohne bestimmte Adresse, für alle, die sich nicht auf eine Stadt festlegen möchten. Fügen Sie Ihre Familie als Figuren hinzu, dazu Ihre Vornamen und ein Datum, und sehen Sie das Poster, bevor Sie bestellen. Eine Geschenkidee zur Geburt, zum Geburtstag oder als Ferienerinnerung, in A4 oder A3.</p>')
      || coalesce("translations" -> 'de', '{}'::jsonb)),
    '{it}', jsonb_build_object('description', '<p>Il mare, la montagna, il bosco, la fattoria o un Natale sotto la neve: paesaggi senza un indirizzo preciso, per chi non vuole scegliere una sola città. Aggiungi la tua famiglia come personaggi, i vostri nomi e una data, poi vedi il poster prima di ordinare. Un''idea regalo per una nascita, un compleanno o delle vacanze da ricordare, in A4 o A3.</p>')
      || coalesce("translations" -> 'it', '{}'::jsonb)),
    '{es}', jsonb_build_object('description', '<p>El mar, la montaña, el bosque, la granja o una Navidad con nieve: paisajes sin una dirección concreta, para quien no quiere elegir una sola ciudad. Añade a tu familia como personajes, vuestros nombres y una fecha, y ve la lámina antes de pedirla. Una idea de regalo para un nacimiento, un cumpleaños o unas vacaciones que quieres recordar, en A4 o A3.</p>')
      || coalesce("translations" -> 'es', '{}'::jsonb)),
    '{ja}', jsonb_build_object('description', '<p>海、山、森、農場、雪のクリスマス。ひとつの街に決めたくない方のための、特定の場所を描かない風景です。ご家族をキャラクターとして加え、お名前と日付を入れて、ご注文前にポスターを確認できます。出産祝い、誕生日、思い出に残したい休暇の贈り物に。A4またはA3。</p>')
      || coalesce("translations" -> 'ja', '{}'::jsonb)),
    '{zh}', jsonb_build_object('description', '<p>大海、山峦、森林、农场，或是雪中的圣诞节：没有具体地址的风景，适合不想只选一座城市的您。加入以人物形象出现的家人、你们的名字和一个日期，下单前即可看到海报效果。适合作为出生、生日或难忘假期的礼物，提供A4或A3印刷。</p>')
      || coalesce("translations" -> 'zh', '{}'::jsonb))
WHERE "slug" = 'balades-paysages'
  AND coalesce(trim("description"), '') = '';--> statement-breakpoint

UPDATE "product"
SET "seo_description" = replace("seo_description", 'Idée cadeau de noel original', 'Idée cadeau de Noël originale'),
    "updated_at" = now()
WHERE "slug" = 'affiche-a-partir-de-votre-photo'
  AND "seo_description" LIKE '%Idée cadeau de noel original%'
  AND "seo_description" NOT LIKE '%Idée cadeau de noel originale%';--> statement-breakpoint

UPDATE "collection"
SET "active" = false
WHERE "slug" = 'accessoires'
  AND "active" = true;
