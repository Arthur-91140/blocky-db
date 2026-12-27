/** Les calculs faits dans le navigateur, avec les mêmes règles que les bases. */

import type { Calcul, Methode } from './description.ts';
import { cleDe, nombreDe } from './valeurs.ts';
import type { Valeur } from './valeurs.ts';

/** Quantile avec interpolation, comme percentile_cont. La liste est déjà triée. */
export function quantile(tries: readonly number[], part: number): number | null {
  if (tries.length === 0) return null;
  const rang = (tries.length - 1) * part;
  const bas = Math.floor(rang);
  const [a, b] = [tries[bas]!, tries[Math.min(bas + 1, tries.length - 1)]!];
  return a + (b - a) * (rang - bas);
}

export const trier = (liste: readonly number[]): number[] => [...Float64Array.from(liste).sort()];

const somme = (l: readonly number[]) => l.reduce((s, x) => s + x, 0);

/** Résume des valeurs. Comme en SQL, le vide est ignoré, et rien ne se calcule sur rien. */
export function resumer(calcul: Calcul, valeurs: readonly Valeur[]): number | null {
  if (calcul === 'compte') return valeurs.filter((v) => v !== null).length;
  if (calcul === 'distincts') return new Set(valeurs.filter((v) => v !== null).map(cleDe)).size;
  const l = valeurs.map(nombreDe).filter((v) => v !== null);
  if (l.length === 0) return null;
  switch (calcul) {
    case 'somme': return somme(l);
    case 'moyenne': return somme(l) / l.length;
    case 'mediane': return quantile(trier(l), 0.5);
    case 'min': return l.reduce((a, b) => Math.min(a, b));
    case 'max': return l.reduce((a, b) => Math.max(a, b));
    case 'ecart_type': {
      if (l.length < 2) return null;
      const m = somme(l) / l.length;
      return Math.sqrt(l.reduce((s, x) => s + (x - m) ** 2, 0) / (l.length - 1));
    }
  }
}

/** Arrondit à 1, 2, 2,5 ou 5 fois une puissance de dix. */
export function pasRond(x: number): number {
  const dix = 10 ** Math.floor(Math.log10(x));
  const n = x / dix;
  const rond = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return Number((rond * dix).toPrecision(12));
}

export interface Bornes {
  n: number;
  min: number;
  max: number;
  q1: number;
  q3: number;
}

/** Largeur des tranches d'un histogramme : assez fines pour montrer la forme, assez larges pour la lire. */
export function largeurDeTranche({ n, min, max, q1, q3 }: Bornes, classes?: number, entiers = false): number {
  const etendue = max - min;
  if (etendue <= 0) return entiers || Number.isInteger(min) ? 1 : pasRond(Math.abs(min) / 10 || 1);
  // Freedman et Diaconis, borné : entre 6 et 60 tranches
  const fine = q3 > q1 ? (2 * (q3 - q1)) / Math.cbrt(n) : etendue / (1 + Math.log2(n));
  const voulue = classes ? etendue / classes : Math.min(etendue / 6, Math.max(etendue / 60, fine));
  const largeur = classes ? Number(voulue.toPrecision(6)) : pasRond(voulue);
  return entiers ? Math.max(1, Math.round(largeur)) : largeur;
}

/** Bord d'une tranche, sans les décimales parasites d'une multiplication. */
export const bordDe = (rang: number, largeur: number): number => Number((rang * largeur).toPrecision(12));

// ------------------------------------------------------------------ tendances

export type Point = readonly [x: number, y: number];

export interface Tendance {
  calculer: (x: number) => number;
  /** Part de la variation expliquée, de 0 à 1. */
  r2: number;
  /** Écart type des résidus. */
  erreur: number;
  coefficients: number[];
}

/** Résout un petit système linéaire par élimination. */
function resoudre(m: number[][]): number[] | null {
  const n = m.length;
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let l = k + 1; l < n; l++) if (Math.abs(m[l]![k]!) > Math.abs(m[pivot]![k]!)) pivot = l;
    if (Math.abs(m[pivot]![k]!) < 1e-12) return null;
    [m[k], m[pivot]] = [m[pivot]!, m[k]!];
    for (let l = 0; l < n; l++) {
      if (l === k) continue;
      const f = m[l]![k]! / m[k]![k]!;
      for (let c = k; c <= n; c++) m[l]![c]! -= f * m[k]![c]!;
    }
  }
  return m.map((l, k) => l[n]! / l[k]!);
}

