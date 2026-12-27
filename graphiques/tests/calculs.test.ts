import { describe, expect, it } from 'vitest';
import {
  ajuster, debutDe, formeDe, instantDe, largeurDeTranche, moyenneMobile, pasConseille, prevoir, quantile, regrouper, suivante,
} from '../src/index.ts';
import type { Point } from '../src/index.ts';

describe('dates', () => {
  it.each([
    ['2026-01', 'mois'], ['2026-01-31', 'jour'], ['2026-01-31 18:05', 'instant'], ['2026-01-31T18:05:09.123Z', 'instant'], ['2026-01-31 18:05:09+02', 'instant'],
    ['2026-13-01', null], ['31/01/2026', null], ['20260131', null], ['2026', null], ['2026-01-31 bientôt', null],
  ])('reconnaît %s : %s', (texte, forme) => expect(formeDe(texte)).toBe(forme));

  it('garde l’heure telle qu’elle est écrite, sans fuseau', () => {
    expect(new Date(instantDe('2026-07-01 23:30:00+02')!).toISOString()).toBe('2026-07-01T23:30:00.000Z');
    expect(new Date(instantDe('0050-02-03')!).getUTCFullYear()).toBe(50);
  });

  it('commence une semaine le lundi', () => {
    expect(['2026-12-27', '2026-12-28', '2027-01-03'].map((d) => regrouper(instantDe(d)!, 'semaine'))).toEqual(['2026-12-21', '2026-12-28', '2026-12-28']);
    expect(['2026-12-27', '2026-12-28'].map((d) => regrouper(instantDe(d)!, 'jour_semaine'))).toEqual([7, 1]);
  });

  it('passe d’un mois à l’autre sans en sauter', () => {
    let t = debutDe(instantDe('2025-12-31')!, 'mois');
    const mois = Array.from({ length: 4 }, () => new Date((t = suivante(t, 'mois'))).toISOString().slice(0, 7));
    expect(mois).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
  });

  it.each([
    ['2026-01-01', '2026-01-20', Infinity, 'jour'], ['2026-01-01', '2026-11-01', Infinity, 'semaine'], ['2023-01-01', '2026-12-31', Infinity, 'mois'], ['1960-01-01', '2026-01-01', Infinity, 'annee'],
    ['2023-01-01', '2026-12-31', 32, 'trimestre'], ['2023-01-01', '2026-12-31', 6, 'annee'],
  ] as const)('choisit un pas lisible de %s à %s, pour %s lignes : %s', (de, a, lignes, pas) => expect(pasConseille(instantDe(de)!, instantDe(a)!, 'jour', lignes)).toBe(pas));
});

describe('statistiques', () => {
  it('interpole les quantiles', () => {
    expect([0, 0.25, 0.5, 1].map((p) => quantile([1, 2, 3, 10], p))).toEqual([1, 1.75, 2.5, 10]);
    expect(quantile([], 0.5)).toBeNull();
  });

  it('choisit des tranches rondes, entières pour des entiers', () => {
    expect(largeurDeTranche({ n: 1000, min: 0, max: 100, q1: 40, q3: 60 })).toBe(5);
    expect(largeurDeTranche({ n: 5000, min: 0, max: 9, q1: 2, q3: 4 }, undefined, true)).toBe(1);
    expect(largeurDeTranche({ n: 10, min: 7, max: 7, q1: 7, q3: 7 })).toBe(1);
    expect(largeurDeTranche({ n: 100, min: 0, max: 50, q1: 10, q3: 20 }, 10)).toBe(5);
  });

  const jours = (f: (k: number) => number, n = 30): Point[] => Array.from({ length: n }, (_, k) => [Date.UTC(2026, 0, 1) + k * 86_400_000, f(k)]);

  it('retrouve une droite sur des dates, malgré leurs grands nombres', () => {
    const t = ajuster(jours((k) => 5 + 2 * k), 'lineaire')!;
    expect(t.calculer(Date.UTC(2026, 0, 11))).toBeCloseTo(25, 6);
    expect(t.r2).toBeCloseTo(1, 9);
  });

  it('retrouve chaque forme de courbe', () => {
    const suite = (f: (x: number) => number): Point[] => Array.from({ length: 12 }, (_, k) => [k + 1, f(k + 1)]);
    const lue = (f: (x: number) => number, m: Parameters<typeof ajuster>[1]) => ajuster(suite(f), m)!.calculer(20);
    expect(lue((x) => 3 * Math.exp(0.2 * x), 'exponentielle')).toBeCloseTo(3 * Math.exp(4), 4);
    expect(lue((x) => 2 + 5 * Math.log(x), 'logarithmique')).toBeCloseTo(2 + 5 * Math.log(20), 6);
    expect(lue((x) => 4 * x ** 1.5, 'puissance')).toBeCloseTo(4 * 20 ** 1.5, 4);
    expect(lue((x) => 1 - x + 2 * x * x, 'polynome')).toBeCloseTo(1 - 20 + 800, 6);
  });

  it('ne force pas une méthode qui ne s’applique pas', () => {
    expect(ajuster([[0, -1], [1, 2], [2, 3]], 'exponentielle')).toBeNull();
    expect(ajuster([[1, 1]], 'lineaire')).toBeNull();
    expect(ajuster([[3, 1], [3, 2]], 'lineaire')).toBeNull();
  });

  it('prévoit avec un intervalle qui s’élargit', () => {
    const p = prevoir(jours((k) => 10 + k + (k % 2 ? 1 : -1)), [30, 60].map((k) => Date.UTC(2026, 0, 1) + k * 86_400_000))!;
    expect(p[0]!.y).toBeCloseTo(40, 0);
    expect(p[0]!.bas).toBeLessThan(39);
    expect(p[1]!.haut - p[1]!.bas).toBeGreaterThan(p[0]!.haut - p[0]!.bas);
    expect(prevoir(jours((k) => k, 2), [3])).toBeNull();
  });

  it('attend d’avoir assez de valeurs pour une moyenne mobile', () => {
    expect(moyenneMobile([1, 2, null, 6, 8], 3)).toEqual([null, null, 1.5, 4, 7]);
  });
});
