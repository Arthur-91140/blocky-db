/** Secteurs, treemap, sunburst, entonnoir, radar et jauge. */

import type { EChartsOption, SeriesOption } from 'echarts';
import { AUTRES, cleDe, croiser, nombreDe as enNombre, pasRond, separer } from '@blocky-db/graphiques';
import type { Filtre, Valeur } from '@blocky-db/graphiques';
import {
  EFFACE, POLICE, bulle, cadre, categorie, couleurDe, disposer, ecrire, estRetenue, filtreDe, formatDe, indexDe, infobulle, largeurDe, legende, mesuresDe, nomDe, px, titreDeCase,
} from './contexte.ts';
import type { Contexte, LigneBulle, Trace } from './contexte.ts';
import { indexer, lireEnPlus } from './courbes.ts';
import { ecrireNombre } from './formats.ts';
import { echelle, encreSur, melanger, transparente } from './palette.ts';

const part = (c: Contexte, v: number, total: number) => (total ? ecrireNombre(v / total, { style: 'pourcent' }, c.langue) : '');

export function secteurs(c: Contexte): Trace {
  const { d, g } = c;
  const f = formatDe(c);
  const x = d.dimensions[indexDe(d.dimensions, 'x')]!;
  const multiple = d.dimensions[indexDe(d.dimensions, 'multiples')];
  const mesure = d.mesures.find((m) => m.role === 'y')!;
  // La plus grande part d'abord, sauf si l'ordre a un sens
  const trie = g.tri ? g : { ...g, tri: x.genre === 'texte' ? ({ par: 'y', sens: 'desc' } as const) : ({ par: 'x', sens: 'asc' } as const) };
  const { categories } = croiser(d, trie, { complet: false });
  const noms = categories.map((v) => categorie(c, v, x));
  const couleurs = categories.map((v, k) => (v === AUTRES ? c.couleurs.fil : couleurDe(c, noms[k]!, c.teinteDe(x.champ.colonne, v))));
  const parties = separer(d);
  const { legend, marges } = legende(c, (f.legende ?? 'auto') === 'auto' ? (parties.length > 1 ? noms.map((nom) => ({ nom })) : []) : noms.map((nom) => ({ nom })));
  const { cases, hauteur } = disposer(c, parties.length, marges);
  const enPlus = mesuresDe(d, 'infobulle');
  const index = indexer(d, x, multiple);
  const notes: string[] = [];
  const titres: Record<string, unknown>[] = [];
  const series = parties.map((p, n): SeriesOption => {
    const place = cases[n]!;
    if (multiple) titres.push(titreDeCase(c, categorie(c, p.valeur, multiple), place.x, place.y, place.l));
    const valeurs = croiser(p.donnees, g, { categories }).series[0]?.valeurs ?? [];
    if (valeurs.some((v) => (v ?? 0) < 0)) notes.push(c.textes.graphiques.negatives);
    const total = valeurs.reduce<number>((s, v) => s + Math.max(0, v ?? 0), 0);
    const etroit = place.l < px(c, 300) || place.h < px(c, 170);
    const montrer = f.etiquettes !== 'sans' && (!etroit || f.etiquettes === 'toutes') && parties.length === 1;
    const rayon = Math.min(place.l * (montrer ? 0.3 : 0.47), place.h * (montrer ? 0.4 : 0.47));
    if (f.anneau && rayon > px(c, 46)) {
      titres.push({
        text: ecrire(c, total, mesure.champ, { court: true }), subtext: nomDe(c, mesure), left: place.x + place.l / 2, top: place.y + place.h / 2 - px(c, 20), textAlign: 'center', itemGap: px(c, 2),
        textStyle: { fontSize: px(c, 20), fontWeight: 600, color: c.couleurs.texte, fontFamily: POLICE },
        subtextStyle: { fontSize: px(c, 12), color: c.couleurs.doux, fontFamily: POLICE, width: rayon * 1.1, overflow: 'truncate' },
      });
    }
    return {
      type: 'pie', id: String(n), center: [place.x + place.l / 2, place.y + place.h / 2], radius: [f.anneau ? rayon * 0.62 : 0, rayon], startAngle: 90, padAngle: 0, minShowLabelAngle: 2, avoidLabelOverlap: true,
      itemStyle: { borderColor: c.couleurs.fond, borderWidth: categories.length > 60 ? 0 : px(c, 1.5) }, emphasis: { scale: false, itemStyle: { opacity: 0.85 } },
      label: {
        show: montrer, color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 13), lineHeight: px(c, 16), width: Math.max(px(c, 50), place.l / 2 - rayon - px(c, 26)), overflow: 'truncate',
        formatter: ({ name, value }: { name: string; value: number }) => `${name}\n${part(c, value, total)}`,
      },
      labelLine: { show: montrer, length: px(c, 8), length2: px(c, 8), lineStyle: { color: c.couleurs.ligne } }, labelLayout: { hideOverlap: true },
      data: categories.map((v, k) => ({ name: noms[k]!, value: Math.max(0, valeurs[k] ?? 0), itemStyle: { color: couleurs[k]!, opacity: estRetenue(c, x, v) ? 1 : EFFACE } })).filter((q) => q.value > 0),
      tooltip: {
        formatter: ({ name, value, color }: { name: string; value: number; color: string }) => {
          const v = categories[noms.indexOf(name)];
          const lignes: LigneBulle[] = [{ nom: nomDe(c, mesure), couleur: color, valeur: ecrire(c, value, mesure.champ, { exact: true }), aide: part(c, value, total) }];
          for (const e of enPlus) {
            const w = lireEnPlus(d, index, [v, p.valeur], e.k);
            if (w !== null) lignes.push({ nom: nomDe(c, e.s), valeur: ecrire(c, w, e.s.champ, { exact: true }) });
          }
          return bulle([multiple ? categorie(c, p.valeur, multiple) : '', name].filter(Boolean).join(' · '), lignes);
        },
      },
    } as SeriesOption;
  });
  return {
    option: { ...cadre(c), legend, series, ...(titres.length ? { title: titres as EChartsOption['title'] } : {}), tooltip: infobulle(c, { trigger: 'item' }) as EChartsOption['tooltip'] },
    hauteur, notes: [...new Set(notes)], points: categories.length * parties.length, teintes: noms.map((nom, k) => ({ nom, couleur: couleurs[k]! })),
    viser: ({ serie, donnee }) => {
      const v = categories[noms.indexOf((donnee as { name?: string }).name ?? '')];
      if (v === undefined) return null;
      return [v === AUTRES ? filtreDe(x, categories.filter((y) => y !== AUTRES), true) : filtreDe(x, [v]), ...(multiple ? [filtreDe(multiple, [parties[Number(serie)]!.valeur ?? null])] : [])];
    },
  };
}

