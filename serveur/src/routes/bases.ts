/** Bases importées : liste, dépôt, création depuis un tableau, renommage, suppression. */

import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Importees } from '../bases/importees.ts';
import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import { TYPES } from '../import/types.ts';
import type { TableACreer } from '../import/tableaux.ts';
import { PROFILS } from '../reglages.ts';

const uuid = { type: 'string', pattern: '^[0-9a-f-]{36}$' } as const;
const nom = { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S' } as const;
const parId = { type: 'object', properties: { id: uuid }, required: ['id'] } as const;
const PRUDENT = { rateLimit: { max: 20, timeWindow: '1 minute' } };

export function exigerCompte(r: FastifyRequest): Utilisateur {
  if (!r.visiteur.utilisateur) throw new Refus(401, 'connexion_requise');
  return r.visiteur.utilisateur;
}

export async function routesBases(app: FastifyInstance, importees: Importees, magasin: Magasin): Promise<void> {
  await app.register(multipart, { limits: { files: 1, fields: 0 }, throwFileSizeLimit: false });

  app.get('/api/bases', async (r) => {
    const u = exigerCompte(r);
    return { bases: magasin.basesDe(u.id), max: PROFILS[u.profil].bases };
  });

  app.post('/api/bases', { config: PRUDENT }, async (r, reponse) => {
    const u = exigerCompte(r);
    const partie = await r.file({ limits: { fileSize: PROFILS[u.profil].octets } });
    if (!partie) throw new Refus(400, 'fichier_absent');
    const depot = await importees.deposer(u, partie.filename, partie.file, r.visiteur.langue === 'en');
    return reponse.code(depot.genre === 'base' ? 201 : 200).send(depot);
  });

  app.post<{ Body: { depot: string; nom?: string; base?: string; tables: TableACreer[] } }>(
    '/api/bases/tableaux',
    {
      config: PRUDENT,
      schema: {
        body: {
          type: 'object', required: ['depot', 'tables'], additionalProperties: false, oneOf: [{ required: ['nom'] }, { required: ['base'] }],
          properties: {
            depot: uuid, nom, base: uuid,
            tables: {
              type: 'array', minItems: 1, maxItems: 100,
              items: {
                type: 'object', required: ['feuille', 'nom', 'titres', 'colonnes'], additionalProperties: false,
                properties: {
                  feuille: { type: 'integer', minimum: 0, maximum: 1000 }, nom, titres: { type: 'boolean' },
                  colonnes: {
                    type: 'array', maxItems: 500,
                    items: { type: 'object', required: ['nom', 'type', 'garder'], additionalProperties: false, properties: { nom, type: { enum: TYPES }, garder: { type: 'boolean' } } },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (r, reponse) => {
      const { depot, tables, base, nom: neuve } = r.body;
      const creee = await importees.verser(exigerCompte(r), depot, tables, base ? { base } : { nom: neuve! });
      return reponse.code(201).send({ genre: 'base', base: creee });
    },
  );

  app.patch<{ Params: { id: string }; Body: { nom: string } }>(
    '/api/bases/:id',
    { schema: { params: parId, body: { type: 'object', properties: { nom }, required: ['nom'], additionalProperties: false } } },
    async (r) => {
      importees.renommer(exigerCompte(r), r.params.id, r.body.nom);
      return { fait: true };
    },
  );

  app.delete<{ Params: { id: string } }>('/api/bases/:id', { schema: { params: parId } }, async (r) => {
    await importees.supprimer(exigerCompte(r), r.params.id);
    return { fait: true };
  });
}
