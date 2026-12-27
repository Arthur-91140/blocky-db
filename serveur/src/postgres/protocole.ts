/** Messages échangés avec le processus qui parle aux serveurs PostgreSQL. */

import type { TableSchema } from '@blocky-db/sql';
import type { CodeMoteur, DetailMoteur, Resultat } from '../commun/resultat.ts';

/**
 * Protection de la liaison : `verifiee` (chiffrée, certificat reconnu),
 * `chiffree` (certificat non vérifié) ou `claire`.
 */
export const LIAISONS = ['verifiee', 'chiffree', 'claire'] as const;
export type Liaison = (typeof LIAISONS)[number];

export interface Acces {
  /** Identifie la connexion pour une session : ses clients ne servent à personne d'autre. */
  cle: string;
  /** Compte à qui elle appartient : aucun ne peut prendre toutes les liaisons du site. */
  compte: string;
  hote: string;
  port: number;
  base: string;
  identifiant: string;
  motDePasse: string;
  liaison: Liaison;
}

interface AvecAcces {
  acces: Acces;
  /** En millisecondes. */
  delai: number;
}

export interface CommandeEssayer extends AvecAcces {
  action: 'essayer';
}

export interface CommandeExecuterPg extends AvecAcces {
  action: 'executer';
  instructions: string[];
  ecriture: boolean;
  /** Tout ou rien, sauf si le script ouvre et ferme ses transactions lui-même. */
  atomique: boolean;
  lignesMax: number;
  poidsMax: number;
  complet: boolean;
  /** Rend chaque tableau déjà écrit : voir `Resultat.json`. */
  enJson: boolean;
}

export interface CommandeSchemaPg extends AvecAcces {
  action: 'schema';
}

export interface CommandeValiderPg extends AvecAcces {
  action: 'valider';
  instructions: string[];
}

/** Ferme les clients gardés pour cette connexion. */
export interface CommandeOublier {
  action: 'oublier';
  cle: string;
}

/** Interrompt une demande déjà partie. Elle répondra elle-même qu'elle a été arrêtée. */
export interface CommandeArreter {
  action: 'arreter';
  demande: number;
}

export type CommandePg = CommandeEssayer | CommandeExecuterPg | CommandeSchemaPg | CommandeValiderPg | CommandeOublier | CommandeArreter;

export interface ReponsesPg {
  essayer: { version: string };
  executer: { resultats: Resultat[] };
  schema: { tables: TableSchema[] };
  valider: { valide: true };
  oublier: { fait: true };
  arreter: { fait: true };
}
export type ReponsePgA<C extends CommandePg> = ReponsesPg[C['action']];

export interface DemandePg {
  numero: number;
  commande: CommandePg;
}

export type RetourPg =
  | { numero: number; reponse: ReponsesPg[keyof ReponsesPg] }
  | { numero: number; erreur: { code: CodeMoteur; message: string; detail: DetailMoteur } };
