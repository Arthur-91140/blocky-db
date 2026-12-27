/** Envoi d'une réponse JSON déjà écrite, comprimée quand elle est assez grosse. */

import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';

const comprimer = promisify(gzip);
/** En dessous, comprimer prendrait plus de temps qu'il n'en ferait gagner. */
const ASSEZ_GROS = 32_000;

export async function envoyerJson(r: FastifyRequest, reponse: FastifyReply, texte: string): Promise<FastifyReply> {
  reponse.type('application/json; charset=utf-8');
  if (texte.length < ASSEZ_GROS || !/\bgzip\b/.test(r.headers['accept-encoding'] ?? '')) return reponse.send(texte);
  return reponse.header('content-encoding', 'gzip').send(await comprimer(texte, { level: 4 }));
}
