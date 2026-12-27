/** Pays colorés, et points posés sur les contours du monde. Le fond de rues est à part, dans CarteRues. */

import type { EChartsOption, SeriesOption } from 'echarts';
import { cleDe, comparer, nombreDe as enNombre } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';
import { EFFACE, POLICE, bulle, cadre, categorie, couleurDe, ecrire, estRetenue, filtreDe, indexDe, infobulle, legende, mesuresDe, nomDe, px } from './contexte.ts';
import type { Contexte, LigneBulle, Trace } from './contexte.ts';
import { echelleDe } from './matrices.ts';

/** Nom sous lequel les contours sont enregistrés dans ECharts. */
export const MONDE = 'monde';
/** Le monde habité, sans le grand vide autour des pôles. */
const HABITE: [number, number, number, number] = [-170, 78, 190, -56];

/** Cadre la carte sur ce qu'elle montre, sans s'approcher au point de perdre les voisins. */
function placer(c: Contexte, utile: [number, number, number, number] | null) {
  let [ouest, nord, est, sud] = utile ?? HABITE;
  const [large, haut] = [Math.max(24, (est - ouest) * 1.16), Math.max(14, (nord - sud) * 1.2)];
  const [x, y] = [(ouest + est) / 2, (nord + sud) / 2];
  [ouest, nord, est, sud] = large > 200 ? HABITE : [x - large / 2, Math.min(82, y + haut / 2), x + large / 2, Math.max(-58, y - haut / 2)];
  return { map: MONDE, nameProperty: 'id', roam: !c.fige, boundingCoords: [[ouest, nord], [est, sud]] as [[number, number], [number, number]], aspectScale: 0.78, scaleLimit: { min: 0.8, max: 30 }, left: 0, right: 0, top: 0, bottom: 0 };
}

export function pays(c: Contexte): Trace {
  const { d } = c;
  const x = d.dimensions[0]!;
  const mesure = d.mesures.find((m) => m.role === 'y')!;
  const enPlus = mesuresDe(d, 'infobulle');
  const n0 = d.dimensions.length;
  const parPays = new Map<string, { v: number; noms: Valeur[]; l: Valeur[] }>();
  const inconnus: string[] = [];
  for (const l of d.lignes) {
    const v = enNombre(l[n0]);
    const id = c.monde?.trouver(l[0]!) ?? null;
    if (id === null) inconnus.push(categorie(c, l[0], x));
    else if (v !== null) {
      const q = parPays.get(id);
      parPays.set(id, q ? { ...q, v: q.v + v, noms: [...q.noms, l[0]!] } : { v, noms: [l[0]!], l });
    }
  }
  const valeurs = [...parPays.values()].map((q) => q.v);
  const e = echelleDe(c, valeurs.length ? valeurs : [0], mesure, { orient: 'vertical', left: 0, bottom: px(c, 4), itemHeight: px(c, 80) });
  const t = c.textes.graphiques;
  return {
    option: {
      ...cadre(c), legend: { show: false }, visualMap: { ...e.visualMap, seriesIndex: 0 } as EChartsOption['visualMap'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ name, color }: { name: string; color: string }) => {
          const q = parPays.get(name);
          const nom = c.monde?.nommer(name) ?? name;
          if (!q) return bulle(nom, [{ nom: nomDe(c, mesure), valeur: '–' }]);
          return bulle(nom, [
            { nom: nomDe(c, mesure), couleur: color, valeur: ecrire(c, q.v, mesure.champ, { exact: true }) },
            ...enPlus.flatMap(({ s, k }): LigneBulle[] => {
              const w = enNombre(q.l[n0 + k]);
              return w === null ? [] : [{ nom: nomDe(c, s), valeur: ecrire(c, w, s.champ, { exact: true }) }];
            }),
          ]);
        },
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'map', id: '0', ...placer(c, c.monde?.cadrer(parPays.keys()) ?? null), selectedMode: false, showLegendSymbol: false, label: { show: false },
        itemStyle: { areaColor: c.couleurs.survol, borderColor: c.couleurs.fond, borderWidth: 0.6 }, emphasis: { label: { show: false }, itemStyle: { areaColor: undefined, borderColor: c.couleurs.texte, borderWidth: px(c, 1.2) } },
        data: [...parPays].map(([name, q]) => ({ name, value: q.v, ...(q.noms.some((v) => estRetenue(c, x, v)) ? {} : { itemStyle: { opacity: EFFACE } }) })),
      } as SeriesOption],
    },
    points: 240, notes: inconnus.length ? [t.paysInconnus(inconnus.slice(0, 6).join(', ') + (inconnus.length > 6 ? '…' : ''), inconnus.length)] : [],
    viser: ({ donnee }) => {
      const q = parPays.get((donnee as { name?: string } | null)?.name ?? '');
      return q ? [filtreDe(x, q.noms)] : null;
    },
  };
}

/** Un point de la carte, prêt à être dessiné sur l'un ou l'autre fond. */
export interface PointDeCarte {
  lon: number;
  lat: number;
  taille: number;
  couleur: string;
  retenu: boolean;
  serie: string;
  l: Valeur[];
}

