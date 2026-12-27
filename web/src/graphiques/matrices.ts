/** Cartes de chaleur et calendriers. */

import type { EChartsOption } from 'echarts';
import { AUTRES, cleDe, croiser, instantDe, nombreDe as enNombre } from '@blocky-db/graphiques';
import type { Sortie, Valeur } from '@blocky-db/graphiques';
import {
  EFFACE, POLICE, bulle, cadre, categorie, couleurDe, ecrire, estRetenue, filtreDe, formatDe, habiller, indexDe, infobulle, mesuresDe, nomDe, px, ranger,
} from './contexte.ts';
import type { Contexte, LigneBulle, Trace } from './contexte.ts';
import { indexer, lireEnPlus } from './courbes.ts';
import { ecrireCycle } from './formats.ts';
import { divergente, echelle, encreSur } from './palette.ts';

export interface Bornes {
  min: number;
  max: number;
}

/** Échelle de couleurs et sa légende. Deux sens, de part et d'autre de zéro, quand les valeurs changent de signe. */
export function echelleDe(c: Contexte, valeurs: readonly number[], s: Sortie, place: Record<string, unknown>) {
  const [min, max] = [valeurs.reduce((a, b) => Math.min(a, b), Infinity), valeurs.reduce((a, b) => Math.max(a, b), -Infinity)];
  const deuxSens = min < 0 && max > 0;
  const borne = Math.max(Math.abs(min), Math.abs(max));
  const bornes: Bornes = deuxSens ? { min: -borne, max: borne } : min === max ? { min: Math.min(0, min), max: max || 1 } : { min, max };
  const teintes = deuxSens ? divergente(c.couleurs) : echelle(couleurDe(c, nomDe(c, s), 0), c.couleurs, 9);
  return {
    bornes, teintes,
    /** Couleur d'une valeur, pour écrire dessus dans une encre lisible. */
    teinte: (v: number) => teintes[Math.round(((v - bornes.min) / (bornes.max - bornes.min || 1)) * (teintes.length - 1))]!,
    visualMap: {
      type: 'continuous', ...bornes, calculable: false, inRange: { color: teintes }, textStyle: { color: c.couleurs.doux, fontFamily: POLICE, fontSize: px(c, 12) },
      itemWidth: px(c, 9), itemHeight: px(c, 110), text: [ecrire(c, bornes.max, s.champ, { court: true }), ecrire(c, bornes.min, s.champ, { court: true })], textGap: px(c, 6), padding: 0, ...place,
    },
  };
}

