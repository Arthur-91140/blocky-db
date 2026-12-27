/** Diagrammes de Sankey et réseaux : ce qui va d'un nom à un autre. */

import type { EChartsOption } from 'echarts';
import { cleDe, nombreDe as enNombre } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';
import { EFFACE, POLICE, bulle, cadre, categorie, couleurDe, ecrire, estRetenue, filtreDe, formatDe, indexDe, infobulle, nomDe, px } from './contexte.ts';
import type { Contexte, Trace } from './contexte.ts';

interface Lien {
  de: Valeur;
  vers: Valeur;
  n: number;
}

function liensDe(c: Contexte): Lien[] {
  const { d } = c;
  const [kx, kv] = [indexDe(d.dimensions, 'x'), indexDe(d.dimensions, 'vers')];
  const liens = new Map<string, Lien>();
  for (const l of d.lignes) {
    const n = enNombre(l[d.dimensions.length]) ?? 0;
    if (n <= 0) continue;
    const cle = `${cleDe(l[kx])}\u0000${cleDe(l[kv])}`;
    const deja = liens.get(cle);
    if (deja) deja.n += n;
    else liens.set(cle, { de: l[kx]!, vers: l[kv]!, n });
  }
  return [...liens.values()];
}

/** Vrai si l'on peut revenir à son point de départ en suivant les liens. */
export function boucle(liens: readonly { de: Valeur; vers: Valeur }[]): boolean {
  const suites = new Map<string, string[]>();
  for (const { de, vers } of liens) suites.set(cleDe(de), [...(suites.get(cleDe(de)) ?? []), cleDe(vers)]);
  const etats = new Map<string, 'encours' | 'fini'>();
  for (const depart of suites.keys()) {
    const pile: [string, number][] = [[depart, 0]];
    while (pile.length) {
      const haut = pile.at(-1)!;
      const [nom, k] = haut;
      if (k === 0) {
        if (etats.get(nom) === 'fini') {
          pile.pop();
          continue;
        }
        etats.set(nom, 'encours');
      }
      const suite = suites.get(nom)?.[k];
      if (suite === undefined) {
        etats.set(nom, 'fini');
        pile.pop();
        continue;
      }
      haut[1]++;
      if (etats.get(suite) === 'encours') return true;
      if (!etats.has(suite)) pile.push([suite, 0]);
    }
  }
  return false;
}

export function sankey(c: Contexte): Trace {
  const { d } = c;
  const [x, vers] = [d.dimensions[indexDe(d.dimensions, 'x')]!, d.dimensions[indexDe(d.dimensions, 'vers')]!];
  const mesure = d.mesures[0]!;
  const liens = liensDe(c);
  // Un nom présent des deux côtés enchaîne les étapes, sauf si cela tourne en rond
  const separes = boucle(liens);
  const cle = (v: Valeur, arrivee: boolean) => (separes ? `${arrivee ? 'b' : 'a'}${cleDe(v)}` : cleDe(v));
  const noeuds = new Map<string, { v: Valeur; arrivee: boolean; n: number }>();
  for (const l of liens) {
    for (const [v, arrivee] of [[l.de, false], [l.vers, true]] as const) {
      const k = cle(v, arrivee);
      const q = noeuds.get(k) ?? { v, arrivee, n: 0 };
      noeuds.set(k, { ...q, arrivee: q.arrivee && arrivee, n: q.n + l.n });
    }
  }
  const nommer = (k: string) => {
    const q = noeuds.get(k);
    return q ? categorie(c, q.v, q.arrivee ? vers : x) : '';
  };
  const couleur = (k: string) => {
    const q = noeuds.get(k)!;
    return couleurDe(c, nommer(k), c.teinteDe(x.champ.colonne, q.v));
  };
  return {
    option: {
      ...cadre(c), legend: { show: false },
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ dataType, data, name, value }: { dataType: string; data: { source: string; target: string; value: number }; name: string; value: number }) =>
          dataType === 'edge'
            ? bulle(`${nommer(data.source)} → ${nommer(data.target)}`, [{ nom: nomDe(c, mesure), couleur: couleur(data.source), valeur: ecrire(c, data.value, mesure.champ, { exact: true }) }])
            : bulle(nommer(name), [{ nom: nomDe(c, mesure), couleur: couleur(name), valeur: ecrire(c, value, mesure.champ, { exact: true }) }]),
      }) as EChartsOption['tooltip'],
      series: [{
        type: 'sankey', id: '0', left: px(c, 4), right: Math.min(c.l * 0.25, px(c, 150)), top: px(c, 8), bottom: px(c, 8), nodeWidth: px(c, 12), nodeGap: Math.max(px(c, 4), Math.min(px(c, 12), c.h / (noeuds.size * 1.6))), draggable: false, layoutIterations: 64,
        emphasis: { focus: 'adjacency' }, label: { color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 12.5), formatter: ({ name }) => nommer(name), overflow: 'truncate', width: px(c, 140) },
        lineStyle: { color: 'source', opacity: 0.32, curveness: 0.5 }, itemStyle: { borderWidth: 0 },
        data: [...noeuds.keys()].map((name) => ({ name, itemStyle: { color: couleur(name) } })),
        links: liens.map((l) => ({ source: cle(l.de, false), target: cle(l.vers, true), value: l.n, ...(estRetenue(c, x, l.de) && estRetenue(c, vers, l.vers) ? {} : { lineStyle: { opacity: 0.06 } }) })),
      }],
    },
    teintes: [...noeuds.keys()].map((k) => ({ nom: nommer(k), couleur: couleur(k) })), points: liens.length, notes: separes ? [c.textes.graphiques.sankeyBoucle] : [],
    viser: ({ donnee }) => {
      const q = donnee as { source?: string; target?: string; name?: string };
      if (q.source && q.target) return [filtreDe(x, [noeuds.get(q.source)!.v]), filtreDe(vers, [noeuds.get(q.target)!.v])];
      const n = noeuds.get(q.name ?? '');
      return n ? [filtreDe(n.arrivee ? vers : x, [n.v])] : null;
    },
  };
}

