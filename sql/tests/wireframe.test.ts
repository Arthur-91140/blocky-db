import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  ajouterTable, apercuDeLEtape, basculerColonne, danger, ecrireRequete, estCochee, lire, nature, planDe, relier, requete,
  retirerTable, selection,
} from '../src/index.ts';
import type { InstructionRequete, Requete, Schema, TableSchema } from '../src/index.ts';

const t = (nom: string, colonnes: string[], cles: TableSchema['cles'] = []): TableSchema => ({
  schema: null, nom, genre: 'table', cles, lignes: null,
  colonnes: colonnes.map((c) => ({ nom: c, type: 'INTEGER', cle: c === 'id', obligatoire: false })),
});

const schema: Schema = {
  dialecte: 'sqlite',
  tables: [
    t('studios', ['id', 'nom']),
    t('jeux', ['id', 'titre', 'studio_id', 'prix'], [{ colonnes: ['studio_id'], table: 'studios', cibles: ['id'] }]),
    t('parties', ['id', 'jeu_id', 'score'], [{ colonnes: ['jeu_id'], table: 'jeux', cibles: ['id'] }]),
    t('notes', ['id', 'texte']),
  ],
};
const [studios, jeux, parties, notes] = schema.tables as [TableSchema, TableSchema, TableSchema, TableSchema];
const lireRequete = (sql: string): Requete => (lire(sql, { dialecte: 'sqlite' })[0] as InstructionRequete).requete;
const sql = (r: Requete) => ecrireRequete(r, 'sqlite');

describe('plan', () => {
  it('enchaîne les étapes dans l’ordre où elles s’appliquent', () => {
    const r = lireRequete(`SELECT j.titre, COUNT(*) FROM parties p JOIN jeux j ON j.id = p.jeu_id WHERE p.score > 1
      GROUP BY j.titre HAVING COUNT(*) > 2 ORDER BY 2 LIMIT 3`);
    const { etapes, fils } = planDe(r);
    expect(etapes.map((e) => e.id)).toEqual([
      '0:table:p', '0:table:j', '0:jointure:j', '0:filtre', '0:groupes', '0:filtreGroupe', '0:colonnes', 'tri', 'limite',
    ]);
    expect(fils.slice(0, 2)).toMatchObject([
      { de: '0:table:p', vers: '0:jointure:j', entree: 'a', colonne: 'jeu_id' },
      { de: '0:table:j', vers: '0:jointure:j', entree: 'b', colonne: 'id' },
    ]);
    expect(fils).toHaveLength(8);
  });

  it('réunit les branches d’une UNION', () => {
    const { fils } = planDe(lireRequete('SELECT id FROM jeux UNION SELECT id FROM studios'));
    expect(fils.map((f) => `${f.de}>${f.vers}`)).toEqual(['0:table:jeux>0:colonnes', '1:table:studios>1:colonnes', '0:colonnes>lien:1', '1:colonnes>lien:1']);
  });
});

describe('données à chaque étape', () => {
  const base = new DatabaseSync(':memory:');
  base.exec(`
    CREATE TABLE studios (id INTEGER PRIMARY KEY, nom); CREATE TABLE jeux (id INTEGER PRIMARY KEY, titre, studio_id, prix);
    CREATE TABLE parties (id INTEGER PRIMARY KEY, jeu_id, score);
    INSERT INTO studios VALUES (1, 'A'), (2, 'B');
    INSERT INTO jeux VALUES (1, 'x', 1, 10), (2, 'y', 2, 20), (3, 'z', 2, 30);
    INSERT INTO parties VALUES (1, 1, 5), (2, 1, 6), (3, 2, 7), (4, 2, 1), (5, 3, 9), (6, 1, 8);`);

  it('compte les lignes qui sortent de chaque étape', () => {
    const r = lireRequete(`WITH chers AS (SELECT * FROM jeux WHERE prix > 5)
      SELECT c.titre, COUNT(*) AS n FROM parties p JOIN chers c ON c.id = p.jeu_id WHERE p.score > 1
      GROUP BY c.titre HAVING SUM(p.score) > 7 ORDER BY n DESC LIMIT 1`);
    const comptes = planDe(r).etapes.map((e) => {
      const { compte, lignes } = apercuDeLEtape(r, e, 'sqlite');
      const n = Object.values(base.prepare(compte).get()!)[0];
      expect(base.prepare(lignes).all()).toHaveLength(n as number);
      return [e.genre, n];
    });
    expect(comptes).toEqual([
      ['table', 6], ['table', 3], ['jointure', 6], ['filtre', 5], ['groupes', 3], ['filtreGroupe', 2], ['colonnes', 2], ['tri', 2], ['limite', 1],
    ]);
  });
});

