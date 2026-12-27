/**
 * Une source est ce sur quoi on lance une requête : la base d'exemple, une base
 * importée ou une connexion PostgreSQL. Tout le reste du serveur passe par ici,
 * et c'est ici qu'on vérifie qu'elle appartient bien au visiteur.
 */

import type { Dialecte, TableSchema } from '@blocky-db/sql';
import { Refus } from './commun/refus.ts';
import type { Fichiers } from './bases/fichiers.ts';
import type { BilanExecution, CibleSqlite, Limites, MoteurSqlite, Plafonds } from './bases/sqlite.ts';
import type { Utilisateur } from './comptes/magasin.ts';
import type { Langue } from './exemple/generer.ts';
import { PROFIL_INVITE } from './reglages.ts';

export interface Visiteur {
  /** Identifiant de la copie d'essai de la base d'exemple. */
  essai: string;
  langue: Langue;
  /** null sans compte. */
  utilisateur: Utilisateur | null;
}

export interface Source {
  dialecte: Dialecte;
  nom: string;
  executer: (sql: string, plafonds: Plafonds) => Promise<BilanExecution>;
  schema: () => Promise<TableSchema[]>;
  /** Vérifie un script sans l'exécuter. */
  valider: (sql: string) => Promise<void>;
  /** Revient sur la dernière écriture. Absent quand le moteur ne le permet pas. */
  annuler?: () => Promise<{ fait: boolean; annulables: number }>;
  /** Remet la base d'exemple dans son état d'origine. */
  reinitialiser?: () => Promise<void>;
  /** Fichier à télécharger, quand la source en est un. */
  fichier?: () => Promise<string>;
}

export class Sources {
  private readonly fichiers: Fichiers;
  private readonly sqlite: MoteurSqlite;

  constructor(fichiers: Fichiers, sqlite: MoteurSqlite) {
    this.fichiers = fichiers;
    this.sqlite = sqlite;
  }

  private surFichier(nom: string, cible: CibleSqlite, limites: Limites): Source {
    return {
      dialecte: 'sqlite',
      nom,
      executer: (sql, plafonds) => this.sqlite.executer(cible, sql, limites, plafonds),
      schema: () => this.sqlite.schema(cible, limites),
      valider: (sql) => this.sqlite.valider(cible, sql, limites),
      annuler: () => this.sqlite.annuler(cible),
      fichier: cible.lecture,
    };
  }

  private exemple(v: Visiteur): Source {
    const commune = this.fichiers.exemple(v.langue);
    const copie = this.fichiers.essai(`${v.essai}-${v.langue}`);
    const cible: CibleSqlite = {
      lecture: async () => ((await this.fichiers.existe(copie)) ? copie : commune),
      ecriture: async () => {
        if (!(await this.fichiers.existe(copie))) await this.fichiers.copier(commune, copie);
        return copie;
      },
    };
    return {
      ...this.surFichier(v.langue === 'fr' ? 'jeux_video.sqlite' : 'video_games.sqlite', cible, PROFIL_INVITE),
      reinitialiser: () => this.fichiers.exclusif(copie, () => this.fichiers.supprimer(copie)),
    };
  }

  async trouver(cle: string, visiteur: Visiteur): Promise<Source> {
    if (cle === 'exemple') return this.exemple(visiteur);
    throw new Refus(404, 'source_inconnue');
  }
}
