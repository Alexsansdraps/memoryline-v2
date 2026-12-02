-- 02/12, Alexandra : « adapte À propos de cette affiche » (le texte de la fiche
-- « Affiche à partir de vos photos ») : il parle aussi du style « Mur de
-- photos », jusqu'à 9 photos sur une même affiche. Seulement si le texte
-- commence encore comme celui d'origine (un texte réécrit au BO n'est pas écrasé).
UPDATE "product"
SET "description" = 'Envoyez une photo — une maison, une plage, une rue, un souvenir — et recevez-la illustrée dans le style Memory Line. Ou choisissez le style « Mur de photos » : jusqu''à 9 photos réunies sur une même affiche, illustrées ensemble. Vous voyez le résultat avant de commander.<p>Attention, 3 essais possibles :)</p>',
    "translations" = jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(jsonb_set(
      "translations",
      '{en,description}', '"Send a photo — a house, a beach, a street, a memory — and receive it illustrated in the Memory Line style. Or choose the “Photo wall” style: up to 9 photos together on one poster, illustrated as a whole. You see the result before you order."'),
      '{de,description}', '"Senden Sie ein Foto – ein Haus, einen Strand, eine Straße, eine Erinnerung – und erhalten Sie es im Memory-Line-Stil illustriert. Oder wählen Sie den Stil „Fotowand“: bis zu 9 Fotos auf einem Poster, gemeinsam illustriert. Sie sehen das Ergebnis, bevor Sie bestellen."'),
      '{it,description}', '"Invia una foto — una casa, una spiaggia, una strada, un ricordo — e ricevila illustrata nello stile Memory Line. Oppure scegli lo stile «Muro di foto»: fino a 9 foto riunite in un unico poster, illustrate insieme. Vedi il risultato prima di ordinare."'),
      '{es,description}', '"Envía una foto — una casa, una playa, una calle, un recuerdo — y recíbela ilustrada en el estilo Memory Line. O elige el estilo «Mural de fotos»: hasta 9 fotos reunidas en una misma lámina, ilustradas juntas. Ves el resultado antes de hacer el pedido."'),
      '{ja,description}', '"写真を1枚お送りください。お家、ビーチ、通り、思い出の場所など何でも構いません。Memory Lineのスタイルでイラストにしてお届けします。「フォトウォール」スタイルなら、最大9枚の写真を1枚のポスターにまとめてイラストにします。ご注文の前に仕上がりをご確認いただけます。"'),
      '{zh,description}', '"请发送一张照片，可以是房子、海滩、街道或一段回忆，我们会以Memory Line的风格为您绘制成插画。也可以选择“照片墙”风格：最多9张照片汇集在同一张海报上，一起绘制成插画。下单前您就能看到效果。"'),
    "updated_at" = now()
WHERE "slug" = 'affiche-a-partir-de-votre-photo'
  AND "description" LIKE 'Envoyez une photo — une maison%'
  AND "translations" ? 'en' AND "translations" ? 'de' AND "translations" ? 'it'
  AND "translations" ? 'es' AND "translations" ? 'ja' AND "translations" ? 'zh';