// ------------------------------------------------------------------ niveaux emboîtés

interface Branche {
  name: string;
  value: number;
  chemin: Valeur[];
  children?: Branche[];
  itemStyle?: object;
  label?: object;
}

/** Emboîte les niveaux : chaque branche vaut la somme de ce qu'elle contient. */
function ramifier(c: Contexte): Branche[] {
  const { d } = c;
  const niveaux = d.dimensions.filter((s) => s.role === 'x');
  const racine: Branche = { name: '', value: 0, chemin: [], children: [] };
  for (const l of d.lignes) {
    const v = Math.max(0, enNombre(l[d.dimensions.length]) ?? 0);
    if (v === 0) continue;
    let branche = racine;
    niveaux.forEach((s, k) => {
      branche.children ??= [];
      const chemin = [...branche.chemin, l[k]!];
      let suite = branche.children.find((b) => cleDe(b.chemin[k]) === cleDe(l[k]));
      if (!suite) branche.children.push((suite = { name: categorie(c, l[k], s), value: 0, chemin }));
      suite.value += v;
      branche = suite;
    });
  }
  const ranger = (b: Branche[]) => {
    b.sort((x, y) => y.value - x.value);
    for (const q of b) if (q.children) ranger(q.children);
    return b;
  };
  return ranger(racine.children ?? []);
}

