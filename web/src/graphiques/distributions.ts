/** Histogrammes, boîtes à moustaches et chandeliers. */

import type { EChartsOption, SeriesOption } from 'echarts';
import { cleDe, comparer, croiser, pasRond } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';
import {
  EFFACE, POLICE, axeDeValeurs, bulle, cadre, categorie, couleurDe, ecrire, estRetenue, filtreDe, formatDe, habiller, indexDe, infobulle, largeurDe, legende, mesuresDe, nomDe, px, ranger,
} from './contexte.ts';
import type { Contexte, Trace } from './contexte.ts';
import { transparente } from './palette.ts';

const style = (c: Contexte) => ({ color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE });
const grille = (c: Contexte, m: { haut: number; bas: number; gauche: number; droite: number }) => ({
  left: m.gauche, right: m.droite, top: m.haut, bottom: m.bas, outerBoundsMode: 'same' as const, outerBoundsContain: 'all' as const,
});

export function histogramme(c: Contexte): Trace {
  const { d } = c;
  const f = formatDe(c);
  const t = c.textes.graphiques;
  const largeur = d.largeur ?? 1;
  const [mesure] = d.mesures;
  const separe = d.dimensions[indexDe(d.dimensions, 'serie')];
  const valeurs: (Valeur | undefined)[] = separe ? [...new Map(d.lignes.map((l) => [cleDe(l[1]), l[1]!])).values()].sort(comparer) : [undefined];
  const { legend, marges } = legende(c, separe ? valeurs.map((v) => ({ nom: categorie(c, v, separe) })) : []);
  marges.haut += px(c, 18);
  const sansFormat = { ...c, g: { ...c.g, format: {} } };
  const bord = (n: number) => ecrire(c, n, mesure!.champ, { exact: true });
  const bacs = d.lignes.length ? d.lignes.map((l) => Number(l[0])) : [0];
  // Les repères tombent au bord des tranches
  const etendue = Math.max(...bacs) + largeur - Math.min(...bacs);
  const pas = Number((Math.max(1, Math.round(pasRond(etendue / Math.max(2, c.l / px(c, 70))) / largeur)) * largeur).toPrecision(12));
  const [de, a] = [Math.floor(Math.min(...bacs) / pas) * pas, Math.ceil((Math.max(...bacs) + largeur) / pas - 1e-9) * pas];

  const series = valeurs.map((v, rang): SeriesOption => {
    const nom = separe ? categorie(c, v, separe) : nomDe(c, mesure!);
    const couleur = couleurDe(c, nom, separe ? c.teinteDe(separe.champ.colonne, v) : 0);
    const siennes = d.lignes.filter((l) => !separe || cleDe(l[1]) === cleDe(v)).sort((x, y) => Number(x[0]) - Number(y[0]));
    return {
      type: 'custom', id: `0\u0001${rang}`, name: nom, itemStyle: { color: couleur }, encode: { x: [0, 1], y: 2 }, clip: true,
      data: siennes.map((l) => [Number(l[0]), Number(l[0]) + largeur, Number(l.at(-1))]),
      renderItem: (_: unknown, api: { value: (k: number) => number; coord: (p: number[]) => [number, number] }) => {
        const [g, h] = api.coord([api.value(0), api.value(2)]);
        const [dr, b] = api.coord([api.value(1), 0]);
        const r = Math.min(px(c, 3), (dr - g) / 3);
        return {
          type: 'rect', shape: { x: g + 0.5, y: h, width: Math.max(1, dr - g - 1), height: b - h, r: [r, r, 0, 0] },
          style: { fill: couleur, opacity: (separe && valeurs.length > 1 ? 0.55 : 1) * (estRetenue(c, separe, v) ? 1 : EFFACE) }, emphasis: { style: { opacity: 0.8 } },
        };
      },
    } as unknown as SeriesOption;
  });
  return {
    option: {
      ...cadre(c), legend, grid: grille(c, marges), series,
      xAxis: { ...axeDeValeurs(c, f.axeX, mesure!.champ, { depuisZero: false, longueur: c.l * 0.8 }), min: f.axeX?.min ?? de, max: f.axeX?.max ?? a, ...(f.axeX?.min === undefined && f.axeX?.max === undefined && !f.axeX?.log ? { interval: pas } : {}), splitLine: { show: false }, axisLine: { show: true, lineStyle: { color: c.couleurs.ligne } }, name: f.axeX?.titre ?? nomDe(c, mesure!), nameLocation: 'middle', nameGap: px(c, 10), nameTextStyle: style(c) } as EChartsOption['xAxis'],
      yAxis: { ...axeDeValeurs(sansFormat, f.axeY, undefined, { longueur: c.h }), name: f.axeY?.titre ?? t.lignes, nameLocation: 'end', nameGap: px(c, 10), nameTextStyle: { ...style(c), align: 'left' } } as EChartsOption['yAxis'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ seriesName, color, value }: { seriesName: string; color: string; value: [number, number, number] }) =>
          bulle(t.tranche(bord(value[0]), bord(value[1])), [{ nom: separe ? seriesName : t.lignes, couleur: color, valeur: ecrire(sansFormat, value[2]), aide: `${Math.round((value[2] / d.representees) * 1000) / 10}\u00a0%` }]),
      }) as EChartsOption['tooltip'],
    },
    teintes: separe ? valeurs.map((v) => ({ nom: categorie(c, v, separe), couleur: couleurDe(c, categorie(c, v, separe), c.teinteDe(separe.champ.colonne, v)) })) : [],
    points: d.lignes.length, notes: [t.largeurTranche(bord(largeur))], zones: { x: { genre: 'continu', colonne: mesure!.champ.colonne } },
    viser: ({ serie, donnee }) => {
      const v = valeurs[Number(serie.split('\u0001')[1])];
      if (!Array.isArray(donnee)) return null;
      return [{ colonne: mesure!.champ.colonne, tranche: largeur, valeurs: [Math.floor(Number(donnee[0]) / largeur + 1e-9) * largeur] }, ...(separe ? [filtreDe(separe, [v ?? null])] : [])];
    },
  };
}

