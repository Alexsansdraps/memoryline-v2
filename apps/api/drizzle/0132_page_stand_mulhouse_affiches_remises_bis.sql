-- 0132 (01/12, 16 h 20) : la même remise que 0131 — un onglet du BO ouvert avant la
-- correction a revidé la page en enregistrant ; garde-fou ajouté dans pages/[id].astro.
-- 01/12 vers 15 h 43 : en renommant la page du stand « mulhouse » au BO,
-- Margaux a perdu sa grande liste d'affiches (l'écran ne lisait que le
-- premier bloc « affiches », celui de l'affiche éphémère posée par 0121, et
-- l'enregistrement ne gardait que lui ; corrigé dans pages/[id].astro).
-- Alexandra : « tu peux les remettre », « mais garde le nouveau nom de la page ».
-- On remet le bloc tel qu'il était dans la sauvegarde du 30/11 au soir, après
-- celui de l'affiche éphémère ; le titre et le reste de la page ne bougent pas.
-- Garde-fou : seulement si la page n'a plus aucun bloc « affiches » de
-- plusieurs affiches (rejouer ne double rien, une liste refaite à la main
-- n'est pas écrasée).
UPDATE "page"
SET "blocks" = "blocks" || jsonb_build_array(jsonb_build_object(
      'type', 'produits', 'source', 'affiches', 'reference', '180', 'limite', 200,
      'references', '["180", "204", "205", "209", "210", "207", "211", "214", "200", "186", "188", "248", "254", "256", "190", "233", "234", "192", "230", "228", "236", "238", "199", "239", "240", "241", "242", "215", "244", "246", "221", "222", "223", "220", "219", "218", "260", "262", "259", "258", "257", "255", "251", "252", "253", "249", "250", "245", "216", "217", "213", "212", "208", "206", "203", "202", "201", "198", "195", "197", "196", "237", "235", "194", "193", "191", "189", "229", "225", "187", "224", "184", "185", "227", "263", "243", "64", "69", "261", "247", "231", "232", "226", "92", "91", "82", "168", "169", "166", "167", "170", "162", "12", "163", "11", "7", "8", "9", "164", "10", "172", "165", "171", "81", "142", "143", "145", "146", "44", "43", "42", "41", "105", "147", "107", "40", "79", "66", "59", "71", "39", "96", "65", "38", "148", "149", "150", "151", "152", "73", "88", "154", "153", "155", "156", "158", "157", "159", "160", "109", "87", "70", "108", "68", "34", "33", "37", "36", "3", "35", "106", "101", "32", "63", "62", "31", "100", "29", "28", "137", "26", "139", "138", "110", "95", "72", "54", "61", "60", "51", "140", "94", "58", "25", "24", "23", "67", "22", "104", "21", "20", "19", "18", "17", "77", "103", "74", "102", "85", "86", "50", "90", "16", "15", "14", "1", "2", "161", "13", "83"]'::jsonb)),
    "updated_at" = now()
WHERE "slug" = 'mulhouse'
  AND jsonb_typeof("blocks") = 'array'
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements("blocks") b
    WHERE b->>'source' = 'affiches' AND jsonb_array_length(coalesce(b->'references', '[]'::jsonb)) > 1
  );