/** Une couleur par branche principale, et des nuances pour ce qu'elle contient. */
function colorer(c: Contexte, branches: Branche[]): Branche[] {
  const [x] = c.d.dimensions;
  const seul = c.d.dimensions.filter((s) => s.role === 'x').length === 1;
  const peindre = (b: Branche, base: string, niveau: number, rang: number, freres: number) => {
    const couleur = niveau === 0 ? base : melanger(base, c.couleurs.fond, Math.min(0.55, 0.16 * niveau + (0.3 * rang) / Math.max(1, freres)));
    b.itemStyle = { color: couleur, opacity: estRetenue(c, x, b.chemin[0]) ? 1 : EFFACE };
    b.label = { color: encreSur(couleur) };
    b.children?.forEach((q, k) => peindre(q, base, niveau + 1, k, b.children!.length));
  };
  // Un seul niveau de nombreuses cases : la surface dit déjà tout, une couleur chacune brouillerait la lecture
  branches.forEach((b, k) => peindre(b, seul && branches.length > 8 && !formatDe(c).couleurs?.[b.name] ? couleurDe(c, b.name, 0) : couleurDe(c, b.name, c.teinteDe(x!.champ.colonne, b.chemin[0])), 0, k, branches.length));
  return branches;
}

const teintesDesBranches = (l: Branche[]) => l.map((b) => ({ nom: b.name, couleur: (b.itemStyle as { color: string }).color }));

const viserLaBranche = (c: Contexte, donnee: unknown): Filtre[] | null => {
  const chemin = (donnee as Partial<Branche> | null)?.chemin;
  return Array.isArray(chemin) && chemin.length ? chemin.map((v, k) => filtreDe(c.d.dimensions[k]!, [v])) : null;
};

function bulleDeBranche(c: Contexte, total: number) {
  const mesure = c.d.mesures.find((m) => m.role === 'y')!;
  return ({ data, color, value }: { data: Partial<Branche>; color: string; value: number }) => {
    if (!data?.chemin?.length) return '';
    return bulle(data.chemin.map((v, k) => categorie(c, v, c.d.dimensions[k])).join(' › '), [{ nom: nomDe(c, mesure), couleur: color, valeur: ecrire(c, value, mesure.champ, { exact: true }), aide: part(c, value, total) }]);
  };
}

export function treemap(c: Contexte): Trace {
  const branches = colorer(c, ramifier(c));
  const total = branches.reduce((s, b) => s + b.value, 0);
  const mesure = c.d.mesures.find((m) => m.role === 'y')!;
  const niveaux = c.d.dimensions.filter((s) => s.role === 'x').length;
  return {
    option: {
      ...cadre(c), legend: { show: false }, tooltip: infobulle(c, { trigger: 'item', formatter: bulleDeBranche(c, total) }) as EChartsOption['tooltip'],
      series: [{
        type: 'treemap', id: '0', left: 0, right: 0, top: 0, bottom: 0, roam: false, nodeClick: false, breadcrumb: { show: false }, visibleMin: 0, sort: 'desc', squareRatio: 1,
        label: {
          show: true, fontFamily: POLICE, fontSize: px(c, 13), padding: [px(c, 5), px(c, 7)], position: 'insideTopLeft', overflow: 'truncate',
          formatter: ({ name, value }) => `${name}\n${ecrire(c, Number(value), mesure.champ, { court: true })}`,
        },
        upperLabel: { show: niveaux > 1, height: px(c, 22), fontFamily: POLICE, fontSize: px(c, 12.5), fontWeight: 600, color: c.couleurs.texte, padding: [0, px(c, 6)], formatter: ({ name }: { name: string }) => name },
        levels: [{ itemStyle: { gapWidth: px(c, 2), borderWidth: 0, borderColor: c.couleurs.fond }, upperLabel: { show: false } }, ...Array.from({ length: niveaux }, () => ({ itemStyle: { gapWidth: 1, borderWidth: niveaux > 1 ? px(c, 1) : 0, borderColor: c.couleurs.fond } }))],
        emphasis: { itemStyle: { opacity: 0.86 }, upperLabel: { color: c.couleurs.texte } }, data: branches as never,
      }],
    },
    teintes: teintesDesBranches(branches), points: c.d.lignes.length, viser: ({ donnee }) => viserLaBranche(c, donnee),
  };
}

