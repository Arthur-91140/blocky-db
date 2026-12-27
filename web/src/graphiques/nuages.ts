/** Nuages de points et bulles, et leur résumé quand les points se comptent par centaines de milliers. */

import type { EChartsOption, SeriesOption } from 'echarts';
import { cleDe, comparer, instantDe, nombreDe as enNombre, separer } from '@blocky-db/graphiques';
import type { Donnees, Sortie, Valeur } from '@blocky-db/graphiques';
import {
  EFFACE, POLICE, axeDeValeurs, bulle, cadre, categorie, couleurDe, disposer, ecrire, estRetenue, filtreDe, formatDe, indexDe, infobulle, legende, mesuresDe, nomDe,
  px, titreDeCase,
} from './contexte.ts';
import type { Contexte, LigneBulle, Trace, Vise } from './contexte.ts';
import { axeContinu } from './courbes.ts';
import { ecrireDate } from './formats.ts';
import { echelle } from './palette.ts';
import { analyser } from './reperes.ts';

const placerSur = (s: Sortie) => (v: Valeur | undefined): number | null => (s.genre === 'date' ? (typeof v === 'string' ? instantDe(v) : null) : enNombre(v));

/** Diamètre d'une bulle : c'est sa surface qui suit la valeur, pas son diamètre. */
function diametres(c: Contexte, valeurs: readonly (number | null)[]): (v: number | null) => number {
  const grand = valeurs.reduce<number>((m, v) => Math.max(m, Math.abs(v ?? 0)), 0);
  const [petit, large] = [px(c, 6), Math.min(px(c, 52), Math.min(c.l, c.h) / 6)];
  return (v) => (v === null || grand === 0 ? petit : petit + (large - petit) * Math.sqrt(Math.min(1, Math.abs(v) / grand)));
}

const valeurEcrite = (c: Contexte, s: Sortie, v: number) =>
  s.genre === 'date' ? ecrireDate(v, undefined, s.forme ?? 'instant', c.langue, formatDe(c).dates) : ecrire(c, v, s.champ, { exact: true });

