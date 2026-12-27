/** Lancement des requêtes et résultats, un par onglet. */

import { danger, lire } from '@blocky-db/sql';
import type { Danger } from '@blocky-db/sql';
import type { BilanExecution } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { useDocuments } from './documents.ts';
import { adresse, useSources } from './sources.ts';

export type Execution =
  | { etat: 'encours'; avant: BilanExecution | null }
  | { etat: 'fait'; sql: string; bilan: BilanExecution; rang: number }
  | { etat: 'erreur'; sql: string; erreur: ErreurApi };

export interface AConfirmer {
  sql: string;
  dangers: (Danger & { lignes: number | null })[];
}

interface Executions {
  parOnglet: Record<string, Execution>;
  aConfirmer: AConfirmer | null;
  /** Écritures sur lesquelles on peut revenir. */
  annulables: number;
  message: string | null;

  /** Lance le texte donné, ou toute la requête en cours. Demande confirmation si elle est risquée. */
  lancer: (sql?: string) => Promise<void>;
  confirmer: () => Promise<void>;
  renoncer: () => void;
  montrer: (rang: number) => void;
  revenirEnArriere: () => Promise<boolean>;
}

export const enErreurApi = (e: unknown): ErreurApi =>
  e instanceof ErreurApi ? e : new ErreurApi(0, { code: 'interne', message: String(e), detail: {} });

const appeler = (sql: string, lignes?: number) =>
  demander<BilanExecution>('POST', adresse(useSources.getState().cle, 'executer'), lignes ? { sql, lignes } : { sql });

/** Exécute sans rien afficher : comptages, aperçus du wireframe. */
export async function interroger(sql: string, lignes?: number): Promise<BilanExecution['resultats'][number]> {
  return (await appeler(sql, lignes)).resultats[0]!;
}

function dangersDe(sql: string): Danger[] {
  const { dialecte } = useDocuments.getState();
  try {
    return lire(sql, { dialecte, tolerant: true }).map((i) => danger(i, dialecte)).filter((d) => d !== null);
  } catch {
    return [];
  }
}

export const useExecutions = create<Executions>((set, get) => {
  const noter = (id: string, e: Execution) => set({ parOnglet: { ...get().parOnglet, [id]: e } });

  const partir = async (sql: string) => {
    const id = useDocuments.getState().actif;
    const avant = get().parOnglet[id];
    if (avant?.etat === 'encours') return;
    noter(id, { etat: 'encours', avant: avant?.etat === 'fait' ? avant.bilan : null });
    try {
      const bilan = await appeler(sql);
      // On montre d'abord le dernier résultat qui a un tableau
      const rang = Math.max(bilan.resultats.findLastIndex((r) => r.colonnes.length > 0), 0);
      noter(id, { etat: 'fait', sql, bilan, rang });
      set({ annulables: bilan.annulables });
      if (bilan.ecrit) void useSources.getState().relire();
    } catch (e) {
      noter(id, { etat: 'erreur', sql, erreur: enErreurApi(e) });
    }
  };

  return {
    parOnglet: {},
    aConfirmer: null,
    annulables: 0,
    message: null,

    lancer: async (texte) => {
      const { onglets, actif } = useDocuments.getState();
      const sql = texte ?? onglets.find((o) => o.id === actif)!.sql;
      if (!sql.trim()) return;
      const dangers = dangersDe(sql);
      if (dangers.length === 0) return partir(sql);
      const lignes = await Promise.all(
        dangers.map(async (d) => {
          if (!d.comptage) return null;
          return interroger(d.comptage).then((r) => Number(r.lignes[0]?.[0] ?? 0), () => null);
        }),
      );
      set({ aConfirmer: { sql, dangers: dangers.map((d, k) => ({ ...d, lignes: lignes[k]! })) } });
    },

    confirmer: async () => {
      const { aConfirmer } = get();
      set({ aConfirmer: null });
      if (aConfirmer) await partir(aConfirmer.sql);
    },

    renoncer: () => set({ aConfirmer: null }),

    montrer: (rang) => {
      const id = useDocuments.getState().actif;
      const e = get().parOnglet[id];
      if (e?.etat === 'fait') noter(id, { ...e, rang });
    },

    revenirEnArriere: async () => {
      const r = await demander<{ fait: boolean; annulables: number }>('POST', adresse(useSources.getState().cle, 'annuler'));
      set({ annulables: r.annulables });
      if (r.fait) void useSources.getState().relire();
      return r.fait;
    },
  };
});

export const useExecution = (): Execution | undefined => {
  const actif = useDocuments((d) => d.actif);
  return useExecutions((e) => e.parOnglet[actif]);
};