/** Lit les points et leur donne une taille et une couleur. Les coordonnées impossibles sont écartées, et comptées. */
export function pointsDeCarte(c: Contexte): { points: PointDeCarte[]; ecartes: number; noms: string[]; decrire: (p: PointDeCarte) => { titre: string; lignes: LigneBulle[] } } {
  const { d } = c;
  const n0 = d.dimensions.length;
  const [[la], [lo], [ta]] = [mesuresDe(d, 'latitude'), mesuresDe(d, 'longitude'), mesuresDe(d, 'taille')];
  const enPlus = mesuresDe(d, 'infobulle');
  const [ks, kd] = [indexDe(d.dimensions, 'serie'), indexDe(d.dimensions, 'detail')];
  const [separe, detail] = [d.dimensions[ks], d.dimensions[kd]];
  const grand = ta ? d.lignes.reduce((m, l) => Math.max(m, Math.abs(enNombre(l[n0 + ta.k]) ?? 0)), 0) : 0;
  let ecartes = 0;
  const noms = new Map<string, Valeur>();
  const points = d.lignes.flatMap((l): PointDeCarte[] => {
    const [lat, lon] = [enNombre(l[n0 + la!.k]), enNombre(l[n0 + lo!.k])];
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      ecartes++;
      return [];
    }
    const serie = separe ? categorie(c, l[ks], separe) : '';
    if (separe) noms.set(cleDe(l[ks]), l[ks]!);
    const v = ta ? Math.abs(enNombre(l[n0 + ta.k]) ?? 0) : 0;
    return [{
      lat, lon, l, serie, taille: grand ? px(c, 6) + px(c, 34) * Math.sqrt(v / grand) : px(c, d.lignes.length > 2000 ? 6 : 10),
      couleur: couleurDe(c, serie, separe ? c.teinteDe(separe.champ.colonne, l[ks]) : 0), retenu: estRetenue(c, separe, l[ks]) && estRetenue(c, detail, l[kd]),
    }];
  });
  return {
    points, ecartes, noms: [...noms.values()].sort(comparer).map((v) => categorie(c, v, separe)),
    decrire: (p) => ({
      titre: [detail ? categorie(c, p.l[kd], detail) : '', p.serie].filter(Boolean).join(' · '),
      lignes: [...(ta ? [ta] : []), ...enPlus].flatMap(({ s, k }): LigneBulle[] => {
        const w = enNombre(p.l[n0 + k]);
        return w === null ? [] : [{ nom: nomDe(c, s), valeur: ecrire(c, w, s.champ, { exact: true }) }];
      }).concat(detail || ta ? [] : [{ nom: `${nomDe(c, la!.s)}, ${nomDe(c, lo!.s)}`, valeur: `${p.lat}, ${p.lon}` }]),
    }),
  };
}

export const filtresDuPoint = (c: Contexte, p: PointDeCarte) => {
  const { d } = c;
  const dimensions = d.dimensions.map((s, k) => filtreDe(s, [p.l[k]!]));
  if (d.regroupe || indexDe(d.dimensions, 'detail') >= 0) return dimensions;
  return [...dimensions, ...[...mesuresDe(d, 'latitude'), ...mesuresDe(d, 'longitude')].map(({ s, k }) => filtreDe(s, [p.l[d.dimensions.length + k]!]))];
};

export function pointsSurContours(c: Contexte): Trace {
  const { points, ecartes, noms, decrire } = pointsDeCarte(c);
  const { legend, marges } = legende(c, noms.length > 1 ? noms.map((nom) => ({ nom })) : []);
  const series = noms.length ? noms : [''];
  const parSerie = new Map(series.map((nom) => [nom, points.filter((p) => p.serie === nom)]));
  const t = c.textes.graphiques;
  return {
    option: {
      ...cadre(c), legend,
      geo: { ...placer(c, points.length ? [Math.min(...points.map((p) => p.lon)), Math.max(...points.map((p) => p.lat)), Math.max(...points.map((p) => p.lon)), Math.min(...points.map((p) => p.lat))] : null), top: marges.haut, silent: true, itemStyle: { areaColor: c.couleurs.survol, borderColor: c.couleurs.fond, borderWidth: 0.6 }, emphasis: { disabled: true }, label: { show: false } } as EChartsOption['geo'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ seriesName, dataIndex }: { seriesName: string; dataIndex: number }) => {
          const p = parSerie.get(noms.length ? seriesName : '')?.[dataIndex];
          if (!p) return '';
          const { titre, lignes } = decrire(p);
          return bulle(titre, lignes);
        },
      }) as EChartsOption['tooltip'],
      series: series.map((nom, k): SeriesOption => ({
        type: 'scatter', id: String(k), name: nom || nomDe(c, c.d.mesures[0]!), coordinateSystem: 'geo', data: parSerie.get(nom)!.map((p) => ({ value: [p.lon, p.lat], symbolSize: p.taille, itemStyle: { color: p.couleur, opacity: p.retenu ? 0.8 : EFFACE } })),
        itemStyle: { color: parSerie.get(nom)![0]?.couleur ?? c.couleurs.series[0]!, borderColor: c.couleurs.fond, borderWidth: px(c, 1) }, label: { show: false, fontFamily: POLICE },
      })),
    },
    teintes: noms.map((nom) => ({ nom, couleur: parSerie.get(nom)![0]?.couleur ?? c.couleurs.series[0]! })), points: points.length, notes: ecartes ? [t.coordonnees(ecartes)] : [],
    viser: ({ serie, rang }) => {
      const p = parSerie.get(series[Number(serie)] ?? '')?.[rang];
      return p ? filtresDuPoint(c, p) : null;
    },
  };
}
