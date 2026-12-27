/**
 * Le même travail que la base, fait dans le navigateur sur un résultat déjà lu en
 * entier. Le graphique suit alors chaque réglage sans attendre, et une requête
 * qu'on ne peut pas relancer se dessine quand même.
 */

import { colonneDe, nombresDe } from './colonnes.ts';
import type { ColonneLue } from './colonnes.ts';
import { instantDe, regrouper } from './dates.ts';
import type { Champ, Graphique } from './description.ts';
import { LIGNE } from './description.ts';
import { quantile, resumer, trier } from './calculs.ts';
import type { Bornes } from './calculs.ts';
import { AUTRES, MOUSTACHE, sortiesDe } from './requetes.ts';
import type { Sorties, Vue } from './requetes.ts';
import { cleDe, valeurDe } from './valeurs.ts';
import type { ResultatLu, Valeur } from './valeurs.ts';

type Lire = (ligne: number) => Valeur;

export class Ici {
  private readonly r: ResultatLu;
  private readonly colonnes: readonly ColonneLue[];
  /** Lignes que les filtres et les zones laissent passer. */
  private readonly gardees: number[];

  constructor(r: ResultatLu, colonnes: readonly ColonneLue[], vue: Vue) {
    this.r = r;
    this.colonnes = colonnes;
    const conditions: ((ligne: number) => boolean)[] = [
      ...(vue.filtres ?? []).map((f) => {
        const { tranche } = f;
        const lire = this.dimension(tranche ? { colonne: f.colonne } : f);
        const valeurs = new Set(f.valeurs.map((v) => cleDe(tranche && v !== null ? Math.round(Number(v) / tranche) : v)));
        const cle = (v: Valeur) => cleDe(tranche && typeof v === 'number' ? Math.floor(v / tranche) : v);
        return (l: number) => valeurs.has(cle(lire(l))) !== (f.sauf ?? false);
      }),
      ...(vue.zones ?? []).map((z) => {
        const lire = this.mesurable(z.colonne);
        return (l: number) => {
          const v = lire(l);
          return v !== null && v >= z.de && v <= z.a;
        };
      }),
    ];
    this.gardees = r.lignes.map((_, k) => k).filter((l) => conditions.every((c) => c(l)));
  }

  get combien(): number {
    return this.gardees.length;
  }

  private rang(nom: string): number {
    return this.colonnes.findIndex((c) => c.nom === nom);
  }

  private brute(nom: string): Lire {
    const k = this.rang(nom);
    return (l) => valeurDe(this.r.lignes[l]![k]);
  }

  private mesurable(nom: string): (ligne: number) => number | null {
    const k = this.rang(nom);
    if (colonneDe(this.colonnes, nom)?.genre !== 'date') return (l) => nombresDe(this.r, k)[l] ?? null;
    const lire = this.brute(nom);
    return (l) => {
      const v = lire(l);
      return typeof v === 'string' ? instantDe(v) : null;
    };
  }

  private dimension({ colonne, pas, tranche }: Pick<Champ, 'colonne' | 'pas' | 'tranche'>): Lire {
    const genre = colonneDe(this.colonnes, colonne)?.genre;
    const lire = this.brute(colonne);
    if (pas && genre === 'date') {
      return (l) => {
        const v = lire(l);
        const t = typeof v === 'string' ? instantDe(v) : null;
        return t === null ? null : regrouper(t, pas);
      };
    }
    if (tranche && genre === 'nombre') {
      return (l) => {
        const v = lire(l);
        return typeof v === 'number' ? Math.floor(v / tranche) * tranche : null;
      };
    }
    return lire;
  }

  /** Réunit les lignes par combinaison de dimensions, dans l'ordre où elles apparaissent. */
  private groupes(dimensions: Lire[]): { cles: Valeur[]; lignes: number[] }[] {
    const groupes = new Map<string, { cles: Valeur[]; lignes: number[] }>();
    for (const l of this.gardees) {
      const cles = dimensions.map((d) => d(l));
      const cle = cles.map(cleDe).join('\u0000');
      const g = groupes.get(cle);
      if (g) g.lignes.push(l);
      else groupes.set(cle, { cles, lignes: [l] });
    }
    return [...groupes.values()];
  }