export function sunburst(c: Contexte): Trace {
  const branches = colorer(c, ramifier(c));
  const total = branches.reduce((s, b) => s + b.value, 0);
  const niveaux = c.d.dimensions.filter((s) => s.role === 'x').length;
  const rayon = Math.min(c.l, c.h) / 2 - px(c, 4);
  return {
    option: {
      ...cadre(c), legend: { show: false }, tooltip: infobulle(c, { trigger: 'item', formatter: bulleDeBranche(c, total) }) as EChartsOption['tooltip'],
      series: [{
        type: 'sunburst', id: '0', radius: [rayon * 0.2, rayon], nodeClick: false, sort: undefined, itemStyle: { borderColor: c.couleurs.fond, borderWidth: px(c, 1) }, emphasis: { focus: 'none', itemStyle: { opacity: 0.86 } },
        label: { fontFamily: POLICE, fontSize: px(c, 12), rotate: 'radial', minAngle: 8, overflow: 'truncate', width: (rayon * 0.8) / niveaux - px(c, 10) }, data: branches as never,
      }],
    },
    teintes: teintesDesBranches(branches), points: c.d.lignes.length, viser: ({ donnee }) => viserLaBranche(c, donnee),
  };
}

// ------------------------------------------------------------------ entonnoir

export function entonnoir(c: Contexte): Trace {
  const { d, g } = c;
  const x = d.dimensions[0]!;
  const mesure = d.mesures.find((m) => m.role === 'y')!;
  const cr = croiser(d, g.tri ? g : { ...g, tri: { par: 'y', sens: 'desc' } }, { complet: false });
  const valeurs = cr.series[0]?.valeurs ?? [];
  const etapes = cr.categories.map((v, k) => ({ v, nom: categorie(c, v, x), n: Math.max(0, valeurs[k] ?? 0) }));
  const base = couleurDe(c, nomDe(c, mesure), 0);
  // Des étapes se suivent : une seule teinte, de la plus marquée à la plus claire
  const nuances = etapes.map((_, k) => melanger(base, c.couleurs.fond, etapes.length > 1 ? (0.55 * k) / (etapes.length - 1) : 0));
  const premiere = etapes[0]?.n ?? 0;
  const ecrite = (k: number) => `${etapes[k]!.nom}  ${ecrire(c, etapes[k]!.n, mesure.champ, { court: true })}${k ? `  (${part(c, etapes[k]!.n, premiere)})` : ''}`;
  const place = Math.max(0, ...etapes.map((_, k) => largeurDe(ecrite(k), px(c, 13)))) + px(c, 26);
  const [grand, etroit] = [etapes.reduce((m, e) => Math.max(m, e.n), 0), place > c.l * 0.45];
  return {
    option: {
      ...cadre(c), legend: { show: false },
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ dataIndex }: { dataIndex: number }) => {
          const [e, avant] = [etapes[dataIndex]!, etapes[dataIndex - 1]];
          return bulle(e.nom, [
            { nom: nomDe(c, mesure), couleur: nuances[dataIndex]!, valeur: ecrire(c, e.n, mesure.champ, { exact: true }) },
            ...(avant ? [{ nom: c.textes.graphiques.entonnoir.premiere, valeur: part(c, e.n, premiere) }, { nom: c.textes.graphiques.entonnoir.precedente, valeur: part(c, e.n, avant.n) }] : []),
          ]);
        },
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'funnel', id: '0', sort: 'none', left: etroit ? 0 : place, right: etroit ? 0 : px(c, 20), top: px(c, 6), bottom: px(c, 6), min: 0, max: grand || 1, minSize: '2%', gap: px(c, 2),
        itemStyle: { borderWidth: 0 }, emphasis: { itemStyle: { opacity: 0.86 } },
        label: {
          show: true, position: etroit ? 'inside' : 'left', fontFamily: POLICE, fontSize: px(c, 13), color: etroit ? undefined : c.couleurs.texte,
          formatter: ({ dataIndex }: { dataIndex: number }) => ecrite(dataIndex),
        },
        labelLine: { show: !etroit, length: px(c, 10), lineStyle: { color: c.couleurs.ligne } },
        data: etapes.map((e, k) => ({ name: e.nom, value: e.n, itemStyle: { color: formatDe(c).couleurs?.[e.nom] ?? nuances[k]!, opacity: estRetenue(c, x, e.v) ? 1 : EFFACE }, ...(etroit ? { label: { color: encreSur(nuances[k]!) } } : {}) })),
      }] as SeriesOption[],
    },
    teintes: etapes.map((e, k) => ({ nom: e.nom, couleur: nuances[k]! })), points: etapes.length, viser: ({ rang }) => (etapes[rang] ? [filtreDe(x, [etapes[rang].v])] : null),
  };
}

