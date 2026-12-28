import { ErreurSql, lire } from '@blocky-db/sql';
import type { Dialecte, Schema } from '@blocky-db/sql';
import { describe, expect, it } from 'vitest';
import { ErreurApi } from '../src/api.ts';
import { expliquer, expliquerLecture } from '../src/langue/erreurs.ts';

const schema = (dialecte: Dialecte): Schema => ({
  dialecte,
  tables: [{
    schema: null, nom: 'jeux', genre: 'table', cles: [], lignes: null,
    colonnes: ['id', 'titre', 'prix'].map((nom) => ({ nom, type: '', cle: false, obligatoire: false })),
  }],
});

function faute(sql: string, message: string, dialecte: Dialecte = 'sqlite', detail: Record<string, unknown> = {}) {
  const e = expliquer(new ErreurApi(422, { code: 'moteur_sql', message, detail: { instruction: 0, ...detail } }), { sql, dialecte, schema: schema(dialecte) });
  return { titre: e.titre, aide: e.aide, ou: e.pos && sql.slice(e.pos.debut, e.pos.fin) };
}

describe('erreurs des moteurs', () => {
  it('propose le nom le plus proche et montre le mot fautif', () => {
    expect(faute('SELECT * FROM jeu', 'no such table: jeu')).toEqual({
      titre: 'La table « jeu » n’existe pas dans cette base.', aide: 'Vouliez-vous dire « jeux » ?', ou: 'jeu',
    });
    expect(faute('SELECT j.tite FROM jeux j', 'no such column: j.tite')).toMatchObject({ aide: 'Vouliez-vous dire « titre » ?', ou: 'tite' });
  });

  it('dit pourquoi une définition de table n’a pas changé', () => {
    const sql = "PRAGMA writable_schema = ON; UPDATE sqlite_master SET sql = ''";
    const dire = (raison: string) => expliquer(new ErreurApi(422, { code: 'moteur_definition', message: 'x', detail: { instruction: 1, raison, complement: 'jeux' } }), { sql, dialecte: 'sqlite', schema: schema('sqlite') });
    expect(dire('lignes')).toMatchObject({ titre: 'La définition de « jeux » n’a pas été changée.', aide: 'Des lignes ne respectent pas la nouvelle contrainte. Corrigez-les d’abord.', origine: 'x' });
    expect(new Set(['objet', 'colonnes', 'lignes'].map((r) => dire(r).aide)).size).toBe(3);
  });

  it('explique les guillemets employés pour un texte', () => {
    expect(faute('SELECT * FROM jeux WHERE titre = "Hades"', 'no such column: "Hades" - should this be a string literal in single-quotes?')).toMatchObject({
      titre: 'La colonne « Hades » n’existe pas dans les tables utilisées.', aide: 'S’il s’agit d’un texte, entourez-le d’apostrophes : \'Hades\'.', ou: 'Hades',
    });
  });

  it('situe la faute dans la bonne instruction', () => {
    const sql = 'SELECT 1; SELECT absent FROM jeux';
    expect(faute(sql, 'no such column: absent', 'sqlite', { instruction: 1 }).ou).toBe('absent');
  });

  it('suit la position donnée par PostgreSQL', () => {
    expect(faute('SELECT titre, COUNT(*) FROM jeux', 'column "jeux.titre" must appear in the GROUP BY clause or be used in an aggregate function', 'postgres', { origine: '42803', position: 7 })).toEqual({
      titre: '« jeux.titre » doit figurer dans GROUP BY ou dans une fonction comme COUNT ou MAX.', aide: null, ou: 'titre',
    });
  });

  it('reste honnête devant un message inconnu', () => {
    const e = expliquer(new ErreurApi(422, { code: 'moteur_sql', message: 'something odd', detail: {} }), { sql: 'SELECT 1', dialecte: 'sqlite', schema: schema('sqlite') });
    expect(e).toMatchObject({ titre: 'La base a refusé cette requête.', origine: 'something odd' });
  });
});

describe('erreurs de lecture', () => {
  it.each([
    ['SELECT id FROM', 'La requête s’arrête trop tôt : il manque un nom de table.'],
    ['SELECT id, FROM jeux', '« FROM » n’est pas à sa place : il faut une valeur ou une colonne.'],
    ["SELECT 'abc", 'Une apostrophe n’est jamais refermée.'],
    ['SELECT id FROM jeux WHERE (a = 1', 'Cette parenthèse n’est jamais refermée.'],
  ])('%s', (sql, phrase) => {
    try {
      lire(sql, { dialecte: 'sqlite' });
      throw new Error('aucune erreur');
    } catch (e) {
      expect(e).toBeInstanceOf(ErreurSql);
      expect(expliquerLecture(e as ErreurSql)).toBe(phrase);
    }
  });
});
