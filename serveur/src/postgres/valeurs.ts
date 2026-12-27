/** Valeurs et types de PostgreSQL. Tout arrive en texte : rien ne se perd en route. */

import { enCellule } from '../commun/resultat.ts';
import type { Cellule } from '../commun/resultat.ts';

/** Types courants par identifiant, stables d'une version à l'autre (catalogue pg_type). */
export const TYPES_CONNUS: Record<number, string> = {
  16: 'boolean', 17: 'bytea', 18: 'char', 19: 'name', 20: 'bigint', 21: 'smallint', 23: 'integer', 25: 'text', 26: 'oid', 114: 'json', 142: 'xml',
  600: 'point', 650: 'cidr', 700: 'real', 701: 'double precision', 790: 'money', 829: 'macaddr', 869: 'inet', 1000: 'boolean[]', 1005: 'smallint[]',
  1007: 'integer[]', 1009: 'text[]', 1015: 'varchar[]', 1016: 'bigint[]', 1042: 'char', 1043: 'varchar', 1082: 'date', 1083: 'time', 1114: 'timestamp',
  1184: 'timestamptz', 1186: 'interval', 1231: 'numeric[]', 1266: 'timetz', 1560: 'bit', 1562: 'varbit', 1700: 'numeric', 2950: 'uuid', 3614: 'tsvector',
  3802: 'jsonb', 2278: 'void',
};

export function enCellulePg(v: string | null, type: number, texteMax?: number): { cellule: Cellule; poids: number } {
  if (v === null) return enCellule(null);
  switch (type) {
    case 16:
      return enCellule(v === 't');
    case 21:
    case 23:
    case 26:
      return enCellule(Number(v));
    case 20:
      return enCellule(BigInt(v));
    case 700:
    case 701:
      return Number.isFinite(Number(v)) ? enCellule(Number(v)) : enCellule(v);
    // Un nombre décimal exact garde toutes ses décimales, y compris les zéros
    case 1700:
      return /^-?\d/.test(v) ? { cellule: { entier: v }, poids: v.length + 12 } : enCellule(v);
    case 17:
      return v.startsWith('\\x') ? { cellule: { octets: (v.length - 2) / 2, debut: v.slice(2, 34) }, poids: 60 } : enCellule(v, texteMax);
    default:
      return enCellule(v, texteMax);
  }
}
