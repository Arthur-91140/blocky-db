/** La description d'un dashboard : ses tuiles, leurs requêtes et ses variables. Aucune donnée. */

import type { Dialecte } from '@blocky-db/sql';
import type { ColonneLue } from './colonnes.ts';
import { lireGraphique } from './description.ts';
import type { Graphique } from './description.ts';
import { booleen, entier, liste, nombre, objet, parmi, texte } from './lecture.ts';
import type { Lecteur } from './lecture.ts';
import type { Valeur } from './valeurs.ts';

/** La grille a douze colonnes : elle se partage en deux, trois, quatre ou six. */
export const COLONNES = 12;
export const TUILES_MAX = 60;
export const VARIABLES_MAX = 20;
export const SQL_MAX = 50_000;
const COLONNES_MAX = 200;
/** Minutes entre deux relectures. 0 : seulement à l'ouverture et sur demande. */
export const RYTHMES = [0, 1, 5, 15, 60] as const;
export type Rythme = (typeof RYTHMES)[number];

export interface Place {
  x: number;
  y: number;
  /** Largeur et hauteur, en cases. */
  l: number;
  h: number;
}

/** Ce qu'une tuile retient de ses colonnes. Ni bornes ni valeurs : ce seraient déjà des données. */
export type ColonneGardee = Pick<ColonneLue, 'nom' | 'origine' | 'type' | 'genre' | 'forme' | 'decalage' | 'entiers'>;

export const garderLesColonnes = (l: readonly ColonneLue[]): ColonneGardee[] =>
  l.slice(0, COLONNES_MAX).map(({ nom, origine, type, genre, forme, decalage, entiers }) => ({
    nom, origine, type, genre, ...(forme ? { forme } : {}), ...(decalage ? { decalage } : {}), ...(entiers !== undefined ? { entiers } : {}),
  }));

export const retrouverLesColonnes = (l: readonly ColonneGardee[]): ColonneLue[] => l.map((c) => ({ ...c, distinctes: 0, vides: 0, longueur: 0 }));

export interface Tuile {
  id: string;
  genre: 'graphique' | 'tableau' | 'texte';
  titre: string;
  place: Place;
  /** Base interrogée : `exemple:fr`, `base:<id>` ou `pg:<id>`. */
  source?: string;
  dialecte?: Dialecte;
  sql?: string;
  colonnes?: ColonneGardee[];
  graphique?: Graphique;
  texte?: string;
  /** Un clic ailleurs ne la filtre pas. */
  fixe?: boolean;
}

export interface Variable {
  /** Tel qu'on l'écrit après les deux points. */
  nom: string;
  libelle: string;
  genre: 'texte' | 'nombre' | 'date' | 'liste';
  /** Plusieurs valeurs à la fois, pour une liste. */
  plusieurs?: boolean;
  /** Valeurs au départ. Vide : aucune, donc NULL dans la requête. */
  defaut: Valeur[];
  /** Requête dont la première colonne donne les choix d'une liste. */
  choix?: { source: string; dialecte: Dialecte; sql: string };
}

export interface Dashboard {
  id: string;
  nom: string;
  tuiles: Tuile[];
  variables: Variable[];
  rythme: Rythme;
  /** Dernière modification. 0 pour un exemple jamais touché. */
  quand: number;
}

/** Plus petite taille où chaque genre de tuile reste lisible. */
export const TAILLE_MIN: Record<Tuile['genre'], Pick<Place, 'l' | 'h'>> = {
  graphique: { l: 2, h: 3 }, tableau: { l: 3, h: 4 }, texte: { l: 2, h: 1 },
};

const lireSource: Lecteur<string> = (x) => (typeof x === 'string' && /^(?:exemple(?::(?:fr|en))?|(?:base|pg):[0-9a-f-]{36})$/.test(x) ? x : undefined);
const lireDialecte = parmi(['sqlite', 'postgres'] as const);
const lireValeur: Lecteur<Valeur> = (x) => (x === null ? null : (texte(500)(x) ?? nombre()(x) ?? booleen(x)));
const identifiant: Lecteur<string> = (x) => (typeof x === 'string' && /^[\w-]{1,40}$/.test(x) ? x : undefined);