export function nuage(c: Contexte): Trace {
  const { d } = c;
  const f = formatDe(c);
  const [[mx], [my], [mt]] = [mesuresDe(d, 'x'), mesuresDe(d, 'y'), mesuresDe(d, 'taille')];
  const enPlus = mesuresDe(d, 'infobulle');
  const nomX = f.axeX?.titre ?? nomDe(c, mx!.s);
  const nomY = f.axeY?.titre ?? nomDe(c, my!.s);
  const style = { color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE };
  const axes = (n: number, longueur: number) => ({
    x: { ...axeContinu(c, mx!.s), axisLine: { show: true, onZero: false, lineStyle: { color: c.couleurs.ligne, width: 1 } }, gridIndex: n, name: nomX, nameLocation: 'middle', nameGap: px(c, 10), nameTextStyle: style },
    y: { ...axeDeValeurs(c, f.axeY, my!.s.champ, { depuisZero: false, longueur }), axisLine: { show: false, onZero: false }, gridIndex: n, name: nomY, nameLocation: 'end', nameGap: px(c, 10), nameTextStyle: { ...style, align: 'left' } },
  });
  const zones: Trace['zones'] = { x: { genre: 'continu', colonne: mx!.s.champ.colonne }, y: { genre: 'continu', colonne: my!.s.champ.colonne } };
  if (d.densite) return densite(c, d, axes, zones, [mx!.s, my!.s]);

  const n0 = d.dimensions.length;
  const [ks, kd] = [indexDe(d.dimensions, 'serie'), indexDe(d.dimensions, 'detail')];
  const [separe, detail, multiple] = [d.dimensions[ks], d.dimensions[kd], d.dimensions[indexDe(d.dimensions, 'multiples')]];
  const [lireX, lireY] = [placerSur(mx!.s), placerSur(my!.s)];
  const parties = separer(d);
  const valeurs: (Valeur | undefined)[] = separe ? [...new Map(d.lignes.map((l) => [cleDe(l[ks]), l[ks]!])).values()].sort(comparer) : [undefined];
  const taille = diametres(c, mt ? d.lignes.map((l) => enNombre(l[n0 + mt.k])) : []);
  const { legend, marges } = legende(c, separe ? valeurs.map((v) => ({ nom: categorie(c, v, separe) })) : []);
  marges.haut += px(c, 18);
  // Une grosse bulle posée au bord doit y tenir tout entière
  if (mt) marges.droite += taille(Infinity) / 2;
  const { cases, hauteur } = disposer(c, parties.length, marges);
  const nombreux = d.lignes.length > 4000;
  const rayon = px(c, nombreux ? 4 : d.lignes.length > 600 ? 6 : 9);

  const [grilles, axesX, axesY, titres]: Record<string, unknown>[][] = [[], [], [], []];
  const series: SeriesOption[] = [];
  const notes: string[] = [];
  parties.forEach((p, n) => {
    const place = cases[n]!;
    if (multiple) titres!.push(titreDeCase(c, categorie(c, p.valeur, multiple), place.x, place.y, place.l));
    grilles!.push({ left: place.x, top: place.y, width: place.l, height: place.h, outerBoundsMode: 'same', outerBoundsContain: 'all' });
    const a = axes(n, place.h);
    axesX!.push(a.x);
    axesY!.push(a.y);
    valeurs.forEach((v, rang) => {
      const nom = separe ? categorie(c, v, separe) : nomDe(c, my!.s);
      const couleur = couleurDe(c, nom, separe ? c.teinteDe(separe.champ.colonne, v) : 0);
      const siennes = p.donnees.lignes.filter((l) => !separe || cleDe(l[ks]) === cleDe(v));
      const data = siennes.flatMap((l) => {
        const [a1, b1] = [lireX(l[n0 + mx!.k]), lireY(l[n0 + my!.k])];
        return a1 === null || b1 === null ? [] : [{ position: [a1, b1] as const, l }];
      });
      const opacite = estRetenue(c, separe, v) ? 1 : EFFACE;
      series.push({
        id: `${n}\u0001${rang}`, name: nom, type: 'scatter', xAxisIndex: n, yAxisIndex: n, cursor: 'pointer',
        symbolSize: mt ? (_: unknown, q: { dataIndex: number }) => taille(enNombre(data[q.dataIndex]?.l[n0 + mt.k])) : rayon,
        itemStyle: { color: couleur, opacity: opacite * (nombreux ? 0.45 : mt ? 0.7 : 0.85), ...(nombreux ? {} : { borderColor: c.couleurs.fond, borderWidth: px(c, 1) }) },
        emphasis: { scale: false, itemStyle: { opacity: 1, borderColor: c.couleurs.texte, borderWidth: px(c, 1.5) } },
        ...(nombreux && !mt ? { large: true, largeThreshold: 4000 } : {}),
        data: data.map((q) => (nombreux ? [...q.position] : { value: [...q.position], ...(detail && !estRetenue(c, detail, q.l[kd]) ? { itemStyle: { opacity: EFFACE } } : {}) })) as never,
        label: {
          show: f.etiquettes === 'toutes' && detail !== undefined, position: 'right', color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 12),
          formatter: (q: { dataIndex: number }) => (detail ? categorie(c, data[q.dataIndex]?.l[kd], detail) : ''),
        },
        labelLayout: { hideOverlap: true },
        // Gardé hors des options d'ECharts : c'est de là que viennent l'infobulle et les filtres
        tooltip: {
          formatter: (q: { dataIndex: number }) => {
            const point = data[q.dataIndex];
            if (!point) return '';
            const lignes: LigneBulle[] = [
              { nom: nomX, valeur: valeurEcrite(c, mx!.s, point.position[0]) }, { nom: nomY, valeur: valeurEcrite(c, my!.s, point.position[1]), couleur },
              ...[...(mt ? [mt] : []), ...enPlus].flatMap(({ s, k }): LigneBulle[] => {
                const w = enNombre(point.l[n0 + k]);
                return w === null ? [] : [{ nom: nomDe(c, s), valeur: ecrire(c, w, s.champ, { exact: true }) }];
              }),
            ];
            return bulle([detail ? categorie(c, point.l[kd], detail) : '', separe ? nom : ''].filter(Boolean).join(' · '), lignes);
          },
        },
      } as SeriesOption);
      if (parties.length === 1) {
        const r = analyser(
          c, [{ nom, couleur, axe: 0, abscisses: data.map((q) => q.position[0]), valeurs: data.map((q) => q.position[1]) }].map((s) => trierLaSuite(s)),
          { axes: () => ({ xAxisIndex: n, yAxisIndex: n }), couche: false, suite: [] },
        );
        // Un seuil ne se trace qu'une fois, pas une fois par couleur
        const utiles = c.g.reperes?.every((x) => x.genre === 'valeur' || x.genre === 'bande') && rang > 0 ? [] : r.series;
        series.push(...utiles.map((s) => ({ ...s, name: `${s.name as string}:${rang}` }) as SeriesOption));
        notes.push(...r.notes.map((x) => (separe ? `${nom} : ${x}` : x)));
      }
    });
  });

  const ligneVisee = ({ serie, rang }: Vise): Valeur[] | undefined => {
    const [n, v] = serie.split('\u0001').map(Number) as [number, number];
    const siennes = parties[n]?.donnees.lignes.filter((l) => (!separe || cleDe(l[ks]) === cleDe(valeurs[v])) && lireX(l[n0 + mx!.k]) !== null && lireY(l[n0 + my!.k]) !== null);
    return siennes?.[rang];
  };
  return {
    option: {
      ...cadre(c), legend, grid: grilles as EChartsOption['grid'], xAxis: axesX as EChartsOption['xAxis'], yAxis: axesY as EChartsOption['yAxis'], series,
      ...(titres!.length ? { title: titres as EChartsOption['title'] } : {}), tooltip: infobulle(c, { trigger: 'item' }) as EChartsOption['tooltip'],
    },
    hauteur, notes, points: d.lignes.length, zones,
    teintes: valeurs.map((v) => {
      const nom = separe ? categorie(c, v, separe) : nomDe(c, my!.s);
      return { nom, couleur: couleurDe(c, nom, separe ? c.teinteDe(separe.champ.colonne, v) : 0) };
    }),
    viser: (p) => {
      const l = ligneVisee(p);
      if (!l) return null;
      // Une dimension suffit à retrouver ses lignes ; sinon, ce sont les coordonnées qui les désignent
      const dimensions = d.dimensions.map((s, k) => filtreDe(s, [l[k]!]));
      if (detail || d.regroupe) return dimensions;
      return [...dimensions, ...[mx!, my!].map(({ s, k }) => filtreDe(s, [l[n0 + k]!]))];
    },
  };
}

