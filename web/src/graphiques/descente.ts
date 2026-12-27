/** Descendre d'un niveau : de l'année au mois, du pays au joueur. */

import { colonneDe, estCycle, sortiesDe } from '@blocky-db/graphiques';
import type { Champ, ColonneLue, Filtre, Graphique, Periode } from '@blocky-db/graphiques';

/** Période plus fine que propose une date, et celle d'après. */
const PLUS_FIN: Partial<Record<Periode, Periode>> = { annee: 'trimestre', trimestre: 'mois', mois: 'jour', semaine: 'jour', jour: 'heure', heure: 'minute' };

export interface Marche {
  /** Champ montré à ce niveau. */
  champ: Champ;
  /** Lignes gardées en arrivant ici. */
  filtres: Filtre[];
}

/** Niveau suivant sous celui qu'on voit, s'il y en a un. */
export function plusBas(g: Graphique, colonnes: readonly ColonneLue[], marches: readonly Marche[]): Champ | null {
  if (g.type === 'treemap' || g.type === 'sunburst') return null;
  const niveaux = g.champs.x ?? [];
  if (niveaux.length > 1) return niveaux[marches.length + 1] ?? null;
  const champ = marches.at(-1)?.champ ?? niveaux[0];
  if (!champ?.pas || estCycle(champ.pas)) return null;
  const pas = PLUS_FIN[champ.pas];
  const c = colonneDe(colonnes, champ.colonne);
  if (!pas || c?.genre !== 'date' || c.forme === 'mois' || (c.forme === 'jour' && (pas === 'heure' || pas === 'minute'))) return null;
  return { ...champ, pas };
}

/** Le graphique tel qu'on le voit à ce niveau. */
export function auNiveau(g: Graphique, marches: readonly Marche[]): Graphique {
  const derniere = marches.at(-1);
  if (derniere) return { ...g, champs: { ...g.champs, x: [derniere.champ] } };
  const niveaux = g.champs.x ?? [];
  return niveaux.length > 1 && g.type !== 'treemap' && g.type !== 'sunburst' ? { ...g, champs: { ...g.champs, x: niveaux.slice(0, 1) } } : g;
}

/** Garde, parmi les filtres d'un point, ceux de l'axe : eux seuls font descendre. */
export function filtresDeLAxe(g: Graphique, colonnes: readonly ColonneLue[], filtres: readonly Filtre[]): Filtre[] {
  const x = sortiesDe(g, colonnes).dimensions.find((d) => d.role === 'x');
  return x ? filtres.filter((f) => f.colonne === x.champ.colonne && f.pas === x.champ.pas) : [];
}
