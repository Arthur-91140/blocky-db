/** Formes échangées avec l'interface. Uniquement des types : rien d'ici ne s'exécute dans le navigateur. */

export type { Cellule, ColonneResultat, DetailMoteur, Resultat } from './commun/resultat.ts';
export type { BilanExecution } from './bases/sqlite.ts';
export type { Format } from './commun/export.ts';
export type { Depot } from './bases/importees.ts';
export type { BaseImportee, LienPartage } from './comptes/magasin.ts';
export type { Feuille, TableACreer } from './import/tableaux.ts';
export type { DemandeDashboard, DemandeIa, Echange } from './ia/assistant.ts';
export type { ClePubliee } from './ia/cles.ts';
export type { ExtraitResultat, Niveau, ValeurSimple } from './ia/consigne.ts';
export type { TuileConnue, TuileProposee, TuilesProposees, VariableProposee } from './ia/tuiles.ts';
export type { Modele, NomFournisseur } from './ia/types.ts';
export type { EtatRequete } from './ia/verification.ts';
export type { ConnexionPubliee } from './postgres/connexions.ts';
export type { NomProfil } from './reglages.ts';
export type { OngletGarde } from './routes/classeurs.ts';
export type { DashboardGarde } from './routes/dashboards.ts';
export type { Partage, PartageDashboard, PartageRequete } from './routes/partages.ts';

export interface Refus {
  code: string;
  message?: string;
  detail: Record<string, unknown>;
}
