-- 0127_seo_ciel_etoile_et_accessoires — textes pour Google du Ciel étoilé, et
-- le texte faux du rayon « Accessoires » (01/12/2026).
--
-- Demande d'Alexandra du 01/12 : « j'aimerais que tu améliores le SEO, je le
-- trouve encore faible quand on cherche affiche personnalisée, je vois pas
-- memory line dans google ».
--
-- 1. CIEL ÉTOILÉ. Sa fiche n'avait que les deux phrases posées par 0116 : pas
--    de titre ni de description pour Google, et aucune traduction (sa page
--    anglaise reprenait la phrase de l'affiche photo, et la fiche n'avait
--    aucun hreflang). On pose :
--    - un texte plus complet, SEULEMENT si le texte est encore celui de 0116
--      (un texte retouché par Margaux au BO ne bouge pas) ;
--    - un titre et une description SEO, SEULEMENT s'ils sont vides ;
--    - les traductions (nom, texte, titre et description SEO) en anglais,
--      allemand, italien, espagnol, japonais et chinois, SEULEMENT si le texte
--      français est celui posé ici, et sans écraser une traduction déjà
--      saisie (le JSON existant passe APRÈS dans la fusion et l'emporte).
--
-- 2. RAYON « ACCESSOIRES ». Son texte, repris de Shopify, parle de
--    porte-clés, de cadres et de chaussettes alors que le rayon ne contient
--    que des affiches de villes ; Google le montre sous le lien. Il est vidé
--    (français et traductions), SEULEMENT s'il est encore exactement celui de
--    Shopify (empreinte md5 relevée sur la copie de la prod du 01/12). Le
--    rayon lui-même reste ouvert : le fermer ou le renommer est l'affaire de
--    Margaux, au BO.
--
-- Rejouable : chaque UPDATE ne trouve plus rien à faire la seconde fois.

UPDATE "product"
SET "description" = '<p>Une affiche du ciel étoilé tel qu''il était au-dessus de vous un soir qui compte : une naissance, une rencontre, une demande en mariage, le jour où vous êtes devenus parents.</p><p>Choisissez la date, l''heure et le lieu : la carte des étoiles de ce moment-là s''affiche. Ajoutez vos textes, par exemple vos prénoms et la date, et vos personnages en silhouette sous les étoiles. Vous voyez le résultat avant de commander.</p><p>Imprimée en A4 ou en A3, c''est un cadeau de naissance, de mariage ou d''anniversaire.</p>',
    "updated_at" = now()
WHERE "slug" = 'ciel-etoile'
  AND "description" = 'Le ciel exactement tel qu''il était au-dessus de vous un soir qui compte : une naissance, une rencontre, un mariage. Choisissez la date, l''heure et le lieu, ajoutez vos textes et vos personnages.';--> statement-breakpoint

UPDATE "product"
SET "seo_title" = 'Affiche ciel étoilé personnalisée | Memory Line', "updated_at" = now()
WHERE "slug" = 'ciel-etoile' AND coalesce(trim("seo_title"), '') = '';--> statement-breakpoint

UPDATE "product"
SET "seo_description" = 'Le ciel étoilé d''un soir qui compte : naissance, rencontre, mariage. Choisissez la date, l''heure et le lieu, ajoutez prénoms et personnages. A4 ou A3.',
    "updated_at" = now()
WHERE "slug" = 'ciel-etoile' AND coalesce(trim("seo_description"), '') = '';--> statement-breakpoint

UPDATE "product"
SET "translations" =
  jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(coalesce("translations", '{}'::jsonb),
    '{en}', jsonb_build_object(
      'name', 'Starry sky',
      'description', '<p>A poster of the starry sky exactly as it was above you on a night that matters: a birth, a first meeting, a proposal, the day you became parents.</p><p>Choose the date, the time and the place, and the star map of that moment appears. Add your text, such as your names and the date, and your characters as silhouettes beneath the stars. You see the result before you order.</p><p>Printed in A4 or A3, it makes a birth, wedding or birthday gift.</p>',
      'seoTitle', 'Personalised starry sky poster | Memory Line',
      'seoDescription', 'The starry sky of a night that matters: a birth, a meeting, a wedding. Choose the date, time and place, add names and characters. A4 or A3.'
    ) || coalesce("translations" -> 'en', '{}'::jsonb)),
    '{de}', jsonb_build_object(
      'name', 'Sternenhimmel',
      'description', '<p>Ein Poster des Sternenhimmels, so wie er an einem besonderen Abend über Ihnen stand: eine Geburt, ein erstes Treffen, ein Heiratsantrag, der Tag, an dem Sie Eltern wurden.</p><p>Wählen Sie Datum, Uhrzeit und Ort, und die Sternenkarte dieses Moments erscheint. Fügen Sie Ihre Texte hinzu, etwa Ihre Vornamen und das Datum, und Ihre Figuren als Silhouetten unter den Sternen. Sie sehen das Ergebnis, bevor Sie bestellen.</p><p>Gedruckt in A4 oder A3, ein Geschenk zur Geburt, zur Hochzeit oder zum Geburtstag.</p>',
      'seoTitle', 'Personalisiertes Sternenhimmel-Poster | Memory Line',
      'seoDescription', 'Der Sternenhimmel eines besonderen Abends: Geburt, Kennenlernen, Hochzeit. Datum, Uhrzeit und Ort wählen, Namen und Figuren hinzufügen. A4 oder A3.'
    ) || coalesce("translations" -> 'de', '{}'::jsonb)),
    '{it}', jsonb_build_object(
      'name', 'Cielo stellato',
      'description', '<p>Un poster del cielo stellato così com''era sopra di voi in una sera importante: una nascita, un incontro, una proposta di matrimonio, il giorno in cui siete diventati genitori.</p><p>Scegli la data, l''ora e il luogo, e appare la mappa delle stelle di quel momento. Aggiungi i tuoi testi, per esempio i vostri nomi e la data, e i tuoi personaggi in silhouette sotto le stelle. Vedi il risultato prima di ordinare.</p><p>Stampato in A4 o A3, è un regalo per una nascita, un matrimonio o un compleanno.</p>',
      'seoTitle', 'Poster cielo stellato personalizzato | Memory Line',
      'seoDescription', 'Il cielo stellato di una sera importante: nascita, incontro, matrimonio. Scegli data, ora e luogo, aggiungi nomi e personaggi. A4 o A3.'
    ) || coalesce("translations" -> 'it', '{}'::jsonb)),
    '{es}', jsonb_build_object(
      'name', 'Cielo estrellado',
      'description', '<p>Una lámina del cielo estrellado tal como estaba sobre vosotros una noche especial: un nacimiento, un primer encuentro, una pedida de mano, el día en que os convertisteis en padres.</p><p>Elige la fecha, la hora y el lugar, y aparece el mapa de las estrellas de ese momento. Añade tus textos, por ejemplo vuestros nombres y la fecha, y tus personajes en silueta bajo las estrellas. Ves el resultado antes de pedirla.</p><p>Impresa en A4 o A3, es un regalo de nacimiento, de boda o de cumpleaños.</p>',
      'seoTitle', 'Lámina cielo estrellado personalizada | Memory Line',
      'seoDescription', 'El cielo estrellado de una noche especial: nacimiento, encuentro, boda. Elige fecha, hora y lugar, añade nombres y personajes. A4 o A3.'
    ) || coalesce("translations" -> 'es', '{}'::jsonb)),
    '{ja}', jsonb_build_object(
      'name', '星空',
      'description', '<p>大切な夜、あなたの頭上に広がっていた星空をそのままポスターに。誕生、出会い、プロポーズ、親になった日。</p><p>日付、時刻、場所を選ぶと、その瞬間の星図が表示されます。お名前や日付などのテキストと、星空の下に立つシルエットのキャラクターを加えられます。ご注文前に仕上がりを確認できます。</p><p>A4またはA3でプリント。出産、結婚、誕生日の贈り物に。</p>',
      'seoTitle', '星空のパーソナライズポスター | Memory Line',
      'seoDescription', '大切な夜の星空をポスターに。日付、時刻、場所を選び、お名前とキャラクターを加えられます。A4またはA3。'
    ) || coalesce("translations" -> 'ja', '{}'::jsonb)),
    '{zh}', jsonb_build_object(
      'name', '星空',
      'description', '<p>把重要夜晚您头顶的星空，原样做成一张海报：出生、相遇、求婚，或成为父母的那一天。</p><p>选择日期、时间和地点，即可显示那一刻的星图。加入您的文字（例如名字和日期），以及星空下的人物剪影。下单前即可看到效果。</p><p>提供A4或A3印刷，适合作为出生、婚礼或生日礼物。</p>',
      'seoTitle', '个性化星空海报 | Memory Line',
      'seoDescription', '重要夜晚的星空海报：选择日期、时间和地点，加入名字和人物。提供A4或A3印刷。'
    ) || coalesce("translations" -> 'zh', '{}'::jsonb)),
  "updated_at" = now()
WHERE "slug" = 'ciel-etoile'
  AND "description" LIKE '<p>Une affiche du ciel étoilé tel qu''il était au-dessus de vous un soir qui compte%'
  AND EXISTS (
    SELECT 1 FROM unnest(ARRAY['en', 'de', 'it', 'es', 'ja', 'zh']) AS l(langue)
    WHERE coalesce("translations" -> l.langue ->> 'description', '') = ''
  );--> statement-breakpoint

UPDATE "collection"
SET "description" = NULL,
    "translations" = (
      SELECT coalesce(jsonb_object_agg(k, v - 'description'), '{}'::jsonb)
      FROM jsonb_each(coalesce("translations", '{}'::jsonb)) AS t(k, v)
      WHERE jsonb_typeof(v) = 'object'
    )
WHERE "slug" = 'accessoires'
  AND md5("description") = 'a6d4a9cf9e5ed3793f30ddb06ad1ffe0';
