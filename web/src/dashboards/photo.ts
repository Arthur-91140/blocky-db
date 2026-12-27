/** Photo des données affichées, prise au moment de partager. */

import type { Photo, PhotoDeDashboard } from '@blocky-db/graphiques';
import { useDashboards } from '../etat/dashboards.ts';
import { dessinees } from './Tuile.tsx';

/** Ce qu'une tuile montre en ce moment. null si elle ne montre rien. */
export function photoDe(id: string): Photo | null {
  const d = dessinees.get(id);
  if (d?.contexte.current) return { donnees: { ...d.contexte.current.d, requetes: [] } };
  if (d?.lignes.current) {
    const { colonnes, lignes, tronque } = d.lignes.current;
    return { resultat: { colonnes: colonnes.map(({ nom, type }) => ({ nom, type })), lignes, tronque } };
  }
  return null;
}

/** Tout le dashboard, tel qu'il est à l'écran : ses données, les variables et les points choisis. */
export function photographier(): PhotoDeDashboard {
  const { ouvert, valeurs, choix, luLe } = useDashboards.getState();
  const prises = (ouvert?.tuiles ?? []).flatMap((t) => {
    const p = t.genre === 'texte' ? null : photoDe(t.id);
    return p ? [[t.id, p] as const] : [];
  });
  return { quand: luLe, tuiles: Object.fromEntries(prises), valeurs, choix };
}

/** Nombre de lignes, ou de points, qu'une photo emporte. */
export function compterDans(p: Photo): number {
  if ('resultat' in p) return p.resultat.lignes.length;
  const { lignes, resume, densite, ecartes } = p.donnees;
  return resume?.length ?? densite?.cases.length ?? lignes.length + (ecartes?.length ?? 0);
}
