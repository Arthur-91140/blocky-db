import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { lireColonnes } from '../src/index.ts';
import type { Cellule, Depart, Donnees, Graphique, ResultatLu, Terrain, Valeur, Vue } from '../src/index.ts';
import { nourrir } from '../src/index.ts';

/** Exécute comme le serveur : des tableaux de valeurs, et une coupure au plafond. */
export const executerSqlite = (db: DatabaseSync, max = 200_000) => (sql: string): ResultatLu => {
  const s = db.prepare(sql);
  const colonnes = s.columns().map((c) => ({ nom: c.name, type: c.type ?? '' }));
  s.setReturnArrays(true);
  const lignes: Cellule[][] = [];
  for (const l of s.iterate() as Iterable<unknown>) {
    if (lignes.length >= max) return { colonnes, lignes, tronque: true };
    lignes.push(l as Cellule[]);
  }
  return { colonnes, lignes, tronque: false };
};

export function base(script: string, table?: { nom: string; colonnes: string[]; lignes: SQLInputValue[][] }): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(script);
  if (table) {
    const s = db.prepare(`INSERT INTO ${table.nom} VALUES (${table.colonnes.map(() => '?').join(', ')})`);
    for (const l of table.lignes) s.run(...l);
  }
  return db;
}

export const depart = (sql: string, r: ResultatLu, dialecte: Depart['dialecte'] = 'sqlite'): Depart => ({ sql, dialecte, colonnes: lireColonnes(r) });

const arrondi = (v: Valeur) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v);
/** Mêmes lignes, dans n'importe quel ordre et aux derniers chiffres près. */
export const comparables = (lignes: readonly Valeur[][]): string[] => lignes.map((l) => JSON.stringify(l.map(arrondi))).sort();

/** Nourrit le même graphique deux fois : par la base, puis par le navigateur seul. */
export async function desDeuxFacons(sql: string, executer: (sql: string) => ResultatLu | Promise<ResultatLu>, g: Graphique, vue: Vue = {}, dialecte: Depart['dialecte'] = 'sqlite'): Promise<{ base: Donnees; ici: Donnees }> {
  const lu = await executer(sql);
  const d = depart(sql, lu, dialecte);
  const terrain: Terrain = { depart: d, executer: async (s) => executer(s) };
  return { base: await nourrir(terrain, g, vue), ici: await nourrir({ ...terrain, lu }, g, vue) };
}
