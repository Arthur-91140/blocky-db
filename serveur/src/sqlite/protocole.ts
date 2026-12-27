/** Messages échangés avec les processus qui ouvrent les bases SQLite. */

import type { TableSchema } from '@blocky-db/sql';
import type { CodeMoteur, DetailMoteur, Resultat } from '../commun/resultat.ts';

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

export type Commande = CommandeExecuter | CommandeSchema | CommandeVerifier | CommandeValider | CommandeReparer;

export interface Reponses {
  executer: { resultats: Resultat[] };
  schema: { tables: TableSchema[] };
  verifier: { tables: number };
  valider: { valide: true };
  reparer: { fait: true };
}

export type ReponseA<C extends Commande> = Reponses[C['action']];

export interface Demande {
  numero: number;
  commande: Commande;
}

export type Retour =
  | { numero: number; reponse: Reponses[keyof Reponses] }
  | { numero: number; erreur: { code: CodeMoteur; message: string; detail: DetailMoteur } };
