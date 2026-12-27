/** Clients PostgreSQL gardés quelques instants, le temps d'enchaîner des requêtes. */

import { AsyncLocalStorage } from 'node:async_hooks';
import { Socket, isIP } from 'node:net';
import pg from 'pg';
import { ErreurMoteur } from '../commun/resultat.ts';
import { resoudre } from './adresses.ts';
import { erreurDeConnexion } from './erreurs.ts';
import type { Acces } from './protocole.ts';

const PATIENCE_CONNEXION = 10_000;
/** Un client sans travail est fermé après ce délai. */
const REPOS = 60_000;
const CLIENTS_PAR_ACCES = 3;
const CLIENTS_PAR_COMPTE = 12;
const CLIENTS_MAX = 60;
/** Marge laissée à PostgreSQL pour appliquer lui-même le délai, avant de couper la liaison. */
const MARGE = 2_000;
/** Au-delà, une réponse mettrait le processus en danger : on coupe. */
const RECU_MAX = 120 * 1024 * 1024;

export interface Poste {
  client: pg.Client;
  prise: Socket;
  signature: string;
  compte: string;
  occupe: boolean;
  minuterie: NodeJS.Timeout | null;
  /** Noms de types déjà demandés à ce serveur. */
  types: Map<number, string>;
}

/** Ce que les types de pg ne disent pas de ses liaisons. */
type LiaisonDArret = pg.Connection & {
  connect: (port: number, hote: string) => void;
  requestSsl: () => void;
  cancel: (processus: number, cle: number) => void;
};

/** Retrouve la liaison d'où vient une exception que personne n'attendait. */
export const enCause = new AsyncLocalStorage<Socket>();

const postes = new Map<string, Set<Poste>>();
let total = 0;
/** Clients de chaque compte, ouverts ou en train de s'ouvrir. */
const parCompte = new Map<string, number>();

function compter(compte: string, n: 1 | -1): void {
  total += n;
  const siens = (parCompte.get(compte) ?? 0) + n;
  if (siens > 0) parCompte.set(compte, siens);
  else parCompte.delete(compte);
}

const signer = ({ hote, port, base, identifiant, motDePasse, liaison }: Acces) => JSON.stringify([hote, port, base, identifiant, motDePasse, liaison]);

function retirer(cle: string, p: Poste): void {
  const tous = postes.get(cle);
  if (!tous?.delete(p)) return;
  compter(p.compte, -1);
  if (tous.size === 0) postes.delete(cle);
  if (p.minuterie) clearTimeout(p.minuterie);
  p.prise.destroy();
}

/** TLS n'annonce que des noms. Pour une adresse IP, le certificat se vérifie sur l'adresse elle-même. */
const chiffrement = ({ hote, liaison }: Acces) =>
  liaison === 'claire' ? false : { ...(isIP(hote) ? {} : { servername: hote }), rejectUnauthorized: liaison === 'verifiee' };

async function ouvrir(acces: Acces, localPermis: boolean): Promise<Poste> {
  const adresse = await resoudre(acces.hote, localPermis);
  const prise = new Socket();
  const client = new pg.Client({
    host: adresse, port: acces.port, database: acces.base, user: acces.identifiant, password: acces.motDePasse, application_name: 'blocky-db',
    connectionTimeoutMillis: PATIENCE_CONNEXION, stream: () => prise,
    ssl: chiffrement(acces),
    // Les valeurs restent en texte : c'est nous qui les lisons
    types: { getTypeParser: () => (v: unknown) => v as never },
  });
  try {
    await enCause.run(prise, () => client.connect());
  } catch (e) {
    prise.destroy();
    throw erreurDeConnexion(e);
  }
  return { client, prise, signature: signer(acces), compte: acces.compte, occupe: true, minuterie: null, types: new Map() };
}

