/**
 * Va chercher ce qu'un graphique doit montrer.
 *
 * Toutes les valeurs, tant que c'est possible. Quand il y en a trop pour être
 * envoyées, la base les résume sans en oublier une, et on le dit.
 */

import { colonneDe } from './colonnes.ts';
import { bordDe, largeurDeTranche } from './calculs.ts';
import type { Graphique, Type } from './description.ts';
import { Ici } from './ici.ts';
import {
  ecrireBoites, ecrireBornes, ecrireDensite, ecrireHistogramme, ecrireLecture, ecrireResume, sortiesDe, TRANCHES,
} from './requetes.ts';
import type { Depart, Sorties, Vue } from './requetes.ts';
import { nombreDe, valeurDe } from './valeurs.ts';
import type { ResultatLu, Valeur } from './valeurs.ts';

export interface Donnees extends Sorties {
  /** Les dimensions, puis les mesures. */
  lignes: Valeur[][];
  /**
   * `exacte` : tout y est. `resumee` : trop de points, chaque tranche donne son
   * minimum, sa moyenne et son maximum. `partielle` : il manque des lignes.
   */
  precision: 'exacte' | 'resumee' | 'partielle';
  /** Lignes représentées, quand on le sait. */
  representees: number;
  /** Rang de chaque ligne dans la requête d'origine, quand le tri le demande. */
  rangs?: number[];
  /** Histogramme : largeur des tranches. */
  largeur?: number;
  /** Boîtes : valeurs hors des moustaches, avec leur boîte. */
  ecartes?: Valeur[][];
  /** Courbe résumée. */
  resume?: Tranche[];
  /** Nuage résumé. */
  densite?: Densite;
  /** Requêtes envoyées à la base, dans l'ordre. Vide quand le navigateur a suffi. */
  requetes: string[];
}

export interface Tranche {
  /** Valeurs des autres dimensions : la série, le petit multiple. */
  separent: Valeur[];
  de: number;
  a: number;
  n: number;
  /** Minimum, moyenne et maximum de chaque mesure. */
  valeurs: [number | null, number | null, number | null][];
}

export interface Densite {
  /** Colonne, rangée, nombre de points. */
  cases: [number, number, number][];
  x: [number, number];
  y: [number, number];
}

export interface Terrain {
  depart: Depart;
  /** Résultat déjà lu. Il suffit s'il est complet. */
  lu?: ResultatLu;
  /** Fait lire une requête par la base. null si celle de départ ne peut pas être relancée. */
  executer: ((sql: string) => Promise<ResultatLu>) | null;
}

/** Une ligne se dessine par point : trop nombreux, ils se résument au lieu d'être coupés. */
const COURBES: ReadonlySet<Type> = new Set(['lignes', 'aires', 'barres']);
const NUAGES: ReadonlySet<Type> = new Set(['nuage', 'bulles', 'points']);

const valeurs = (r: ResultatLu): Valeur[][] => r.lignes.map((l) => l.map(valeurDe));

