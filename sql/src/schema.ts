/** Structure d'une base, telle que le serveur la décrit. */

import type { Dialecte } from './dialecte.ts';

export interface ColonneSchema {
  nom: string;
  type: string;
  /** Fait partie de la clé primaire. */
  cle: boolean;
  obligatoire: boolean;
}

export interface CleEtrangere {
  colonnes: string[];
  table: string;
  cibles: string[];
}

export interface TableSchema {
  /** Espace de noms PostgreSQL, null quand il est inutile de le préciser. */
  schema: string | null;
  nom: string;
  genre: 'table' | 'vue';
  colonnes: ColonneSchema[];
  cles: CleEtrangere[];
  /** Nombre de lignes, exact pour SQLite et estimé pour PostgreSQL. */
  lignes: number | null;
}

export interface Schema {
  dialecte: Dialecte;
  tables: TableSchema[];
}

/** Compare deux noms comme le ferait le moteur. */
export function memeNom(a: string, b: string, dialecte: Dialecte): boolean {
  return dialecte === 'sqlite' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function trouverTable(schema: Schema, nom: string, espace: string | null = null): TableSchema | undefined {
  const candidates = schema.tables.filter((t) => memeNom(t.nom, nom, schema.dialecte));
  if (espace === null) return candidates.find((t) => t.schema === null) ?? candidates[0];
  return candidates.find((t) => t.schema === espace) ?? (espace === 'main' || espace === 'public' ? candidates[0] : undefined);
}
