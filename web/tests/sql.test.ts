import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import type { Schema } from '@blocky-db/sql';
import { describe, expect, it } from 'vitest';
import { colorer } from '../src/sql/coloration.ts';
import { suggerer } from '../src/sql/suggestions.ts';

const table = (nom: string, colonnes: string[]) => ({
  schema: null, nom, genre: 'table' as const, cles: [], lignes: null,
  colonnes: colonnes.map((c) => ({ nom: c, type: 'TEXT', cle: false, obligatoire: false })),
});
const schema: Schema = { dialecte: 'sqlite', tables: [table('jeux', ['id', 'titre', 'prix']), table('parties', ['id', 'jeu_id', 'score'])] };

describe('couleurs', () => {
  const teintes = (sql: string) => colorer(sql, 'sqlite').map((t) => `${sql.slice(t.debut, t.fin)}:${t.teinte}`);

  it('donne à chaque mot-clé la couleur de sa clause', () => {
    expect(teintes('SELECT titre AS t FROM jeux j LEFT JOIN parties AS p ON p.id = 3 WHERE a AND b GROUP BY c HAVING d ORDER BY e DESC LIMIT 2')).toEqual([
      'SELECT:select', 'AS:select', 'FROM:source', 'LEFT:source', 'JOIN:source', 'AS:source', 'ON:source', '3:valeur', 'WHERE:filtre', 'AND:filtre',
      'GROUP:groupe', 'BY:groupe', 'HAVING:filtre', 'ORDER:tri', 'BY:tri', 'DESC:tri', 'LIMIT:tri', '2:valeur',
    ]);
  });

  it('retrouve la couleur de la clause après une sous-requête', () => {
    expect(teintes('SELECT a FROM t WHERE x IN (SELECT b FROM u) AND y').slice(2)).toEqual([
      'WHERE:filtre', 'IN:filtre', 'SELECT:select', 'FROM:source', 'AND:filtre',
    ]);
  });

  it('distingue agrégats, autres fonctions et noms de colonnes', () => {
    expect(teintes('SELECT COUNT(x), round(y), t.order, left(z) FROM t')).toEqual([
      'SELECT:select', 'COUNT:groupe', 'round:calcul', 'left:calcul', 'FROM:source',
    ]);
  });

  it('colore quand même une requête en cours de frappe', () => {
    expect(teintes("SELECT 'abc")).toEqual(['SELECT:select', "'abc:valeur"]);
    expect(teintes('SELECT a -- note')).toEqual(['SELECT:select', '-- note:note']);
  });
});

describe('suggestions', () => {
  /** Le curseur est à la barre verticale. */
  const proposer = (sql: string) => {
    const position = sql.indexOf('|');
    const etat = EditorState.create({ doc: sql.replace('|', '') });
    return suggerer(() => schema)(new CompletionContext(etat, position, true))?.options.map((o) => o.label) ?? [];
  };

  it('propose les tables après FROM', () => {
    expect(proposer('SELECT * FROM |')).toEqual(['jeux', 'parties']);
  });

  it('propose les colonnes de la table désignée par son alias', () => {
    expect(proposer('SELECT p.| FROM jeux AS j JOIN parties p ON p.jeu_id = j.id')).toEqual(['id', 'jeu_id', 'score']);
    expect(proposer('SELECT j.t| FROM jeux AS j')).toEqual(['id', 'titre', 'prix']);
  });

  it('ne regarde que l’instruction en cours', () => {
    const p = proposer('SELECT * FROM jeux; SELECT | FROM parties');
    expect(p).toContain('score');
    expect(p).not.toContain('titre');
  });

  it('se tait dans un texte', () => {
    expect(proposer("SELECT * FROM jeux WHERE titre = 'ab|c'")).toEqual([]);
  });
});