/** Moindres carrés sur un polynôme. Les abscisses sont recentrées : des dates en millisecondes feraient perdre toute précision. */
function polynome(points: readonly Point[], degre: number): ((x: number) => number) | null {
  if (points.length <= degre) return null;
  const xs = points.map((p) => p[0]);
  const milieu = somme(xs) / xs.length;
  const echelle = xs.reduce((m, x) => Math.max(m, Math.abs(x - milieu)), 0);
  if (echelle === 0) return null;
  const u = (x: number) => (x - milieu) / echelle;
  const m = Array.from({ length: degre + 1 }, (_, l) => [
    ...Array.from({ length: degre + 1 }, (_c, c) => points.reduce((s, [x]) => s + u(x) ** (l + c), 0)),
    points.reduce((s, [x, y]) => s + y * u(x) ** l, 0),
  ]);
  const c = resoudre(m);
  return c && ((x) => c.reduce((s, a, k) => s + a * u(x) ** k, 0));
}

/** Ajuste une courbe aux points. Rend null quand la méthode ne s'applique pas à ces valeurs. */
export function ajuster(points: readonly Point[], methode: Methode): Tendance | null {
  const enLog = (p: readonly Point[], x: boolean, y: boolean) => p.map(([a, b]): Point => [x ? Math.log(a) : a, y ? Math.log(b) : b]);
  const xOk = points.every(([x]) => x > 0);
  const yOk = points.every(([, y]) => y > 0);
  let f: ((x: number) => number) | null = null;
  if (methode === 'lineaire') f = polynome(points, 1);
  else if (methode === 'polynome') f = polynome(points, 2);
  else if (methode === 'exponentielle' && yOk) {
    const g = polynome(enLog(points, false, true), 1);
    f = g && ((x) => Math.exp(g(x)));
  } else if (methode === 'logarithmique' && xOk) {
    const g = polynome(enLog(points, true, false), 1);
    f = g && ((x) => g(Math.log(x)));
  } else if (methode === 'puissance' && xOk && yOk) {
    const g = polynome(enLog(points, true, true), 1);
    f = g && ((x) => Math.exp(g(Math.log(x))));
  }
  if (!f) return null;
  const calculer = f;
  const m = somme(points.map((p) => p[1])) / points.length;
  const residus = points.reduce((s, [x, y]) => s + (y - calculer(x)) ** 2, 0);
  const total = points.reduce((s, [, y]) => s + (y - m) ** 2, 0);
  const degres = Math.max(1, points.length - (methode === 'polynome' ? 3 : 2));
  return { calculer, r2: total === 0 ? 1 : Math.max(0, 1 - residus / total), erreur: Math.sqrt(residus / degres), coefficients: [calculer(0), calculer(1) - calculer(0)] };
}

/** Moyenne des `fenetre` dernières valeurs, à partir du moment où il y en a assez. */
export function moyenneMobile(valeurs: readonly (number | null)[], fenetre: number): (number | null)[] {
  return valeurs.map((_, k) => {
    if (k + 1 < fenetre) return null;
    const l = valeurs.slice(k + 1 - fenetre, k + 1).filter((v) => v !== null);
    return l.length ? somme(l) / l.length : null;
  });
}

/** Loi de Student à 95 %, pour les petits effectifs où la loi normale serait trop optimiste. */
const STUDENT = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086];
const student = (degres: number) => STUDENT[degres - 1] ?? (degres <= 30 ? 2.05 : degres <= 60 ? 2.01 : 1.96);

export interface Prevision {
  x: number;
  y: number;
  bas: number;
  haut: number;
}

/** Prolonge la tendance linéaire, avec l'intervalle où tomberait une nouvelle valeur 95 fois sur 100. */
export function prevoir(points: readonly Point[], abscisses: readonly number[]): Prevision[] | null {
  const t = points.length >= 3 ? ajuster(points, 'lineaire') : null;
  if (!t) return null;
  const n = points.length;
  const milieu = somme(points.map((p) => p[0])) / n;
  const etale = points.reduce((s, [x]) => s + (x - milieu) ** 2, 0);
  return abscisses.map((x) => {
    const y = t.calculer(x);
    const marge = student(n - 2) * t.erreur * Math.sqrt(1 + 1 / n + (x - milieu) ** 2 / etale);
    return { x, y, bas: y - marge, haut: y + marge };
  });
}
