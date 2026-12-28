/** Une demande à l'IA, de la question à la requête vérifiée, et la discussion où elle s'inscrit. */

import { randomUUID } from 'node:crypto';
import { lireGraphique } from '@blocky-db/graphiques';
import type { Graphique } from '@blocky-db/graphiques';
import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import type { Langue } from '../exemple/generer.ts';
import type { Source } from '../sources.ts';
import type { ClesIa } from './cles.ts';
import { NIVEAUX, ecrireLaConsigne, ecrireLaConsigneDuDashboard, ecrireLaDemande, ecrireLaDemandeDuDashboard, decrireStructure, lireLaReponse } from './consigne.ts';
import type { ExtraitResultat, Niveau, ReponseLue } from './consigne.ts';
import { demander } from './fournisseurs.ts';
import { lireGraphiqueDe, reprocher } from './graphiques.ts';
import { decrireLesTuiles, lireTuiles, rappelerLesTuiles, verifierLesTuiles } from './tuiles.ts';
import type { TuileConnue, TuilesProposees } from './tuiles.ts';
import type { NomFournisseur, Tour } from './types.ts';
import { releverDesValeurs, verifier } from './verification.ts';
import type { EtatRequete, Verdict } from './verification.ts';

interface DemandeCommune {
  demande: string;
  fournisseur: NomFournisseur;
  modele: string;
  niveau: Niveau;
}

export interface DemandeIa extends DemandeCommune {
  /** Requête ouverte au moment de la demande. */
  sql: string;
  /** Erreur affichée après l'exécution. */
  erreur?: string;
  /** Graphique affiché : `resultat` en donne alors les valeurs, au lieu des lignes du tableau. */
  graphique?: Graphique;
  resultat?: ExtraitResultat;
}

export interface DemandeDashboard extends DemandeCommune {
  nom?: string;
  tuiles: TuileConnue[];
  /** Tuile dont parle la demande, avec son erreur s'il y en a une. */
  visee?: { id: string; erreur?: string };
  /** Ce que montrent les tuiles à commenter. */
  valeurs?: { id: string; resultat: ExtraitResultat }[];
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
  /** Graphique proposé pour cette requête, ou pour celle qui était ouverte. */
  graphique?: { propose: Graphique; erreur: string | null };
  /** Tuiles et variables proposées pour un dashboard. */
  dashboard?: TuilesProposees;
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
/** Une requête qu'on enveloppe dans une autre ne finit pas par un point-virgule. */
const sansPointFinal = (sql: string) => sql.replace(/[\s;]+$/, '');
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
      {
        role: 'assistant',
        texte: [
          e.texte, e.proposition && enBloc(e.proposition.sql), e.graphique && `\`\`\`graphique\n${JSON.stringify(e.graphique.propose)}\n\`\`\``,
          e.dashboard && rappelerLesTuiles(e.dashboard), e.questions.join('\n'),
        ].filter(Boolean).join('\n\n') || '…',
      },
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
  private async erreurEnCours(source: Source, { sql, erreur, niveau }: Pick<DemandeIa, 'sql' | 'erreur' | 'niveau'>): Promise<string | null> {
    const verdict = sql.trim() ? await verifier(source, sql) : null;
    if (verdict?.erreur) return verdict.erreur;
    if (!erreur) return null;
    return niveau === 'structure' ? 'La requête est valable mais échoue à l’exécution. Le message n’est pas transmis, car il pourrait citer des données.' : erreur;
  }

