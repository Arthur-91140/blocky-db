/** Une demande à l'IA, de la question à la requête vérifiée, et la discussion où elle s'inscrit. */

import { randomUUID } from 'node:crypto';
import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import type { Langue } from '../exemple/generer.ts';
import type { Source } from '../sources.ts';
import type { ClesIa } from './cles.ts';
import { NIVEAUX, ecrireLaConsigne, ecrireLaDemande, decrireStructure, lireLaReponse } from './consigne.ts';
import type { ExtraitResultat, Niveau } from './consigne.ts';
import { demander } from './fournisseurs.ts';
import type { NomFournisseur, Tour } from './types.ts';
import { releverDesValeurs, verifier } from './verification.ts';
import type { EtatRequete, Verdict } from './verification.ts';

export interface DemandeIa {
  demande: string;
  /** Requête ouverte au moment de la demande. */
  sql: string;
  fournisseur: NomFournisseur;
  modele: string;
  niveau: Niveau;
  /** Erreur affichée après l'exécution. */
  erreur?: string;
  resultat?: ExtraitResultat;
}

/** Une demande et sa réponse, telles qu'on les garde et qu'on les montre. */
export interface Echange {
  id: string;
  quand: number;
  demande: string;
  texte: string;
  questions: string[];
  /** Requête proposée, null si la réponse n'en contient pas. */
  proposition: { sql: string; avant: string; etat: EtatRequete; erreur: string | null } | null;
  modele: string;
  niveau: Niveau;
  lus: number;
  ecrits: number;
}

/** Nginx coupe à 120 s : on répond avant. */
const DELAI = 110_000;
/** Passé ce temps, on ne se lance plus dans une correction. */
const ASSEZ_TOT = 75_000;
const CORRECTIONS = 2;
/** Échanges précédents rappelés au modèle. */
const RAPPEL = 8;

const ECHANGES_MAX = 40;
const POIDS_MAX = 400_000;
const DISCUSSIONS_MAX = 300;

const rang = (n: Niveau) => NIVEAUX.indexOf(n);
const enBloc = (sql: string) => `\`\`\`sql\n${sql}\n\`\`\``;
const tropLente = () => new Refus(503, 'ia_trop_lente');
const interrompue = () => new Refus(499, 'interrompue');

/**
 * Ce qu'on rappelle de la discussion. Une réponse faite en voyant des données ne
 * repart pas quand l'utilisateur n'accepte plus d'en envoyer : elle peut en citer.
 */
export const rappeler = (echanges: Echange[], niveau: Niveau): Tour[] =>
  echanges
    .filter((e) => rang(e.niveau) <= rang(niveau))
    .slice(-RAPPEL)
    .flatMap((e): Tour[] => [
      { role: 'user', texte: e.demande },
      { role: 'assistant', texte: [e.texte, e.proposition && enBloc(e.proposition.sql), e.questions.join('\n')].filter(Boolean).join('\n\n') || '…' },
    ]);

export class Assistant {
  private readonly magasin: Magasin;
  private readonly cles: ClesIa;

  constructor(magasin: Magasin, cles: ClesIa) {
    this.magasin = magasin;
    this.cles = cles;
  }

  lire(u: Utilisateur, source: string, requete: string): Echange[] {
    return JSON.parse(this.magasin.discussion(u.id, source, requete) ?? '[]') as Echange[];
  }

  oublier(u: Utilisateur, source: string, requete: string): void {
    this.magasin.oublierDiscussion(u.id, source, requete);
  }

  private garder(u: Utilisateur, source: string, requete: string, echange: Echange): void {
    const echanges = [...this.lire(u, source, requete), echange].slice(-ECHANGES_MAX);
    let contenu = JSON.stringify(echanges);
    while (Buffer.byteLength(contenu) > POIDS_MAX && echanges.length > 1) {
      echanges.shift();
      contenu = JSON.stringify(echanges);
    }
    this.magasin.garderDiscussion(u.id, source, requete, contenu, DISCUSSIONS_MAX);
  }

  /** Ce qui ne va pas dans la requête ouverte. Une erreur d'exécution peut citer des données : elle suit le même réglage qu'elles. */
  private async erreurEnCours(source: Source, { sql, erreur, niveau }: DemandeIa): Promise<string | null> {
    const verdict = sql.trim() ? await verifier(source, sql) : null;
    if (verdict?.erreur) return verdict.erreur;
    if (!erreur) return null;
    return niveau === 'structure' ? 'La requête est valable mais échoue à l’exécution. Le message n’est pas transmis, car il pourrait citer des données.' : erreur;
  }

  async demander(
    { utilisateur: u, session, langue }: { utilisateur: Utilisateur; session: string; langue: Langue },
    source: Source, cleSource: string, requete: string, d: DemandeIa, abandon: AbortSignal,
  ): Promise<Echange> {
    const acces = this.cles.acces(u, session, d.fournisseur);
    const debut = Date.now();
    const limite = AbortSignal.timeout(DELAI);
    const arret = AbortSignal.any([limite, abandon]);

    const tables = await source.schema();
    const valeurs = d.niveau === 'structure' ? null : await releverDesValeurs(source, tables);
    const consigne = ecrireLaConsigne(source.dialecte, langue, decrireStructure(tables), valeurs);
    const erreur = await this.erreurEnCours(source, d);
    const resultat = d.niveau === 'resultats' ? (d.resultat ?? null) : null;
    const tours: Tour[] = [...rappeler(this.lire(u, cleSource, requete), d.niveau), { role: 'user', texte: ecrireLaDemande({ demande: d.demande, sql: d.sql, erreur, resultat }) }];

    let lus = 0;
    let ecrits = 0;
    const interroger = async () => {
      try {
        const r = await demander(acces, { modele: d.modele, consigne, tours, arret }, this.cles.appelPour(acces));
        lus += r.lus;
        ecrits += r.ecrits;
        return r.texte;
      } catch (e) {
        if (abandon.aborted) throw interrompue();
        if (limite.aborted) throw tropLente();
        throw e;
      }
    };

    let brute = await interroger();
    let lue = lireLaReponse(brute);
    let verdict: Verdict | null = lue.sql === null ? null : await verifier(source, lue.sql);
    for (let k = 0; k < CORRECTIONS && verdict?.etat === 'refusee' && Date.now() - debut < ASSEZ_TOT; k++) {
      tours.push(
        { role: 'assistant', texte: brute },
        { role: 'user', texte: `La base refuse cette requête : ${verdict.erreur}\n\nDonne la réponse corrigée, complète, sans parler de cette erreur.` },
      );
      try {
        brute = await interroger();
      } catch (e) {
        // Mieux vaut la première réponse, signalée comme refusée, que rien du tout
        if (abandon.aborted || !(e instanceof Refus)) throw e;
        break;
      }
      const suite = lireLaReponse(brute);
      if (suite.sql === null) break;
      lue = suite;
      verdict = await verifier(source, suite.sql);
    }
    if (abandon.aborted) throw interrompue();
    if (!lue.texte && lue.sql === null && lue.questions.length === 0) throw new Refus(422, 'ia_sans_reponse');

    const echange: Echange = {
      id: randomUUID(), quand: Date.now(), demande: d.demande, texte: lue.texte, questions: lue.questions,
      proposition: lue.sql !== null && verdict ? { sql: lue.sql, avant: d.sql, ...verdict } : null,
      modele: d.modele, niveau: d.niveau, lus, ecrits,
    };
    this.garder(u, cleSource, requete, echange);
    return echange;
  }
}
