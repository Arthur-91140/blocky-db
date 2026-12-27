/** Requêtes sur une source : structure, exécution, export, retour en arrière. */

import { createReadStream } from 'node:fs';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { FORMATS, exporter } from '../commun/export.ts';
import type { Format } from '../commun/export.ts';
import { Refus } from '../commun/refus.ts';
import type { Source, Sources, Visiteur } from '../sources.ts';

const SQL_MAX = 200_000;
const APERCU = { lignes: 1000, poids: 4_000_000 };
/** Un graphique lit tout ce qu'il peut : ses valeurs sont courtes, et il n'en demande que quelques colonnes. */
const VALEURS = { lignes: 200_000, poids: 16_000_000, lecture: true };
const EXPORT = { lignes: 200_000, poids: 40_000_000, complet: true };

interface AvecSource {
  Params: { source: string };
}

const parametres = {
  type: 'object',
  properties: { source: { type: 'string', pattern: '^(exemple(:(fr|en))?|(base|pg):[\\w-]{1,60})$' } },
  required: ['source'],
} as const;

const corpsSql = {
  type: 'object',
  properties: { sql: { type: 'string', maxLength: SQL_MAX }, lignes: { type: 'integer', minimum: 1, maximum: APERCU.lignes } },
  required: ['sql'],
  additionalProperties: false,
} as const;

const comprimer = promisify(gzip);
/** En dessous, comprimer prendrait plus de temps qu'il n'en ferait gagner. */
const ASSEZ_GROS = 32_000;

/** Repère d'une exécution, choisi par la page qui la lance pour pouvoir l'arrêter. */
const execution = { type: 'string', pattern: '^[0-9a-f-]{36}$' } as const;

/** Quand la page se ferme, plus personne n'attend le résultat. */
function arretAuDepart(reponse: FastifyReply): AbortController {
  const arret = new AbortController();
  reponse.raw.on('close', () => reponse.raw.writableFinished || arret.abort());
  return arret;
}

/** Nom de fichier sans danger dans un en-tête, avec sa version accentuée. */
export function enTeteFichier(nom: string): string {
  const simple = nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_');
  return `attachment; filename="${simple}"; filename*=UTF-8''${encodeURIComponent(nom)}`;
}

export function routesSources(app: FastifyInstance, sources: Sources, visiteur: (r: FastifyRequest) => Visiteur): void {
  const trouver = (r: FastifyRequest<AvecSource>): Promise<Source> => sources.trouver(r.params.source, visiteur(r));
  const enCours = new Map<string, AbortController>();
  /** Chacun n'arrête que ses propres requêtes. */
  const repere = (r: FastifyRequest, id: string) => `${visiteur(r).qui}:${id}`;

  app.get<AvecSource>('/api/sources/:source/schema', { schema: { params: parametres } }, async (r) => {
    const s = await trouver(r);
    return { dialecte: s.dialecte, nom: s.nom, tables: await s.schema(), annulables: await s.annulables() };
  });

  app.post<AvecSource & { Body: { sql: string; lignes?: number; execution?: string } }>(
    '/api/sources/:source/executer',
    {
      schema: { params: parametres, body: { ...corpsSql, properties: { ...corpsSql.properties, execution } } },
      config: { rateLimit: { max: 240, timeWindow: '1 minute' } },
    },
    async (r, reponse) => {
      const arret = arretAuDepart(reponse);
      const cle = r.body.execution && repere(r, r.body.execution);
      if (cle) enCours.set(cle, arret);
      try {
        return await (await trouver(r)).executer(r.body.sql, { ...APERCU, lignes: r.body.lignes ?? APERCU.lignes }, arret.signal);
      } finally {
        if (cle) enCours.delete(cle);
      }
    },
  );

  app.post<AvecSource & { Body: { sql: string; lignes?: number } }>(
    '/api/sources/:source/valeurs',
    // Un dashboard en demande beaucoup d'un coup, et recommence à chaque filtre
    { schema: { params: parametres, body: corpsSql }, config: { rateLimit: { max: 400, timeWindow: '1 minute' } } },
    async (r, reponse) => {
      const { resultats } = await (await trouver(r)).executer(r.body.sql, { ...VALEURS, ...(r.body.lignes ? { lignes: r.body.lignes } : {}) }, arretAuDepart(reponse).signal);
      const dernier = resultats.findLast((x) => x.colonnes.length > 0);
      if (!dernier) throw new Refus(422, 'rien_a_dessiner');
      const texte = JSON.stringify(dernier);
      reponse.type('application/json; charset=utf-8');
      if (texte.length < ASSEZ_GROS || !/\bgzip\b/.test(r.headers['accept-encoding'] ?? '')) return reponse.send(texte);
      return reponse.header('content-encoding', 'gzip').send(await comprimer(texte, { level: 4 }));
    },
  );

  // La réponse de l'exécution arrêtée dit ce qu'il en est : elle a pu se terminer juste avant
  app.post<AvecSource & { Body: { execution: string } }>(
    '/api/sources/:source/arreter',
    { schema: { params: parametres, body: { type: 'object', properties: { execution }, required: ['execution'], additionalProperties: false } } },
    async (r) => {
      const arret = enCours.get(repere(r, r.body.execution));
      arret?.abort();
      return { fait: arret !== undefined };
    },
  );

  app.post<AvecSource & { Body: { sql: string } }>('/api/sources/:source/valider', { schema: { params: parametres, body: corpsSql } }, async (r) => {
    await (await trouver(r)).valider(r.body.sql);
    return { valide: true };
  });

  app.post<AvecSource & { Body: { sql: string; format: Format } }>(
    '/api/sources/:source/exporter',
    {
      schema: {
        params: parametres,
        body: { ...corpsSql, properties: { ...corpsSql.properties, format: { enum: FORMATS } }, required: ['sql', 'format'] },
      },
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (r, reponse) => {
      const { resultats } = await (await trouver(r)).executer(r.body.sql, EXPORT, arretAuDepart(reponse).signal);
      // Le dernier résultat qui a des colonnes : c'est celui que le tableau montre
      const dernier = resultats.findLast((x) => x.colonnes.length > 0);
      if (!dernier) throw new Refus(422, 'rien_a_exporter');
      const { contenu, type, extension } = exporter(dernier, r.body.format);
      return reponse
        .type(type)
        .header('content-disposition', enTeteFichier(`resultat.${extension}`))
        .header('x-tronque', String(dernier.tronque))
        .send(contenu);
    },
  );

  app.post<AvecSource>('/api/sources/:source/annuler', { schema: { params: parametres } }, async (r) => {
    const s = await trouver(r);
    if (!s.annuler) throw new Refus(409, 'annulation_impossible');
    return s.annuler();
  });

  app.post<AvecSource>('/api/sources/:source/reinitialiser', { schema: { params: parametres } }, async (r) => {
    const s = await trouver(r);
    if (!s.reinitialiser) throw new Refus(409, 'reinitialisation_impossible');
    await s.reinitialiser();
    return { fait: true };
  });

  app.get<AvecSource>('/api/sources/:source/fichier', { schema: { params: parametres } }, async (r, reponse) => {
    const s = await trouver(r);
    if (!s.fichier) throw new Refus(409, 'fichier_absent');
    return reponse
      .type('application/vnd.sqlite3')
      .header('content-disposition', enTeteFichier(/\.(sqlite|db)$/i.test(s.nom) ? s.nom : `${s.nom}.sqlite`))
      .send(createReadStream(await s.fichier()));
  });
}