export function chaleur(c: Contexte): Trace {
  const { d, g } = c;
  const f = formatDe(c);
  const [kx, ky] = [indexDe(d.dimensions, 'x'), indexDe(d.dimensions, 'serie')];
  const [x, y] = [d.dimensions[kx]!, d.dimensions[ky]!];
  const mesure = d.mesures.find((m) => m.role === 'y')!;
  const { categories } = croiser(d, g);
  // Le même rangement, vu de l'autre dimension
  const autre = croiser({ ...d, dimensions: d.dimensions.map((s) => (s === x ? { ...s, role: 'serie' as const } : s === y ? { ...s, role: 'x' as const } : s)) }, { ...g, tri: { par: 'x', sens: 'asc' } });
  const rangees = autre.categories;
  const [px0, py0] = [new Map(categories.map((v, k) => [cleDe(v), k])), new Map(rangees.map((v, k) => [cleDe(v), k]))];
  const cases = d.lignes.flatMap((l) => {
    const v = enNombre(l[d.dimensions.length]);
    return v === null ? [] : [[px0.get(cleDe(l[kx]))!, py0.get(cleDe(l[ky]))!, v] as [number, number, number]];
  });
  const e = echelleDe(c, cases.map((q) => q[2]), mesure, { orient: 'vertical', right: 0, top: 'middle' });
  const [large, haute] = [(c.l * 0.8) / Math.max(1, categories.length), (c.h - px(c, 40)) / Math.max(1, rangees.length)];
  const chiffrer = f.etiquettes === 'toutes' || ((f.etiquettes ?? 'auto') === 'auto' && large >= px(c, 44) && haute >= px(c, 20) && cases.length <= 400);
  const enPlus = mesuresDe(d, 'infobulle');
  const index = indexer(d, x, y);
  const axe = (s: Sortie, valeurs: Valeur[], horizontal: boolean) => ({
    ...habiller(c, horizontal ? f.axeX : f.axeY, false), type: 'category', data: valeurs.map(cleDe), splitArea: { show: horizontal, areaStyle: { color: [c.couleurs.plan] } }, axisLine: { show: false }, ...(horizontal ? {} : { inverse: true }),
    ...((horizontal ? f.axeX?.titre : f.axeY?.titre) ? { name: horizontal ? f.axeX!.titre : f.axeY!.titre, nameLocation: 'middle', nameGap: px(c, 10) } : {}),
    axisLabel: { ...habiller(c, undefined, false).axisLabel, formatter: (_: string, k: number) => categorie(c, valeurs[k], s), ...(horizontal ? (s.champ.pas ? { interval: 'auto' } : ranger(c, valeurs.map((v) => categorie(c, v, s)), large)) : { width: c.l * 0.26, overflow: 'truncate' }) },
  });
  return {
    option: {
      ...cadre(c), legend: { show: false }, visualMap: e.visualMap as EChartsOption['visualMap'],
      grid: { left: px(c, 4), right: px(c, 58), top: px(c, 6), bottom: px(c, 4), outerBoundsMode: 'same', outerBoundsContain: 'all' },
      xAxis: axe(x, categories, true) as EChartsOption['xAxis'], yAxis: axe(y, rangees, false) as EChartsOption['yAxis'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ value: [i, j, v], color }: { value: [number, number, number]; color: string }) => {
          const lignes: LigneBulle[] = [{ nom: nomDe(c, mesure), couleur: color, valeur: ecrire(c, v, mesure.champ, { exact: true }) }];
          for (const s of enPlus) {
            const w = lireEnPlus(d, index, [categories[i], rangees[j]], s.k);
            if (w !== null) lignes.push({ nom: nomDe(c, s.s), valeur: ecrire(c, w, s.s.champ, { exact: true }) });
          }
          return bulle(`${categorie(c, rangees[j], y)} · ${categorie(c, categories[i], x)}`, lignes);
        },
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'heatmap', id: '0', progressive: 2000, itemStyle: { borderColor: c.couleurs.fond, borderWidth: cases.length > 3000 ? 0 : 1 }, emphasis: { itemStyle: { borderColor: c.couleurs.texte, borderWidth: px(c, 1.5) } },
        label: { show: chiffrer, fontFamily: POLICE, fontSize: px(c, 12), formatter: ({ value }) => ecrire(c, (value as number[])[2]!, mesure.champ, { court: true }) },
        data: cases.map((q) => ({
          value: q, label: { color: encreSur(e.teinte(q[2])) },
          ...(estRetenue(c, x, categories[q[0]]) && estRetenue(c, y, rangees[q[1]]) ? {} : { itemStyle: { opacity: EFFACE } }),
        })),
      }],
    },
    points: cases.length,
    viser: ({ donnee }) => {
      const q = (donnee as { value?: [number, number] }).value;
      if (!q) return null;
      const v = categories[q[0]]!;
      return [v === AUTRES ? filtreDe(x, categories.filter((w) => w !== AUTRES), true) : filtreDe(x, [v]), filtreDe(y, [rangees[q[1]]!])];
    },
    zones: { x: { genre: 'categories', cles: categories.map(cleDe) } },
  };
}