  lire(g: Graphique, { dimensions, mesures, regroupe }: Sorties): Valeur[][] {
    const cles = dimensions.map((d) => this.dimension(d.champ));
    const valeurs = mesures.map((m): Lire => (m.champ.colonne === LIGNE ? () => 1 : this.brute(m.champ.colonne)));
    if (!regroupe) return this.gardees.map((l) => [...cles.map((c) => c(l)), ...valeurs.map((v) => v(l))]);
    const calculer = (lignes: number[]) => mesures.map((m, k) => resumer(m.calcul ?? 'somme', lignes.map(valeurs[k]!)));

    if (g.limite && cles[0]) {
      const { n, garder, autres } = g.limite;
      const premier = cles[0];
      const parCategorie = this.groupes([premier]).filter((x) => x.cles[0] !== null).map((x) => ({ cle: x.cles[0]!, valeur: calculer(x.lignes)[0] ?? null }));
      const parNom = (a: { cle: Valeur }, b: { cle: Valeur }) => comparer(a.cle, b.cle);
      const sens = garder === 'grandes' ? -1 : 1;
      parCategorie.sort((a, b) => {
        if (garder === 'premieres') return parNom(a, b);
        if (garder === 'dernieres') return parNom(b, a);
        if (a.valeur === null || b.valeur === null) return Number(a.valeur === null) - Number(b.valeur === null) || parNom(a, b);
        return sens * (a.valeur - b.valeur) || parNom(a, b);
      });
      const gardes = new Set(parCategorie.slice(0, n).map((x) => cleDe(x.cle)));
      // Le reste devient « Autres », ou s'en va
      if (autres) cles[0] = (l) => (gardes.has(cleDe(premier(l))) ? premier(l) : AUTRES);
      else this.gardees.splice(0, this.gardees.length, ...this.gardees.filter((l) => gardes.has(cleDe(premier(l)))));
    }
    // Sans dimension, une base rend toujours une ligne, même vide
    if (cles.length === 0) return [calculer(this.gardees)];
    return this.groupes(cles).map((x) => [...x.cles, ...calculer(x.lignes)]);
  }

  bornes(colonne: string): Bornes | null {
    const v = this.nombres(colonne);
    if (v.length === 0) return null;
    return { n: v.length, min: v[0]!, max: v.at(-1)!, q1: quantile(v, 0.25)!, q3: quantile(v, 0.75)! };
  }

  private nombres(colonne: string, lignes: readonly number[] = this.gardees): number[] {
    const lus = nombresDe(this.r, this.rang(colonne));
    return trier(lignes.map((l) => lus[l] ?? null).filter((v) => v !== null));
  }

  histogramme(g: Graphique, largeur: number): Valeur[][] {
    const { dimensions, mesures } = sortiesDe(g, this.colonnes);
    const lus = nombresDe(this.r, this.rang(mesures[0]!.champ.colonne));
    const cles: Lire[] = [(l) => (lus[l] === null || lus[l] === undefined ? null : Math.floor(lus[l] / largeur)), ...dimensions.map((d) => this.dimension(d.champ))];
    return this.groupes(cles).filter((x) => x.cles[0] !== null).map((x) => [...x.cles, x.lignes.length]);
  }

  boites(g: Graphique): { boites: Valeur[][]; ecartes: Valeur[][] } {
    const { dimensions, mesures } = sortiesDe(g, this.colonnes);
    const { colonne } = mesures[0]!.champ;
    const ecartes: Valeur[][] = [];
    const boites = this.groupes(dimensions.length ? [this.dimension(dimensions[0]!.champ)] : [() => '']).flatMap(({ cles, lignes }) => {
      const v = this.nombres(colonne, lignes);
      if (v.length === 0) return [];
      const [q1, q2, q3] = [0.25, 0.5, 0.75].map((p) => quantile(v, p)!) as [number, number, number];
      const [bas, haut] = [q1 - MOUSTACHE * (q3 - q1), q3 + MOUSTACHE * (q3 - q1)];
      const dedans = v.filter((x) => x >= bas && x <= haut);
      for (const x of v) if (x < bas || x > haut) ecartes.push([cles[0]!, x]);
      return [[cles[0]!, dedans[0] ?? null, q1, q2, q3, dedans.at(-1) ?? null, v.length, resumer('moyenne', v)]];
    });
    return { boites, ecartes };
  }
}

/** Range les valeurs comme on les lit : les nombres par grandeur, les textes par ordre alphabétique, le vide à la fin. */
export function comparer(a: Valeur, b: Valeur): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' }) || (String(a) < String(b) ? -1 : 1);
}
