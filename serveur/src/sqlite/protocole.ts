/** Messages échangés avec les processus qui ouvrent les bases SQLite. */

import type { TableSchema } from '@blocky-db/sql';
import type { CodeMoteur, DetailMoteur, Resultat } from '../commun/resultat.ts';
import type { Feuille, FichierTableau, TableACreer } from '../import/tableaux.ts';

export interface CommandeExecuter {
  action: 'executer';
  fichier: string;
  ecriture: boolean;
  instructions: string[];
  /** Tout ou rien : une erreur annule les instructions précédentes. */
  atomique: boolean;
  lignesMax: number;
  poidsMax: number;
  /** Garde les textes longs en entier, pour un export. */
  complet: boolean;
  /** Rend chaque tableau déjà écrit : voir `Resultat.json`. */
  enJson: boolean;
  /** Taille que la base ne peut pas dépasser, en octets. */
  tailleMax: number;
}

export interface CommandeSchema {
  action: 'schema';
  fichier: string;
}

/** Vérifie une base déposée par un visiteur et la remet dans un état simple. */
export interface CommandeVerifier {
  action: 'verifier';
  fichier: string;
}

/** Crée une base en exécutant un script déposé. */
export interface CommandeScript {
  action: 'script';
  fichier: string;
  script: string;
  tailleMax: number;
}

/** Décrit un CSV ou un classeur déposé : tables, colonnes, types, premières lignes. */
export interface CommandeDecrire {
  action: 'decrire';
  tableau: FichierTableau;
  /** Règle la lecture de « 01/02/2025 » et les noms de repli. */
  langue: 'fr' | 'en';
}

/** Verse un tableau déposé dans une base, nouvelle ou existante. */
export interface CommandeVerser {
  action: 'verser';
  fichier: string;
  tableau: FichierTableau;
  tables: TableACreer[];
  tailleMax: number;
}

/** Demande à SQLite si des instructions sont correctes, sans les exécuter. */
export interface CommandeValider {
  action: 'valider';
  fichier: string;
  instructions: string[];
}

/** Laisse SQLite annuler une écriture coupée net, quand un processus a dû être arrêté. */
export interface CommandeReparer {
  action: 'reparer';
  fichier: string;
}

export type Commande = CommandeExecuter | CommandeSchema | CommandeVerifier | CommandeValider | CommandeReparer | CommandeScript | CommandeDecrire | CommandeVerser;

export interface Reponses {
  executer: { resultats: Resultat[] };
  schema: { tables: TableSchema[] };
  verifier: { tables: number };
  valider: { valide: true };
  reparer: { fait: true };
  script: { tables: number };
  decrire: { feuilles: Feuille[] };
  verser: { lignes: number };
}

export type ReponseA<C extends Commande> = Reponses[C['action']];

export interface Demande {
  numero: number;
  commande: Commande;
}

export type Retour =
  | { numero: number; reponse: Reponses[keyof Reponses] }
  | { numero: number; erreur: { code: CodeMoteur; message: string; detail: DetailMoteur } };
