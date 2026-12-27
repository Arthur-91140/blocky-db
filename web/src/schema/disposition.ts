/** Place les tables du plan : celles qu'on désigne à gauche, celles qui les désignent à droite. */

import type { TableSchema } from '@blocky-db/sql';

export const LARGEUR = 200;
const TITRE = 29;
const LIGNE = 23;
const COLONNES_MAX = 14;

export const hauteurDe = (t: TableSchema) => TITRE + 9 + LIGNE * Math.min(t.colonnes.length, COLONNES_MAX + 1);
export const colonnesMontrees = (t: TableSchema) => (t.colonnes.length > COLONNES_MAX + 1 ? t.colonnes.slice(0, COLONNES_MAX) : t.colonnes);

export function disposerSchema(tables: TableSchema[], hauteurMax = 900): Record<string, { x: number; y: number }> {
  const parNom = new Map(tables.map((t) => [t.nom, t]));
  const rangs = new Map<string, number>();
  const rang = (t: TableSchema, vues: Set<string>): number => {
    const connu = rangs.get(t.nom);
    if (connu !== undefined) return connu;
    // Deux tables qui se désignent l'une l'autre : on arrête de remonter
    if (vues.has(t.nom)) return 0;
    const parents = t.cles.map((c) => parNom.get(c.table)).filter((p) => p !== undefined && p !== t) as TableSchema[];
    const r = parents.length ? 1 + Math.max(...parents.map((p) => rang(p, new Set([...vues, t.nom])))) : 0;
    rangs.set(t.nom, r);
    return r;
  };
  for (const t of tables) rang(t, new Set());

  const citees = new Set(tables.flatMap((t) => t.cles.map((c) => c.table)));
  const isolees = tables.filter((t) => t.cles.length === 0 && !citees.has(t.nom));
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
      places[t.nom] = { x, y };
      y += hauteurDe(t) + 28;
    }
    if (liste.length) x += LARGEUR + ecart;
  };
  for (let r = 0; r <= Math.max(0, ...rangs.values()); r++) {
    const colonne = reliees.filter((t) => rangs.get(t.nom) === r);
    // À hauteur de ses parents, une table croise moins de traits
    const hauteur = (t: TableSchema) => {
      const ys = t.cles.map((c) => places[c.table]?.y).filter((y) => y !== undefined);
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0;
    };
    empiler(colonne.sort((a, b) => hauteur(a) - hauteur(b) || a.nom.localeCompare(b.nom)), 90);
  }
  empiler(isolees, 50);
  return places;
}
