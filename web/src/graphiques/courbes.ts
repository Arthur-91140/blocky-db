/** Barres, lignes et aires, seules, combinées, empilées ou répétées en petits multiples. */

import type { EChartsOption, SeriesOption } from 'echarts';
import { AUTRES, cleDe, comparer, croiser, ecrireInstant, estCycle, instantDe, nombreDe as enNombre, separer, suivante } from '@blocky-db/graphiques';
import type { Croisement, Donnees, Filtre, Pas, Periode, Sortie, Tranche, Valeur } from '@blocky-db/graphiques';
import {
  EFFACE, POLICE, axeDeValeurs, bulle, cadre, categorie, couleurDe, borneRonde, disposer, ecrire, estRetenue, filtreDe, formatDe, habiller, indexDe, infobulle, largeurDe, legende,
  mesuresDe, nomDe, px, ranger, titreDeCase,
} from './contexte.ts';
import type { Contexte, LigneBulle, Trace, Vise } from './contexte.ts';
import { ecrireCycle, ecrireDate, ecrirePeriodes, ecrireRepere } from './formats.ts';
import { encreSur, transparente } from './palette.ts';
import { analyser, horizon } from './reperes.ts';
import type { Suite } from './reperes.ts';

interface Suivie {
  id: string;
  nom: string;
  couleur: string;
  trace: 'barres' | 'ligne' | 'aire';
  valeur: Valeur | undefined;
  /** Mesure, et son rang parmi celles du graphique. */
  s: Sortie;
  k: number;
  axe: number;
}

/** Chaque série du graphique : une par valeur de la dimension qui les sépare, et par mesure. */
function suivre(c: Contexte, valeurs: readonly (Valeur | undefined)[]): Suivie[] {
  const { d, g } = c;
  const separe = d.dimensions[indexDe(d.dimensions, 'serie')];
  const mesures = mesuresDe(d, 'y');
  const defaut = ({ barres: 'barres', lignes: 'ligne', aires: 'aire' } as const)[g.type as 'barres' | 'lignes' | 'aires'];
  return valeurs.flatMap((valeur) =>
    mesures.map(({ s, k }, rang): Suivie => {
      const nom = separe ? categorie(c, valeur, separe) + (mesures.length > 1 ? ` · ${nomDe(c, s)}` : '') : nomDe(c, s);
      const teinte = separe ? c.teinteDe(separe.champ.colonne, valeur) * (mesures.length > 1 ? mesures.length : 1) + (mesures.length > 1 ? rang : 0) : rang;
      return { id: `${separe ? cleDe(valeur) : ''}\u0000${k}`, nom, couleur: couleurDe(c, nom, teinte), trace: s.champ.trace ?? defaut, valeur, s, k, axe: s.champ.droite ? 1 : 0 };
    }),
  );
}

/** Aspect d'une série, selon son tracé. */
function aspect(c: Contexte, s: Suivie, { empilee, points, seule }: { empilee: boolean; points: number; seule: boolean }): Record<string, unknown> {
  const f = formatDe(c);
  const separe = c.d.dimensions[indexDe(c.d.dimensions, 'serie')];
  const opacite = estRetenue(c, separe, s.valeur) ? 1 : EFFACE;
  if (s.trace === 'barres') {
    return {
      type: 'bar', barMaxWidth: px(c, 28), barCategoryGap: '28%', barGap: '8%',
      itemStyle: { color: s.couleur, opacity: opacite, ...(empilee ? { borderColor: c.couleurs.fond, borderWidth: points > 120 ? 0 : 1 } : {}) },
      emphasis: { disabled: points > 2000, focus: 'none', itemStyle: { opacity: Math.max(0.85, opacite * 0.85) } },
    };
  }
  const marques = f.marques ?? points <= 12;
  return {
    type: 'line', symbol: 'circle', symbolSize: px(c, 8), showSymbol: marques, showAllSymbol: marques ? true : 'auto',
    ...(f.courbe === 'lisse' ? { smooth: 0.35, smoothMonotone: 'x' } : f.courbe === 'escalier' ? { step: 'middle' } : {}),
    lineStyle: { width: px(c, 2), color: s.couleur, opacity: opacite, cap: 'round', join: 'round' },
    itemStyle: { color: s.couleur, opacity: opacite, borderColor: c.couleurs.fond, borderWidth: px(c, 1.5) },
    ...(s.trace === 'aire' ? { areaStyle: { color: s.couleur, opacity: (empilee ? 0.5 : seule ? 0.16 : 0.1) * opacite } } : {}),
    emphasis: { disabled: points > 2000, focus: 'none', lineStyle: { width: px(c, 2) } },
  };
}

// ------------------------------------------------------------------ axe de catégories

