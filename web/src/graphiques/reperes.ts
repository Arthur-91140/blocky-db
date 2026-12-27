/** Repères de l'analyse : seuils, moyennes, tendances, prévisions. */

import type { SeriesOption } from 'echarts';
import { ajuster, moyenneMobile, prevoir, resumer } from '@blocky-db/graphiques';
import type { Point, Repere } from '@blocky-db/graphiques';
import { ecrireNombre } from './formats.ts';
import { ecrire, px, POLICE } from './contexte.ts';
import type { Contexte } from './contexte.ts';
import { transparente } from './palette.ts';

/** Ce qu'on analyse : les valeurs d'une série, telles qu'elles sont dessinées. */
export interface Suite {
  nom: string;
  couleur: string;
  /** Rang de l'axe des valeurs. */
  axe: number;
  valeurs: (number | null)[];
  /** Position de chaque valeur sur l'autre axe. */
  abscisses: number[];
}

export interface Pose {
  /** Ajouts d'une même grille : `xAxisIndex` et `yAxisIndex` selon l'axe des valeurs. */
  axes: (axe: number) => { xAxisIndex: number; yAxisIndex: number };
  /** Vrai quand les valeurs se lisent à l'horizontale. */
  couche: boolean;
  /** Écrit une abscisse comme l'axe l'attend. */
  placer?: (x: number) => number | string;
  /** Abscisses à venir, pour prolonger une tendance. */
  suite: number[];
}

const NOMS = { moyenne: 'moyenne', mediane: 'mediane', min: 'min', max: 'max' } as const;

const visees = (r: Repere, suites: readonly Suite[]) => suites.filter((s) => !('serie' in r) || r.serie === undefined || r.serie === s.nom);

/** Nombre de périodes ajoutées au bout de l'axe. */
export const horizon = (reperes: readonly Repere[] | undefined): number => Math.max(0, ...(reperes ?? []).map((r) => (r.genre === 'prevision' ? r.pas : 0)));

export function analyser(c: Contexte, suites: readonly Suite[], pose: Pose): { series: SeriesOption[]; notes: string[] } {
  const t = c.textes.graphiques.reperes;
  const series: SeriesOption[] = [];
  const notes: string[] = [];
  const plusieurs = suites.length > 1;
  const placer = pose.placer ?? ((x: number) => x);
  const point = (x: number, y: number | null) => (pose.couche ? [y, placer(x)] : [placer(x), y]);
  const nommer = (texte: string, s: Suite) => (plusieurs ? `${texte} · ${s.nom}` : texte);
  const discret = { silent: true, tooltip: { show: false }, legendHoverLink: false, emphasis: { disabled: true }, symbol: 'none' as const, z: 4 };

  /** Droite sur toute la largeur. Un point invisible à sa hauteur l'empêche de sortir du cadre. */
  const droite = (valeur: number, nom: string, axe: number, couleur?: string) =>
    series.push({
      ...discret, ...pose.axes(axe), type: 'line', name: `repere:${series.length}`, data: [point(suites[0]?.abscisses[0] ?? 0, valeur)] as never, lineStyle: { opacity: 0 },
      markLine: {
        silent: true, symbol: 'none', animation: false,
        lineStyle: { type: [6, 4], width: px(c, 1.5), color: couleur ?? c.couleurs.doux },
        label: {
          position: 'insideEndTop', distance: [px(c, 2), px(c, 3)], color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 12), backgroundColor: transparente(c.couleurs.fond, 0.8), padding: [px(c, 2), px(c, 5)], borderRadius: 2,
          formatter: () => `${nom} ${ecrire(c, valeur)}`,
        },
        data: [pose.couche ? { xAxis: valeur } : { yAxis: valeur }],
      },
    });
  const courbe = (s: Suite, points: (readonly [number, number | null])[], reste: Record<string, unknown> = {}) =>
    series.push({
      ...discret, ...pose.axes(s.axe), type: 'line', name: `repere:${series.length}`, data: points.map(([x, y]) => point(x, y)) as never,
      lineStyle: { type: [6, 4], width: px(c, 1.5), color: s.couleur }, ...reste,
    });

  for (const r of c.g.reperes ?? []) {
    if (r.genre === 'valeur') droite(r.valeur, r.nom || t.valeur, 0);
    else if (r.genre === 'bande') {
      const [de, a] = [Math.min(r.de, r.a), Math.max(r.de, r.a)];
      const x = suites[0]?.abscisses[0] ?? 0;
      series.push({
        ...discret, ...pose.axes(0), type: 'line', name: `repere:${series.length}`, data: [point(x, de), point(x, a)] as never, lineStyle: { opacity: 0 }, z: 0,
        markArea: {
          silent: true, itemStyle: { color: transparente(c.couleurs.doux, 0.13) },
          label: { show: !!r.nom, position: 'insideTopLeft', color: c.couleurs.doux, fontFamily: POLICE, fontSize: px(c, 12) },
          data: [[{ name: r.nom ?? '', ...(pose.couche ? { xAxis: de } : { yAxis: de }) }, pose.couche ? { xAxis: a } : { yAxis: a }]],
        },
      });
    } else {
      for (const s of visees(r, suites)) {
        if (r.genre in NOMS) {
          const v = resumer(r.genre as keyof typeof NOMS, s.valeurs);
          if (v !== null) droite(v, nommer(t[NOMS[r.genre as keyof typeof NOMS]], s), s.axe, plusieurs ? s.couleur : undefined);
          continue;
        }
        const points = s.valeurs.flatMap((v, k): Point[] => (v === null ? [] : [[s.abscisses[k]!, v]]));
        if (r.genre === 'mobile') courbe(s, moyenneMobile(s.valeurs, r.fenetre).map((v, k) => [s.abscisses[k]!, v] as const), { lineStyle: { width: px(c, 2), color: s.couleur, opacity: 0.9, type: 'solid' }, smooth: 0.2 });
        else if (r.genre === 'tendance') {
          const f = ajuster(points, r.methode);
          if (!f) {
            notes.push(t.impossible(nommer(t.methodes[r.methode]!, s)));
            continue;
          }
          const [de, a] = [points[0]![0], points.at(-1)![0]];
          // Un axe de catégories n'a pas d'entre-deux : la courbe y passe par chacune
          const n = r.methode === 'lineaire' ? 1 : 80;
          const xs = pose.placer ? s.abscisses.filter((x) => x >= de && x <= a) : Array.from({ length: n + 1 }, (_, k) => de + ((a - de) * k) / n);
          courbe(s, xs.map((x) => [x, f.calculer(x)] as const));
          notes.push(t.r2(nommer(t.methodes[r.methode]!, s), ecrireNombre(f.r2, { decimales: 2 }, c.langue)));
        } else if (r.genre === 'prevision') {
          const p = prevoir(points, pose.suite.slice(0, r.pas));
          if (!p) {
            notes.push(t.impossible(nommer(t.prevision, s)));
            continue;
          }
          const dernier = points.at(-1)!;
          courbe(s, [dernier, ...p.map((q) => [q.x, q.y] as const)]);
          const pile = `prevision:${series.length}`;
          courbe(s, p.map((q) => [q.x, q.bas] as const), { lineStyle: { opacity: 0 }, stack: pile, stackStrategy: 'all' });
          courbe(s, p.map((q) => [q.x, q.haut - q.bas] as const), { lineStyle: { opacity: 0 }, stack: pile, stackStrategy: 'all', areaStyle: { color: transparente(s.couleur, 0.14) } });
          notes.push(t.intervalle);
        }
      }
    }
  }
  return { series, notes: [...new Set(notes)] };
}
