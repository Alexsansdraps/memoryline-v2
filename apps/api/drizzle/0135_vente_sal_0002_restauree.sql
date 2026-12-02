-- 0135 : SAL-0002 remise, sous le numéro « SAL-002-restore » (02/12).
-- Alexandra, 02/12 : « remet les, mais genre modifie en SAL-002-restore
-- SAL-003-restore », puis « oui » (après avoir su que SAL-0002 a été passée à
-- 9 h 42, avant l'ouverture, par une fiche « M » / « m@m.m », et qu'une vente
-- payée remise ne se supprime plus au BO).
--
-- Source : la sauvegarde « 2026-11-20-avant-restauration-sal.sql.gz » (20/11,
-- 9 h 06), mise de côté le 02/12 dans ~/memoryline/sauvegardes/gardees/. La
-- vente 128 y est payée (23 €, « MULHOUSE Vieux Mulhouse tour de l'Europe »),
-- avec son article (187), sa transaction (49), son événement (117) et son
-- « traité » (12), recopiés tels quels. Deux changements seulement : le numéro
-- (« SAL-002-restore », que le compteur des SAL- ignore : il ne lit que
-- SAL-<chiffres>) et la fiche client, vidée (la fiche 100 « M » a été supprimée
-- depuis). SAL-0003 n'est dans AUCUNE sauvegarde restante : perdue.
--
-- Rien n'est fait si la vente 128 ou le numéro existe déjà (rejouable sans effet).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "order" WHERE id = 128 OR number = 'SAL-002-restore') THEN
    INSERT INTO "order" (id, channel, number, client_order_id, status, total_cents, customer_id, seen_at, legacy_id, legacy_name, created_at, promo_code, shipping_method, shipping_label, shipping_cents, shipping_name, shipping_line1, shipping_line2, shipping_postal_code, shipping_city, shipping_country, shipping_phone, relay_point_id, relay_point_label, fulfilled_at, internal_note, reminder_sent_at, tags, weight_grams, stand_id, gift_card_cents, last_activity_at, recovery_token, recovered_at, recovery_declined_reason, recovery_declined_at, cancelled_at, cancel_reason, invoice_number, invoiced_at, panier_du_stand, archived_at, shipping_description, reminder_count, langue, promotions, pickup_point_id, pickup_point, invoice_issuer, gift_card_id, ready_at, delivered_at, billing_name, billing_line1, billing_line2, billing_postal_code, billing_city, billing_country)
    VALUES (E'128', E'salon', E'SAL-002-restore', E'028fa6f3-f01f-4fcb-91e2-cb87f68ad644', E'paid', E'2300', NULL, NULL, NULL, NULL, E'2026-11-20 08:42:36.503889+00', NULL, NULL, E'Remise sur le stand', E'0', E'M', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, E'2026-11-20 08:43:26.812+00', E'Stand : Marché de Noël Mulhouse', NULL, E'["Marché de Noël Mulhouse"]', E'0', E'1', E'0', E'2026-11-20 08:42:36.521+00', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, E't', NULL, NULL, E'0', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);
    INSERT INTO order_item (id, order_id, product_id, variant_id, config, title, unit_price_cents, quantity, frame_cents, gift_card)
    VALUES (E'187', E'128', E'217', NULL, E'{"view": "back", "texts": {"lines": [{"font": "serif", "size": 1, "color": "#FFFFFF", "value": "MULHOUSE"}, {"font": "shabby", "size": 1, "color": "#FFFFFF", "value": "Et son vieux quartier"}, {"font": "shabby", "size": 1, "color": "#FFFFFF", "value": "Balade en famille ❤️"}]}, "format": "A4", "frameId": null, "productId": 217, "characters": [{"x": 0.26432111772460937, "y": 0.816, "scale": 0.7655749511718749, "assets": {"hair": 468, "pants": 442, "clothes": 420}, "colors": {"base:st0": "#E1B480", "hair:st0": "#E8E8E8", "hair:st1": "#EAEAEA", "pants:st0": "#165176", "clothes:st0": "#B8551D", "clothes:st2": "#67270A"}, "typeId": 37, "position": 0}, {"x": 0.3808305068847656, "y": 0.816, "scale": 0.6911979166666666, "assets": {"hair": 494, "pants": 430, "clothes": 408}, "colors": {"base:st0": "#8B5B38", "hair:fam0": "#6B3E1E", "pants:st0": "#165176", "pants:st1": "#0E3A52", "clothes:st0": "#E7B033", "clothes:st1": "#BD800C"}, "typeId": 6, "position": 1}, {"x": 0.5003114756347656, "y": 0.816, "scale": 0.7, "assets": {"hair": 462, "pants": 429, "clothes": 407}, "colors": {"base:st0": "#8B5B38", "hair:st0": "#3D2711", "pants:st0": "#165176", "pants:st1": "#123B52", "clothes:st0": "#C8E4D6", "clothes:st2": "#749884"}, "typeId": 2, "position": 2}, {"x": 0.6250101912597656, "y": 0.816, "scale": 0.6936979166666666, "assets": {"hair": 460, "pants": 446, "clothes": 426}, "colors": {"base:st0": "#8B5B38", "hair:st0": "#E8E8E8", "hair:st1": "#ECECEC", "hair:st2": "#B9B9B9", "pants:st0": "#13266D", "clothes:st0": "#FFC7D0", "clothes:st1": "#B54772"}, "typeId": 45, "position": 3}, {"x": 0.7367210575683594, "y": 0.816, "scale": 1.05662109375, "assets": {}, "colors": {}, "typeId": 82, "position": 4}], "backgroundId": 219, "backgroundUrl": "/assets/mulhouse-vieux-mulhouse-tour-d-europe-affiche-personnalisee-f3b172cd.svg", "foregroundUrl": "/assets/muret_officiel.svg", "schemaVersion": 1}', E'MULHOUSE Vieux Mulhouse tour de l''Europe', E'2300', E'1', E'0', NULL);
    INSERT INTO order_transaction (id, order_id, kind, status, amount_cents, gateway, external_ref, parent_id, message, created_at)
    VALUES (E'49', E'128', E'sale', E'success', E'2300', E'stand', NULL, NULL, NULL, E'2026-11-20 08:43:26.796185+00');
    INSERT INTO order_event (id, order_id, kind, message, author, created_at)
    VALUES (E'117', E'128', E'event', E'Commande prise au stand (Marché de Noël Mulhouse), réglée sur place et remise : terminée.', NULL, E'2026-11-20 08:43:26.796185+00');
    INSERT INTO fulfillment (id, order_id, carrier, tracking_number, tracking_url, status, created_at, cancelled_at)
    VALUES (E'12', E'128', NULL, NULL, NULL, E'success', E'2026-11-20 08:43:26.796185+00', NULL);
  END IF;
END
$$;
