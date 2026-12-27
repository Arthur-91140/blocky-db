/** Requêtes gardées dans le compte, une liste d'onglets par base. */

import type { Graphique } from '@blocky-db/graphiques';
import type { FastifyInstance } from 'fastify';
import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import { exigerCompte } from './bases.ts';

export interface OngletGarde {
  id: string;
  nom: string;
  sql: string;
  /** Places choisies à la main dans le wireframe. */
  places: Record<string, { x: number; y: number }>;
  /** Dernière modification par l'utilisateur, 0 si l'onglet est tel qu'à l'ouverture. */
  quand: number;
  /** Graphique réglé par l'utilisateur. Absent, le site en propose un. */
  graphique?: Graphique;
  /** Tuile dont cet onglet modifie la requête. */
  tuile?: { dashboard: string; id: string };
  /** Moment où la requête a été fermée. Elle reste là pour pouvoir être rouverte. */
  ferme?: number;
}

/** Taille totale d'un classeur, en octets. */
const POIDS_MAX = 800_000;

const parametres = {
  params: { type: 'object', properties: { source: { type: 'string', pattern: '^(exemple:(fr|en)|(base|pg):[0-9a-f-]{36})$' } }, required: ['source'] },
} as const;

const onglet = {
  type: 'object', required: ['id', 'nom', 'sql', 'places', 'quand'], additionalProperties: false,
  properties: {
    id: { type: 'string', maxLength: 40 }, nom: { type: 'string', maxLength: 80 }, sql: { type: 'string', maxLength: 200_000 }, quand: { type: 'integer', minimum: 0 },
    ferme: { type: 'integer', minimum: 1 },
    // Seule l'interface s'en sert, et elle le relit avec prudence
    graphique: { type: 'object' },
    tuile: {
      type: 'object', required: ['dashboard', 'id'], additionalProperties: false, properties: { dashboard: { type: 'string', maxLength: 40 }, id: { type: 'string', maxLength: 40 } },
    },
    places: {
      type: 'object', maxProperties: 500,
      additionalProperties: { type: 'object', required: ['x', 'y'], additionalProperties: false, properties: { x: { type: 'number' }, y: { type: 'number' } } },
    },
  },
} as const;

export function routesClasseurs(app: FastifyInstance, magasin: Magasin): void {
  /** On ne garde des requêtes que pour une base du compte. */
  const verifier = (u: Utilisateur, source: string) => {
    const [genre, id] = source.split(':') as [string, string];
    if (genre === 'exemple') return;
    const sienne = genre === 'base' ? magasin.base(id, u.id) !== null : magasin.connexionsDe(u.id).some((c) => c.id === id);
    if (!sienne) throw new Refus(404, 'source_inconnue');
  };
  const lire = (u: Utilisateur, source: string) => {
    const c = magasin.classeur(u.id, source);
    return { onglets: c ? (JSON.parse(c.contenu) as OngletGarde[]) : null, vu: c?.vu ?? 0 };
  };

  app.get<{ Params: { source: string } }>('/api/classeurs/:source', { schema: parametres }, async (r) => {
    const u = exigerCompte(r);
    verifier(u, r.params.source);
    return lire(u, r.params.source);
  });

  app.put<{ Params: { source: string }; Body: { onglets: OngletGarde[]; vu: number } }>(
    '/api/classeurs/:source',
    {
      schema: {
        ...parametres,
        body: {
          type: 'object', required: ['onglets', 'vu'], additionalProperties: false,
          properties: { onglets: { type: 'array', minItems: 1, maxItems: 220, items: onglet }, vu: { type: 'integer', minimum: 0 } },
        },
      },
    },
    async (r) => {
      const u = exigerCompte(r);
      const { source } = r.params;
      verifier(u, source);
      const contenu = JSON.stringify(r.body.onglets);
      if (Buffer.byteLength(contenu) > POIDS_MAX) throw new Refus(413, 'trop_volumineux');
      const vu = magasin.garderClasseur(u.id, source, contenu, r.body.vu);
      // Une autre page a écrit entre-temps : à l'interface de réunir les deux versions
      if (vu === null) throw new Refus(409, 'classeur_change', lire(u, source));
      return { vu };
    },
  );
}
