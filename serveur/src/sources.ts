/**
 * Une source est ce sur quoi on lance une requête : la base d'exemple, une base
 * importée ou une connexion PostgreSQL. Tout le reste du serveur passe par ici,
 * et c'est ici qu'on vérifie qu'elle appartient bien au visiteur.
 */

import type { Dialecte, TableSchema } from '@blocky-db/sql';
import { Refus } from './commun/refus.ts';
import type { Fichiers } from './bases/fichiers.ts';
import type { BilanExecution, CibleSqlite, Limites, MoteurSqlite, Plafonds } from './bases/sqlite.ts';
import type { Importees } from './bases/importees.ts';
import type { Magasin, Utilisateur } from './comptes/magasin.ts';
import type { Langue } from './exemple/generer.ts';
import type { Connexions } from './postgres/connexions.ts';
import { PROFILS, PROFIL_INVITE } from './reglages.ts';

/** Place que toutes les copies d'essai, réunies, peuvent prendre sur le disque. */
const PLACE_ESSAIS = 2 * 1024 ** 3;

export interface Visiteur {
  /** Identifiant de la copie d'essai de la base d'exemple. */
  essai: string;
  langue: Langue;
  /** null sans compte. */
  utilisateur: Utilisateur | null;
  /** Repère de la session ouverte, null sans compte. */
  session: string | null;
  /** Son compte ou, sans compte, son adresse IP : un cookie s'efface trop facilement. */
  qui: string;
}

export interface Source {
  dialecte: Dialecte;
  nom: string;
  /** `arret` interrompt la requête en cours de route. */
  executer: (sql: string, plafonds: Plafonds, arret?: AbortSignal) => Promise<BilanExecution>;
  schema: () => Promise<TableSchema[]>;
  /** Vérifie un script sans l'exécuter. */
  valider: (sql: string) => Promise<void>;
  /** Écritures sur lesquelles on peut revenir. */
  annulables: () => Promise<number>;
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
  private readonly magasin: Magasin;
  private readonly importees: Importees;
  private readonly connexions: Connexions;

  constructor(fichiers: Fichiers, sqlite: MoteurSqlite, magasin: Magasin, importees: Importees, connexions: Connexions) {
    this.fichiers = fichiers;
    this.sqlite = sqlite;
    this.magasin = magasin;
    this.importees = importees;
    this.connexions = connexions;
  }

  private surFichier(nom: string, cible: CibleSqlite, limites: Limites): Source {
    return {
      dialecte: 'sqlite',
      nom,
      executer: (sql, plafonds, arret) => this.sqlite.executer(cible, sql, limites, plafonds, arret),
      schema: () => this.sqlite.schema(cible, limites),
      valider: (sql) => this.sqlite.valider(cible, sql, limites),
      annulables: async () => this.fichiers.combienDInstantanes(await cible.lecture()),
      annuler: () => this.sqlite.annuler(cible),
      fichier: cible.lecture,
    };
  }

  private exemple(v: Visiteur, langue: Langue): Source {
    const commune = this.fichiers.exemple(langue);
    const copie = this.fichiers.essai(`${v.essai}-${langue}`);
    const cible: CibleSqlite = {
      lecture: async () => ((await this.fichiers.existe(copie)) ? copie : commune),
      ecriture: () =>
        this.fichiers.exclusif(copie, async () => {
          if (await this.fichiers.existe(copie)) return copie;
          await this.fichiers.verifierLaPlace();
          await this.fichiers.limiterLesEssais(PLACE_ESSAIS);
          await this.fichiers.copier(commune, copie);
          return copie;
        }),
    };
    return {
      ...this.surFichier(langue === 'fr' ? 'jeux_video.sqlite' : 'video_games.sqlite', cible, { ...PROFIL_INVITE, qui: v.qui }),
      reinitialiser: () => this.fichiers.exclusif(copie, () => this.fichiers.supprimer(copie)),
    };
  }

  private importee(id: string, u: Utilisateur): Source {
    const b = this.magasin.base(id, u.id);
    if (!b) throw new Refus(404, 'source_inconnue');
    const fichier = async () => this.fichiers.base(b.id);
    const s = this.surFichier(b.nom, { lecture: fichier, ecriture: fichier }, { ...PROFILS[u.profil], qui: u.id });
    return {
      ...s,
      executer: async (sql, plafonds, arret) => {
        const bilan = await s.executer(sql, plafonds, arret);
        if (bilan.ecrit) await this.importees.peser(b);
        return bilan;
      },
    };
  }

  async trouver(cle: string, visiteur: Visiteur): Promise<Source> {
    // `exemple` suit la langue du visiteur ; `exemple:fr` sert aux requêtes venues d'un lien
    if (cle === 'exemple') return this.exemple(visiteur, visiteur.langue);
    const [genre, id] = cle.split(':') as [string, string];
    if (genre === 'exemple') return this.exemple(visiteur, id as Langue);
    if (!visiteur.utilisateur) throw new Refus(401, 'connexion_requise');
    return genre === 'pg' ? this.connexions.source(visiteur.utilisateur, visiteur.session!, id) : this.importee(id, visiteur.utilisateur);
  }
}
