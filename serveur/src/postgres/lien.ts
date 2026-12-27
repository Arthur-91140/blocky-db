/** Transmet les demandes au processus PostgreSQL, et le remplace s'il s'arrête. */

import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { CommandePg, ReponsePgA, RetourPg } from './protocole.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const EN_SOURCES = import.meta.url.endsWith('.ts');
const RELAIS = path.join(ICI, EN_SOURCES ? 'relais.ts' : 'relais.js');
const CODE = EN_SOURCES ? path.resolve(ICI, '../../..') : ICI;

/** Le processus applique lui-même les délais. S'il ne répond plus du tout, on le remplace. */
const GRACE = 20_000;

interface Attente {
  reussir: (r: never) => void;
  echouer: (e: Error) => void;
  minuterie: NodeJS.Timeout;
}

export class LienPostgres {
  private processus: ChildProcess | null = null;
  private readonly attentes = new Map<number, Attente>();
  private readonly localPermis: boolean;
  private numero = 0;

  constructor(localPermis: boolean) {
    this.localPermis = localPermis;
  }

  /** Démarré à la première demande : la plupart des visiteurs n'en ont pas besoin. */
  private demarrer(): ChildProcess {
    if (this.processus) return this.processus;
    const p = fork(RELAIS, [], {
      serialization: 'advanced',
      env: { NODE_ENV: process.env.NODE_ENV, NODE_NO_WARNINGS: '1', ...(this.localPermis ? { POSTGRES_LOCAL: 'oui' } : {}) },
      execArgv: ['--max-old-space-size=192', '--permission', '--allow-net', `--allow-fs-read=${CODE}`],
    });
    this.processus = p;
    p.on('message', (r: RetourPg) => {
      const a = this.attentes.get(r.numero);
      if (!a) return;
      this.attentes.delete(r.numero);
      clearTimeout(a.minuterie);
      if ('erreur' in r) a.echouer(new ErreurMoteur(r.erreur.code, r.erreur.message, r.erreur.detail));
      else a.reussir(r.reponse as never);
    });
    const perdu = () => this.processus === p && this.abandonner();
    p.on('exit', perdu);
    p.on('error', perdu);
    return p;
  }

  /** Oublie le processus : la prochaine demande en lancera un autre. */
  private abandonner(): void {
    this.processus?.kill('SIGKILL');
    this.processus = null;
    for (const a of this.attentes.values()) {
      clearTimeout(a.minuterie);
      a.echouer(new ErreurMoteur('connexion', 'relay exited', { complement: 'coupee' }));
    }
    this.attentes.clear();
  }

  demander<C extends CommandePg>(commande: C, arret?: AbortSignal): Promise<ReponsePgA<C>> {
    if (arret?.aborted) return Promise.reject(new ErreurMoteur('arret', 'stopped'));
    return new Promise((reussir, echouer) => {
      const numero = ++this.numero;
      const arreter = () => this.attentes.has(numero) && void this.demander({ action: 'arreter', demande: numero }).catch(() => undefined);
      arret?.addEventListener('abort', arreter, { once: true });
      const delai = 'delai' in commande ? commande.delai : 0;
      this.attentes.set(numero, { reussir, echouer, minuterie: setTimeout(() => this.abandonner(), delai + GRACE) });
      this.demarrer().send({ numero, commande });
    });
  }

  arreter(): void {
    this.abandonner();
  }
}
