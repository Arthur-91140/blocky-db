/** Données à chaque étape. Une même requête n'est lancée qu'une fois. */

import { apercuDeLEtape } from '@blocky-db/sql';
import type { Etape, Requete } from '@blocky-db/sql';
import type { Resultat } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import type { ErreurApi } from '../api.ts';
import { enErreurApi, interroger } from '../etat/execution.ts';
import { useSources } from '../etat/sources.ts';

export interface Apercu {
  lignes: Resultat | null;
  total: number | null;
  erreur: ErreurApi | null;
}

const LIGNES = 50;
const GARDES_MAX = 80;

interface Apercus {
  /** Par texte SQL, et non par étape : modifier la requête ne montre jamais un ancien aperçu. */
  parSql: Record<string, Apercu>;
  demander: (sql: { lignes: string; compte: string }) => Promise<void>;
  vider: () => void;
}

export const useApercus = create<Apercus>((set, get) => ({
  parSql: {},

  demander: async (sql) => {
    if (get().parSql[sql.lignes]) return;
    const noter = (a: Partial<Apercu>) => {
      const { parSql } = get();
      const cles = Object.keys(parSql);
      const reste = cles.length > GARDES_MAX ? Object.fromEntries(Object.entries(parSql).slice(-GARDES_MAX / 2)) : parSql;
      set({ parSql: { ...reste, [sql.lignes]: { lignes: null, total: null, erreur: null, ...reste[sql.lignes], ...a } } });
    };
    noter({});
    try {
      const lignes = await interroger(sql.lignes, LIGNES);
      noter({ lignes, ...(lignes.tronque ? {} : { total: lignes.lignes.length }) });
      if (lignes.tronque) noter({ total: Number((await interroger(sql.compte)).lignes[0]?.[0] ?? 0) });
    } catch (e) {
      noter({ erreur: enErreurApi(e) });
    }
  },

  vider: () => set({ parSql: {} }),
}));

export function sqlDeLEtape(r: Requete | null, e: Etape): { lignes: string; compte: string } | null {
  if (!r) return null;
  try {
    return apercuDeLEtape(r, e, useSources.getState().dialecte);
  } catch {
    return null;
  }
}
