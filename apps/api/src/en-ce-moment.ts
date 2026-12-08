/**
 * « En ce moment » (02/12, Alexandra : « ça serait bien de savoir si quelqu'un
 * est en train de créer son affiche ou non, sur les stands et en ligne »).
 *
 * L'accueil du back-office relit cette route toutes les 30 secondes pour dire
 * s'il y a du monde : des clients qui remplissent un panier, composent une
 * affiche, ont relié leur téléphone ou viennent de commander. Tout à zéro,
 * c'est le calme : le bon moment pour une mise en ligne.
 *
 * Des COMPTES seulement : ni nom, ni adresse, ni numéro de commande. Lecture
 * seule, une seule requête. Réservée au propriétaire par la garde /admin/*
 * (index.ts) : la route n'est pas dans les lectures du vendeur.
 */
import type { Hono } from "hono";
import { sql } from "./db/client.js";

/** Ce qu'on appelle « en ce moment » : les quinze dernières minutes. */
const FENETRE_MINUTES = 15;

export function mountEnCeMoment(app: Hono): void {
  app.get("/admin/en-ce-moment", async (c) => {
    const fenetre = `${FENETRE_MINUTES} minutes`;
    const [r] = await sql`
      select
        -- Paniers (une commande « draft ») touchés depuis 15 minutes. Sans
        -- last_activity_at (paniers d'avant la colonne), la date de création.
        (select count(*)::int from "order"
          where status = 'draft' and stand_id is null
            and coalesce(last_activity_at, created_at) >= now() - ${fenetre}::interval
        ) as paniers_site,
        (select count(*)::int from "order"
          where status = 'draft' and stand_id is not null
            and coalesce(last_activity_at, created_at) >= now() - ${fenetre}::interval
        ) as paniers_stand,
        -- Les ÉCRANS qui créent depuis 15 minutes (08/12, Alexandra :
        -- « faudrait compter le nombre d'écran en fait qui modifie »), plus
        -- les lignes : chaque retouche d'un ciel étoilé, chaque photo d'un
        -- mur est une ligne, et une seule cliente en faisait « 12 affiches
        -- en création ». Un écran, c'est un navigateur : son panier (un par
        -- navigateur, api-navigateur.ts) ; à défaut son compte, son adresse,
        -- ou la ligne elle-même. Les fonds demandés par la boutique (fond_id)
        -- ne sont pas des clients. Le stand se reconnaît à son origine ou à
        -- son stand (le ciel la note aussi depuis le 08/12) ; le reste
        -- compte pour le site.
        (select count(distinct coalesce(cart_id, 'client:' || customer_id, 'ip:' || ip, public_id))::int
          from ai_generation
          where fond_id is null and created_at >= now() - ${fenetre}::interval
            and coalesce(origine, '') <> 'stand' and stand_id is null
        ) as creations_site,
        (select count(distinct coalesce(cart_id, 'client:' || customer_id, 'ip:' || ip, public_id))::int
          from ai_generation
          where fond_id is null and created_at >= now() - ${fenetre}::interval
            and (origine = 'stand' or stand_id is not null)
        ) as creations_stand,
        -- QR codes « photo depuis le téléphone » encore ouverts, et ceux où un
        -- téléphone s'est vraiment relié (séance synchronisée) ou a déjà
        -- envoyé une photo (relais d'avant le 02/12).
        (select count(*)::int from ia_relais_photo
          where expires_at > now() and stand_id is null
        ) as qr_site,
        (select count(*)::int from ia_relais_photo
          where expires_at > now() and stand_id is not null
        ) as qr_stand,
        (select count(*)::int from ia_relais_photo
          where expires_at > now() and stand_id is null
            and (seance->>'telephone' is not null or envois > 0)
        ) as telephones_site,
        (select count(*)::int from ia_relais_photo
          where expires_at > now() and stand_id is not null
            and (seance->>'telephone' is not null or envois > 0)
        ) as telephones_stand,
        -- Commandes passées depuis 15 minutes : ni panier, ni annulée. Un
        -- panier devenu commande garde sa date de création ; sa dernière
        -- activité dit quand il a été validé.
        (select count(*)::int from "order"
          where status not in ('draft', 'cancelled', 'voided') and stand_id is null
            and greatest(created_at, coalesce(last_activity_at, created_at)) >= now() - ${fenetre}::interval
        ) as commandes_site,
        (select count(*)::int from "order"
          where status not in ('draft', 'cancelled', 'voided') and stand_id is not null
            and greatest(created_at, coalesce(last_activity_at, created_at)) >= now() - ${fenetre}::interval
        ) as commandes_stand
    `;
    const n = (v: unknown) => Number(v ?? 0);
    const reponse = {
      minutes: FENETRE_MINUTES,
      paniers: { site: n(r?.paniers_site), stand: n(r?.paniers_stand) },
      creations: { site: n(r?.creations_site), stand: n(r?.creations_stand) },
      telephones: { site: n(r?.telephones_site), stand: n(r?.telephones_stand) },
      qrOuverts: { site: n(r?.qr_site), stand: n(r?.qr_stand) },
      commandes: { site: n(r?.commandes_site), stand: n(r?.commandes_stand) },
      lueA: new Date().toISOString(),
    };
    // Au stand, un QR code ouvert n'est pas un client (03/12, Alexandra :
    // « Des clients sont là » avec tous les compteurs à zéro, « vérifie car
    // j'ai pas l'impression ») : depuis le 03/12, la tablette ouvre le sien
    // toute seule dès qu'elle montre l'affiche photo. Seul un téléphone
    // vraiment relié y compte. Sur le site, un QR code ouvert l'a été par un
    // visiteur : il compte toujours.
    const total =
      reponse.paniers.site + reponse.paniers.stand +
      reponse.creations.site + reponse.creations.stand +
      reponse.qrOuverts.site + reponse.telephones.stand +
      reponse.commandes.site + reponse.commandes.stand;
    c.header("Cache-Control", "no-store");
    return c.json({ ...reponse, calme: total === 0 });
  });
}