  /**
   * Interroge le modèle, puis lui fait corriger ce que la base refuse. `lire` rend ce qu'on
   * tire d'une réponse et ce qu'on lui reproche, ou null si elle ne répond plus à la question.
   */
  private async converser<T>(
    { acces, modele, consigne, tours, abandon, debut }: { acces: ReturnType<ClesIa['acces']>; modele: string; consigne: string; tours: Tour[]; abandon: AbortSignal; debut: number },
    lire: (brute: string, correction: boolean) => Promise<{ valeur: T; refus: string | null } | null>,
  ): Promise<{ valeur: T; lus: number; ecrits: number }> {
    const limite = AbortSignal.timeout(Math.max(1000, DELAI - (Date.now() - debut)));
    const arret = AbortSignal.any([limite, abandon]);
    let lus = 0;
    let ecrits = 0;
    const interroger = async () => {
      try {
        const r = await demander(acces, { modele, consigne, tours, arret }, this.cles.appelPour(acces));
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
    let lue = await lire(brute, false);
    if (!lue) throw new Refus(422, 'ia_sans_reponse');
    for (let k = 0; k < CORRECTIONS && lue.refus && Date.now() - debut < ASSEZ_TOT; k++) {
      tours.push({ role: 'assistant', texte: brute }, { role: 'user', texte: `${lue.refus}\n\nDonne la réponse corrigée, complète, sans parler de cette erreur.` });
      try {
        brute = await interroger();
      } catch (e) {
        // Mieux vaut la première réponse, signalée comme refusée, que rien du tout
        if (abandon.aborted || !(e instanceof Refus)) throw e;
        break;
      }
      const suite = await lire(brute, true);
      if (!suite) break;
      lue = suite;
    }
    if (abandon.aborted) throw interrompue();
    return { valeur: lue.valeur, lus, ecrits };
  }

  /** Structure de la base et, si on le permet, quelques valeurs. */
  private async decrire(source: Source, niveau: Niveau): Promise<[structure: string, valeurs: string | null]> {
    const tables = await source.schema();
    return [decrireStructure(tables), niveau === 'structure' ? null : await releverDesValeurs(source, tables)];
  }

  async demander(
    { utilisateur: u, session, langue }: { utilisateur: Utilisateur; session: string; langue: Langue },
    source: Source, cleSource: string, requete: string, d: DemandeIa, abandon: AbortSignal,
  ): Promise<Echange> {
    const acces = this.cles.acces(u, session, d.fournisseur);
    // Lire la structure d'une base lointaine prend déjà du temps sur la réponse
    const debut = Date.now();
    const consigne = ecrireLaConsigne(source.dialecte, langue, d.niveau, ...(await this.decrire(source, d.niveau)));
    const erreur = await this.erreurEnCours(source, d);
    const resultat = d.niveau === 'resultats' ? (d.resultat ?? null) : null;
    const tours: Tour[] = [
      ...rappeler(this.lire(u, cleSource, requete), d.niveau),
      { role: 'user', texte: ecrireLaDemande({ demande: d.demande, sql: d.sql, erreur, graphique: lireGraphique(d.graphique), resultat }) },
    ];

    let attendue = false;
    const { valeur, lus, ecrits } = await this.converser({ acces, modele: d.modele, consigne, tours, abandon, debut }, async (brute, correction) => {
      const lue = lireLaReponse(brute);
      const propose = lireGraphiqueDe(lue.graphique);
      if (correction ? attendue && lue.sql === null : !lue.texte && lue.sql === null && !propose && lue.questions.length === 0) return null;
      const verdict: Verdict | null = lue.sql === null ? null : await verifier(source, lue.sql);
      attendue ||= lue.sql !== null;
      const refusee = verdict?.etat === 'refusee' ? `La base refuse cette requête : ${verdict.erreur}` : null;
      // Le graphique d'une requête fausse, ou d'une table qui n'existe pas encore, ne se vérifie pas
      const sql = lue.sql ?? d.sql;
      const reproche = propose && sql.trim() && (!verdict || verdict.etat === 'verifiee') ? await reprocher(source, sansPointFinal(sql), propose, langue) : null;
      return { valeur: { ...lue, verdict, propose, reproche }, refus: refusee ?? (reproche && `Le graphique ne convient pas : ${reproche}`) };
    });
    const echange: Echange = {
      id: randomUUID(), quand: Date.now(), demande: d.demande, texte: valeur.texte, questions: valeur.questions,
      proposition: valeur.sql !== null && valeur.verdict ? { sql: valeur.sql, avant: d.sql, ...valeur.verdict } : null,
      ...(valeur.propose ? { graphique: { propose: valeur.propose, erreur: valeur.reproche } } : {}),
      modele: d.modele, niveau: d.niveau, lus, ecrits,
    };
    this.garder(u, cleSource, requete, echange);
    return echange;
  }

  /** Compose un dashboard, le complète, ou répond sur une de ses tuiles. */
  async composer(
    { utilisateur: u, session, langue }: { utilisateur: Utilisateur; session: string; langue: Langue },
    source: Source, cleSource: string, dashboard: string, d: DemandeDashboard, abandon: AbortSignal,
  ): Promise<Echange> {
    const acces = this.cles.acces(u, session, d.fournisseur);
    // Lire la structure d'une base lointaine prend déjà du temps sur la réponse
    const debut = Date.now();
    const consigne = ecrireLaConsigneDuDashboard(source.dialecte, langue, d.niveau, ...(await this.decrire(source, d.niveau)));
    const tuile = d.visee && d.tuiles.find((t) => t.id === d.visee!.id);
    const visee = tuile
      ? {
        id: tuile.id, titre: tuile.titre,
        erreur: tuile.sql ? await this.erreurEnCours(source, { sql: tuile.sql, niveau: d.niveau, ...(d.visee!.erreur ? { erreur: d.visee!.erreur } : {}) }) : null,
      }
      : null;
    const tours: Tour[] = [
      ...rappeler(this.lire(u, cleSource, dashboard), d.niveau),
      {
        role: 'user',
        texte: ecrireLaDemandeDuDashboard({
          demande: d.demande, nom: d.nom ?? '', tuiles: decrireLesTuiles(d.tuiles, d.niveau === 'resultats'), visee,
          valeurs: d.niveau === 'resultats' ? (d.valeurs ?? []).map(({ id, resultat }) => ({ titre: d.tuiles.find((t) => t.id === id)?.titre ?? id, resultat })) : [],
        }),
      },
    ];

    const { valeur, lus, ecrits } = await this.converser<ReponseLue & { proposees: TuilesProposees | null }>({ acces, modele: d.modele, consigne, tours, abandon, debut }, async (brute, correction) => {
      const lue = lireLaReponse(brute);
      const lues = lireTuiles(lue.dashboard, d.tuiles);
      if (correction ? !lues : !lue.texte && !lues && lue.questions.length === 0) return null;
      if (!lues) return { valeur: { ...lue, proposees: null }, refus: null };
      const { proposees, refus } = await verifierLesTuiles(source, lues, langue);
      return { valeur: { ...lue, proposees }, refus };
    });
    const echange: Echange = {
      id: randomUUID(), quand: Date.now(), demande: d.demande, texte: valeur.texte, questions: valeur.questions, proposition: null,
      ...(valeur.proposees ? { dashboard: valeur.proposees } : {}), modele: d.modele, niveau: d.niveau, lus, ecrits,
    };
    this.garder(u, cleSource, dashboard, echange);
    return echange;
  }
}