const lirePlace: Lecteur<Place> = (x) => {
  const p = objet<Place>({ x: entier(0, COLONNES - 1), y: entier(0, 10_000), l: entier(1, COLONNES), h: entier(1, 60) }, ['x', 'y', 'l', 'h'])(x);
  return p && { ...p, x: Math.min(p.x, COLONNES - p.l) };
};

const lireColonne = objet<ColonneGardee>(
  { nom: texte(200), origine: texte(200), type: texte(80), genre: parmi(['nombre', 'date', 'texte', 'booleen', 'autre']), forme: parmi(['mois', 'jour', 'instant']), decalage: booleen, entiers: booleen },
  ['nom', 'origine', 'type', 'genre'],
);

const lireTuile: Lecteur<Tuile> = (x) => {
  const t = objet<Tuile>(
    {
      id: identifiant, genre: parmi(['graphique', 'tableau', 'texte']), titre: texte(200), place: lirePlace, source: lireSource, dialecte: lireDialecte,
      sql: texte(SQL_MAX), colonnes: liste(lireColonne, COLONNES_MAX), graphique: (g) => lireGraphique(g) ?? undefined, texte: texte(10_000), fixe: booleen,
    },
    ['id', 'genre', 'place'],
  )(x);
  if (!t) return undefined;
  if (t.genre !== 'texte' && (!t.source || !t.dialecte || t.sql === undefined)) return undefined;
  if (t.genre === 'graphique' && !t.graphique) return undefined;
  return { ...t, titre: t.titre ?? '' };
};

export const NOM_VARIABLE = /^[\p{L}_][\p{L}\p{N}_]{0,39}$/u;

const lireVariable: Lecteur<Variable> = (x) => {
  const v = objet<Variable>(
    {
      nom: (n) => (typeof n === 'string' && NOM_VARIABLE.test(n) ? n : undefined), libelle: texte(80), genre: parmi(['texte', 'nombre', 'date', 'liste']), plusieurs: booleen,
      defaut: liste(lireValeur, 200),
      choix: objet({ source: lireSource, dialecte: lireDialecte, sql: texte(SQL_MAX) }, ['source', 'dialecte', 'sql']) as Lecteur<NonNullable<Variable['choix']>>,
    },
    ['nom', 'genre'],
  )(x);
  return v && { ...v, libelle: v.libelle || v.nom, defaut: v.defaut ?? [] };
};

const unParNom = <T>(l: T[], cle: (x: T) => string): T[] => [...new Map(l.map((x) => [cle(x), x])).values()];

/** Lit un dashboard venu du compte, d'un fichier ou d'un lien. Rend null si ce n'en est pas un. */
export function lireDashboard(x: unknown): Dashboard | null {
  const d = objet<Dashboard>(
    { id: identifiant, nom: texte(120), tuiles: liste(lireTuile, TUILES_MAX), variables: liste(lireVariable, VARIABLES_MAX), rythme: parmi(RYTHMES), quand: entier(0, Number.MAX_SAFE_INTEGER) },
    ['id', 'nom', 'tuiles'],
  )(x);
  return d ? { ...d, tuiles: unParNom(d.tuiles, (t) => t.id), variables: unParNom(d.variables ?? [], (v) => v.nom), rythme: d.rythme ?? 0, quand: d.quand ?? 0 } : null;
}

const seChevauchent = (a: Place, b: Place) => a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.h && b.y < a.y + a.h;

/** Première place libre pour une tuile de cette taille, en lisant la grille ligne par ligne. */
export function placeLibre(tuiles: readonly { place: Place }[], { l, h }: Pick<Place, 'l' | 'h'>): Place {
  const bas = tuiles.reduce((y, t) => Math.max(y, t.place.y + t.place.h), 0);
  for (let y = 0; y < bas; y++) {
    for (let x = 0; x + l <= COLONNES; x++) {
      const p = { x, y, l, h };
      if (!tuiles.some((t) => seChevauchent(t.place, p))) return p;
    }
  }
  return { x: 0, y: bas, l, h };
}