/** Écrit chaque catégorie sous l'axe. Une suite de mois n'en montre que ce qui tient, calé sur le calendrier. */
function etiqueter(c: Contexte, categories: readonly Valeur[], x: Sortie | undefined, large: number): (rang: number) => string {
  const pas: Pas | undefined = x?.champ.pas;
  if (x && pas && !estCycle(pas) && x.genre === 'date') {
    const reperes = ecrirePeriodes(categories.map((v) => (typeof v === 'string' ? instantDe(v) : null)), pas, (large * categories.length) / px(c, pas === 'jour' || pas === 'semaine' ? 58 : 46), c.langue);
    return (k) => reperes.get(k) ?? (typeof categories[k] === 'string' ? '' : categorie(c, categories[k], x));
  }
  if (estCycle(pas)) return (k) => (typeof categories[k] === 'number' ? ecrireCycle(categories[k], pas, c.langue, large < px(c, 60)) : categorie(c, categories[k], x));
  return (k) => categorie(c, categories[k], x);
}

function prolonger(categories: Valeur[], x: Sortie, combien: number): Valeur[] {
  const dernier = categories.findLast((v) => typeof v === 'string');
  const t = typeof dernier === 'string' ? instantDe(dernier) : null;
  if (!combien || t === null || !x.champ.pas || estCycle(x.champ.pas)) return categories;
  return [...categories, ...Array.from({ length: combien }, (_, k) => ecrireInstant(suivante(t, x.champ.pas as Periode, k + 1), x.forme ?? 'jour'))];
}

const absence = (c: Contexte, s: Sortie): 'zero' | 'trou' | 'relie' => {
  const voulue = formatDe(c).manques ?? 'auto';
  if (voulue !== 'auto') return voulue;
  // Aucune ligne ce mois-là : le compte vaut zéro, mais la moyenne n'existe pas
  return s.calcul === 'compte' || s.calcul === 'distincts' || s.calcul === 'somme' ? 'zero' : 'trou';
};

