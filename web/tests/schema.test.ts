import type { TableSchema } from '@blocky-db/sql';
import { describe, expect, it } from 'vitest';
import { disposerSchema, nomComplet, tableVisee } from '../src/schema/disposition.ts';

const table = (nom: string, vers: string[] = [], schema: string | null = null): TableSchema => ({
  schema, nom, genre: 'table', colonnes: [], lignes: null, cles: vers.map((t) => ({ colonnes: ['x'], table: t, cibles: ['id'] })),
});

describe('plan de la base', () => {
  it('range de gauche à droite, des tables désignées à celles qui les désignent', () => {
    const p = disposerSchema([table('lignes', ['commandes', 'produits']), table('commandes', ['clients']), table('clients'), table('produits'), table('seule')]);
    expect([p.clients!.x < p.commandes!.x, p.commandes!.x < p.lignes!.x, p.produits!.x === p.clients!.x, p.seule!.x > p.lignes!.x]).toEqual([true, true, true, true]);
  });

  it('ne boucle pas sur deux tables qui se désignent l’une l’autre', () => {
    expect(Object.keys(disposerSchema([table('a', ['b']), table('b', ['a']), table('c', ['c'])]))).toHaveLength(3);
  });

  it('distingue deux tables de même nom', () => {
    const tables = [table('comptes'), table('comptes', [], 'auth'), table('jetons', ['comptes'], 'auth')];
    expect(Object.keys(disposerSchema(tables)).sort()).toEqual(['auth.comptes', 'auth.jetons', 'comptes']);
    expect(nomComplet(tableVisee(tables, tables[2]!, 'comptes')!)).toBe('auth.comptes');
  });
});
