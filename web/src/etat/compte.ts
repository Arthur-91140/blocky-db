/** Compte connecté, et fenêtres qui s'y rapportent. */

import type { BaseImportee, NomProfil } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { demander } from '../api.ts';
import { finirDEnvoyer } from './classeurs.ts';
import { usePreferences } from './preferences.ts';
import type { Langue } from './preferences.ts';

export interface Compte {
  email: string;
  langue: Langue;
  profil: NomProfil;
  /** Faux pour un compte ouvert par un lien, GitHub ou Google. */
  motDePasse: boolean;
}

export interface Profil {
  octets: number;
  delai: number;
  bases: number;
}

export type Fenetre =
  | { genre: 'connexion' | 'inscription'; raison?: string }
  | { genre: 'parametres' | 'partage' }
  | { genre: 'mot_de_passe'; jeton: string }
  | { genre: 'import'; fichier?: File }
  | { genre: 'renommer_base' | 'supprimer_base'; base: BaseImportee }
  | { genre: 'postgres'; id?: string }
  | { genre: 'mot_de_passe_pg' | 'supprimer_pg'; id: string }
  | { genre: 'donnees' }
  | { genre: 'cles_ia' | 'modele_ia' };

interface EtatCompte {
  compte: Compte | null;
  /** Vrai une fois la session lue. */
  pret: boolean;
  fournisseurs: string[];
  profils: Record<NomProfil, Profil> | null;
  fenetre: Fenetre | null;
  /** Message bref affiché en bas de l'écran. */
  annonce: string | null;

  charger: () => Promise<void>;
  entrer: (compte: Compte) => void;
  sortir: () => Promise<void>;
  ouvrir: (f: Fenetre | null) => void;
  annoncer: (texte: string) => void;
}

export const useCompte = create<EtatCompte>((set, get) => ({
  compte: null,
  pret: false,
  fournisseurs: [],
  profils: null,
  fenetre: null,
  annonce: null,

  charger: async () => {
    try {
      const s = await demander<{ utilisateur: Compte | null; fournisseurs: string[]; profils: Record<NomProfil, Profil> }>('GET', '/api/session');
      set({ compte: s.utilisateur, fournisseurs: s.fournisseurs, profils: s.profils, pret: true });
    } catch {
      set({ pret: true });
    }
  },

  entrer: (compte) => {
    set({ compte, fenetre: null });
    // La langue choisie avant de se connecter prime, et le compte la retient
    const { langue } = usePreferences.getState();
    if (langue !== compte.langue) void demander('PATCH', '/api/compte', { langue }).catch(() => undefined);
  },

  sortir: async () => {
    await finirDEnvoyer();
    await demander('DELETE', '/api/session');
    set({ compte: null, fenetre: null });
  },

  ouvrir: (fenetre) => set({ fenetre }),

  annoncer: (annonce) => {
    set({ annonce });
    setTimeout(() => get().annonce === annonce && set({ annonce: null }), 6000);
  },
}));

/** Continue si l'on est connecté, sinon propose de l'être en disant pourquoi. */
export function avecCompte(raison: string, faire: () => void): void {
  const { compte, ouvrir } = useCompte.getState();
  if (compte) faire();
  else ouvrir({ genre: 'connexion', raison });
}