function parCategories(c: Contexte): Trace {
  const { g, d } = c;
  const f = formatDe(c);
  const x = d.dimensions[indexDe(d.dimensions, 'x')];
  const separe = d.dimensions[indexDe(d.dimensions, 'serie')];
  const multiple = d.dimensions[indexDe(d.dimensions, 'multiples')];
  const parties = separer(d);

  // Toutes les cases partagent les mêmes catégories et les mêmes séries, dans le même ordre
  const ensemble = croiser(d, g);
  let categories = ensemble.categories;
  if (c.fenetre) {
    const cles = categories.map(cleDe);
    const [de, a] = c.fenetre.map((k) => cles.indexOf(k)) as [number, number];
    if (de >= 0 && a >= 0) categories = categories.slice(Math.min(de, a), Math.max(de, a) + 1);
  }
  const lues = categories.length;
  // Des noms trop longs pour tenir sous leurs barres se lisent mieux à leur gauche
  const alAise = () => ranger(c, categories.map((v) => categorie(c, v, x)), (c.l * 0.92) / Math.max(1, categories.length)).rotate === 0;
  const couche = g.type === 'barres' && !d.mesures.some((m) => m.champ.trace && m.champ.trace !== 'barres') && (f.couche ?? (x?.genre === 'texte' && !multiple && !alAise()));
  const avenir = x && !c.fenetre ? prolonger(categories, x, horizon(g.reperes)) : categories;
  const valeurs = separe ? [...new Map(ensemble.series.map((s) => [cleDe(s.valeur), s.valeur])).values()] : [undefined];
  const suivies = suivre(c, valeurs);

  const empilement = f.empilement ?? (g.type === 'aires' && suivies.length > 1 ? 'empile' : 'cote');
  const empilee = empilement !== 'cote' && suivies.length > 1;
  const enPart = empilement === 'pourcent' && suivies.length > 1;
  const points = categories.length * suivies.length * parties.length;

  const noms = suivies.map((s) => ({ nom: s.nom, ligne: s.trace !== 'barres' }));
  const { legend, marges } = legende(c, suivies.length > 1 ? noms : []);
  const seule = suivies.length === 1;
  const uneMesure = new Set(suivies.map((s) => s.k)).size === 1;
  const nomY = f.axeY?.titre ?? (uneMesure && !couche && !enPart ? nomDe(c, suivies[0]!.s) : '');
  const nomX = f.axeX?.titre ?? '';
  const deuxAxes = suivies.some((s) => s.axe === 1);
  if (parties.length === 1 && nomY && !f.axeY?.cache) marges.haut += px(c, 18);
  const { cases, hauteur } = disposer(c, parties.length, marges);

  const croisees: Croisement[] = parties.map((p) => croiser(p.donnees, g, { categories }));
  const lire = (cr: Croisement, s: Suivie): (number | null)[] => {
    const suite = cr.series.find((y) => cleDe(y.valeur) === cleDe(s.valeur) && y.mesure === s.k)?.valeurs ?? categories.map(() => null);
    const zero = empilee || (absence(c, s.s) === 'zero' && x?.champ.pas !== undefined);
    return zero ? suite.map((v) => v ?? 0) : suite;
  };
  const totaux = croisees.map((cr) => categories.map((_, k) => suivies.reduce((t, s) => t + Math.abs(lire(cr, s)[k] ?? 0), 0)));

  // Une même échelle pour toutes les cases, sinon deux barres de même taille ne diraient pas la même chose
  const bornes = (axe: number): { min?: number; max?: number } => {
    if (parties.length < 2 || f.echellesLibres || enPart) return {};
    let [bas, haut] = [0, 0];
    croisees.forEach((cr) => {
      const suites = suivies.filter((s) => s.axe === axe).map((s) => lire(cr, s));
      categories.forEach((_, k) => {
        const v = suites.map((y) => y[k] ?? 0);
        haut = Math.max(haut, empilee ? v.reduce((t, y) => t + Math.max(0, y), 0) : Math.max(0, ...v));
        bas = Math.min(bas, empilee ? v.reduce((t, y) => t + Math.min(0, y), 0) : Math.min(0, ...v));
      });
    });
    return { ...(bas < 0 ? { min: borneRonde(bas) } : {}), max: borneRonde(haut) };
  };
  const minimums = suivies.filter((s) => s.trace === 'ligne' && !empilee).flatMap((s) => croisees.map((cr) => lire(cr, s))).flat().filter((v) => v !== null);
  const [petit, grand] = [Math.min(...minimums), Math.max(...minimums)];
  // Une ligne qui varie peu serait plate si l'axe partait de zéro ; une barre, elle, doit toujours en partir
  const depuisZero = empilee || suivies.some((s) => s.trace !== 'ligne') || !(petit > 0 && petit / grand > 0.5);

  // Une demi-ligne n'existe pas : un axe qui compte avance d'une unité au moins
  const entiers = (axe: number) => !enPart && suivies.filter((s) => s.axe === axe).every((s) => s.s.calcul === 'compte' || s.s.calcul === 'distincts');
  const grilles: NonNullable<EChartsOption['grid']> = [];
  const [axesX, axesY]: [Record<string, unknown>[], Record<string, unknown>[]] = [[], []];
  const series: SeriesOption[] = [];
  const zoom: Record<string, unknown>[] = [];
  const titres: Record<string, unknown>[] = [];
  const notes: string[] = [];

  parties.forEach((p, n) => {
    const place = cases[n]!;
    if (multiple) titres.push(titreDeCase(c, categorie(c, p.valeur, multiple), place.x, place.y, place.l));
    const pasBande = couche ? place.h / avenir.length : place.l / avenir.length;
    // Trop de barres pour la place : on en montre une partie, et un curseur fait défiler les autres
    const bandeMin = couche ? px(c, 17) : suivies.some((s) => s.trace === 'barres') ? px(c, Math.min(40, 9 * (empilee ? 1 : suivies.filter((s) => s.trace === 'barres').length))) : 0;
    const defile = !c.fige && bandeMin > 0 && pasBande < bandeMin * 0.8 && avenir.length > 12;
    const curseur = defile ? px(c, couche ? 14 : 18) : 0;
    const cr = croisees[n]!;
    const etiquettes = f.etiquettes ?? 'auto';
    const chiffrer = etiquettes === 'toutes' || (etiquettes === 'auto' && seule && suivies[0]!.trace === 'barres' && categories.length <= 14 && !multiple && pasBande >= px(c, couche ? 15 : 30));
    // La plus longue barre touche parfois le bord : la valeur écrite à son bout a besoin de place
    const bout = couche && chiffrer && !empilee && categories.length <= 200
      ? Math.max(0, ...suivies.flatMap((s) => lire(cr, s).map((v) => (v === null ? 0 : largeurDe(ecrire(c, v, s.s.champ, { court: true }), px(c, 12)) + px(c, 6)))))
      : 0;
    // Debout, elle toucherait le nom de l'axe : ils ont chacun leur ligne
    const dessus = !couche && chiffrer && !empilee && nomY ? px(c, 14) : 0;
    (grilles as Record<string, unknown>[]).push({
      left: place.x, top: place.y + dessus, width: place.l - (couche ? curseur + bout : 0), height: place.h - dessus - (couche ? 0 : curseur), outerBoundsMode: 'same', outerBoundsContain: 'all',
      outerBoundsClampWidth: '35%', outerBoundsClampHeight: '35%',
    });
    const etiquette = etiqueter(c, avenir, x, pasBande);
    const visibles = Math.max(6, Math.floor((couche ? place.h : place.l) / (bandeMin || 1)));
    const axeCategories = {
      ...habiller(c, f.axeX, false), type: 'category', gridIndex: n, data: avenir.map((v) => cleDe(v)), boundaryGap: true,
      ...(couche ? { inverse: !f.axeX?.inverse } : {}),
      axisLabel: {
        ...habiller(c, f.axeX, false).axisLabel, formatter: (_: string, k: number) => etiquette(k), lineHeight: px(c, 15),
        ...(couche ? { interval: 0, align: 'right', width: Math.min(place.l * 0.34, px(c, 240)), overflow: 'truncate' } : {}),
        ...(!couche && !x?.champ.pas ? ranger(c, avenir.map((_, k) => etiquette(k)), defile ? place.l / visibles : pasBande) : {}),
        // Les repères de temps sont déjà choisis : ECharts n'a plus à en retirer
        ...(x?.champ.pas && !estCycle(x.champ.pas) && !couche ? { interval: 0, hideOverlap: false } : {}),
      },
      ...(nomX ? { name: nomX, nameLocation: 'middle', nameGap: px(c, 10), nameTextStyle: { color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE } } : {}),
    };
    const premierDe = (axe: number) => suivies.find((s) => s.axe === axe)?.s.champ;
    const axe = (rang: number) => {
      const a = rang ? f.axeDroite : f.axeY;
      const nom = rang ? (a?.titre ?? '') : nomY;
      return {
        ...axeDeValeurs(c, a, premierDe(rang), { depuisZero, longueur: couche ? place.l * 0.8 : place.h }), gridIndex: n, ...(entiers(rang) ? { minInterval: 1 } : {}), ...(a?.min === undefined && a?.max === undefined ? bornes(rang) : {}),
        ...(enPart ? { max: 100, interval: 25, axisLabel: { ...axeDeValeurs(c, a, undefined).axisLabel, formatter: (v: number) => `${v}\u00a0%` } } : {}),
        ...(rang ? { splitLine: { show: false }, position: 'right' } : {}),
        ...(nom && (!multiple || a?.titre)
          ? { name: nom, nameLocation: couche ? 'middle' : 'end', nameGap: px(c, 10) + dessus, nameTextStyle: { color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE, align: couche ? 'center' : rang ? 'right' : 'left' } }
          : {}),
      };
    };
    const [premierX, premierY] = [axesX.length, axesY.length];
    if (couche) {
      axesY.push(axeCategories);
      axesX.push(axe(0), ...(deuxAxes ? [axe(1)] : []));
    } else {
      axesX.push(axeCategories);
      axesY.push(axe(0), ...(deuxAxes ? [axe(1)] : []));
    }
    const surAxes = (rang: number) => (couche ? { xAxisIndex: premierX + rang, yAxisIndex: premierY } : { xAxisIndex: premierX, yAxisIndex: premierY + rang });
    if (defile) {
      zoom.push({
        type: 'slider', ...(couche ? { yAxisIndex: premierY, right: marges.droite, top: place.y, height: place.h, width: px(c, 8) } : { xAxisIndex: premierX, left: place.x, width: place.l, top: place.y + place.h - px(c, 10), height: px(c, 8) }),
        startValue: 0, endValue: Math.min(avenir.length, visibles) - 1, brushSelect: false, showDetail: false, showDataShadow: false, borderColor: 'transparent', backgroundColor: c.couleurs.douce,
        fillerColor: c.couleurs.fil, handleSize: 0, moveHandleSize: 0, zoomLock: true, filterMode: 'none',
      }, { type: 'inside', ...(couche ? { yAxisIndex: premierY } : { xAxisIndex: premierX }), zoomOnMouseWheel: false, moveOnMouseWheel: true, moveOnMouseMove: false, filterMode: 'none' });
    }

    const suites: Suite[] = [];
    for (const s of suivies) {
      const brutes = lire(cr, s);
      const montrees = enPart ? brutes.map((v, k) => (v === null || !totaux[n]![k] ? null : (v / totaux[n]![k]!) * 100)) : brutes;
      const dedans = empilee && s.trace === 'barres';
      series.push({
        id: `${n}\u0001${s.id}`, name: s.nom, ...surAxes(s.axe), ...aspect(c, s, { empilee, points, seule }), connectNulls: absence(c, s.s) === 'relie',
        ...(empilee ? { stack: `${n}:${s.axe}:${s.trace === 'barres' ? 'b' : 'l'}` } : {}),
        data: montrees.map((v, k) => {
          const retenue = estRetenue(c, x, categories[k]);
          const nomme = seule && !separe ? f.couleurs?.[categorie(c, categories[k], x)] : undefined;
          if (s.trace !== 'barres') return v;
          const coins = empilee ? 0 : couche ? ((v ?? 0) < 0 ? [px(c, 3), 0, 0, px(c, 3)] : [0, px(c, 3), px(c, 3), 0]) : (v ?? 0) < 0 ? [0, 0, px(c, 3), px(c, 3)] : [px(c, 3), px(c, 3), 0, 0];
          return points > 4000 ? v : { value: v, itemStyle: { borderRadius: coins, ...(retenue ? {} : { opacity: EFFACE }), ...(nomme ? { color: nomme } : {}) } };
        }),
        label: {
          show: chiffrer, position: dedans ? 'inside' : couche ? 'right' : 'top', distance: px(c, 4), fontFamily: POLICE, fontSize: px(c, 12), color: dedans ? encreSur(s.couleur) : c.couleurs.texte,
          formatter: ({ dataIndex }: { dataIndex: number }) => {
            const v = brutes[dataIndex];
            if (v === null || v === undefined || (dedans && v === 0)) return '';
            return enPart ? `${Math.round(montrees[dataIndex]!)}\u00a0%` : ecrire(c, v, s.s.champ, { court: true });
          },
        },
        labelLayout: { hideOverlap: true },
        ...(s.trace === 'barres' && points > 4000 ? { large: true } : {}),
      } as SeriesOption);
      if (!empilee) suites.push({ nom: s.nom, couleur: s.couleur, axe: s.axe, valeurs: montrees, abscisses: categories.map((_, k) => k) });
    }
    // Empilées, les séries s'analysent ensemble : la moyenne d'un morceau suspendu ne voudrait rien dire
    if (empilee && !enPart) {
      suites.push({ nom: c.textes.graphiques.total, couleur: c.couleurs.doux, axe: 0, valeurs: categories.map((_, k) => suivies.reduce((t, s) => t + (lire(cr, s)[k] ?? 0), 0)), abscisses: categories.map((_, k) => k) });
    }
    const a = analyser(c, suites, { axes: surAxes, couche, placer: (v) => v, suite: avenir.slice(lues).map((_, k) => lues + k) });
    series.push(...a.series);
    if (n === 0) notes.push(...a.notes);
  });

  const parPoint = indexer(d, x, separe, multiple);
  const enPlus = mesuresDe(d, 'infobulle');
  const decrire = (n: number, k: number): HTMLElement | string => {
    const v = avenir[k];
    if (k >= lues || v === undefined) return '';
    const cr = croisees[n]!;
    const lignes: LigneBulle[] = [];
    const total = totaux[n]![k]!;
    for (const s of empilee && !couche ? suivies.toReversed() : suivies) {
      const y = lire(cr, s)[k];
      if (y === null || y === undefined || (separe && suivies.length > 8 && y === 0)) continue;
      lignes.push({ nom: s.nom, couleur: s.couleur, valeur: ecrire(c, y, s.s.champ, { exact: true }), ...(empilee && total ? { aide: `${Math.round((Math.abs(y) / total) * 1000) / 10}\u00a0%`.replace('.', c.langue === 'fr' ? ',' : '.') } : {}) });
      for (const e of enPlus) {
        const w = lireEnPlus(d, parPoint, [v, s.valeur, parties[n]!.valeur], e.k);
        if (w !== null) lignes.push({ nom: nomDe(c, e.s), valeur: ecrire(c, w, e.s.champ, { exact: true }) });
      }
    }
    if (empilee && lignes.length > 1) lignes.push({ nom: c.textes.graphiques.total, valeur: ecrire(c, total, suivies[0]!.s.champ, { exact: true }) });
    return bulle([multiple ? categorie(c, parties[n]!.valeur, multiple) : '', categorie(c, v, x)].filter(Boolean).join(' · '), lignes);
  };

  return {
    option: {
      ...cadre(c), legend, grid: grilles, xAxis: axesX as EChartsOption['xAxis'], yAxis: axesY as EChartsOption['yAxis'], series, ...(titres.length ? { title: titres as EChartsOption['title'] } : {}),
      ...(zoom.length ? { dataZoom: zoom as EChartsOption['dataZoom'] } : {}),
      tooltip: infobulle(c, {
        trigger: 'axis',
        axisPointer: { type: suivies.some((s) => s.trace === 'barres') ? 'shadow' : 'line', shadowStyle: { color: transparente(c.couleurs.fil, 0.1) }, lineStyle: { color: c.couleurs.fil, width: 1, type: 'solid' }, label: { show: false } },
        // Chaque case a son axe de catégories : son rang dit laquelle on survole
        formatter: (p: { dataIndex: number; axisIndex: number }[]) => (p[0] ? decrire(p[0].axisIndex, p[0].dataIndex) : ''),
      }) as EChartsOption['tooltip'],
    },
    hauteur, notes, points, teintes: suivies.map(({ nom, couleur }) => ({ nom, couleur })),
    zones: { [couche ? 'y' : 'x']: { genre: 'categories', cles: categories.map(cleDe) } },
    viser: ({ serie, rang }: Vise) => {
      const [n, id] = serie.split('\u0001') as [string, string | undefined];
      const s = suivies.find((y) => y.id === id);
      const v = categories[rang];
      if (!s || v === undefined) return null;
      return [
        ...(x ? [v === AUTRES ? filtreDe(x, categories.filter((y) => y !== AUTRES), true) : filtreDe(x, [v])] : []),
        ...(separe ? [filtreDe(separe, [s.valeur ?? null])] : []), ...(multiple ? [filtreDe(multiple, [parties[Number(n)]!.valeur ?? null])] : []),
      ];
    },
  };
}