// ------------------------------------------------------------------ radar et jauge

export function radar(c: Contexte): Trace {
  const { d, g } = c;
  const x = d.dimensions[indexDe(d.dimensions, 'x')]!;
  const separe = d.dimensions[indexDe(d.dimensions, 'serie')];
  const cr = croiser(d, g, { complet: true });
  const mesures = mesuresDe(d, 'y');
  const axes = cr.categories.map((v) => categorie(c, v, x));
  const series = cr.series.map((s, k) => {
    const mesure = d.mesures[s.mesure]!;
    const nom = separe ? categorie(c, s.valeur, separe) + (mesures.length > 1 ? ` · ${nomDe(c, mesure)}` : '') : nomDe(c, mesure);
    return { nom, mesure, valeurs: s.valeurs, couleur: couleurDe(c, nom, separe && mesures.length === 1 ? c.teinteDe(separe.champ.colonne, s.valeur) : k), retenue: estRetenue(c, separe, s.valeur) };
  });
  const { legend, marges } = legende(c, series.length > 1 ? series.map(({ nom }) => ({ nom })) : []);
  const [petit, grand] = [Math.min(0, ...series.flatMap((s) => s.valeurs.map((v) => v ?? 0))), Math.max(...series.flatMap((s) => s.valeurs.map((v) => v ?? 0)), 0)];
  const [l, h] = [c.l - marges.gauche - marges.droite, c.h - marges.haut - marges.bas];
  return {
    option: {
      ...cadre(c), legend,
      radar: {
        center: [marges.gauche + l / 2, marges.haut + h / 2], radius: Math.max(10, Math.min(l * 0.34, h / 2 - px(c, 24))), splitNumber: 4, shape: 'polygon',
        indicator: axes.map((name) => ({ name, max: grand > 0 ? pasRond(grand) : 1, min: petit < 0 ? -pasRond(-petit) : 0 })),
        axisName: { color: c.couleurs.doux, fontSize: px(c, 12.5), fontFamily: POLICE, width: l * 0.2, overflow: 'truncate' }, axisNameGap: px(c, 8),
        axisLine: { lineStyle: { color: c.couleurs.douce } }, splitLine: { lineStyle: { color: c.couleurs.douce } }, splitArea: { show: false },
      },
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ dataIndex }: { dataIndex: number }) => {
          const s = series[dataIndex]!;
          return bulle(s.nom, axes.map((nom, k) => ({ nom, valeur: s.valeurs[k] === null || s.valeurs[k] === undefined ? '–' : ecrire(c, s.valeurs[k], s.mesure.champ, { exact: true }) })).slice(0, 24));
        },
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'radar', id: '0', symbol: 'circle', symbolSize: px(c, 7), emphasis: { focus: 'self' },
        data: series.map((s) => ({
          name: s.nom, value: s.valeurs.map((v) => v ?? 0), lineStyle: { color: s.couleur, width: px(c, 2), opacity: s.retenue ? 1 : EFFACE }, itemStyle: { color: s.couleur, opacity: s.retenue ? 1 : EFFACE, borderColor: c.couleurs.fond, borderWidth: px(c, 1.5) },
          areaStyle: { color: transparente(s.couleur, s.retenue ? 0.1 : 0.03) },
        })),
      }],
    },
    teintes: series.map(({ nom, couleur }) => ({ nom, couleur })), points: axes.length * series.length, viser: ({ rang }) => (separe && cr.series[rang] ? [filtreDe(separe, [cr.series[rang].valeur ?? null])] : null),
  };
}

