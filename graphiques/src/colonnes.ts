/** Ce qu'on peut faire d'une colonne, d'après son type et les valeurs qu'on en a vues. */

import { formeDe, instantDe } from './dates.ts';
import type { Forme } from './dates.ts';
import { cleDe, nombreDe, valeurDe } from './valeurs.ts';
import type { ResultatLu } from './valeurs.ts';

export type Genre = 'nombre' | 'date' | 'texte' | 'booleen' | 'autre';

export interface ColonneLue {
  /** Nom unique dans le résultat : deux colonnes « id » deviennent « id » et « id_2 ». */
  nom: string;
  /** Nom rendu par la base, vide ou répété parfois. */
  origine: string;
  /** Type annoncé par la base, souvent vide pour un calcul fait par SQLite. */
  type: string;
  genre: Genre;
  forme?: Forme;
  /** Dates écrites avec un décalage horaire, comme `+02:00`. */
  decalage?: boolean;
  /** Valeurs différentes et cases vides, parmi les lignes vues. */
  distinctes: number;
  vides: number;
  /** Bornes d'un nombre ou d'une date, en millisecondes. */
  min?: number;
  max?: number;
  entiers?: boolean;
  /** Longueur du plus long texte. */
  longueur: number;
}

const NOMBRES = /^(?:big|small|tiny|medium)?int(?:eger)?\d?\b|^(?:big)?serial|^(?:numeric|decimal|real|float\d?|double|number|money|oid)\b/i;
const TEMPS = /^(?:date|datetime|timestamp(?:tz)?)\b/i;
/** PostgreSQL connaît le type de ses colonnes ; dans SQLite, une colonne accepte n'importe quoi. */
const SURS = /^(?:date|timestamp|timestamptz|integer|bigint|smallint|numeric|real|double precision|boolean)$/i;

function nomsUniques(noms: readonly string[]): string[] {
  const pris = new Set<string>();
  return noms.map((nom, k) => {
    const base = nom || `colonne_${k + 1}`;
    let unique = base;
    for (let n = 2; pris.has(unique.toLowerCase()); n++) unique = `${base}_${n}`;
    pris.add(unique.toLowerCase());
    return unique;
  });
}

/** Devine le genre de chaque colonne. Une seule valeur contraire suffit à en faire un texte. */
export function lireColonnes({ colonnes, lignes }: ResultatLu): ColonneLue[] {
  const noms = nomsUniques(colonnes.map((c) => c.nom));
  return colonnes.map(({ nom: origine, type }, k) => {
    const vues = new Set<string>();
    let [vides, longueur, min, max] = [0, 0, Infinity, -Infinity];
    let [nombres, dates, booleens, autres, entiers] = [0, 0, 0, 0, true];
    let forme: Forme | undefined;
    let decalage = false;
    for (const l of lignes) {
      const brute = l[k];
      const v = valeurDe(brute);
      if (v === null) {
        if (brute === null || brute === undefined) vides++;
        else autres++;
        continue;
      }
      vues.add(cleDe(v));
      longueur = Math.max(longueur, String(v).length);
      if (typeof v === 'number') {
        nombres++;
        entiers &&= Number.isInteger(v);
        min = Math.min(min, v);
        max = Math.max(max, v);
      } else if (typeof v === 'boolean') booleens++;
      else {
        const f = formeDe(v);
        const t = f && instantDe(v);
        if (f && t !== null) {
          dates++;
          // La forme la plus fine l'emporte : une seule heure suffit pour toutes les garder
          decalage ||= /:\d{2}.*[+-]\d{2}(?::?\d{2})?$/.test(v);
          if (!forme || f === 'instant' || (f === 'jour' && forme === 'mois')) forme = f;
          min = Math.min(min, t as number);
          max = Math.max(max, t as number);
        }
      }
    }
    const pleines = lignes.length - vides;
    const tout = (n: number) => pleines > 0 && n === pleines;
    let genre: Genre = 'texte';
    if (tout(nombres)) genre = 'nombre';
    else if (tout(dates)) genre = 'date';
    else if (tout(booleens)) genre = 'booleen';
    else if (pleines > 0 && autres === pleines) genre = 'autre';
    else if (pleines === 0 || SURS.test(type)) genre = TEMPS.test(type) ? 'date' : NOMBRES.test(type) ? 'nombre' : /^bool/i.test(type) ? 'booleen' : 'texte';
    if (genre === 'date' && !forme) forme = /^date$/i.test(type) ? 'jour' : 'instant';
    const borne = (genre === 'nombre' || genre === 'date') && min <= max;
    return {
      nom: noms[k]!, origine, type, genre, distinctes: vues.size, vides, longueur,
      ...(genre === 'date' ? { forme: forme!, ...(decalage ? { decalage } : {}) } : {}), ...(borne ? { min, max } : {}), ...(genre === 'nombre' ? { entiers } : {}),
    };
  });
}

export const colonneDe = (colonnes: readonly ColonneLue[], nom: string): ColonneLue | undefined => colonnes.find((c) => c.nom === nom);

/** Un numéro qui désigne une ligne ne s'additionne pas. */
export const estIdentifiant = (c: ColonneLue): boolean => /^(?:id|uuid|rowid|oid)$|_(?:id|uuid)$|[a-z]I[dD]$/.test(c.nom);

/** Une année est un nombre, mais elle sépare les données au lieu de s'additionner. */
export const estAnnee = (c: ColonneLue): boolean =>
  c.genre === 'nombre' && c.entiers === true && c.min !== undefined && c.min >= 1500 && c.max! <= 2200 && /an(?:nee|née|s)?\b|year|fond|founded|exercice/i.test(c.nom);

/** Peut servir de mesure. */
export const estMesure = (c: ColonneLue): boolean => c.genre === 'nombre' && !estIdentifiant(c) && !estAnnee(c);

const valeurs = new WeakMap<ResultatLu, Map<number, (number | null)[]>>();

/** Les nombres d'une colonne, gardés d'un appel à l'autre. */
export function nombresDe(r: ResultatLu, k: number): (number | null)[] {
  let parRang = valeurs.get(r);
  if (!parRang) valeurs.set(r, (parRang = new Map()));
  let lus = parRang.get(k);
  if (!lus) parRang.set(k, (lus = r.lignes.map((l) => nombreDe(valeurDe(l[k])))));
  return lus;
}
