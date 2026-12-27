/**
 * Lecture prudente d'un contenu venu d'ailleurs : lien partagé, fichier importé,
 * réponse d'une IA, ancienne version du site. Ce qui ne convient pas disparaît,
 * le reste est gardé.
 */

/** Rend la valeur si elle convient, sinon `undefined`. */
export type Lecteur<T> = (x: unknown) => T | undefined;

export const texte = (max: number): Lecteur<string> => (x) => (typeof x === 'string' ? x.slice(0, max) : undefined);

export const booleen: Lecteur<boolean> = (x) => (typeof x === 'boolean' ? x : undefined);

export const nombre = (min = -Number.MAX_VALUE, max = Number.MAX_VALUE): Lecteur<number> => (x) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : undefined;

export const entier = (min: number, max: number): Lecteur<number> => (x) => {
  const n = nombre(min, max)(x);
  return n === undefined ? undefined : Math.round(n);
};

export const parmi = <T extends string | number>(permis: readonly T[]): Lecteur<T> => (x) => permis.find((p) => p === x);

export const liste = <T>(lire: Lecteur<T>, max: number): Lecteur<T[]> => (x) =>
  Array.isArray(x) ? x.slice(0, max).map(lire).filter((v): v is T => v !== undefined) : undefined;

export const parNom = <T>(lire: Lecteur<T>, max: number): Lecteur<Record<string, T>> => (x) => {
  if (!estObjet(x)) return undefined;
  const paires = Object.entries(x).slice(0, max).map(([cle, v]) => [cle.slice(0, 200), lire(v)] as const);
  return Object.fromEntries(paires.filter((p): p is readonly [string, T & {}] => p[1] !== undefined));
};

type Champs<T> = { [K in keyof T]-?: Lecteur<T[K]> };

/** Lit un objet champ par champ. Il est refusé s'il manque un des champs `requis`. */
export const objet = <T extends object>(champs: Champs<T>, requis: readonly (keyof T)[] = []): Lecteur<T> => (x) => {
  if (!estObjet(x)) return undefined;
  const lu: Partial<T> = {};
  for (const cle of Object.keys(champs) as (keyof T)[]) {
    const v = Object.hasOwn(x, cle) ? champs[cle](x[cle as string]) : undefined;
    if (v !== undefined) lu[cle] = v;
  }
  return requis.every((cle) => cle in lu) ? (lu as T) : undefined;
};

export function estObjet(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}
