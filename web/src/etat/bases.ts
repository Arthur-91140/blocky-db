/** Bases importées et connexions PostgreSQL du compte. */

import type { BaseImportee, ConnexionPubliee } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { demander } from '../api.ts';
import type { ErreurApi } from '../api.ts';
import { useCompte } from './compte.ts';
import { ecrireLocal } from './preferences.ts';
import { useSources } from './sources.ts';

interface Bases {
  bases: BaseImportee[];
  connexions: ConnexionPubliee[];
  charger: () => Promise<void>;
  renommer: (id: string, nom: string) => Promise<void>;
  supprimer: (id: string) => Promise<void>;
  supprimerConnexion: (id: string) => Promise<void>;
  permettreLEcriture: (id: string, ecriture: boolean) => Promise<void>;
}

export const useBases = create<Bases>((set, get) => ({
  bases: [],
  connexions: [],

  charger: async () => {
    if (!useCompte.getState().compte) return set({ bases: [], connexions: [] });
    const [{ bases }, { connexions }] = await Promise.all([
      demander<{ bases: BaseImportee[] }>('GET', '/api/bases'),
      demander<{ connexions: ConnexionPubliee[] }>('GET', '/api/connexions'),
    ]);
    set({ bases, connexions });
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

  supprimerConnexion: async (id) => {
    await demander('DELETE', `/api/connexions/${id}`);
    ecrireLocal(`requetes:pg:${id}`, null);
    if (useSources.getState().cle === `pg:${id}`) await useSources.getState().choisir('exemple');
    await get().charger();
  },

  permettreLEcriture: async (id, ecriture) => {
    const poser = (e: boolean) => set({ connexions: get().connexions.map((c) => (c.id === id ? { ...c, ecriture: e } : c)) });
    poser(ecriture);
    await demander('PATCH', `/api/connexions/${id}`, { ecriture }).catch(() => poser(!ecriture));
  },
}));

// Le serveur ne garde pas toujours le mot de passe : il le redemande au besoin
useSources.subscribe(({ erreur }, avant) => {
  if (erreur !== avant.erreur && erreur?.code === 'mot_de_passe_requis') demanderLeMotDePasse(erreur);
});

/** Ouvre la fenêtre du mot de passe pour la connexion dont parle ce refus. */
export function demanderLeMotDePasse(e: ErreurApi): void {
  useCompte.getState().ouvrir({ genre: 'mot_de_passe_pg', id: String(e.detail.connexion) });
}

// La liste suit le compte : on la relit en entrant, on l'oublie en sortant
useCompte.subscribe((c, avant) => {
  if (c.compte?.email === avant.compte?.email) return;
  void useBases.getState().charger();
  if (!c.compte && /^(base|pg):/.test(useSources.getState().cle)) void useSources.getState().choisir('exemple');
});
