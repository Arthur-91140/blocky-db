import type { TableSchema } from '@blocky-db/sql';
import { expect, it } from 'vitest';
import { tablesCitees } from '../src/etat/partage.ts';

const table = (nom: string, vers: string[] = []): TableSchema => ({
  schema: null, nom, genre: 'table', colonnes: [], lignes: 42, cles: vers.map((t) => ({ colonnes: ['x_id'], table: t, cibles: ['id'] })),
});

it('ne partage que les tables citées, sans leur nombre de lignes', () => {
  const tables = [table('jeux', ['studios', 'genres']), table('studios'), table('genres'), table('salaires')];
  const citees = tablesCitees('SELECT * FROM Jeux j JOIN "studios" s ON s.id = j.studio_id -- mes_genres', tables);
  expect(citees.map((t) => [t.nom, t.lignes, t.cles.map((c) => c.table)])).toEqual([['jeux', null, ['studios']], ['studios', null, []]]);
});
