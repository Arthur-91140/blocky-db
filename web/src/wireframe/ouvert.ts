/** Requête montrée par le wireframe, et commandes de sa barre de titre. */

import { create } from 'zustand';

export interface Commandes {
  ranger: () => void;
  toutVoir: () => void;
  /** Choisit une étape par son identifiant ; une chaîne vide n'en choisit aucune. */
  choisir: (etape: string) => void;
}

interface Ouvert {
  niveau: string | null;
  commandes: Commandes | null;
  ouvrir: (niveau: string | null) => void;
  brancher: (c: Commandes) => void;
}

export const useWireframeOuvert = create<Ouvert>((set) => ({
  niveau: null,
  commandes: null,
  ouvrir: (niveau) => set({ niveau }),
  brancher: (commandes) => set({ commandes }),
}));
