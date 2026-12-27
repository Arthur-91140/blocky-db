/**
 * Équipe de processus d'exécution.
 *
 * Une requête SQLite ne s'interrompt pas depuis Node : quand elle dépasse son
 * délai, on arrête son processus et on en démarre un autre. SQLite annule seul
 * une écriture coupée en plein milieu à l'ouverture suivante.
 */

import { fork } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Commande, ReponseA, Retour } from './protocole.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const EN_SOURCES = import.meta.url.endsWith('.ts');
const EXECUTEUR = path.join(ICI, EN_SOURCES ? 'executeur.ts' : 'executeur.js');
/** Dossier à lire pour démarrer : le dépôt en développement, le paquet construit sinon. */
const CODE = EN_SOURCES ? path.resolve(ICI, '../../..') : ICI;

interface Travail {
  commande: Commande;
  delai: number;
  /** Pour qui l'on travaille. null pour le serveur lui-même. */
  qui: string | null;
  reussir: (r: never) => void;
  echouer: (e: Error) => void;
}

interface Poste {
  processus: ChildProcess;
  travail: Travail | null;
  minuterie: NodeJS.Timeout | null;
  ronde: NodeJS.Timeout | null;
  ne: number;
  /** Mort avant d'avoir servi : son remplaçant attend un peu. */
  absent: boolean;
}

export interface OptionsAteliers {
  nombre: number;
  /** Dossiers que les processus peuvent seulement lire. */
  lecture?: string[];
  /** Dossiers où ils peuvent aussi écrire. Tout le reste du disque leur est fermé. */
  ecriture: string[];
  /** Mémoire réelle au-delà de laquelle un processus est arrêté, en octets. */
  memoireMax?: number;
  attenteMax?: number;
}

const MEMOIRE_MAX = 256 * 1024 * 1024;
const RONDE = 50;
/** Demandes d'une même personne qui peuvent attendre leur tour. */
const ATTENTE_PAR_PERSONNE = 20;
/** Un processus qui meurt plus tôt que cela n'a sans doute pas réussi à démarrer. */
const DEMARRAGE = 1000;

/** Mémoire réelle d'un processus, en octets. Linux seulement ; 0 ailleurs. */
function memoireDe(pid: number | undefined): number {
  try {
    return Number(readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]) * 4096;
  } catch {
    return 0;
  }
}

export class Ateliers {
  private readonly postes: Poste[] = [];
  private readonly file: Travail[] = [];
  /** Dernier tour de chaque personne qui a encore du travail ici. */
  private readonly tours = new Map<string, number>();
  private readonly options: OptionsAteliers;
  /** Processus qu'une même personne peut occuper. Il en reste toujours un pour les autres, sauf s'il n'y en a qu'un. */
  private readonly parPersonne: number;
  private numero = 0;
  private arrete = false;

  constructor(options: OptionsAteliers) {
    this.options = options;
    this.parPersonne = Math.max(1, options.nombre - 1);
    for (let k = 0; k < options.nombre; k++) this.postes.push(this.embaucher());
  }

  private embaucher(): Poste {
    const [lecture, ecriture] = [this.options.lecture ?? [], this.options.ecriture].map((l) => l.map((d) => path.resolve(d))) as [string[], string[]];
    const processus = fork(EXECUTEUR, [], {
      serialization: 'advanced',
      // Aucun secret du serveur ne passe à ces processus
      env: { NODE_ENV: process.env.NODE_ENV, NODE_NO_WARNINGS: '1' },
      execArgv: [
        '--max-old-space-size=192',
        '--permission',
        ...[CODE, ...lecture, ...ecriture].map((d) => `--allow-fs-read=${d}`),
        ...ecriture.map((d) => `--allow-fs-write=${d}`),
      ],
    });
    const poste: Poste = { processus, travail: null, minuterie: null, ronde: null, ne: Date.now(), absent: false };
    processus.on('message', (r: Retour) => this.terminer(poste, r));
    const perdu = () => {
      const raison = new ErreurMoteur('memoire', 'worker exited');
      if (poste.travail || Date.now() - poste.ne > DEMARRAGE) return this.renvoyer(poste, raison);
      // Mort sans avoir rien reçu à faire : sans pause, il serait relancé des centaines de fois par seconde
      if (!poste.absent) setTimeout(() => this.renvoyer(poste, raison), DEMARRAGE).unref();
      poste.absent = true;
    };
    processus.on('exit', perdu);
    processus.on('error', perdu);
    return poste;
  }

