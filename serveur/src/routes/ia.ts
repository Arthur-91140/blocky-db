/** IA : clés des fournisseurs, modèles, demandes et discussions. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Refus } from '../commun/refus.ts';
import type { Assistant, DemandeDashboard, DemandeIa } from '../ia/assistant.ts';
import type { ClesIa } from '../ia/cles.ts';
import { NIVEAUX } from '../ia/consigne.ts';
import { FOURNISSEURS } from '../ia/types.ts';
import type { NomFournisseur } from '../ia/types.ts';
import type { Sources } from '../sources.ts';
import { exigerCompte } from './bases.ts';

const PRUDENT = { rateLimit: { max: 10, timeWindow: '1 minute' } };
const MESURE = { rateLimit: { max: 30, timeWindow: '1 minute' } };

const fournisseur = { enum: FOURNISSEURS } as const;
const parFournisseur = { type: 'object', properties: { fournisseur }, required: ['fournisseur'] } as const;
const source = { type: 'string', pattern: '^(exemple:(fr|en)|(base|pg):[0-9a-f-]{36})$' } as const;
const requete = { type: 'string', pattern: '^[\\w-]{1,40}$' } as const;
const parRequete = { type: 'object', properties: { source, requete }, required: ['source', 'requete'] } as const;

const resultat = {
  type: 'object', additionalProperties: false, required: ['colonnes', 'lignes', 'tronque'],
  properties: {
    colonnes: { type: 'array', maxItems: 200, items: { type: 'string', maxLength: 300 } }, tronque: { type: 'boolean' },
    // Sans type : Fastify convertirait les nombres en textes. La consigne abrège ce qui est trop long
    lignes: { type: 'array', maxItems: 200, items: { type: 'array', maxItems: 200, items: {} } },
  },
} as const;
/** Lignes d'un tableau qui partent avec une demande. Les valeurs d'un graphique, déjà regroupées, ont plus de place. */
const LIGNES_DU_TABLEAU = 50;
const erreur = { type: 'string', maxLength: 2000 } as const;
const commun = {
  demande: { type: 'string', maxLength: 4000, pattern: '\\S' }, fournisseur, modele: { type: 'string', maxLength: 200, pattern: '\\S' }, niveau: { enum: NIVEAUX },
} as const;

const corpsDemande = {
  type: 'object', additionalProperties: false, required: ['demande', 'sql', 'fournisseur', 'modele', 'niveau'],
  properties: { ...commun, sql: { type: 'string', maxLength: 200_000 }, erreur, graphique: { type: 'object' }, resultat },
} as const;

const corpsDashboard = {
  type: 'object', additionalProperties: false, required: ['demande', 'fournisseur', 'modele', 'niveau', 'tuiles'],
  properties: {
    ...commun, nom: { type: 'string', maxLength: 120 },
    tuiles: {
      type: 'array', maxItems: 60,
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'genre', 'titre'],
        properties: {
          id: requete, genre: { enum: ['graphique', 'tableau', 'texte'] }, titre: { type: 'string', maxLength: 200 }, sql: { type: 'string', maxLength: 50_000 },
          graphique: { type: 'object' }, texte: { type: 'string', maxLength: 10_000 },
        },
      },
    },
    visee: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: requete, erreur } },
    valeurs: { type: 'array', maxItems: 12, items: { type: 'object', additionalProperties: false, required: ['id', 'resultat'], properties: { id: requete, resultat } } },
  },
} as const;

interface ParFournisseur {
  Params: { fournisseur: NomFournisseur };
}
interface ParRequete {
  Params: { source: string; requete: string };
}

export function routesIa(app: FastifyInstance, cles: ClesIa, assistant: Assistant, sources: Sources): void {
  const compte = (r: FastifyRequest) => ({ utilisateur: exigerCompte(r), session: r.visiteur.session!, langue: r.visiteur.langue });

  app.get('/api/ia/cles', async (r) => {
    const { utilisateur, session } = compte(r);
    return { cles: cles.lister(utilisateur, session) };
  });

  app.put<ParFournisseur & { Body: { cle: string; adresse?: string; enregistrer: boolean } }>(
    '/api/ia/cles/:fournisseur',
    {
      config: PRUDENT,
      schema: {
        params: parFournisseur,
        body: {
          type: 'object', required: ['cle', 'enregistrer'], additionalProperties: false,
          // Une clé voyage dans un en-tête : ni espace, ni accent
          properties: { cle: { type: 'string', maxLength: 1000, pattern: '^[\\x21-\\x7E]+$' }, adresse: { type: 'string', maxLength: 500 }, enregistrer: { type: 'boolean' } },
        },
      },
    },
    async (r) => {
      const { utilisateur, session } = compte(r);
      const modeles = await cles.poser(utilisateur, session, r.params.fournisseur, r.body.cle, r.body.adresse, r.body.enregistrer);
      return { cles: cles.lister(utilisateur, session), modeles };
    },
  );

  app.delete<ParFournisseur>('/api/ia/cles/:fournisseur', { schema: { params: parFournisseur } }, async (r) => {
    const { utilisateur, session } = compte(r);
    cles.retirer(utilisateur, r.params.fournisseur);
    return { cles: cles.lister(utilisateur, session) };
  });

  app.get<ParFournisseur>('/api/ia/modeles/:fournisseur', { config: MESURE, schema: { params: parFournisseur } }, async (r) => {
    const { utilisateur, session } = compte(r);
    return { modeles: await cles.modeles(cles.acces(utilisateur, session, r.params.fournisseur)) };
  });

  app.get<ParRequete>('/api/ia/discussions/:source/:requete', { schema: { params: parRequete } }, async (r) => ({
    echanges: assistant.lire(exigerCompte(r), r.params.source, r.params.requete),
  }));

  app.delete<ParRequete>('/api/ia/discussions/:source/:requete', { schema: { params: parRequete } }, async (r) => {
    assistant.oublier(exigerCompte(r), r.params.source, r.params.requete);
    return { fait: true };
  });

  /** Quand l'utilisateur arrête ou quitte la page, le fournisseur s'arrête aussi. */
  const abandonDe = (reponse: FastifyReply): AbortSignal => {
    const abandon = new AbortController();
    reponse.raw.on('close', () => reponse.raw.writableFinished || abandon.abort());
    return abandon.signal;
  };

  app.post<ParRequete & { Body: DemandeIa }>('/api/ia/discussions/:source/:requete', { config: MESURE, schema: { params: parRequete, body: corpsDemande } }, async (r, reponse) => {
    const [qui, abandon] = [compte(r), abandonDe(reponse)];
    if (!r.body.graphique && (r.body.resultat?.lignes.length ?? 0) > LIGNES_DU_TABLEAU) throw new Refus(400, 'demande_invalide');
    const s = await sources.trouver(r.params.source, r.visiteur);
    return { echange: await assistant.demander(qui, s, r.params.source, r.params.requete, r.body, abandon) };
  });

  // La discussion d'un dashboard se lit et s'efface comme celle d'une requête, sous le repère du dashboard
  app.post<ParRequete & { Body: DemandeDashboard }>('/api/ia/dashboards/:source/:requete', { config: MESURE, schema: { params: parRequete, body: corpsDashboard } }, async (r, reponse) => {
    const [qui, abandon] = [compte(r), abandonDe(reponse)];
    const s = await sources.trouver(r.params.source, r.visiteur);
    return { echange: await assistant.composer(qui, s, r.params.source, r.params.requete, r.body, abandon) };
  });
}