export function boites(c: Contexte): Trace {
  const { d } = c;
  const f = formatDe(c);
  const t = c.textes.graphiques;
  const x = d.dimensions[0];
  const mesure = d.mesures[0]!;
  const tri = c.g.tri;
  const rang = (l: Valeur[]) => Number(l[3]);
  const lignes = [...d.lignes].sort((a, b) => (tri?.par === 'y' ? (tri.sens === 'desc' ? rang(b) - rang(a) : rang(a) - rang(b)) : (tri?.sens === 'desc' ? -1 : 1) * comparer(a[0]!, b[0]!)));
  const places = new Map(lignes.map((l, k) => [cleDe(l[0]), k]));
  const couleur = couleurDe(c, nomDe(c, mesure), 0);
  const noms = lignes.map((l) => (x ? categorie(c, l[0], x) : ''));
  const etiquettes = ranger(c, noms, (c.l * 0.92) / Math.max(1, lignes.length));
  const couche = f.couche ?? etiquettes.rotate !== 0;
  const { marges } = legende(c, []);
  const nomY = f.axeY?.titre ?? nomDe(c, mesure);
  if (!couche) marges.haut += px(c, 18);
  const ecartes = d.ecartes ?? [];
  const categories = {
    ...habiller(c, f.axeX, false), type: 'category', data: lignes.map((l) => cleDe(l[0])), ...(couche ? { inverse: true } : {}),
    axisLabel: { ...habiller(c, f.axeX, false).axisLabel, show: x !== undefined, formatter: (_: string, k: number) => noms[k] ?? '', ...(couche ? { width: c.l * 0.3, overflow: 'truncate', interval: c.h / lignes.length >= px(c, 15) ? 0 : 'auto' } : etiquettes) },
  };
  const valeurs = { ...axeDeValeurs(c, f.axeY, mesure.champ, { depuisZero: false, longueur: couche ? c.l : c.h }), name: nomY, nameLocation: couche ? 'middle' : 'end', nameGap: px(c, 10), nameTextStyle: { ...style(c), align: couche ? 'center' : 'left' } };
  return {
    option: {
      ...cadre(c), legend: { show: false }, grid: grille(c, marges), xAxis: (couche ? valeurs : categories) as EChartsOption['xAxis'], yAxis: (couche ? categories : valeurs) as EChartsOption['yAxis'],
      series: [
        {
          type: 'boxplot', id: 'boites', name: nomDe(c, mesure), boxWidth: [px(c, 8), px(c, 44)], ...(couche ? { layout: 'horizontal' } : {}),
          itemStyle: { color: transparente(couleur, 0.22), borderColor: couleur, borderWidth: px(c, 1.5) }, emphasis: { itemStyle: { shadowBlur: 0, borderWidth: px(c, 2) } },
          data: lignes.map((l) => ({ value: [l[1], l[2], l[3], l[4], l[5]].map(Number), ...(estRetenue(c, x, l[0]) ? {} : { itemStyle: { opacity: EFFACE } }) })),
        },
        {
          type: 'scatter', id: 'ecartes', name: t.isolees, symbolSize: px(c, 5), itemStyle: { color: couleur, opacity: 0.55 }, emphasis: { scale: 1.6 },
          ...(ecartes.length > 3000 ? { large: true } : {}),
          data: ecartes.map((l) => (couche ? [Number(l[1]), places.get(cleDe(l[0]))!] : [places.get(cleDe(l[0]))!, Number(l[1])])),
        },
      ] as SeriesOption[],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ seriesId, dataIndex }: { seriesId: string; dataIndex: number }) => {
          const nombre = (v: Valeur | undefined) => ecrire(c, Number(v), mesure.champ, { exact: true });
          if (seriesId === 'ecartes') return bulle(categorie(c, ecartes[dataIndex]![0], x), [{ nom: t.isolee, couleur, valeur: nombre(ecartes[dataIndex]![1]) }]);
          const l = lignes[dataIndex]!;
          const sansFormat = { ...c, g: { ...c.g, format: {} } };
          return bulle(x ? categorie(c, l[0], x) : nomDe(c, mesure), [
            { nom: t.boite.haut, valeur: nombre(l[5]) }, { nom: t.boite.q3, valeur: nombre(l[4]) }, { nom: t.boite.mediane, couleur, valeur: nombre(l[3]) }, { nom: t.boite.q1, valeur: nombre(l[2]) },
            { nom: t.boite.bas, valeur: nombre(l[1]) }, { nom: t.calculs.moyenne!, valeur: nombre(l[7]) }, { nom: t.lignes, valeur: ecrire(sansFormat, Number(l[6])) },
          ]);
        },
      }) as EChartsOption['tooltip'],
    },
    points: lignes.length + ecartes.length, notes: [t.boite.aide],
    viser: ({ serie, rang: k }) => {
      const l = serie === 'ecartes' ? ecartes[k] : lignes[k];
      if (!l) return null;
      return [...(x ? [filtreDe(x, [l[0]!])] : []), ...(serie === 'ecartes' ? [filtreDe(mesure, [l[1]!])] : [])];
    },
  };
}

