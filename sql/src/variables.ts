/**
 * Variables d'une requête : `WHERE pays = :pays`. Leur valeur s'écrit à leur place
 * juste avant l'exécution, entre apostrophes s'il s'agit d'un texte.
 */

import { ecrireTexte } from './dialecte.ts';
import type { Dialecte } from './dialecte.ts';
import { decouperEnJetons } from './lexique.ts';
import type { Jeton } from './lexique.ts';

export type ValeurSql = string | number | boolean | null;

const estVariable = (j: Jeton) => j.genre === 'parametre' && j.texte.startsWith(':');

function jetonsDe(sql: string, dialecte: Dialecte): Jeton[] {
  try {
    return decouperEnJetons(sql, dialecte).jetons;
  } catch {
    // Texte inachevé : il n'y a encore rien à y remplacer
    return [];
  }
}

/** Noms des variables citées, chacun une fois, dans l'ordre où elles arrivent. */
export const variablesDe = (sql: string, dialecte: Dialecte): string[] => [
  ...new Set(jetonsDe(sql, dialecte).filter(estVariable).map((j) => j.texte.slice(1))),
];

function ecrireValeur(v: ValeurSql, dialecte: Dialecte): string {
  if (v === null) return 'NULL';
  if (typeof v === 'boolean') return dialecte === 'sqlite' ? String(Number(v)) : String(v).toUpperCase();
  return typeof v === 'number' ? String(v) : ecrireTexte(v);
}

/**
 * Écrit chaque valeur à la place de sa variable. Une liste n'entre en entier que dans
 * `IN (:pays)` : ailleurs, seule sa première valeur a un sens. Sans valeur, c'est NULL,
 * ce qui permet d'écrire `(:pays IS NULL OR pays IN (:pays))`.
 */
export function remplacerVariables(sql: string, dialecte: Dialecte, valeurs: Readonly<Record<string, ValeurSql | readonly ValeurSql[]>>): string {
  const jetons = jetonsDe(sql, dialecte);
  let sortie = '';
  let ecrit = 0;
  jetons.forEach((j, k) => {
    if (!estVariable(j)) return;
    const nom = j.texte.slice(1);
    const v = Object.hasOwn(valeurs, nom) ? valeurs[nom]! : null;
    const liste = Array.isArray(v) ? (v as readonly ValeurSql[]) : [v as ValeurSql];
    const seule = jetons[k - 1]?.texte === '(' && jetons[k + 1]?.texte === ')';
    const dansIn = seule && jetons[k - 2]?.genre === 'mot' && jetons[k - 2]!.valeur === 'IN';
    const texte = (dansIn && liste.length ? liste : [liste[0] ?? null]).map((x) => ecrireValeur(x, dialecte)).join(', ');
    sortie += sql.slice(ecrit, j.debut) + texte;
    ecrit = j.fin;
  });
  return sortie + sql.slice(ecrit);
}