/** Rang de la ligne de données derrière chaque point, pour y lire ce que le graphique ne dessine pas. */
export function indexer(d: Donnees, ...sorties: (Sortie | undefined)[]): Map<string, number> {
  const rangs = sorties.map((s) => (s ? d.dimensions.indexOf(s) : -1));
  return new Map(d.lignes.map((l, k) => [rangs.map((r) => cleDe(r < 0 ? undefined : l[r])).join('\u0000'), k]));
}

export function lireEnPlus(d: Donnees, index: Map<string, number>, cles: (Valeur | undefined)[], k: number): number | null {
  const l = d.lignes[index.get(cles.map(cleDe).join('\u0000')) ?? -1];
  return l ? enNombre(l[d.dimensions.length + k]) : null;
}

// ------------------------------------------------------------------ axe continu

/** Position d'une valeur sur un axe continu. */
const placerSur = (s: Sortie) => (v: Valeur | undefined): number | null => (s.genre === 'date' ? (typeof v === 'string' ? instantDe(v) : null) : enNombre(v));

export function axeContinu(c: Contexte, s: Sortie, depuisZero = false) {
  const f = formatDe(c);
  if (s.genre !== 'date') return { ...axeDeValeurs(c, f.axeX, s.champ, { depuisZero, longueur: c.l * 0.7 }), axisLine: { show: true, lineStyle: { color: c.couleurs.ligne, width: 1 } }, splitLine: { show: false } };
  return {
    ...habiller(c, f.axeX, false), type: 'time' as const, splitNumber: Math.max(2, Math.round(c.l / px(c, 110))),
    axisLabel: { ...habiller(c, f.axeX, false).axisLabel, formatter: (t: number) => ecrireRepere(t, c.langue) },
  };
}

