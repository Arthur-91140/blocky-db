import { describe, expect, it } from 'vitest';
import { ecrire, lire, remplacerVariables, variablesDe } from '../src/index.ts';

describe('variables d’une requête', () => {
  it('les trouve dans les deux dialectes, une fois chacune', () => {
    const sql = "SELECT ':non', x -- :non plus\nFROM t WHERE a = :pays AND b > :année AND c = :pays";
    expect(variablesDe(sql, 'sqlite')).toEqual(['pays', 'année']);
    expect(variablesDe(`${sql} AND d::text = e[1:n] AND f[:i] = 1`, 'postgres')).toEqual(['pays', 'année']);
  });

  it('écrit chaque valeur à sa place, sans qu’un texte puisse en sortir', () => {
    const remplacer = (sql: string, valeurs: Parameters<typeof remplacerVariables>[2], d: 'sqlite' | 'postgres' = 'sqlite') => remplacerVariables(sql, d, valeurs);
    expect(remplacer('WHERE a = :a AND b = :b', { a: "L'Isle'; DROP TABLE t; --", b: 3.5 })).toBe("WHERE a = 'L''Isle''; DROP TABLE t; --' AND b = 3.5");
    expect(remplacer('SELECT :ok, :vide, :inconnue', { ok: true, vide: null }, 'postgres')).toBe('SELECT TRUE, NULL, NULL');
    expect(remplacer('SELECT :constructor', {})).toBe('SELECT NULL');
  });

  it('n’écrit une liste entière que dans IN', () => {
    const sql = '(:p IS NULL OR pays IN (:p) OR pays = :p)';
    expect(remplacerVariables(sql, 'sqlite', { p: ['France', 'Japon'] })).toBe("('France' IS NULL OR pays IN ('France', 'Japon') OR pays = 'France')");
    expect(remplacerVariables(sql, 'sqlite', { p: [] })).toBe('(NULL IS NULL OR pays IN (NULL) OR pays = NULL)');
  });

  it('laisse les vues relire et réécrire une requête PostgreSQL qui en contient', () => {
    const sql = 'SELECT nom\nFROM clients\nWHERE ville = :ville;';
    expect(ecrire(lire(sql, { dialecte: 'postgres' }), 'postgres')).toBe(sql);
  });
});