describe('gestes', () => {
  it('ajoute des tables et les relie par leurs clés étrangères', () => {
    const r = requete({ selections: [selection()] });
    ajouterTable(r, 0, jeux, schema);
    expect(sql(r)).toBe('SELECT *\nFROM jeux');
    ajouterTable(r, 0, parties, schema);
    ajouterTable(r, 0, studios, schema);
    ajouterTable(r, 0, notes, schema);
    expect(sql(r)).toBe(`SELECT *
FROM jeux
JOIN parties ON parties.jeu_id = jeux.id
JOIN studios ON jeux.studio_id = studios.id
CROSS JOIN notes`);
  });

  it('précise les colonnes nues quand une deuxième table arrive', () => {
    const r = lireRequete('SELECT id, titre AS t FROM jeux WHERE prix > 3 ORDER BY t, prix');
    ajouterTable(r, 0, parties, schema);
    expect(sql(r)).toBe(`SELECT jeux.id, jeux.titre AS t
FROM jeux
JOIN parties ON parties.jeu_id = jeux.id
WHERE jeux.prix > 3
ORDER BY t, jeux.prix`);
  });

  it('donne un autre nom à une table ajoutée deux fois', () => {
    const r = lireRequete('SELECT * FROM notes');
    ajouterTable(r, 0, notes, schema);
    expect(sql(r)).toBe('SELECT *\nFROM notes\nCROSS JOIN notes AS notes_2');
  });

  it('relie deux colonnes à la main', () => {
    const r = lireRequete('SELECT * FROM jeux CROSS JOIN notes');
    relier(r, 0, { table: 'notes', colonne: 'id' }, { table: 'jeux', colonne: 'id' }, schema);
    relier(r, 0, { table: 'jeux', colonne: 'titre' }, { table: 'notes', colonne: 'texte' }, schema);
    expect(sql(r)).toBe('SELECT *\nFROM jeux\nJOIN notes ON notes.id = jeux.id AND notes.texte = jeux.titre');
  });

  it('retire une table et tout ce qui en parlait', () => {
    const r = lireRequete(`SELECT j.titre, s.nom FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN studios s ON s.id = j.studio_id
      WHERE p.score > 1 AND j.prix > 2 ORDER BY s.nom`);
    retirerTable(r, 0, 's', schema);
    retirerTable(r, 0, 'p', schema);
    expect(sql(r)).toBe('SELECT j.titre\nFROM jeux AS j\nWHERE j.prix > 2');
  });

  it('coche et décoche les colonnes, étoile comprise', () => {
    const r = lireRequete('SELECT * FROM studios');
    const s = r.selections[0]!;
    const nom = { table: 'studios', colonne: 'nom' };
    expect(estCochee(s, nom, schema)).toBe(true);
    basculerColonne(r, 0, nom, schema);
    expect(sql(r)).toBe('SELECT id\nFROM studios');
    basculerColonne(r, 0, nom, schema);
    expect(sql(r)).toBe('SELECT id, nom\nFROM studios');
  });
});

describe('nature et danger', () => {
  const une = (s: string, d: 'sqlite' | 'postgres' = 'sqlite') => lire(s, { dialecte: d })[0]!;

  it.each([
    ['SELECT 1', 'lecture'], ['EXPLAIN DELETE FROM t', 'lecture'], ['PRAGMA user_version', 'reglage'], ['CREATE TABLE t (a)', 'structure'],
    ['BEGIN', 'transaction'], ['DELETE FROM t', 'ecriture'], ['WITH a AS (SELECT 1) DELETE FROM t', 'ecriture'], ['VALUES (1)', 'lecture'],
  ] as const)('%s : %s', (s, n) => {
    expect(nature(une(s), 'sqlite')).toBe(n);
  });

  it('demande confirmation pour ce qui efface sans filtre', () => {
    expect(danger(une('DELETE FROM jeux'), 'sqlite')).toEqual({ genre: 'tout_supprimer', objet: 'jeux', comptage: 'SELECT COUNT(*) FROM jeux' });
    expect(danger(une('UPDATE jeux SET prix = 0'), 'sqlite')?.genre).toBe('tout_modifier');
    expect(danger(une('DROP TABLE IF EXISTS main."jeux"'), 'sqlite')?.objet).toBe('main."jeux"');
    expect(danger(une('TRUNCATE jeux', 'postgres'), 'postgres')?.genre).toBe('tout_supprimer');
    expect(danger(une('DELETE FROM jeux WHERE id = 1'), 'sqlite')).toBeNull();
  });
});