function trierLaSuite<T extends { abscisses: number[]; valeurs: (number | null)[] }>(s: T): T {
  const ordre = s.abscisses.map((_, k) => k).sort((a, b) => s.abscisses[a]! - s.abscisses[b]!);
  return { ...s, abscisses: ordre.map((k) => s.abscisses[k]!), valeurs: ordre.map((k) => s.valeurs[k]!) };
}

/** Une case plus foncée contient plus de points. L'échelle est logarithmique : les cases rares restent visibles. */
function densite(c: Contexte, d: Donnees, axes: (n: number, longueur: number) => { x: object; y: object }, zones: Trace['zones'], [sx, sy]: [Sortie, Sortie]): Trace {
  const { cases, x, y } = d.densite!;
  const unite = (s: Sortie) => (s.genre === 'date' ? 1000 : 1);
  const [nx, ny] = [cases.reduce((m, q) => Math.max(m, q[0]), 0) + 1, cases.reduce((m, q) => Math.max(m, q[1]), 0) + 1];
  const [ux, uy] = [unite(sx), unite(sy)];
  const [lx, ly] = [((x[1] - x[0]) * ux) / nx || 1, ((y[1] - y[0]) * uy) / ny || 1];
  const grand = cases.reduce((m, q) => Math.max(m, q[2]), 1);
  const teintes = echelle(couleurDe(c, '', 0), c.couleurs, 9);
  const t = c.textes.graphiques;
  const a = axes(0, c.h);
  return {
    option: {
      ...cadre(c), animation: false, legend: { show: false },
      grid: { left: px(c, 4), right: px(c, 10), top: px(c, 22), bottom: px(c, 4), outerBoundsMode: 'same', outerBoundsContain: 'all' },
      xAxis: a.x as EChartsOption['xAxis'], yAxis: a.y as EChartsOption['yAxis'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ dataIndex }: { dataIndex: number }) => {
          const [i, j, n] = cases[dataIndex]!;
          const entre = (s: Sortie, de: number, pas: number) => `${valeurEcrite(c, s, de)} – ${valeurEcrite(c, s, de + pas)}`;
          return bulle('', [
            { nom: t.lignes, valeur: ecrire({ ...c, g: { ...c.g, format: {} } }, n) }, { nom: nomDe(c, sx), valeur: entre(sx, x[0] * ux + i * lx, lx) }, { nom: nomDe(c, sy), valeur: entre(sy, y[0] * uy + j * ly, ly) },
          ]);
        },
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'custom', id: 'densite', clip: true, encode: { x: [0, 1], y: [2, 3] },
        data: cases.map(([i, j, n]) => [x[0] * ux + i * lx, x[0] * ux + (i + 1) * lx, y[0] * uy + j * ly, y[0] * uy + (j + 1) * ly, n]),
        renderItem: (_: unknown, api: { value: (k: number) => number; coord: (p: number[]) => number[] }) => {
          const [bas, haut] = [api.coord([api.value(0), api.value(2)]), api.coord([api.value(1), api.value(3)])] as [[number, number], [number, number]];
          const part = grand > 1 ? Math.log(api.value(4)) / Math.log(grand) : 1;
          return {
            type: 'rect', shape: { x: bas[0], y: haut[1], width: Math.max(1, haut[0] - bas[0] + 0.5), height: Math.max(1, bas[1] - haut[1] + 0.5) },
            style: { fill: teintes[Math.min(8, 1 + Math.floor(part * 7.99))] },
          };
        },
      } as unknown as SeriesOption],
    },
    points: cases.length, zones,
  };
}