/**
 * Écarte les points les uns des autres et rapproche ceux qui sont liés (Fruchterman et
 * Reingold). Le départ est un tournesol, et non un tirage au sort : le même réseau se
 * dessine toujours de la même façon.
 */
export function disperser(noms: readonly string[], liens: readonly (readonly [string, string])[], proportion = 1.6): Map<string, { x: number; y: number }> {
  const n = noms.length;
  const rang = new Map(noms.map((nom, k) => [nom, k]));
  const x = Float64Array.from(noms, (_, k) => Math.sqrt(k + 0.5) * Math.cos(k * 2.399963) * proportion);
  const y = Float64Array.from(noms, (_, k) => Math.sqrt(k + 0.5) * Math.sin(k * 2.399963));
  const paires = liens.map(([a, b]) => [rang.get(a)!, rang.get(b)!] as const).filter(([a, b]) => a !== b);
  const etapes = Math.round(Math.min(300, Math.max(30, 4e7 / (n * n || 1))));
  const [dx, dy] = [new Float64Array(n), new Float64Array(n)];
  for (let e = 0; e < etapes; e++) {
    dx.fill(0);
    dy.fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const [ex, ey] = [x[i]! - x[j]!, y[i]! - y[j]!];
        const carre = ex * ex + ey * ey;
        // Au loin, on ne se repousse plus : les groupes sans lien restent voisins
        if (carre > 30) continue;
        const f = 1.4 / (carre + 0.01);
        dx[i]! += ex * f;
        dy[i]! += ey * f;
        dx[j]! -= ex * f;
        dy[j]! -= ey * f;
      }
      // Sans rien pour les retenir, les groupes sans lien entre eux partiraient au loin
      dx[i]! -= (x[i]! * 0.09) / proportion;
      dy[i]! -= y[i]! * 0.09;
    }
    for (const [a, b] of paires) {
      const [ex, ey] = [x[a]! - x[b]!, y[a]! - y[b]!];
      const f = Math.sqrt(ex * ex + ey * ey) * 0.16;
      dx[a]! -= ex * f;
      dy[a]! -= ey * f;
      dx[b]! += ex * f;
      dy[b]! += ey * f;
    }
    const chaleur = 0.9 * (1 - e / etapes) + 0.01;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(dx[i]!, dy[i]!) || 1;
      x[i]! += (dx[i]! / d) * Math.min(d, chaleur);
      y[i]! += (dy[i]! / d) * Math.min(d, chaleur);
    }
  }
  return new Map(noms.map((nom, k) => [nom, { x: x[k]!, y: y[k]! }]));
}

