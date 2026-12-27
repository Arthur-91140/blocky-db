/** La base sur laquelle on travaille, et sa structure. */

import type { Dialecte, Schema, TableSchema } from '@blocky-db/sql';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { ecrireLocal, lireLocal } from './preferences.ts';

/** `exemple`, `base:<id>` ou `pg:<id>`. */
export type CleSource = string;

interface Sources {
  cle: CleSource;
  nom: string;
  dialecte: Dialecte;
  tables: TableSchema[];
  etat: 'chargement' | 'pret' | 'erreur';
  erreur: ErreurApi | null;
  /** Relit la structure, par exemple après une écriture. */
  relire: () => Promise<void>;
  choisir: (cle: CleSource) => Promise<void>;
}

export const adresse = (cle: CleSource, suite: string) => `/api/sources/${cle}/${suite}`;

export const useSources = create<Sources>((set, get) => ({
  cle: lireLocal('source') ?? 'exemple',
  nom: '',
  dialecte: 'sqlite',
  tables: [],
  etat: 'chargement',
  erreur: null,

  relire: async () => {
    const { cle } = get();
    try {
      const r = await demander<{ nom: string; dialecte: Dialecte; tables: TableSchema[] }>('GET', adresse(cle, 'schema'));
      if (get().cle === cle) set({ ...r, etat: 'pret', erreur: null });
    } catch (e) {
      if (get().cle !== cle) return;
      // Session finie ou base supprimée depuis un autre onglet : on revient à l'exemple
      if (cle !== 'exemple' && e instanceof ErreurApi && (e.statut === 401 || e.statut === 404)) return get().choisir('exemple');
      set({ etat: 'erreur', erreur: e instanceof ErreurApi ? e : new ErreurApi(0, { code: 'interne', detail: {} }) });
    }
  },

  choisir: async (cle) => {
    ecrireLocal('source', cle === 'exemple' ? null : cle);
    set({ cle, etat: 'chargement', erreur: null, tables: [], nom: '' });
    await get().relire();
  },
}));

export function schemaActuel(): Schema {
  const { dialecte, tables } = useSources.getState();
  return { dialecte, tables };
}
