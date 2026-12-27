/** Le graphique de chaque requête : celui qu'on a réglé, ou celui que le site propose, et ses retours en arrière. */

import type { Graphique } from '@blocky-db/graphiques';
import { create } from 'zustand';
import type { Contexte } from '../graphiques/contexte.ts';
import { useDisposition } from './disposition.ts';
import { useDocuments, useOnglet } from './documents.ts';

interface Histoire {
  passe: (Graphique | null)[];
  futur: (Graphique | null)[];
}

interface EtatGraphiques {
  /** Requêtes dont le panneau Résultat montre le graphique. */
  montres: Record<string, boolean>;
  /** Réglages ouverts à côté du graphique. */
  volet: boolean;
  histoires: Record<string, Histoire>;
  /** Graphique affiché en ce moment, réglé ou proposé. */
  courant: Graphique | null;
  montrer: (id: string, graphique: boolean) => void;
  ouvrirLeVolet: (ouvert: boolean) => void;
  /** Change le graphique d'une requête. On peut revenir en arrière. */
  poser: (id: string, g: Graphique | null) => void;
  revenir: (id: string) => void;
  retablir: (id: string) => void;
}

/** Ce qui est dessiné en ce moment : pour l'exporter, le partager ou le commenter. Un seul graphique de requête est visible à la fois. */
export const dessine: { current: Contexte | null } = { current: null };
/** Cadre où il est dessiné. */
export const place: { current: HTMLDivElement | null } = { current: null };

const PASSE_MAX = 60;
const gardee = (id: string) => useDocuments.getState().onglets.find((o) => o.id === id)?.graphique ?? null;

export const useGraphiques = create<EtatGraphiques>((set, get) => {
  const histoireDe = (id: string): Histoire => get().histoires[id] ?? { passe: [], futur: [] };
  const noter = (id: string, h: Histoire) => set({ histoires: { ...get().histoires, [id]: h } });
  const remonter = (id: string, sens: 'passe' | 'futur') => {
    const h = histoireDe(id);
    if (h[sens].length === 0) return;
    const suite = h[sens].at(-1)!;
    const autre = sens === 'passe' ? 'futur' : 'passe';
    noter(id, { ...h, [sens]: h[sens].slice(0, -1), [autre]: [...h[autre], gardee(id)] });
    useDocuments.getState().dessiner(id, suite);
  };
  return {
    montres: {},
    volet: true,
    histoires: {},
    courant: null,
    montrer: (id, graphique) => set({ montres: { ...get().montres, [id]: graphique } }),
    ouvrirLeVolet: (volet) => set({ volet }),
    poser: (id, g) => {
      const h = histoireDe(id);
      noter(id, { passe: [...h.passe, gardee(id)].slice(-PASSE_MAX), futur: [] });
      useDocuments.getState().dessiner(id, g);
    },
    revenir: (id) => remonter(id, 'passe'),
    retablir: (id) => remonter(id, 'futur'),
  };
});

/** Vrai si le panneau Résultat montre le graphique. Détaché, le graphique a son propre panneau. */
export function useGraphiqueMontre(): boolean {
  const { id, graphique } = useOnglet();
  const montre = useGraphiques((g) => g.montres[id]);
  const detache = useDisposition((d) => d.visibles.includes('graphique'));
  return !detache && (montre ?? graphique !== undefined);
}