export function reseau(c: Contexte): Trace {
  const { d } = c;
  const [x, vers] = [d.dimensions[indexDe(d.dimensions, 'x')]!, d.dimensions[indexDe(d.dimensions, 'vers')]!];
  const mesure = d.mesures[0]!;
  // Un lien noté dans les deux sens n'est qu'un lien
  const liens = new Map<string, Lien>();
  const lus = liensDe(c);
  const departs = new Set(lus.map((l) => cleDe(l.de)));
  for (const l of lus) {
    const cle = [cleDe(l.de), cleDe(l.vers)].sort().join('\u0000');
    const deja = liens.get(cle);
    if (deja) deja.n = Math.max(deja.n, l.n);
    else liens.set(cle, { ...l });
  }
  const noeuds = new Map<string, { v: Valeur; liens: number; n: number; depart: boolean }>();
  for (const l of liens.values()) {
    for (const v of [l.de, l.vers]) {
      const q = noeuds.get(cleDe(v)) ?? { v, liens: 0, n: 0, depart: departs.has(cleDe(v)) };
      noeuds.set(cleDe(v), { ...q, liens: q.liens + 1, n: q.n + l.n });
    }
  }
  const [plusLie, plusFort] = [[...noeuds.values()].reduce((m, q) => Math.max(m, q.liens), 1), [...liens.values()].reduce((m, l) => Math.max(m, l.n), 1)];
  const [depart, arrivee] = [couleurDe(c, '', 0), couleurDe(c, '', 1)];
  const nommer = (k: string) => categorie(c, noeuds.get(k)?.v, noeuds.get(k)?.depart ? x : vers);
  const seuil = noeuds.size > 60 ? plusLie * 0.45 : 0;
  const places = disperser([...noeuds.keys()], [...liens.values()].map((l) => [cleDe(l.de), cleDe(l.vers)] as const), c.l / c.h);
  return {
    option: {
      ...cadre(c), legend: { show: false }, animation: false,
      tooltip: infobulle(c, {
        trigger: 'item',
        formatter: ({ dataType, data }: { dataType: string; data: { source: string; target: string; n: number; name: string } }) =>
          dataType === 'edge'
            ? bulle(`${nommer(data.source)} – ${nommer(data.target)}`, [{ nom: nomDe(c, mesure), valeur: ecrire(c, data.n, mesure.champ, { exact: true }) }])
            : bulle(nommer(data.name), [{ nom: c.textes.graphiques.liens, valeur: String(noeuds.get(data.name)?.liens ?? 0) }, { nom: nomDe(c, mesure), valeur: ecrire(c, noeuds.get(data.name)?.n ?? 0, mesure.champ, { exact: true }) }]),
      }) as EChartsOption['tooltip'],
      series: [{
        // Placés d'avance, les points entrent toujours dans le cadre, et ne s'agitent pas
        type: 'graph', id: '0', layout: 'none', roam: !c.fige, draggable: false, scaleLimit: { min: 0.5, max: 12 }, left: px(c, 24), right: px(c, 70), top: px(c, 18), bottom: px(c, 18),
        emphasis: { focus: 'adjacency', lineStyle: { width: px(c, 2.5) } }, lineStyle: { color: c.couleurs.fil, opacity: 0.45, curveness: 0 },
        label: { show: formatDe(c).etiquettes !== 'sans', position: 'right', color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 12), formatter: ({ name }) => ((noeuds.get(name)?.liens ?? 0) >= seuil || formatDe(c).etiquettes === 'toutes' ? nommer(name) : '') },
        labelLayout: { hideOverlap: true },
        data: [...noeuds].map(([name, q]) => ({
          name, ...places.get(name)!, symbolSize: px(c, 7) + px(c, noeuds.size > 80 ? 14 : 22) * Math.sqrt(q.liens / plusLie),
          itemStyle: { color: q.depart ? depart : arrivee, borderColor: c.couleurs.fond, borderWidth: px(c, 1.5), opacity: estRetenue(c, q.depart ? x : vers, q.v) ? 1 : EFFACE },
        })),
        links: [...liens.values()].map((l) => ({ source: cleDe(l.de), target: cleDe(l.vers), n: l.n, lineStyle: { width: px(c, 0.8) + px(c, 4) * (plusFort > 1 ? l.n / plusFort : 0) } })) as never,
      }],
    },
    points: noeuds.size + liens.size,
    viser: ({ donnee }) => {
      const q = donnee as { source?: string; target?: string; name?: string };
      if (q.source && q.target) return [filtreDe(x, [noeuds.get(q.source)!.v]), filtreDe(vers, [noeuds.get(q.target)!.v])];
      const n = noeuds.get(q.name ?? '');
      return n ? [filtreDe(n.depart ? x : vers, [n.v])] : null;
    },
  };
}
