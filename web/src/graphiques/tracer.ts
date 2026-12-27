/** Choisit le traceur de chaque type de graphique. */

import type { Graphique, Type } from '@blocky-db/graphiques';
import { pays, pointsSurContours } from './cartes.ts';
import type { Contexte, Trace } from './contexte.ts';
import { courbes } from './courbes.ts';
import { boites, chandeliers, histogramme } from './distributions.ts';
import { reseau, sankey } from './liens.ts';
import { calendrier, chaleur } from './matrices.ts';
import { nuage } from './nuages.ts';
import { entonnoir, jauge, radar, secteurs, sunburst, treemap } from './parts.ts';

/** Un chiffre clé n'a pas de traceur : c'est du texte. */
const TRACEURS: Record<Exclude<Type, 'chiffre'>, (c: Contexte) => Trace> = {
  barres: courbes, lignes: courbes, aires: courbes, secteurs, nuage, bulles: nuage, jauge, radar, calendrier, chandeliers, histogramme, boites, chaleur, treemap, sunburst, sankey, entonnoir, reseau,
  pays, points: pointsSurContours,
};

export function tracer(c: Contexte): Trace {
  if (c.g.type !== 'points' || !c.d.densite) return TRACEURS[c.g.type as Exclude<Type, 'chiffre'>](c);
  // Trop de points pour une carte : la grille qui les compte se lit comme un nuage
  const role = (r: string) => (r === 'longitude' ? 'x' : r === 'latitude' ? 'y' : r) as 'x';
  return nuage({ ...c, d: { ...c.d, mesures: c.d.mesures.map((m) => ({ ...m, role: role(m.role) })) } });
}

/** Vrai si le tracé a besoin des contours des pays. */
export const surLeMonde = (g: Graphique): boolean => g.type === 'pays' || (g.type === 'points' && g.format?.fond === 'contours');
