/** Bases importées par le compte connecté. */

import type { BaseImportee } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { demander } from '../api.ts';
import { useCompte } from './compte.ts';
import { ecrireLocal } from './preferences.ts';
import { useSources } from './sources.ts';

interface Bases {
  bases: BaseImportee[];
  charger: () => Promise<void>;
  renommer: (id: string, nom: string) => Promise<void>;
  supprimer: (id: string) => Promise<void>;
}

export const useBases = create<Bases>((set, get) => ({
  bases: [],

  charger: async () => {
    if (!useCompte.getState().compte) return set({ bases: [] });
    set({ bases: (await demander<{ bases: BaseImportee[] }>('GET', '/api/bases')).bases });
  },

  renommer: async (id, nom) => {
    await demander('PATCH', `/api/bases/${id}`, { nom });
    await get().charger();
    if (useSources.getState().cle === `base:${id}`) await useSources.getState().relire();
  },

  supprimer: async (id) => {
    await demander('DELETE', `/api/bases/${id}`);
    ecrireLocal(`requetes:base:${id}`, null);
    if (useSources.getState().cle === `base:${id}`) await useSources.getState().choisir('exemple');
    await get().charger();
  },
}));

// La liste suit le compte : on la relit en entrant, on l'oublie en sortant
useCompte.subscribe((c, avant) => {
  if (c.compte?.email === avant.compte?.email) return;
  void useBases.getState().charger();
  if (!c.compte && /^(base|pg):/.test(useSources.getState().cle)) void useSources.getState().choisir('exemple');
});
