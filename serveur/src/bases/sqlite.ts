/** Exécution sur une base SQLite : choix du fichier, instantané avant écriture, retour en arrière. */

import type { TableSchema } from '@blocky-db/sql';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Resultat } from '../commun/resultat.ts';
import type { Ateliers } from '../sqlite/ateliers.ts';
import type { Fichiers } from './fichiers.ts';
import { preparer } from './script.ts';

export interface Limites {
  octets: number;
  delai: number;
  /** Pour qui l'on travaille : les exécutions se partagent entre les personnes. */
  qui: string;
}

export interface CibleSqlite {
  /** Fichier où lire. */
  lecture: () => Promise<string>;
  /** Fichier où écrire ; peut différer du premier tant que la base d'exemple n'a pas été copiée. */
  ecriture: () => Promise<string>;
}

export interface Plafonds {
  lignes: number;
  poids: number;
  /** Garde les textes longs en entier, pour un export. */
  complet?: boolean;
  /** Refuse toute écriture : un graphique se relit seul, sans que personne ne l'ait demandé. */
  lecture?: boolean;
  /** Rend chaque tableau déjà écrit en JSON et comprimé : une grande lecture ne remplit pas la mémoire du serveur. */
  enJson?: boolean;
}

export interface BilanExecution {
  resultats: Resultat[];
  ecrit: boolean;
  /** Nombre d'écritures sur lesquelles on peut revenir. */
  annulables: number;
}

export class MoteurSqlite {
  private readonly ateliers: Ateliers;
  private readonly fichiers: Fichiers;

  constructor(ateliers: Ateliers, fichiers: Fichiers) {
    this.ateliers = ateliers;
    this.fichiers = fichiers;
  }

  async executer(cible: CibleSqlite, sql: string, limites: Limites, plafonds: Plafonds, arret?: AbortSignal): Promise<BilanExecution> {
    const script = preparer(sql, 'sqlite');
    if (script.instructions.length === 0) return { resultats: [], ecrit: false, annulables: 0 };
    const commande = {
      action: 'executer' as const,
      instructions: script.instructions.map((i) => i.texte),
      lignesMax: plafonds.lignes,
      poidsMax: plafonds.poids,
      complet: plafonds.complet ?? false,
      enJson: plafonds.enJson ?? false,
      tailleMax: limites.octets,
    };

    if (plafonds.lecture && (script.ecrit || script.gereSesTransactions)) throw new ErreurMoteur('lecture_seule', 'read-only request');
    if (!script.ecrit && !script.gereSesTransactions) {
      const fichier = await cible.lecture();
      try {
        const { resultats } = await this.ateliers.lancer({ ...commande, fichier, ecriture: false, atomique: false }, limites.delai, limites.qui, arret);
        return { resultats, ecrit: false, annulables: await this.fichiers.combienDInstantanes(fichier) };
      } catch (e) {
        // Une écriture prise pour une lecture : on recommence avec les précautions d'usage
        if (!(e instanceof ErreurMoteur) || e.code !== 'lecture_seule' || plafonds.lecture) throw e;
      }
    }

    const fichier = await cible.ecriture();
    const ecrire = () => this.ateliers.lancer({ ...commande, fichier, ecriture: true, atomique: !script.gereSesTransactions }, limites.delai, limites.qui, arret);
    // Un script qui valide lui-même en cours de route a pu écrire avant d'échouer
    const { resultats } = await this.ecrire(fichier, ecrire, script.gereSesTransactions);
    return { resultats, ecrit: true, annulables: await this.fichiers.combienDInstantanes(fichier) };
  }

  /** Garde l'état d'une base avant d'y écrire, et la remet d'aplomb si l'écriture échoue. */
  async ecrire<T>(fichier: string, faire: () => Promise<T>, garderSiEchec = false): Promise<T> {
    return this.fichiers.exclusif(fichier, async () => {
      const photo = await this.fichiers.photographier(fichier);
      try {
        return await faire();
      } catch (e) {
        await this.reparer(fichier);
        if (!garderSiEchec) await photo.oublier();
        throw e;
      }
    });
  }

  /** Remet d'aplomb une base dont l'écriture a été coupée. */
  async reparer(fichier: string): Promise<void> {
    if (await this.fichiers.existe(this.fichiers.journal(fichier))) await this.ateliers.lancer({ action: 'reparer', fichier }, 60_000);
  }

  /** Lève l'erreur du moteur si une instruction est incorrecte. */
  async valider(cible: CibleSqlite, sql: string, limites: Limites): Promise<void> {
    const instructions = preparer(sql, 'sqlite').instructions.map((i) => i.texte);
    if (instructions.length) await this.ateliers.lancer({ action: 'valider', fichier: await cible.lecture(), instructions }, limites.delai, limites.qui);
  }

  async schema(cible: CibleSqlite, limites: Limites): Promise<TableSchema[]> {
    return (await this.ateliers.lancer({ action: 'schema', fichier: await cible.lecture() }, limites.delai, limites.qui)).tables;
  }

  async annuler(cible: CibleSqlite): Promise<{ fait: boolean; annulables: number }> {
    const fichier = await cible.lecture();
    return this.fichiers.exclusif(fichier, async () => ({
      fait: await this.fichiers.revenir(fichier),
      annulables: await this.fichiers.combienDInstantanes(fichier),
    }));
  }
}
