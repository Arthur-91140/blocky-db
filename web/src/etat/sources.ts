/** La base sur laquelle on travaille, et sa structure. */

import type { Dialecte, Schema, TableSchema } from '@blocky-db/sql';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { ecrireLocal, lireLocal } from './preferences.ts';

/** `exemple` (dans la langue de l'interface), `exemple:<langue>`, `base:<id>`, `pg:<id>` ou `partage:<clé>`. */
export type CleSource = string;

interface Sources {
  cle: CleSource;
  nom: string;
  dialecte: Dialecte;
  tables: TableSchema[];
  etat: 'chargement' | 'pret' | 'erreur';
  erreur: ErreurApi | null;
  /** Faux pour une requête partagée depuis une base privée : on n'en connaît que la structure. */
  donnees: boolean;
  /** Écritures de cette base sur lesquelles on peut revenir. */
  annulables: number;
  /** Relit la structure, par exemple après une écriture. */
  relire: () => Promise<void>;
  choisir: (cle: CleSource) => Promise<void>;
  /** Base ouverte lors de la dernière visite. */
  precedente: () => CleSource;
}

export const adresse = (cle: CleSource, suite: string) => `/api/sources/${cle}/${suite}`;

export const estExemple = (cle: CleSource): boolean => cle === 'exemple' || cle.startsWith('exemple:');

export const useSources = create<Sources>((set, get) => ({
  cle: lireLocal('source') ?? 'exemple',
  nom: '',
  dialecte: 'sqlite',
  tables: [],
  etat: 'chargement',
  erreur: null,
  donnees: true,
  annulables: 0,

  relire: async () => {
    const { cle, donnees } = get();
    if (!donnees) return;
    try {
      const r = await demander<{ nom: string; dialecte: Dialecte; tables: TableSchema[]; annulables: number }>('GET', adresse(cle, 'schema'));
      if (get().cle === cle) set({ ...r, etat: 'pret', erreur: null });
    } catch (e) {
      if (get().cle !== cle) return;
      // Session finie ou base supprimée depuis un autre onglet : on revient à l'exemple
      if (!estExemple(cle) && e instanceof ErreurApi && (e.statut === 401 || e.statut === 404)) return get().choisir('exemple');
      set({ etat: 'erreur', erreur: e instanceof ErreurApi ? e : new ErreurApi(0, { code: 'interne', detail: {} }) });
    }
  },

  choisir: async (cle) => {
    ecrireLocal('source', cle === 'exemple' ? null : cle);
    set({ cle, etat: 'chargement', erreur: null, tables: [], nom: '', donnees: true, annulables: 0 });
    await get().relire();
  },

  precedente: () => lireLocal('source') ?? 'exemple',
}));

export function schemaActuel(): Schema {
  const { dialecte, tables } = useSources.getState();
  return { dialecte, tables };
}
