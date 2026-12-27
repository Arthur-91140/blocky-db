/** Place les tables du plan : celles qu'on désigne à gauche, celles qui les désignent à droite. */

import type { TableSchema } from '@blocky-db/sql';

export const LARGEUR = 200;
const TITRE = 29;
const LIGNE = 23;
const COLONNES_MAX = 14;

export const hauteurDe = (t: TableSchema) => TITRE + 9 + LIGNE * Math.min(t.colonnes.length, COLONNES_MAX + 1);
export const colonnesMontrees = (t: TableSchema) => (t.colonnes.length > COLONNES_MAX + 1 ? t.colonnes.slice(0, COLONNES_MAX) : t.colonnes);

/** Nom complet : deux espaces PostgreSQL peuvent avoir chacun leur table du même nom. */
export const nomComplet = (t: TableSchema): string => (t.schema ? `${t.schema}.${t.nom}` : t.nom);

/** Table qu'une clé désigne : celle du même espace d'abord. */
export function tableVisee(tables: readonly TableSchema[], depuis: TableSchema, nom: string): TableSchema | undefined {
  const candidates = tables.filter((t) => t.nom === nom);
  return candidates.find((t) => t.schema === depuis.schema) ?? candidates[0];
}

export function disposerSchema(tables: TableSchema[], hauteurMax = 900): Record<string, { x: number; y: number }> {
  const parentsDe = new Map(tables.map((t) => [t, t.cles.map((c) => tableVisee(tables, t, c.table)).filter((p) => p !== undefined && p !== t) as TableSchema[]]));
  const rangs = new Map<TableSchema, number>();
  const rang = (t: TableSchema, vues: Set<TableSchema>): number => {
    const connu = rangs.get(t);
    if (connu !== undefined) return connu;
    // Deux tables qui se désignent l'une l'autre : on arrête de remonter
    if (vues.has(t)) return 0;
    const parents = parentsDe.get(t)!;
    const r = parents.length ? 1 + Math.max(...parents.map((p) => rang(p, new Set([...vues, t])))) : 0;
    rangs.set(t, r);
    return r;
  };
  for (const t of tables) rang(t, new Set());

  const citees = new Set([...parentsDe.values()].flat());
  const isolees = tables.filter((t) => t.cles.length === 0 && !citees.has(t));
  const reliees = tables.filter((t) => !isolees.includes(t));
  const places: Record<string, { x: number; y: number }> = {};
  let x = 24;
  const empiler = (liste: TableSchema[], ecart: number) => {
    let y = 24;
    for (const t of liste) {
      if (y > 24 && y + hauteurDe(t) > hauteurMax) {
        x += LARGEUR + 50;
        y = 24;
      }
      places[nomComplet(t)] = { x, y };
      y += hauteurDe(t) + 28;
    }
    if (liste.length) x += LARGEUR + ecart;
  };
  for (let r = 0; r <= Math.max(0, ...rangs.values()); r++) {
    const colonne = reliees.filter((t) => rangs.get(t) === r);
    // À hauteur de ses parents, une table croise moins de traits
    const hauteur = (t: TableSchema) => {
      const ys = parentsDe.get(t)!.map((p) => places[nomComplet(p)]?.y).filter((y) => y !== undefined);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
    };
    empiler(colonne.sort((a, b) => hauteur(a) - hauteur(b) || a.nom.localeCompare(b.nom)), 90);
  }
  empiler(isolees, 50);
  return places;
}
