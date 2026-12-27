/** Panneaux visibles et leur disposition, gardée d'une visite à l'autre. */

import type { DockviewApi, SerializedDockview } from 'dockview-react';
import { create } from 'zustand';
import { ecrireLocal, lireLocal, usePreferences } from './preferences.ts';

export const PANNEAUX = ['blocs', 'wireframe', 'schema', 'sql', 'resultat', 'graphique', 'ia'] as const;
/** Panneaux absents tant qu'on ne les demande pas. */
const SUR_DEMANDE: ReadonlySet<string> = new Set(['graphique', 'ia']);
export type Panneau = (typeof PANNEAUX)[number];

const CLE = 'disposition';
/** Assez pour lire une requête sans trop prendre aux blocs. */
const LARGEUR_IA = 382;

/** Visuel et SQL côte à côte, résultat sur toute la largeur en dessous. Le graphique et l'IA ne viennent que si on les appelle. */
function poserOrigine(api: DockviewApi): void {
  api.clear();
  const { width, height } = api;
  api.addPanel({ id: 'blocs', component: 'blocs', renderer: 'always' });
  api.addPanel({ id: 'wireframe', component: 'wireframe', renderer: 'always', inactive: true, position: { referencePanel: 'blocs' } });
  api.addPanel({ id: 'schema', component: 'schema', renderer: 'always', inactive: true, position: { referencePanel: 'blocs' } });
  api.addPanel({ id: 'resultat', component: 'resultat', position: { direction: 'below' }, initialHeight: Math.round(height * 0.39) });
  api.addPanel({
    id: 'sql', component: 'sql', renderer: 'always', position: { referencePanel: 'blocs', direction: 'right' }, initialWidth: Math.round(width * 0.4),
  });
  api.getPanel('blocs')?.api.setActive();
}

/** Où remettre un panneau qu'on fait réapparaître : près de ceux avec qui il va, sinon dans un coin libre. */
const VOISINS: Record<Panneau, { avec: Panneau[]; direction: 'left' | 'right' | 'below'; aCote?: boolean }> = {
  blocs: { avec: ['wireframe', 'schema'], direction: 'left' },
  wireframe: { avec: ['blocs', 'schema'], direction: 'left' },
  schema: { avec: ['blocs', 'wireframe'], direction: 'left' },
  sql: { avec: [], direction: 'right' },
  resultat: { avec: [], direction: 'below' },
  // À droite du tableau dont il vient : on compare l'un et l'autre d'un coup d'œil
  graphique: { avec: ['resultat'], direction: 'below', aCote: true },
  ia: { avec: [], direction: 'right' },
};

interface Disposition {
  api: DockviewApi | null;
  visibles: Panneau[];
  brancher: (api: DockviewApi) => void;
  basculer: (p: Panneau) => void;
  montrer: (p: Panneau) => void;
  reinitialiser: () => void;
}

export const useDisposition = create<Disposition>((set, get) => ({
  api: null,
  visibles: PANNEAUX.filter((p) => !SUR_DEMANDE.has(p)),

  brancher: (api) => {
    set({ api });
    const relever = () => set({ visibles: PANNEAUX.filter((p) => api.getPanel(p)) });
    try {
      const gardee = JSON.parse(lireLocal(CLE) ?? 'null') as SerializedDockview | null;
      if (gardee) api.fromJSON(gardee);
      else poserOrigine(api);
    } catch {
      poserOrigine(api);
    }
    relever();
    let minuterie: ReturnType<typeof setTimeout>;
    api.onDidLayoutChange(() => {
      relever();
      clearTimeout(minuterie);
      minuterie = setTimeout(() => ecrireLocal(CLE, JSON.stringify(api.toJSON())), 300);
    });
  },

  montrer: (p) => {
    const { api } = get();
    if (!api) return;
    const present = api.getPanel(p);
    if (present) return present.api.setActive();
    const { avec, direction, aCote } = VOISINS[p];
    const voisin = avec.find((v) => api.getPanel(v));
    api.addPanel({
      id: p, component: p, renderer: p === 'resultat' || p === 'graphique' ? 'onlyWhenVisible' : 'always',
      ...(voisin ? { position: { referencePanel: voisin, ...(aCote ? { direction: 'right' as const } : {}) } } : { position: { direction } }),
      ...(p === 'ia' ? { initialWidth: Math.round(LARGEUR_IA * usePreferences.getState().zoom) } : {}),
    });
  },

  basculer: (p) => {
    const present = get().api?.getPanel(p);
    if (present) present.api.close();
    else get().montrer(p);
  },

  reinitialiser: () => {
    const { api } = get();
    if (api) poserOrigine(api);
    ecrireLocal(CLE, null);
  },
}));