  private liberer(poste: Poste): Travail | null {
    const { travail } = poste;
    if (poste.minuterie) clearTimeout(poste.minuterie);
    if (poste.ronde) clearInterval(poste.ronde);
    poste.travail = poste.minuterie = poste.ronde = null;
    if (travail) this.quitter(travail.qui);
    return travail;
  }

  private occupes(qui: string): number {
    return this.postes.filter((p) => p.travail?.qui === qui).length;
  }

  /** Oublie le tour d'une personne qui n'a plus rien ici. */
  private quitter(qui: string | null): void {
    if (qui !== null && this.occupes(qui) === 0 && !this.file.some((t) => t.qui === qui)) this.tours.delete(qui);
  }

  /** Chacun son tour : la personne servie il y a le plus longtemps passe d'abord, puis l'ordre d'arrivée. */
  private suivant(): Travail | undefined {
    let choisi: Travail | undefined;
    let tour = Infinity;
    for (const t of this.file) {
      const sien = t.qui === null ? -1 : (this.tours.get(t.qui) ?? 0);
      if (sien < tour && (t.qui === null || this.occupes(t.qui) < this.parPersonne)) [choisi, tour] = [t, sien];
    }
    if (choisi) this.file.splice(this.file.indexOf(choisi), 1);
    return choisi;
  }

  private terminer(poste: Poste, r: Retour): void {
    const travail = this.liberer(poste);
    if ('erreur' in r) travail?.echouer(new ErreurMoteur(r.erreur.code, r.erreur.message, r.erreur.detail));
    else travail?.reussir(r.reponse as never);
    this.avancer();
  }

  /** Remplace un processus arrêté ou à arrêter. Le nouveau prend sa place tout de suite. */
  private renvoyer(poste: Poste, raison: ErreurMoteur): void {
    const rang = this.postes.indexOf(poste);
    if (rang < 0 || this.arrete) return;
    this.postes[rang] = this.embaucher();
    poste.processus.kill('SIGKILL');
    this.liberer(poste)?.echouer(raison);
    this.avancer();
  }

  private avancer(): void {
    for (const poste of this.postes) {
      if (poste.travail || poste.absent) continue;
      const travail = this.suivant();
      if (!travail) return;
      const { delai, qui } = travail;
      poste.travail = travail;
      if (qui !== null) this.tours.set(qui, ++this.numero);
      poste.minuterie = setTimeout(() => this.renvoyer(poste, new ErreurMoteur('delai', `timeout after ${delai} ms`, { delai })), delai);
      poste.ronde = setInterval(() => {
        if (memoireDe(poste.processus.pid) > (this.options.memoireMax ?? MEMOIRE_MAX)) {
          this.renvoyer(poste, new ErreurMoteur('memoire', 'worker used too much memory'));
        }
      }, RONDE);
      poste.processus.send({ numero: ++this.numero, commande: travail.commande });
    }
  }

  /** Abandonne un travail qui attend, ou arrête le processus qui s'en occupe. */
  private abandonner(travail: Travail): void {
    const raison = new ErreurMoteur('arret', 'stopped');
    const poste = this.postes.find((p) => p.travail === travail);
    if (poste) return this.renvoyer(poste, raison);
    const rang = this.file.indexOf(travail);
    if (rang < 0) return;
    this.file.splice(rang, 1);
    this.quitter(travail.qui);
    travail.echouer(raison);
  }

  lancer<C extends Commande>(commande: C, delai: number, qui: string | null = null, arret?: AbortSignal): Promise<ReponseA<C>> {
    if (arret?.aborted) return Promise.reject(new ErreurMoteur('arret', 'stopped'));
    const siennes = qui === null ? 0 : this.file.filter((t) => t.qui === qui).length;
    if (this.file.length >= (this.options.attenteMax ?? 60) || siennes >= ATTENTE_PAR_PERSONNE) {
      return Promise.reject(new ErreurMoteur('surcharge', 'queue full'));
    }
    return new Promise((reussir, echouer) => {
      const travail: Travail = { commande, delai, qui, reussir, echouer };
      this.file.push(travail);
      arret?.addEventListener('abort', () => this.abandonner(travail), { once: true });
      this.avancer();
    });
  }

  arreter(): void {
    this.arrete = true;
    for (const p of this.postes) {
      this.liberer(p);
      p.processus.kill();
    }
  }
}