/** Haut de la jauge quand on n'en a pas donné : un nombre rond qui laisse de la place à la valeur et à l'objectif. */
export const hautDeJauge = (valeur: number, objectif: number | undefined): number => {
  const grand = Math.max(valeur, objectif ?? 0);
  return grand > 0 ? pasRond(grand * 1.02) : 1;
};

export function jauge(c: Contexte): Trace {
  const f = formatDe(c);
  const mesure = c.d.mesures[0]!;
  const v = enNombre(c.d.lignes[0]?.[0]);
  const [de, a] = [f.de ?? 0, f.a ?? hautDeJauge(v ?? 0, f.objectif)];
  const couleur = couleurDe(c, nomDe(c, mesure), 0);
  // Les bornes s'écrivent sous chaque bout de l'arc, qu'elles ne doivent pas faire sortir du cadre
  const bornes = Math.max(...[de, a].map((n) => largeurDe(ecrire(c, n, mesure.champ, { court: true }), px(c, 12))));
  const rayon = Math.max(1, Math.min(c.l / 2 - px(c, 8), (c.l - bornes - px(c, 6)) / 2 / Math.cos(Math.PI / 9), c.h * 0.62));
  const epais = Math.max(px(c, 10), rayon * 0.17);
  const angle = f.objectif === undefined || a === de ? null : 200 - (220 * Math.min(1, Math.max(0, (f.objectif - de) / (a - de))));
  const centre: [number, number] = [c.l / 2, c.h * 0.62];
  const point = (r: number) => [centre[0] + r * Math.cos((angle! * Math.PI) / 180), centre[1] - r * Math.sin((angle! * Math.PI) / 180)];
  const [t1, t2] = angle === null ? [[0, 0], [0, 0]] : [point(rayon - epais - px(c, 3)), point(rayon + px(c, 4))];
  return {
    option: {
      ...cadre(c), legend: { show: false }, tooltip: { show: false },
      ...(angle === null ? {} : { graphic: [{ type: 'line', shape: { x1: t1![0], y1: t1![1], x2: t2![0], y2: t2![1] }, style: { stroke: c.couleurs.texte, lineWidth: px(c, 2.5) }, silent: true, z: 10 }] as EChartsOption['graphic'] }),
      series: [{
        type: 'gauge', id: '0', center: centre, radius: rayon, startAngle: 200, endAngle: -20, min: de, max: a, pointer: { show: false }, splitLine: { show: false }, axisTick: { show: false }, anchor: { show: false },
        progress: { show: v !== null, width: epais, roundCap: false, itemStyle: { color: couleur } }, axisLine: { lineStyle: { width: epais, color: [[1, echelle(couleur, c.couleurs)[1]!]] } },
        axisLabel: { distance: -epais - px(c, 18), color: c.couleurs.doux, fontFamily: POLICE, fontSize: px(c, 12), formatter: (n: number) => (n === de || n === a ? ecrire(c, n, mesure.champ, { court: true }) : '') }, splitNumber: 1,
        title: { show: true, offsetCenter: [0, '34%'], color: c.couleurs.doux, fontFamily: POLICE, fontSize: px(c, 13), width: rayon * 1.6, overflow: 'truncate' },
        detail: { offsetCenter: [0, '-2%'], color: c.couleurs.texte, fontFamily: POLICE, fontWeight: 600, fontSize: Math.min(px(c, 38), rayon * 0.34), formatter: () => (v === null ? '–' : ecrire(c, v, mesure.champ)) },
        data: [{ value: v ?? de, name: f.objectif === undefined ? (nomDe(c, mesure) === c.titre ? '' : nomDe(c, mesure)) : `${c.textes.graphiques.objectif} ${ecrire(c, f.objectif, mesure.champ, { court: true })}` }],
      }],
    },
    points: 1, notes: v !== null && (v > a || v < de) ? [c.textes.graphiques.horsJauge] : [],
  };
}

