/** Requêtes et dashboards partagés par un lien : en lecture seule, et sans données sauf photo voulue. */

import { randomBytes } from 'node:crypto';
import { lireDashboard, lireGraphique, lirePhotoDeDashboard, lirePhotoDeRequete } from '@blocky-db/graphiques';
import type { Dashboard, Graphique, PhotoDeDashboard, PhotoDeRequete } from '@blocky-db/graphiques';
import type { Dialecte, TableSchema } from '@blocky-db/sql';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { envoyerJson } from '../commun/envoi.ts';
import { Refus } from '../commun/refus.ts';
import type { Magasin } from '../comptes/magasin.ts';
import type { Langue } from '../exemple/generer.ts';
import { exigerCompte } from './bases.ts';
import type { OngletGarde } from './classeurs.ts';

export interface PartageRequete {
  /** Absent des liens créés avant les dashboards. */
  genre?: 'requete';
  titre: string;
  sql: string;
  dialecte: Dialecte;
  places: OngletGarde['places'];
  /** Langue de la base d'exemple utilisée, que le visiteur peut interroger. null pour une base privée. */
  exemple: Langue | null;
  /** Structure des tables citées, quand la base est privée. */
  tables: TableSchema[];
  graphique?: Graphique;
  photo?: PhotoDeRequete;
}

export interface PartageDashboard {
  genre: 'dashboard';
  titre: string;
  dashboard: Dashboard;
  photo?: PhotoDeDashboard;
}

export type Partage = PartageRequete | PartageDashboard;

/** Un lien créé sans compte s'efface au bout de ce délai : personne ne pourrait le retirer. */
export const DUREE_SANS_COMPTE = 90 * 86_400_000;
/** Taille d'un lien avec sa photo, et de tous ceux d'un compte. */
const LIEN_MAX = 6_000_000;
const COMPTE_MAX = 60_000_000;
/** Taille d'un lien sans photo. Sans compte, rien ne limite le nombre de liens : ils restent légers. */
const DESCRIPTION_MAX = 1_000_000;
const DESCRIPTION_SANS_COMPTE = 200_000;

const texte = (maxLength: number) => ({ type: 'string', maxLength }) as const;
const noms = { type: 'array', maxItems: 64, items: texte(200) } as const;
const objet = (properties: Record<string, object>, facultatifs: Record<string, object> = {}) => ({
  type: 'object', required: Object.keys(properties), additionalProperties: false, properties: { ...properties, ...facultatifs },
});
/** Lu ensuite champ par champ : ce qui n'a pas la bonne forme disparaît. */
const libre = { type: 'object' } as const;

const corps = objet(
  {
    titre: texte(80), sql: { type: 'string', minLength: 1, maxLength: 50_000 }, dialecte: { enum: ['sqlite', 'postgres'] }, exemple: { enum: ['fr', 'en', null] },
    places: { type: 'object', maxProperties: 500, additionalProperties: objet({ x: { type: 'number' }, y: { type: 'number' } }) },
    tables: {
      type: 'array', maxItems: 100,
      items: objet({
        schema: { type: ['string', 'null'], maxLength: 200 }, nom: texte(200), genre: { enum: ['table', 'vue'] }, lignes: { type: 'null' },
        colonnes: { type: 'array', maxItems: 500, items: objet({ nom: texte(200), type: texte(200), cle: { type: 'boolean' }, obligatoire: { type: 'boolean' } }) },
        cles: { type: 'array', maxItems: 200, items: objet({ colonnes: noms, table: texte(200), cibles: noms }) },
      }),
    },
  },
  { graphique: libre, photo: libre },
);
const parCle = { params: objet({ cle: { type: 'string', pattern: '^[\\w-]{12}$' } }) };
const limites = { bodyLimit: LIEN_MAX, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

export function routesPartages(app: FastifyInstance, magasin: Magasin): void {
  const partager = (r: FastifyRequest, reponse: FastifyReply, p: Partage) => {
    const utilisateur = p.photo ? exigerCompte(r) : r.visiteur.utilisateur;
    const contenu = JSON.stringify(p);
    const poids = Buffer.byteLength(contenu);
    const max = p.photo ? LIEN_MAX : utilisateur ? DESCRIPTION_MAX : DESCRIPTION_SANS_COMPTE;
    if (poids > max) throw new Refus(413, 'trop_volumineux', { max });
    if (utilisateur && magasin.poidsDesPartages(utilisateur.id) + poids > COMPTE_MAX) throw new Refus(409, 'trop_de_partages', { max: COMPTE_MAX });
    const cle = randomBytes(9).toString('base64url');
    magasin.partager(cle, utilisateur?.id ?? null, contenu);
    return reponse.code(201).send({ cle });
  };

  app.post<{ Body: PartageRequete }>('/api/partages', { schema: { body: corps }, ...limites }, async (r, reponse) => {
    const { graphique, photo, ...reste } = r.body;
    const [g, p] = [lireGraphique(graphique), photo ? lirePhotoDeRequete(photo) : null];
    if (photo && !p) throw new Refus(400, 'demande_invalide');
    return partager(r, reponse, { ...reste, ...(g ? { graphique: g } : {}), ...(p ? { photo: p } : {}) });
  });

  app.post<{ Body: { dashboard: unknown; photo?: unknown } }>('/api/partages/dashboards', { schema: { body: objet({ dashboard: libre }, { photo: libre }) }, ...limites }, async (r, reponse) => {
    const dashboard = lireDashboard(r.body.dashboard);
    const photo = r.body.photo ? lirePhotoDeDashboard(r.body.photo) : null;
    if (!dashboard || (r.body.photo && !photo)) throw new Refus(400, 'demande_invalide');
    return partager(r, reponse, { genre: 'dashboard', titre: dashboard.nom, dashboard, ...(photo ? { photo } : {}) });
  });

  app.get<{ Params: { cle: string } }>('/api/partages/:cle', { schema: parCle }, async (r, reponse) => {
    const contenu = magasin.partage(r.params.cle);
    if (contenu === null) throw new Refus(404, 'partage_absent');
    return envoyerJson(r, reponse, contenu);
  });

  app.get('/api/partages', async (r) => ({ partages: magasin.partagesDe(exigerCompte(r).id) }));

  app.delete<{ Params: { cle: string } }>('/api/partages/:cle', { schema: parCle }, async (r) => {
    if (!magasin.oublierPartage(r.params.cle, exigerCompte(r).id)) throw new Refus(404, 'partage_absent');
    return { fait: true };
  });
}
