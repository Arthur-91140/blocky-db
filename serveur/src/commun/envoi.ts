/** Envoi de gros JSON, comprimé quand le navigateur l'accepte. */

import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';

const [comprimer, decomprimer] = [promisify(gzip), promisify(gunzip)];
/** En dessous, comprimer prendrait plus de temps qu'il n'en ferait gagner. */
const ASSEZ_GROS = 32_000;

const accepte = (r: FastifyRequest) => /\bgzip\b/.test(r.headers['accept-encoding'] ?? '');
const JSON_UTF8 = 'application/json; charset=utf-8';

export async function envoyerJson(r: FastifyRequest, reponse: FastifyReply, texte: string): Promise<FastifyReply> {
  reponse.type(JSON_UTF8);
  if (texte.length < ASSEZ_GROS || !accepte(r)) return reponse.send(texte);
  return reponse.header('content-encoding', 'gzip').send(await comprimer(texte, { level: 4 }));
}

/** JSON déjà comprimé par un autre processus : il ne fait que passer. */
export async function envoyerComprime(r: FastifyRequest, reponse: FastifyReply, json: Uint8Array): Promise<FastifyReply> {
  reponse.type(JSON_UTF8);
  const octets = Buffer.from(json.buffer, json.byteOffset, json.byteLength);
  return accepte(r) ? reponse.header('content-encoding', 'gzip').send(octets) : reponse.send(await decomprimer(octets));
}
