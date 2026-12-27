/** Formes échangées avec l'interface. Uniquement des types : rien d'ici ne s'exécute dans le navigateur. */

export type { Cellule, ColonneResultat, DetailMoteur, Resultat } from './commun/resultat.ts';
export type { BilanExecution } from './bases/sqlite.ts';
export type { Format } from './commun/export.ts';

export interface Refus {
  code: string;
  message?: string;
  detail: Record<string, unknown>;
}
