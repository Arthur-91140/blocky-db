/** Ce qui change d'un moteur à l'autre : mots réservés, priorités, fonctions proposées. */

export type Dialecte = 'sqlite' | 'postgres';

/**
 * Mots qui ne peuvent pas servir d'alias sans AS, et qu'il faut mettre entre
 * guillemets quand une table ou une colonne porte ce nom.
 */
export const MOTS_RESERVES = new Set(
  `ALL ALTER AND ANY AS ASC BETWEEN BY CASE CAST CHECK COLLATE COMMIT CONSTRAINT CREATE CROSS
   CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP DEFAULT DELETE DESC DISTINCT DROP ELSE END EXCEPT
   EXISTS FETCH FOR FOREIGN FROM FULL GLOB GROUP HAVING ILIKE IN INNER INSERT INTERSECT INTO IS
   ISNULL JOIN LEFT LIKE LIMIT MATCH NATURAL NOT NOTNULL NULL OFFSET ON OR ORDER OUTER PRIMARY
   REFERENCES REGEXP RETURNING RIGHT SELECT SET SIMILAR TABLE THEN TO TRANSACTION TRUE FALSE UNION
   UNIQUE UPDATE USING VALUES WHEN WHERE WINDOW WITH`.split(/\s+/),
);

/** Fonctions qui résument plusieurs lignes en une. */
const AGREGATS_COMMUNS = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'];

export const AGREGATS: Record<Dialecte, readonly string[]> = {
  sqlite: [...AGREGATS_COMMUNS, 'GROUP_CONCAT', 'TOTAL'],
  postgres: [...AGREGATS_COMMUNS, 'STRING_AGG', 'ARRAY_AGG', 'BOOL_AND', 'BOOL_OR', 'JSON_AGG', 'JSONB_AGG'],
};

/** Fonctions qui n'ont de sens qu'avec OVER. */
export const FONCTIONS_FENETRE: readonly string[] = [
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'PERCENT_RANK', 'CUME_DIST', 'NTILE',
  'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE', 'NTH_VALUE',
];

/** Fonctions ligne à ligne proposées dans les menus, avec leur nombre d'arguments habituel. */
const FONCTIONS_COMMUNES: Record<string, number> = {
  ABS: 1, ROUND: 2, CEIL: 1, FLOOR: 1, UPPER: 1, LOWER: 1, LENGTH: 1, TRIM: 1, REPLACE: 3,
  SUBSTR: 3, COALESCE: 2, NULLIF: 2,
};

export const FONCTIONS: Record<Dialecte, Record<string, number>> = {
  sqlite: {
    ...FONCTIONS_COMMUNES, IFNULL: 2, IIF: 3, INSTR: 2, PRINTF: 2, DATE: 1, TIME: 1, DATETIME: 1,
    JULIANDAY: 1, STRFTIME: 2, UNIXEPOCH: 1, JSON_EXTRACT: 2, TYPEOF: 1, RANDOM: 0, HEX: 1,
  },
  postgres: {
    ...FONCTIONS_COMMUNES, CONCAT: 2, SPLIT_PART: 3, TO_CHAR: 2, TO_DATE: 2, DATE_TRUNC: 2,
    DATE_PART: 2, AGE: 1, NOW: 0, GREATEST: 2, LEAST: 2, INITCAP: 1, RANDOM: 0, MD5: 1,
  },
};

export function estAgregat(nom: string): boolean {
  const n = nom.toUpperCase();
  return AGREGATS.sqlite.includes(n) || AGREGATS.postgres.includes(n);
}

/** Une fonction connue s'écrit en majuscules, les autres gardent leur casse. */
export function nomDeFonction(nom: string): string {
  const n = nom.toUpperCase();
  const connue =
    estAgregat(n) || FONCTIONS_FENETRE.includes(n) || n in FONCTIONS.sqlite || n in FONCTIONS.postgres;
  return connue ? n : nom;
}

/**
 * Priorité des opérateurs, du plus faible au plus fort.
 * Les deux moteurs ne rangent pas `||` au même endroit : SQLite le fait passer
 * avant la multiplication, PostgreSQL après l'addition.
 */
export const PRIORITE = {
  OU: 1,
  ET: 2,
  NON: 3,
  EST: 4,
  COMPARAISON: 5,
  APPARTENANCE: 6,
  UNAIRE: 20,
} as const;

const COMPARAISONS = new Set(['=', '<>', '<', '<=', '>', '>=']);
const EST = new Set(['IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM']);
const MOTIFS = new Set([
  'LIKE', 'NOT LIKE', 'ILIKE', 'NOT ILIKE', 'GLOB', 'NOT GLOB', 'REGEXP', 'NOT REGEXP',
  'MATCH', 'NOT MATCH', 'SIMILAR TO', 'NOT SIMILAR TO',
]);

export function prioriteOperateur(operateur: string, dialecte: Dialecte): number {
  if (dialecte === 'sqlite') {
    if (EST.has(operateur) || MOTIFS.has(operateur) || operateur === '=' || operateur === '<>') return PRIORITE.EST;
    if (COMPARAISONS.has(operateur)) return PRIORITE.APPARTENANCE;
    switch (operateur) {
      case '&': case '|': case '<<': case '>>': return 8;
      case '+': case '-': return 9;
      case '*': case '/': case '%': return 10;
      default: return 11;
    }
  }
  if (EST.has(operateur)) return PRIORITE.EST;
  if (COMPARAISONS.has(operateur)) return PRIORITE.COMPARAISON;
  if (MOTIFS.has(operateur)) return PRIORITE.APPARTENANCE;
  switch (operateur) {
    case '+': case '-': return 9;
    case '*': case '/': case '%': return 10;
    case '^': return 11;
    default: return 8;
  }
}

/** Un nom peut-il s'écrire tel quel, sans guillemets ? */
export function nomSimple(nom: string, dialecte: Dialecte): boolean {
  if (!/^[\p{L}_][\p{L}\p{N}_$]*$/u.test(nom)) return false;
  if (MOTS_RESERVES.has(nom.toUpperCase())) return false;
  return dialecte === 'sqlite' || nom === nom.toLowerCase();
}

export function ecrireNom(nom: string, dialecte: Dialecte): string {
  return nomSimple(nom, dialecte) ? nom : `"${nom.replaceAll('"', '""')}"`;
}

export function ecrireTexte(valeur: string): string {
  return `'${valeur.replaceAll("'", "''")}'`;
}