/** Une courbe point par point, à sa vraie place dans le temps. */
function enContinu(c: Contexte): Trace {
  const { d, g } = c;
  const f = formatDe(c);
  const kx = indexDe(d.dimensions, 'x');
  const x = d.dimensions[kx]!;
  const ks = indexDe(d.dimensions, 'serie');
  const separe = d.dimensions[ks];
  const multiple = d.dimensions[indexDe(d.dimensions, 'multiples')];
  const position = placerSur(x);
  const parties = separer(d);
  const valeurs: (Valeur | undefined)[] = separe ? [...new Map(d.lignes.map((l) => [cleDe(l[ks]), l[ks]!])).values()].sort(comparer) : [undefined];
  const suivies = suivre(c, valeurs);
  const { legend, marges } = legende(c, suivies.length > 1 ? suivies.map((s) => ({ nom: s.nom, ligne: true })) : []);
  const seule = suivies.length === 1;
  const nomY = f.axeY?.titre ?? (new Set(suivies.map((s) => s.k)).size === 1 ? nomDe(c, suivies[0]!.s) : '');
  if (parties.length === 1 && nomY) marges.haut += px(c, 18);
  const { cases, hauteur } = disposer(c, parties.length, marges);
  const deuxAxes = suivies.some((s) => s.axe === 1);
  const n0 = d.dimensions.length;

  const parPartie = parties.map((p) => {
    const suites = new Map(suivies.map((s) => [s.id, [] as [number, number | null][]]));
    for (const l of p.donnees.lignes) {
      const px0 = position(l[kx]);
      if (px0 === null) continue;
      for (const s of suivies) if (!separe || cleDe(l[ks]) === cleDe(s.valeur)) suites.get(s.id)!.push([px0, enNombre(l[n0 + s.k])]);
    }
    for (const s of suites.values()) s.sort((a, b) => a[0] - b[0]);
    return suites;
  });
  const toutes = parPartie.flatMap((s) => [...s.values()]);
  const points = toutes.reduce((t, s) => t + s.length, 0);
  let [petit, grand] = [Infinity, -Infinity];
  for (const s of toutes) for (const [, y] of s) if (y !== null) [petit, grand] = [Math.min(petit, y), Math.max(grand, y)];
  const depuisZero = g.type === 'aires' || !(petit > 0 && petit / grand > 0.5);
  const commune = parties.length > 1 && !f.echellesLibres && petit <= grand ? { min: depuisZero ? borneRonde(Math.min(0, petit)) : petit, max: borneRonde(grand) } : {};
  // Des points trop rapprochés ne se marquent pas un par un
  const denses = points / suivies.length > c.l / 6;

  const [grilles, axesX, axesY, titres]: Record<string, unknown>[][] = [[], [], [], []];
  const series: SeriesOption[] = [];
  const notes: string[] = [];
  const horizonte = horizon(g.reperes);
  parties.forEach((p, n) => {
    const place = cases[n]!;
    if (multiple) titres!.push(titreDeCase(c, categorie(c, p.valeur, multiple), place.x, place.y, place.l));
    grilles!.push({ left: place.x, top: place.y, width: place.l, height: place.h, outerBoundsMode: 'same', outerBoundsContain: 'all' });
    axesX!.push({ ...axeContinu(c, x), gridIndex: n, ...(f.axeX?.titre ? { name: f.axeX.titre, nameLocation: 'middle', nameGap: px(c, 10) } : {}) });
    const premier = axesY!.length;
    for (const rang of deuxAxes ? [0, 1] : [0]) {
      const a = rang ? f.axeDroite : f.axeY;
      const nom = rang ? (a?.titre ?? '') : multiple ? '' : nomY;
      axesY!.push({
        ...axeDeValeurs(c, a, suivies.find((s) => s.axe === rang)?.s.champ, { depuisZero, longueur: place.h }), gridIndex: n, ...(rang ? { position: 'right', splitLine: { show: false } } : commune),
        ...(nom ? { name: nom, nameLocation: 'end', nameGap: px(c, 10), nameTextStyle: { color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE, align: rang ? 'right' : 'left' } } : {}),
      });
    }
    const suites: Suite[] = [];
    for (const s of suivies) {
      const data = parPartie[n]!.get(s.id)!;
      series.push({
        id: `${n}\u0001${s.id}`, name: s.nom, xAxisIndex: n, yAxisIndex: premier + s.axe, ...aspect(c, s, { empilee: false, points: points / suivies.length, seule }), data, connectNulls: f.manques === 'relie',
        ...(denses ? { showSymbol: false, progressive: 5000 } : {}),
      } as SeriesOption);
      suites.push({ nom: s.nom, couleur: s.couleur, axe: s.axe, valeurs: data.map((q) => q[1]), abscisses: data.map((q) => q[0]) });
    }
    if (g.reperes?.length) {
      const [premiere] = suites;
      const ecart = premiere && premiere.abscisses.length > 1 ? (premiere.abscisses.at(-1)! - premiere.abscisses[0]!) / (premiere.abscisses.length - 1) : 0;
      const fin = premiere?.abscisses.at(-1) ?? 0;
      const a = analyser(c, suites, { axes: (rang) => ({ xAxisIndex: n, yAxisIndex: premier + rang }), couche: false, suite: ecart > 0 ? Array.from({ length: horizonte }, (_, k) => fin + ecart * (k + 1)) : [] });
      series.push(...a.series);
      if (n === 0) notes.push(...a.notes);
    }
  });

  const ecrireX = (v: number) => (x.genre === 'date' ? ecrireDate(v, undefined, x.forme, c.langue, f.dates) : ecrire(c, v, x.champ, { exact: true }));
  return {
    option: {
      ...cadre(c), legend, grid: grilles as EChartsOption['grid'], xAxis: axesX as EChartsOption['xAxis'], yAxis: axesY as EChartsOption['yAxis'], series, ...(titres!.length ? { title: titres as EChartsOption['title'] } : {}),
      tooltip: infobulle(c, {
        trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: c.couleurs.fil, width: 1, type: 'solid' }, label: { show: false } },
        formatter: (p: { seriesId: string; data: [number, number | null]; axisValue: number }[]) => {
          const lignes = p.flatMap(({ seriesId, data }): LigneBulle[] => {
            const s = suivies.find((y) => y.id === seriesId.split('\u0001')[1]);
            return s && data[1] !== null ? [{ nom: s.nom, couleur: s.couleur, valeur: ecrire(c, data[1], s.s.champ, { exact: true }) }] : [];
          });
          return lignes.length ? bulle(ecrireX(Number(p[0]!.data[0])), lignes) : '';
        },
      }) as EChartsOption['tooltip'],
    },
    hauteur, notes, points, teintes: suivies.map(({ nom, couleur }) => ({ nom, couleur })), zones: { x: { genre: 'continu', colonne: x.champ.colonne } },
    viser: ({ serie, donnee }: Vise): Filtre[] | null => {
      const [n, id] = serie.split('\u0001') as [string, string | undefined];
      const s = suivies.find((y) => y.id === id);
      if (!s || !Array.isArray(donnee)) return null;
      const ligne = parties[Number(n)]!.donnees.lignes.find((l) => position(l[kx]) === donnee[0] && (!separe || cleDe(l[ks]) === cleDe(s.valeur)));
      if (!ligne) return null;
      return [filtreDe(x, [ligne[kx]!]), ...(separe ? [filtreDe(separe, [ligne[ks]!])] : []), ...(multiple ? [filtreDe(multiple, [parties[Number(n)]!.valeur ?? null])] : [])];
    },
  };
}

