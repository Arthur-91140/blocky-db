import { describe, expect, it } from 'vitest';
import { reunir } from '../src/etat/classeurs.ts';
import type { Onglet } from '../src/etat/documents.ts';

const o = (id: string, quand: number, sql = `${id}${quand}`): Onglet => ({ id, nom: '', sql, places: {}, quand });
const noms = (l: Onglet[]) => l.map((x) => x.sql);

describe('réunir deux versions', () => {
  it('garde la plus récente de chaque requête, dans l’ordre d’ici', () => {
    expect(noms(reunir([o('a', 5), o('b', 1)], [o('b', 9), o('a', 2)]))).toEqual(['a5', 'b9']);
  });

  it('n’en perd aucune', () => {
    expect(noms(reunir([o('a', 1), o('neuve', 3)], [o('a', 1), o('ailleurs', 2)]))).toEqual(['a1', 'neuve3', 'ailleurs2']);
  });

  it('écarte les exemples jamais touchés, sauf s’ils sont déjà dans le compte', () => {
    expect(noms(reunir([o('exemple', 0), o('gardee', 0)], [o('gardee', 4), o('x', 1)]))).toEqual(['gardee4', 'x1']);
  });
});
