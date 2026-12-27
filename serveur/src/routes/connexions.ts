/** Connexions PostgreSQL : liste, création, mot de passe, droit d'écrire. */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Connexions, ReglagesConnexion } from '../postgres/connexions.ts';
import { LIAISONS } from '../postgres/protocole.ts';
import { exigerCompte } from './bases.ts';

const texte = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' }) as const;
const motDePasse = { type: 'string', maxLength: 1000 } as const;
const enregistrer = { type: 'boolean' } as const;
const reglages = {
  nom: texte(80), base: texte(200), identifiant: texte(200), liaison: { enum: LIAISONS },
  // Un nom de machine ou une adresse, rien d'autre
  hote: { type: 'string', minLength: 1, maxLength: 253, pattern: '^[\\p{L}\\p{N}._-]+$' },
  // Les ports des services du système ne sont jamais ceux de PostgreSQL
  port: { type: 'integer', minimum: 1024, maximum: 65535 },
} as const;
const corps = (properties: Record<string, object>, facultatifs: string[] = []) => ({
  body: { type: 'object', properties, required: Object.keys(properties).filter((k) => !facultatifs.includes(k)), additionalProperties: false },
});
const parId = { params: { type: 'object', properties: { id: { type: 'string', pattern: '^[0-9a-f-]{36}$' } }, required: ['id'] } } as const;
/** Chaque essai contacte un serveur choisi par le visiteur. */
const PRUDENT = { rateLimit: { max: 10, timeWindow: '1 minute' } };

interface AvecId {
  Params: { id: string };
}
interface Saisie extends ReglagesConnexion {
  motDePasse?: string;
  enregistrer: boolean;
}

export function routesConnexions(app: FastifyInstance, connexions: Connexions): void {
  const compte = (r: FastifyRequest) => ({ u: exigerCompte(r), session: r.visiteur.session! });

  app.get('/api/connexions', async (r) => ({ connexions: connexions.lister(compte(r).u) }));

  app.post<{ Body: Saisie & { motDePasse: string } }>('/api/connexions', { schema: corps({ ...reglages, motDePasse, enregistrer }), config: PRUDENT }, async (r, reponse) => {
    const { u, session } = compte(r);
    const { motDePasse: mot, enregistrer: garder, ...choix } = r.body;
    return reponse.code(201).send({ connexion: await connexions.creer(u, session, choix, mot, garder) });
  });

  app.put<AvecId & { Body: Saisie }>(
    '/api/connexions/:id',
    { schema: { ...parId, ...corps({ ...reglages, motDePasse, enregistrer }, ['motDePasse']) }, config: PRUDENT },
    async (r) => {
      const { u, session } = compte(r);
      const { motDePasse: mot, enregistrer: garder, ...choix } = r.body;
      return { connexion: await connexions.modifier(u, session, r.params.id, choix, mot, garder) };
    },
  );

  app.post<AvecId & { Body: { motDePasse: string; enregistrer: boolean } }>(
    '/api/connexions/:id/ouvrir',
    { schema: { ...parId, ...corps({ motDePasse, enregistrer }) }, config: PRUDENT },
    async (r) => {
      const { u, session } = compte(r);
      await connexions.ouvrir(u, session, r.params.id, r.body.motDePasse, r.body.enregistrer);
      return { fait: true };
    },
  );

  app.patch<AvecId & { Body: { ecriture: boolean } }>('/api/connexions/:id', { schema: { ...parId, ...corps({ ecriture: { type: 'boolean' } }) } }, async (r) => {
    connexions.permettreLEcriture(compte(r).u, r.params.id, r.body.ecriture);
    return { fait: true };
  });

  app.delete<AvecId>('/api/connexions/:id', { schema: parId }, async (r) => {
    connexions.supprimer(compte(r).u, r.params.id);
    return { fait: true };
  });
}