// ------------------------------------------------------------------ courbe résumée

/** Trop de points pour les dessiner tous : la moyenne de chaque tranche, dans la bande qui va du minimum au maximum. */
function enTranches(c: Contexte, resume: readonly Tranche[]): Trace {
  const { d } = c;
  const f = formatDe(c);
  const x = d.dimensions[0]!;
  const separent = d.dimensions.slice(1);
  const ks = indexDe(separent, 'serie');
  const separe = separent[ks];
  const valeurs = separe ? [...new Map(resume.map((t) => [cleDe(t.separent[ks]), t.separent[ks]!])).values()].sort(comparer) : [undefined];
  const suivies = suivre(c, valeurs);
  const { legend, marges } = legende(c, suivies.length > 1 ? suivies.map((s) => ({ nom: s.nom, ligne: true })) : []);
  const nomY = f.axeY?.titre ?? (new Set(suivies.map((s) => s.k)).size === 1 ? nomDe(c, suivies[0]!.s) : '');
  if (nomY) marges.haut += px(c, 18);
  const series = suivies.flatMap((s): SeriesOption[] => {
    const siennes = resume.filter((t) => !separe || cleDe(t.separent[ks]) === cleDe(s.valeur));
    const centre = (t: Tranche) => (t.de + t.a) / 2;
    const commun = { silent: true, symbol: 'none' as const, tooltip: { show: false }, emphasis: { disabled: true }, legendHoverLink: false, stack: `bande:${s.id}`, stackStrategy: 'all' as const, type: 'line' as const, lineStyle: { opacity: 0 } };
    return [
      { ...commun, name: s.nom, id: `bas\u0001${s.id}`, data: siennes.map((t) => [centre(t), t.valeurs[s.k]![0]]) as never },
      { ...commun, name: s.nom, id: `haut\u0001${s.id}`, areaStyle: { color: transparente(s.couleur, 0.2) }, data: siennes.map((t) => [centre(t), t.valeurs[s.k]![2] === null ? null : t.valeurs[s.k]![2]! - t.valeurs[s.k]![0]!]) as never },
      { type: 'line', name: s.nom, id: `0\u0001${s.id}`, symbol: 'none', lineStyle: { width: px(c, 1.5), color: s.couleur }, itemStyle: { color: s.couleur }, data: siennes.map((t) => [centre(t), t.valeurs[s.k]![1], t]) as never, emphasis: { disabled: true } },
    ];
  });
  const t = c.textes.graphiques;
  const ecrireX = (v: number) => (x.genre === 'date' ? ecrireDate(v, undefined, 'instant', c.langue, f.dates) : ecrire(c, v, x.champ, { exact: true }));
  return {
    option: {
      ...cadre(c), legend, series,
      grid: { left: marges.gauche, right: marges.droite, top: marges.haut, bottom: marges.bas, outerBoundsMode: 'same', outerBoundsContain: 'all' },
      xAxis: axeContinu(c, x) as EChartsOption['xAxis'],
      yAxis: { ...axeDeValeurs(c, f.axeY, suivies[0]!.s.champ, { longueur: c.h }), ...(nomY ? { name: nomY, nameLocation: 'end', nameGap: px(c, 10), nameTextStyle: { color: c.couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE, align: 'left' } } : {}) } as EChartsOption['yAxis'],
      tooltip: infobulle(c, {
        trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: c.couleurs.fil, width: 1, type: 'solid' }, label: { show: false } },
        formatter: (p: { seriesId: string; data: [number, number, Tranche?] }[]) => {
          const vus = p.filter((q) => q.data[2]);
          const premiere = vus[0]?.data[2];
          if (!premiere) return '';
          return bulle(`${ecrireX(premiere.de)} – ${ecrireX(premiere.a)}`, vus.flatMap(({ seriesId, data }): LigneBulle[] => {
            const s = suivies.find((y) => y.id === seriesId.split('\u0001')[1])!;
            const [bas, moyenne, haut] = data[2]!.valeurs[s.k]!.map((v) => (v === null ? '' : ecrire(c, v, s.s.champ, { exact: true })));
            return [
              { nom: `${s.nom}, ${t.reperes.moyenne.toLowerCase()}`, couleur: s.couleur, valeur: moyenne! },
              { nom: t.deA, valeur: `${bas} – ${haut}` }, { nom: t.lignes, valeur: ecrire({ ...c, g: { ...c.g, format: {} } }, data[2]!.n) },
            ];
          }));
        },
      }) as EChartsOption['tooltip'],
    },
    points: resume.length * 3, teintes: suivies.map(({ nom, couleur }) => ({ nom, couleur })), zones: { x: { genre: 'continu', colonne: x.champ.colonne } },
  };
}

export function courbes(c: Contexte): Trace {
  if (c.d.resume) return enTranches(c, c.d.resume);
  const x = c.d.dimensions[indexDe(c.d.dimensions, 'x')];
  const continu = c.g.type !== 'barres' && !c.d.regroupe && (x?.genre === 'date' || x?.genre === 'nombre') && !c.d.mesures.some((m) => m.champ.trace === 'barres') && formatDe(c).empilement === undefined;
  return continu ? enContinu(c) : parCategories(c);
}
