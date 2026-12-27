/** Range les données d'un graphique : ses catégories dans l'ordre, et une suite de valeurs par série. */

import type { Donnees } from './donnees.ts';
import { ecrireInstant, instantDe, positionsDe, suivante } from './dates.ts';
import { estCycle } from './description.ts';
import type { Graphique, Pas } from './description.ts';
import { comparer } from './ici.ts';
import { AUTRES } from './requetes.ts';
import type { Sortie } from './requetes.ts';
import { cleDe, nombreDe } from './valeurs.ts';
import type { Valeur } from './valeurs.ts';

export interface Serie {
  /** Valeur de la dimension qui sépare les séries. `undefined` quand il n'y en a pas. */
  valeur: Valeur | undefined;
  /** Rang de la mesure. */
  mesure: number;
  valeurs: (number | null)[];
}

export interface Croisement {
  categories: Valeur[];
  series: Serie[];
}

const PERIODES_MAX = 5000;

/** Ajoute les périodes sans aucune ligne : un mois vide compte autant qu'un autre. */
function completer(categories: Valeur[], { champ, forme }: Sortie): Valeur[] {
  const pas: Pas | undefined = champ.pas;
  if (!pas || categories.length === 0) return categories;
  const vide = categories.includes(null) ? [null] : [];
  if (estCycle(pas)) return [...positionsDe(pas), ...vide];
  const instants = categories.map((c) => (typeof c === 'string' ? instantDe(c) : null)).filter((t) => t !== null);
  if (instants.length < 2) return categories;
  const [premier, dernier] = [instants.reduce((a, b) => Math.min(a, b)), instants.reduce((a, b) => Math.max(a, b))];
  const toutes: Valeur[] = [];
  for (let t = premier; t <= dernier; t = suivante(t, pas)) {
    if (toutes.length >= PERIODES_MAX) return categories;
    toutes.push(ecrireInstant(t, forme ?? 'jour'));
  }
  return [...toutes, ...vide];
}

/** Sépare les données en petits multiples. Un seul groupe s'il n'y en a pas. */
export function separer(d: Donnees): { valeur: Valeur | undefined; donnees: Donnees }[] {
  const k = d.dimensions.findIndex((x) => x.role === 'multiples');
  if (k < 0) return [{ valeur: undefined, donnees: d }];
  const groupes = new Map<string, { valeur: Valeur; rangs: number[] }>();
  d.lignes.forEach((l, rang) => {
    const cle = cleDe(l[k]);
    const g = groupes.get(cle);
    if (g) g.rangs.push(rang);
    else groupes.set(cle, { valeur: l[k]!, rangs: [rang] });
  });
  return [...groupes.values()].sort((a, b) => comparer(a.valeur, b.valeur)).map(({ valeur, rangs }) => ({
    valeur,
    donnees: { ...d, lignes: rangs.map((r) => d.lignes[r]!), ...(d.rangs ? { rangs: rangs.map((r) => d.rangs![r]!) } : {}) },
  }));
}

/** Ordre dans lequel les catégories se lisent le mieux, si rien n'est demandé. */
function triDe(g: Graphique, x: Sortie, regroupe: boolean): NonNullable<Graphique['tri']> {
  if (g.tri) return g.tri;
  if (x.genre !== 'texte' || x.champ.pas) return { par: 'x', sens: 'asc' };
  return regroupe ? { par: 'y', sens: 'desc' } : { par: 'requete', sens: 'asc' };
}

export function croiser(d: Donnees, g: Graphique, { complet = true, categories: imposees }: { complet?: boolean; categories?: Valeur[] } = {}): Croisement {
  const [kx, ks] = ['x', 'serie'].map((role) => d.dimensions.findIndex((s) => s.role === role)) as [number, number];
  const mesures = d.mesures.map((m, k) => ({ m, k })).filter(({ m }) => m.role === 'y');
  const n = d.dimensions.length;
  const x = d.dimensions[kx];

  const rangs = new Map<string, number>();
  let categories: Valeur[] = [];
  const premiers: number[] = [];
  const series = new Map<string, Valeur | undefined>();
  d.lignes.forEach((l, r) => {
    const v = kx < 0 ? null : l[kx]!;
    const cle = cleDe(v);
    const rang = d.rangs?.[r] ?? r;
    const deja = rangs.get(cle);
    if (deja === undefined) {
      rangs.set(cle, categories.length);
      categories.push(v);
      premiers.push(rang);
    } else premiers[deja] = Math.min(premiers[deja]!, rang);
    if (ks >= 0) series.set(cleDe(l[ks]), l[ks]);
  });
  if (ks < 0) series.set('', undefined);

  if (imposees) categories = imposees;
  else if (x) {
    const tri = triDe(g, x, d.regroupe);
    const sens = tri.sens === 'desc' ? -1 : 1;
    if (tri.par === 'x') categories = (complet ? completer(categories, x) : [...categories]).sort((a, b) => (a === null || b === null ? comparer(a, b) : sens * comparer(a, b)));
    else {
      let poids: number[] = premiers;
      if (tri.par === 'y') {
        poids = categories.map(() => 0);
        for (const l of d.lignes) poids[rangs.get(cleDe(l[kx]))!]! += mesures.length ? (nombreDe(l[n + mesures[0]!.k]) ?? 0) : 0;
      }
      categories = categories.map((c, k) => ({ c, p: poids[k]! })).sort((a, b) => sens * (a.p - b.p) || comparer(a.c, b.c)).map(({ c }) => c);
    }
    // « Autres » ferme toujours la marche, quel que soit son total
    if (categories.includes(AUTRES)) categories = [...categories.filter((c) => c !== AUTRES), AUTRES];
  }

  const places = new Map(categories.map((c, k) => [cleDe(c), k]));
  const suites = [...series].sort(([, a], [, b]) => (a === undefined || b === undefined ? 0 : comparer(a, b))).flatMap(([cle, valeur]) =>
    mesures.map(({ k }): Serie & { cle: string; k: number } => ({ cle, k, valeur, mesure: k, valeurs: Array<number | null>(categories.length).fill(null) })),
  );
  const parCle = new Map(suites.map((s) => [`${s.cle}\u0000${s.k}`, s]));
  for (const l of d.lignes) {
    const place = places.get(cleDe(kx < 0 ? null : l[kx]));
    if (place === undefined) continue;
    const serie = ks < 0 ? '' : cleDe(l[ks]);
    for (const { k } of mesures) {
      const s = parCle.get(`${serie}\u0000${k}`)!;
      const v = nombreDe(l[n + k]);
      // Plusieurs lignes au même endroit s'ajoutent, comme le ferait un empilement
      if (v !== null) s.valeurs[place] = (s.valeurs[place] ?? 0) + v;
    }
  }
  return { categories, series: suites.map(({ valeur, mesure, valeurs }) => ({ valeur, mesure, valeurs })) };
}
