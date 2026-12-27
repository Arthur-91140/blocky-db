/** Requêtes partagées par un lien : lecture seule, sans aucune donnée. */

import { randomBytes } from 'node:crypto';
import type { Dialecte, TableSchema } from '@blocky-db/sql';
import type { FastifyInstance } from 'fastify';
import { Refus } from '../commun/refus.ts';
import type { Magasin } from '../comptes/magasin.ts';
import type { Langue } from '../exemple/generer.ts';
import { exigerCompte } from './bases.ts';
import type { OngletGarde } from './classeurs.ts';

export interface Partage {
  titre: string;
  sql: string;
  dialecte: Dialecte;
  places: OngletGarde['places'];
  /** Langue de la base d'exemple utilisée, que le visiteur peut interroger. null pour une base privée. */
  exemple: Langue | null;
  /** Structure des tables citées, quand la base est privée. */
  tables: TableSchema[];
}

/** Un lien créé sans compte s'efface au bout de ce délai : personne ne pourrait le retirer. */
export const DUREE_SANS_COMPTE = 90 * 86_400_000;

const texte = (maxLength: number) => ({ type: 'string', maxLength }) as const;
const noms = { type: 'array', maxItems: 64, items: texte(200) } as const;
const objet = (properties: Record<string, object>) => ({ type: 'object', required: Object.keys(properties), additionalProperties: false, properties });

const corps = objet({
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
});
const parCle = { params: objet({ cle: { type: 'string', pattern: '^[\\w-]{12}$' } }) };

export function routesPartages(app: FastifyInstance, magasin: Magasin): void {
  app.post<{ Body: Partage }>('/api/partages', { schema: { body: corps }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (r, reponse) => {
    const cle = randomBytes(9).toString('base64url');
    magasin.partager(cle, r.visiteur.utilisateur?.id ?? null, JSON.stringify(r.body));
    return reponse.code(201).send({ cle });
  });

  app.get<{ Params: { cle: string } }>('/api/partages/:cle', { schema: parCle }, async (r) => {
    const contenu = magasin.partage(r.params.cle);
    if (contenu === null) throw new Refus(404, 'partage_absent');
    return JSON.parse(contenu) as Partage;
  });

  app.get('/api/partages', async (r) => ({
    partages: magasin.partagesDe(exigerCompte(r).id).map(({ cle, contenu, creeLe }) => ({ cle, titre: (JSON.parse(contenu) as Partage).titre, creeLe })),
  }));

  app.delete<{ Params: { cle: string } }>('/api/partages/:cle', { schema: parCle }, async (r) => {
    if (!magasin.oublierPartage(r.params.cle, exigerCompte(r).id)) throw new Refus(404, 'partage_absent');
    return { fait: true };
  });
}