/** Une case par jour, une bande par année. */
export function calendrier(c: Contexte): Trace {
  const { d } = c;
  const x = d.dimensions[0]!;
  const mesure = d.mesures.find((m) => m.role === 'y')!;
  // Plusieurs lignes d'un même jour s'ajoutent, sinon l'une cacherait l'autre
  const parJour = new Map<string, { v: number; brute: Valeur }>();
  for (const l of d.lignes) {
    const [t, v] = [typeof l[0] === 'string' ? instantDe(l[0]) : null, enNombre(l[d.dimensions.length])];
    if (t === null || v === null) continue;
    const jour = new Date(t).toISOString().slice(0, 10);
    parJour.set(jour, { v: (parJour.get(jour)?.v ?? 0) + v, brute: l[0]! });
  }
  const annees = [...new Set([...parJour.keys()].map((j) => j.slice(0, 4)))].sort().reverse();
  const e = echelleDe(c, [...parJour.values()].map((q) => q.v), mesure, { orient: 'horizontal', left: px(c, 34), bottom: 0, text: undefined, show: false });
  const [marge, entete] = [px(c, 34), px(c, 40)];
  const cote = Math.max(px(c, 5), Math.min((c.l - marge - px(c, 6)) / 53.5, (c.h - entete * annees.length) / (7 * Math.max(1, annees.length)), px(c, 22)));
  const hauteur = annees.length * (7 * cote + entete) + px(c, 4);
  // Peu d'années dans un grand cadre : le calendrier se tient au milieu
  const dessus = Math.max(0, (c.h - hauteur) / 2);
  const enPlus = mesuresDe(d, 'infobulle');
  const index = indexer(d, x);
  return {
    option: {
      ...cadre(c), legend: { show: false }, visualMap: e.visualMap as EChartsOption['visualMap'],
      calendar: annees.map((range, k) => ({
        range, top: dessus + k * (7 * cote + entete) + entete - px(c, 4), left: marge, cellSize: [cote, cote], orient: 'horizontal', splitLine: { show: true, lineStyle: { color: c.couleurs.fil, width: 1 } },
        itemStyle: { color: c.couleurs.plan, borderColor: c.couleurs.fond, borderWidth: Math.max(1, cote * 0.12) },
        yearLabel: { show: true, position: 'top', margin: px(c, 20), color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 13), fontWeight: 600, align: 'left', formatter: '{start}' },
        monthLabel: { color: c.couleurs.doux, fontFamily: POLICE, fontSize: px(c, 12), margin: px(c, 5), nameMap: Array.from({ length: 12 }, (_, m) => ecrireCycle(m + 1, 'mois_annee', c.langue, true)) },
        dayLabel: { firstDay: 1, color: c.couleurs.doux, fontFamily: POLICE, fontSize: Math.min(px(c, 11), cote), margin: px(c, 5), nameMap: [7, 1, 2, 3, 4, 5, 6].map((j) => (j % 2 ? ecrireCycle(j, 'jour_semaine', c.langue, true) : '')) },
      })) as EChartsOption['calendar'],
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ value: [jour, v], color }: { value: [string, number]; color: string }) => bulle(categorie(c, jour, { ...x, champ: { ...x.champ, pas: 'jour' }, forme: 'jour' }), [
          { nom: nomDe(c, mesure), couleur: color, valeur: ecrire(c, v, mesure.champ, { exact: true }) },
          ...enPlus.flatMap((s) => {
            const w = lireEnPlus(d, index, [parJour.get(jour)?.brute], s.k);
            return w === null ? [] : [{ nom: nomDe(c, s.s), valeur: ecrire(c, w, s.s.champ, { exact: true }) }];
          }),
        ]),
      }) as EChartsOption['tooltip'],
      series: annees.map((a, k) => ({
        type: 'heatmap', id: String(k), coordinateSystem: 'calendar', calendarIndex: k, itemStyle: { borderRadius: Math.min(2, cote * 0.15) }, emphasis: { itemStyle: { borderColor: c.couleurs.texte, borderWidth: 1 } },
        data: [...parJour].filter(([j]) => j.startsWith(a)).map(([j, { v, brute }]) => ({ value: [j, v], ...(estRetenue(c, x, brute) ? {} : { itemStyle: { opacity: EFFACE } }) })),
      })) as EChartsOption['series'],
    },
    hauteur: Math.max(c.h, hauteur), points: parJour.size,
    viser: ({ donnee }) => {
      const jour = (donnee as { value?: [string] }).value?.[0];
      return jour ? [{ colonne: x.champ.colonne, pas: 'jour', valeurs: [jour] }] : null;
    },
  };
}