export async function nourrir({ depart, lu, executer }: Terrain, g: Graphique, vue: Vue = {}): Promise<Donnees> {
  const { colonnes } = depart;
  const sorties = sortiesDe(g, colonnes, vue);
  const base = { ...sorties, precision: 'exacte' as const, requetes: [] as string[] };
  const ici = lu && (!lu.tronque || !executer) ? new Ici(lu, colonnes, vue) : null;
  const precision = ici && lu!.tronque ? ('partielle' as const) : ('exacte' as const);
  const lire = async (sql: string) => {
    base.requetes.push(sql);
    return executer!(sql);
  };
  if (!ici && !executer) return { ...base, lignes: [], representees: 0, precision: 'partielle' };

  if (g.type === 'histogramme') {
    const colonne = sorties.mesures[0]!.champ.colonne;
    let bornes = ici?.bornes(colonne) ?? null;
    if (!ici) {
      const [l] = valeurs(await lire(ecrireBornes(depart, colonne, vue)));
      const [n, min, max, q1, q3] = (l ?? []).map(nombreDe);
      bornes = n ? { n, min: min!, max: max!, q1: q1!, q3: q3! } : null;
    }
    if (!bornes) return { ...base, lignes: [], representees: 0, precision, largeur: 1 };
    const largeur = largeurDeTranche(bornes, g.format?.classes, colonneDe(colonnes, colonne)?.entiers);
    const lignes = (ici ? ici.histogramme(g, largeur) : valeurs(await lire(ecrireHistogramme(depart, g, vue, largeur)))).map(([rang, ...reste]) => [bordDe(Number(rang), largeur), ...reste]);
    return { ...base, lignes: lignes as Valeur[][], representees: bornes.n, precision, largeur };
  }

  if (g.type === 'boites') {
    let lues: { boites: Valeur[][]; ecartes: Valeur[][] };
    let coupe = false;
    if (ici) lues = ici.boites(g);
    else {
      const { boites, ecartes } = ecrireBoites(depart, g, vue);
      const [a, b] = [await lire(boites), await lire(ecartes)];
      lues = { boites: valeurs(a), ecartes: valeurs(b) };
      coupe = a.tronque || b.tronque;
    }
    return { ...base, lignes: lues.boites, ecartes: lues.ecartes, representees: lues.boites.reduce((s, l) => s + Number(l[6]), 0), precision: coupe ? 'partielle' : precision };
  }

  if (ici) {
    const parRang = sorties.regroupe && g.tri?.par === 'requete';
    const lignes = ici.lire(g, sorties);
    // Le navigateur réunit les lignes dans l'ordre où elles arrivent : ce rang est celui de la requête
    return { ...base, lignes, representees: ici.combien, precision, ...(parRang ? { rangs: lignes.map((_, k) => k) } : {}) };
  }

  const { sql, regroupe } = ecrireLecture(depart, g, vue);
  const r = await lire(sql);
  if (r.tronque && !regroupe) {
    const resumee = await resumer(depart, g, vue, sorties, lire);
    if (resumee) return { ...base, lignes: [], precision: 'resumee', ...resumee };
  }
  const lignes = valeurs(r);
  const nombre = sorties.dimensions.length + sorties.mesures.length;
  const rangs = regroupe && lignes[0] && lignes[0].length > nombre ? lignes.map((l) => Number(l.pop())) : undefined;
  // PostgreSQL ne mêle pas nombres et textes : la limite les a tous rendus en texte
  if (g.limite?.autres && sorties.dimensions[0]?.genre === 'nombre') for (const l of lignes) l[0] = nombreDe(l[0]) ?? l[0]!;
  return { ...base, lignes, representees: lignes.length, precision: r.tronque ? 'partielle' : 'exacte', ...(rangs ? { rangs } : {}) };
}

async function resumer(
  depart: Depart, g: Graphique, vue: Vue, sorties: Sorties, lire: (sql: string) => Promise<ResultatLu>,
): Promise<Pick<Donnees, 'resume' | 'densite' | 'representees'> | null> {
  if (NUAGES.has(g.type)) {
    const r = await lire(ecrireDensite(depart, g, vue));
    const lues = valeurs(r);
    const [premiere] = lues;
    if (!premiere || r.tronque) return null;
    const [, , , x0, x1, y0, y1] = premiere.map(Number) as [number, number, number, number, number, number, number];
    const cases = lues.map((l): [number, number, number] => [Number(l[0]), Number(l[1]), Number(l[2])]);
    return { densite: { cases, x: [x0, x1], y: [y0, y1] }, representees: cases.reduce((s, c) => s + c[2], 0) };
  }
  const x = sorties.dimensions[0];
  if (!COURBES.has(g.type) || !x || (x.genre !== 'nombre' && x.genre !== 'date')) return null;
  const n = sorties.dimensions.length - 1;
  // Une date s'est comptée en secondes
  const unite = x.genre === 'date' ? 1000 : 1;
  // Beaucoup de séries se partagent les tranches : le résumé doit tenir, lui aussi
  const series = sorties.dimensions.slice(1).reduce((s, d) => s * Math.max(1, colonneDe(depart.colonnes, d.champ.colonne)?.distinctes ?? 1), 1);
  const r = await lire(ecrireResume(depart, g, vue, Math.max(100, Math.round(TRANCHES / Math.max(1, series / 20)))));
  if (r.tronque) return null;
  const resume = valeurs(r).map((l): Tranche => {
    const [de, a, combien, ...reste] = l.slice(1 + n).map(nombreDe);
    return {
      separent: l.slice(1, 1 + n), de: de! * unite, a: a! * unite, n: combien!,
      valeurs: sorties.mesures.map((_, k) => [reste[3 * k] ?? null, reste[3 * k + 1] ?? null, reste[3 * k + 2] ?? null]),
    };
  });
  return { resume, representees: resume.reduce((s, t) => s + t.n, 0) };
}
