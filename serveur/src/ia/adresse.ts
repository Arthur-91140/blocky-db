/** Appels vers une adresse choisie par l'utilisateur : Internet seulement, et jamais ailleurs que là où l'on a vérifié. */

import { request } from 'node:https';
import { Readable } from 'node:stream';
import { Refus } from '../commun/refus.ts';
import { ErreurMoteur } from '../commun/resultat.ts';
import { resoudre } from '../postgres/adresses.ts';

const SANS_CORPS = [204, 205, 304];

/** Met l'adresse au propre, ou la refuse. On y ajoute ensuite `/chat/completions` et `/models`. */
export function lireAdresse(texte: string): string {
  const refus = (complement: string) => new Refus(422, 'ia_adresse', { complement });
  let u: URL;
  try {
    u = new URL(texte.trim());
  } catch {
    throw refus('illisible');
  }
  if (u.protocol !== 'https:') throw refus('https');
  if (u.username || u.password || u.search || u.hash) throw refus('illisible');
  // Les ports des services du système ne sont jamais ceux d'un fournisseur
  if (u.port && Number(u.port) < 1024) throw refus('illisible');
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

/**
 * `fetch` vers une adresse publique. Le nom est résolu une fois, contrôlé, puis
 * la connexion part vers cette adresse IP : il ne peut pas changer entre-temps.
 * Aucune redirection n'est suivie.
 */
export async function appelerDehors(adresse: string | URL | Request, options: RequestInit = {}): Promise<Response> {
  const u = new URL(adresse instanceof Request ? adresse.url : adresse);
  const ip = await resoudre(u.hostname).catch((e: unknown) => {
    if (e instanceof ErreurMoteur) throw new Refus(422, 'ia_adresse', { complement: e.detail.complement });
    throw e;
  });
  return appelerIci(u, ip, options);
}

/** Joint ce serveur à cette adresse IP. Le certificat doit porter le nom demandé. `ca` ne sert qu'aux tests. */
export function appelerIci(u: URL, ip: string, options: RequestInit, ca?: string): Promise<Response> {
  return new Promise((reussir, echouer) => {
    const demande = request(
      u,
      {
        ...(ca ? { ca } : {}),
        method: options.method ?? 'GET',
        headers: Object.fromEntries(new Headers(options.headers)),
        lookup: (_hote, o, rendre) => (o.all ? rendre(null, [{ address: ip, family: 4 }]) : rendre(null, ip, 4)),
        ...(options.signal ? { signal: options.signal } : {}),
      },
      (r) => {
        const statut = r.statusCode ?? 502;
        const vide = SANS_CORPS.includes(statut);
        if (vide) r.resume();
        reussir(new Response(vide ? null : (Readable.toWeb(r) as ReadableStream), { status: statut }));
      },
    );
    demande.on('error', echouer);
    demande.end(options.body as string | undefined);
  });
}