/** Ferme un client au repos de ce compte, s'il en a un. */
function fermerAuRepos(compte: string): boolean {
  for (const [cle, tous] of postes) {
    const p = [...tous].find((x) => x.compte === compte && !x.occupe);
    if (!p) continue;
    retirer(cle, p);
    return true;
  }
  return false;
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
  const plein = (parCompte.get(acces.compte) ?? 0) >= CLIENTS_PAR_COMPTE && !fermerAuRepos(acces.compte);
  if (plein || tous.size >= CLIENTS_PAR_ACCES || total >= CLIENTS_MAX) throw new ErreurMoteur('surcharge', 'too many connections');
  compter(acces.compte, 1);
  let p: Poste;
  try {
    p = await ouvrir(acces, localPermis);
  } catch (e) {
    compter(acces.compte, -1);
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

/** Attend un client. Si la demande est arrêtée pendant ce temps, il servira à la suivante. */
function attendre(acces: Acces, localPermis: boolean, arret: AbortSignal): Promise<Poste> {
  return new Promise((reussir, echouer) => {
    const abandonner = () => echouer(new ErreurMoteur('arret', 'stopped'));
    if (arret.aborted) return abandonner();
    arret.addEventListener('abort', abandonner, { once: true });
    prendre(acces, localPermis).then((p) => {
      arret.removeEventListener('abort', abandonner);
      if (arret.aborted) void rendre(acces.cle, p);
      else reussir(p);
    }, echouer);
  });
}

/** Demande au serveur d'interrompre ce que fait ce client. Le protocole veut pour cela une liaison à part. */
function interrompre(p: Poste, acces: Acces): void {
  const { processID, secretKey } = p.client as unknown as { processID: number | null; secretKey: number };
  // La même adresse, déjà vérifiée : le nom pourrait mener ailleurs entre-temps
  const { remoteAddress, remotePort } = p.prise;
  if (processID === null || !remoteAddress || !remotePort) return;
  const prise = new Socket();
  const ssl = chiffrement(acces);
  const liaison = new pg.Connection({ stream: prise, ssl } as unknown as pg.ConnectionConfig) as LiaisonDArret;
  const arreter = () => {
    liaison.cancel(processID, secretKey);
    liaison.stream.end();
  };
  // Sans réponse, la liaison d'origine sera coupée : inutile de s'acharner
  liaison.on('error', () => prise.destroy());
  prise.setTimeout(MARGE, () => prise.destroy());
  liaison.once('connect', () => (ssl ? liaison.requestSsl() : arreter()));
  liaison.once('sslconnect', arreter);
  liaison.connect(remotePort, remoteAddress);
}

/** Prête un client, surveille sa durée et ce qu'il reçoit, puis le range. */
export async function avecClient<T>(acces: Acces, delai: number, localPermis: boolean, arret: AbortSignal, faire: (p: Poste) => Promise<T>): Promise<T> {
  const p = await attendre(acces, localPermis, arret);
  const depart = p.prise.bytesRead;
  let fin = Date.now() + delai + MARGE;
  const arreter = () => {
    fin = Math.min(fin, Date.now() + MARGE);
    interrompre(p, acces);
  };
  arret.addEventListener('abort', arreter, { once: true });
  let coupure: ErreurMoteur | null = null;
  const ronde = setInterval(() => {
    if (Date.now() > fin) coupure = new ErreurMoteur('delai', `timeout after ${delai} ms`, { delai });
    else if (p.prise.bytesRead - depart > RECU_MAX) coupure = new ErreurMoteur('memoire', 'response too large');
    if (coupure) p.prise.destroy(coupure);
  }, 50);
  // Un ordre d'arrêt arrivé trop tard interromprait la requête suivante : ce client ne ressert pas
  const ranger = () => {
    arret.removeEventListener('abort', arreter);
    if (arret.aborted) retirer(acces.cle, p);
    else void rendre(acces.cle, p);
  };
  try {
    const r = await faire(p);
    clearInterval(ronde);
    ranger();
    return r;
  } catch (e) {
    clearInterval(ronde);
    if (arret.aborted) {
      retirer(acces.cle, p);
      throw new ErreurMoteur('arret', 'stopped');
    }
    if (coupure) {
      retirer(acces.cle, p);
      throw coupure;
    }
    ranger();
    throw e;
  }
}

export function oublier(cle: string): void {
  for (const p of postes.get(cle) ?? []) retirer(cle, p);
}