export function chandeliers(c: Contexte): Trace {
  const { d } = c;
  const f = formatDe(c);
  const t = c.textes.graphiques;
  const x = d.dimensions[0]!;
  const cr = croiser(d, c.g, { complet: false });
  const ordre = mesuresDe(d, 'y');
  const suites = ordre.map(({ k }) => cr.series.find((s) => s.mesure === k)?.valeurs ?? []);
  const [ouverture, cloture, bas, haut] = suites as [(number | null)[], (number | null)[], (number | null)[], (number | null)[]];
  const garde = cr.categories.map((_, k) => k).filter((k) => suites.every((s) => s[k] !== null && s[k] !== undefined));
  const [monte, descend] = [c.couleurs.bien, c.couleurs.mal];
  const { marges } = legende(c, []);
  const nombreux = garde.length > c.l / 5;
  return {
    option: {
      ...cadre(c), legend: { show: false }, grid: { ...grille(c, marges), right: Math.max(marges.droite, largeurDe(categorie(c, cr.categories[garde.at(-1) ?? 0], x), px(c, 12)) / 2), bottom: marges.bas + (nombreux ? px(c, 16) : 0) },
      xAxis: { ...habiller(c, f.axeX, false), type: 'category', data: garde.map((k) => cleDe(cr.categories[k])), axisLabel: { ...habiller(c, f.axeX, false).axisLabel, formatter: (_: string, k: number) => categorie(c, cr.categories[garde[k]!], x) } } as EChartsOption['xAxis'],
      yAxis: axeDeValeurs(c, f.axeY, ordre[0]!.s.champ, { depuisZero: false, longueur: c.h }) as EChartsOption['yAxis'],
      ...(nombreux && !c.fige
        ? { dataZoom: [{ type: 'slider', height: px(c, 8), bottom: px(c, 2), startValue: Math.max(0, garde.length - Math.floor(c.l / 6)), endValue: garde.length - 1, showDetail: false, showDataShadow: false, borderColor: 'transparent', backgroundColor: c.couleurs.douce, fillerColor: c.couleurs.fil, handleSize: 0, moveHandleSize: 0, brushSelect: false }, { type: 'inside', zoomOnMouseWheel: true }] as EChartsOption['dataZoom'] }
        : {}),
      series: [{
        type: 'candlestick', id: '0', barMaxWidth: px(c, 16), data: garde.map((k) => [ouverture[k], cloture[k], bas[k], haut[k]]) as never,
        itemStyle: { color: monte, borderColor: monte, color0: descend, borderColor0: descend, borderWidth: px(c, 1) },
      }],
      tooltip: infobulle(c, {
        trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: c.couleurs.fil, width: 1, type: 'solid' }, label: { show: false } },
        formatter: (p: { dataIndex: number }[]) => {
          const k = garde[p[0]?.dataIndex ?? 0]!;
          return bulle(categorie(c, cr.categories[k], x), suites.map((s, n) => ({ nom: t.chandelier[n]!, valeur: ecrire(c, s[k]!, ordre[n]!.s.champ, { exact: true }), ...(n === 1 ? { couleur: cloture[k]! >= ouverture[k]! ? monte : descend } : {}) })));
        },
      }) as EChartsOption['tooltip'],
    },
    points: garde.length, viser: ({ rang }) => (garde[rang] === undefined ? null : [filtreDe(x, [cr.categories[garde[rang]!]!])]), zones: { x: { genre: 'categories', cles: garde.map((k) => cleDe(cr.categories[k])) } },
  };
}
