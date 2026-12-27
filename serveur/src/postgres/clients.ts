/** Clients PostgreSQL gardés quelques instants, le temps d'enchaîner des requêtes. */

import { AsyncLocalStorage } from 'node:async_hooks';
import { Socket } from 'node:net';
import pg from 'pg';
import { ErreurMoteur } from '../commun/resultat.ts';
import { resoudre } from './adresses.ts';
import { erreurDeConnexion } from './erreurs.ts';
import type { Acces } from './protocole.ts';

const PATIENCE_CONNEXION = 10_000;
/** Un client sans travail est fermé après ce délai. */
const REPOS = 60_000;
const CLIENTS_PAR_ACCES = 3;
const CLIENTS_MAX = 60;
/** Marge laissée à PostgreSQL pour appliquer lui-même le délai, avant de couper la liaison. */
const MARGE = 2_000;
/** Au-delà, une réponse mettrait le processus en danger : on coupe. */
const RECU_MAX = 120 * 1024 * 1024;

export interface Poste {
  client: pg.Client;
  prise: Socket;
  signature: string;
  occupe: boolean;
  minuterie: NodeJS.Timeout | null;
  /** Noms de types déjà demandés à ce serveur. */
  types: Map<number, string>;
}

/** Retrouve la liaison d'où vient une exception que personne n'attendait. */
export const enCause = new AsyncLocalStorage<Socket>();

const postes = new Map<string, Set<Poste>>();
let total = 0;

const signer = ({ hote, port, base, identifiant, motDePasse, liaison }: Acces) => JSON.stringify([hote, port, base, identifiant, motDePasse, liaison]);

function retirer(cle: string, p: Poste): void {
  const tous = postes.get(cle);
  if (!tous?.delete(p)) return;
  total--;
  if (tous.size === 0) postes.delete(cle);
  if (p.minuterie) clearTimeout(p.minuterie);
  p.prise.destroy();
}

async function ouvrir(acces: Acces, localPermis: boolean): Promise<Poste> {
  const adresse = await resoudre(acces.hote, localPermis);
  const prise = new Socket();
  const client = new pg.Client({
    host: adresse, port: acces.port, database: acces.base, user: acces.identifiant, password: acces.motDePasse, application_name: 'blocky-db',
    connectionTimeoutMillis: PATIENCE_CONNEXION, stream: () => prise,
    ssl: acces.liaison === 'claire' ? false : { servername: acces.hote, rejectUnauthorized: acces.liaison === 'verifiee' },
    // Les valeurs restent en texte : c'est nous qui les lisons
    types: { getTypeParser: () => (v: unknown) => v as never },
  });
  try {
    await enCause.run(prise, () => client.connect());
  } catch (e) {
    prise.destroy();
    throw erreurDeConnexion(e);
  }
  return { client, prise, signature: signer(acces), occupe: true, minuterie: null, types: new Map() };
}

async function prendre(acces: Acces, localPermis: boolean): Promise<Poste> {
  const signature = signer(acces);
  const tous = postes.get(acces.cle) ?? new Set();
  // Un mot de passe ou un hôte changé rend les anciens clients inutiles
  for (const p of tous) if (p.signature !== signature && !p.occupe) retirer(acces.cle, p);
  const libre = [...tous].find((p) => !p.occupe);
  if (libre) {
    libre.occupe = true;
    if (libre.minuterie) clearTimeout(libre.minuterie);
    return libre;
  }
  if (tous.size >= CLIENTS_PAR_ACCES || total >= CLIENTS_MAX) throw new ErreurMoteur('surcharge', 'too many connections');
  total++;
  let p: Poste;
  try {
    p = await ouvrir(acces, localPermis);
  } catch (e) {
    total--;
    throw e;
  }
  const actuels = postes.get(acces.cle) ?? new Set();
  postes.set(acces.cle, actuels.add(p));
  // Le serveur peut couper à tout moment, même au repos
  p.client.on('error', () => retirer(acces.cle, p));
  p.client.on('end', () => retirer(acces.cle, p));
  return p;
}

/** Remet la session à neuf avant de garder le client pour la suite. */
async function rendre(cle: string, p: Poste): Promise<void> {
  try {
    await p.client.query('ROLLBACK');
    await p.client.query('DISCARD ALL');
    p.occupe = false;
    p.minuterie = setTimeout(() => retirer(cle, p), REPOS);
  } catch {
    retirer(cle, p);
  }
}

/** Prête un client, surveille sa durée et ce qu'il reçoit, puis le range. */
export async function avecClient<T>(acces: Acces, delai: number, localPermis: boolean, faire: (p: Poste) => Promise<T>): Promise<T> {
  const p = await prendre(acces, localPermis);
  const depart = p.prise.bytesRead;
  const fin = Date.now() + delai + MARGE;
  let coupure: ErreurMoteur | null = null;
  const ronde = setInterval(() => {
    if (Date.now() > fin) coupure = new ErreurMoteur('delai', `timeout after ${delai} ms`, { delai });
    else if (p.prise.bytesRead - depart > RECU_MAX) coupure = new ErreurMoteur('memoire', 'response too large');
    if (coupure) p.prise.destroy(coupure);
  }, 50);
  try {
    const r = await faire(p);
    clearInterval(ronde);
    void rendre(acces.cle, p);
    return r;
  } catch (e) {
    clearInterval(ronde);
    if (coupure) {
      retirer(acces.cle, p);
      throw coupure;
    }
    void rendre(acces.cle, p);
    throw e;
  }
}

export function oublier(cle: string): void {
  for (const p of postes.get(cle) ?? []) retirer(cle, p);
}
