import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ecrire, lire } from '../src/index.ts';
import type { Dialecte, Instruction } from '../src/index.ts';

/** Retire ce qui dépend de la mise en page, pour comparer deux arbres sur le fond. */
function fond(n: unknown): unknown {
  if (Array.isArray(n)) return n.map(fond);
  if (n && typeof n === 'object') {
    return Object.fromEntries(Object.entries(n).filter(([c]) => c !== 'pos' && c !== 'posDe').map(([c, v]) => [c, fond(v)]));
  }
  return n;
}

const morceauxLibres = (n: unknown): number => {
  if (Array.isArray(n)) return n.reduce<number>((t, x) => t + morceauxLibres(x), 0);
  if (n && typeof n === 'object') {
    const o = n as { type?: string };
    const ici = o.type === 'libre' || o.type === 'table_libre' || o.type === 'instruction_libre' ? 1 : 0;
    return ici + Object.values(n).reduce<number>((t, x) => t + morceauxLibres(x), 0);
  }
  return 0;
};

function allerRetour(sql: string, dialecte: Dialecte): Instruction[] {
  const un = lire(sql, { dialecte });
  const texte = ecrire(un, dialecte);
  const deux = lire(texte, { dialecte });
  expect(fond(deux), texte).toEqual(fond(un));
  // Réécrire ne change plus rien
  expect(ecrire(deux, dialecte)).toBe(texte);
  return un;
}

const COMMUNES = [
  'SELECT 1',
  'SELECT *',
  'SELECT * FROM jeux',
  'SELECT DISTINCT genre_id FROM jeux',
  'SELECT titre AS nom, prix * 1.2 ttc FROM jeux j',
  'SELECT j.titre, s.nom FROM jeux j JOIN studios AS s ON s.id = j.studio_id',
  'SELECT j.titre FROM jeux j LEFT OUTER JOIN parties p ON p.jeu_id = j.id AND p.score > 10 WHERE p.id IS NULL',
  'SELECT a.id FROM jeux a, studios b WHERE a.studio_id = b.id',
  'SELECT j.id FROM jeux j CROSS JOIN genres g',
  'SELECT titre FROM jeux JOIN parties USING (id)',
  'SELECT id FROM jeux WHERE prix > 10 AND annee >= 2015 AND (titre LIKE \'H%\' OR titre LIKE \'C%\')',
  'SELECT id FROM jeux WHERE NOT (prix > 10 AND annee >= 2015)',
  'SELECT id FROM jeux WHERE prix BETWEEN 5 AND 20 AND annee NOT BETWEEN 1990 AND 2000',
  "SELECT id FROM jeux WHERE titre IN ('Hades', 'Celeste') OR id NOT IN (1, 2)",
  'SELECT id FROM jeux WHERE studio_id IN (SELECT id FROM studios WHERE annee > 2000 ORDER BY id LIMIT 3)',
  'SELECT id FROM jeux j WHERE EXISTS (SELECT 1 FROM parties p WHERE p.jeu_id = j.id) AND NOT EXISTS (SELECT 1 FROM succes)',
  'SELECT genre_id, COUNT(*), COUNT(DISTINCT studio_id) AS n FROM jeux GROUP BY genre_id HAVING COUNT(*) > 2 ORDER BY 2 DESC, genre_id LIMIT 5 OFFSET 2',
  'SELECT AVG(prix) FROM (SELECT prix FROM jeux WHERE prix > 0) AS payants',
  'SELECT (SELECT COUNT(*) FROM parties) AS total, titre FROM jeux',
  "SELECT CASE WHEN prix = 0 THEN 'gratuit' WHEN prix < 10 THEN 'petit' ELSE 'plein' END AS tarif FROM jeux",
  "SELECT CASE genre_id WHEN 1 THEN 'a' END FROM jeux",
  'SELECT CAST(prix AS INTEGER) FROM jeux',
  'SELECT titre, ROW_NUMBER() OVER (PARTITION BY genre_id ORDER BY prix DESC) AS rang FROM jeux',
  'SELECT id, SUM(score) OVER (ORDER BY id ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) FROM parties',
  'SELECT COUNT(*) FILTER (WHERE prix > 10) FROM jeux',
  'WITH chers AS (SELECT * FROM jeux WHERE prix > 20) SELECT titre FROM chers',
  'WITH RECURSIVE n (x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 5) SELECT x FROM n',
  'SELECT id FROM jeux UNION SELECT id FROM studios UNION ALL SELECT id FROM genres ORDER BY id',
  'SELECT id FROM jeux INTERSECT SELECT id FROM studios EXCEPT SELECT id FROM genres',
  'SELECT 1 - (2 - 3), (1 - 2) - 3, 2 * (3 + 4), -(-5), - 5, 10 / (2 * 5)',
  'SELECT id FROM jeux WHERE (id = 1) = (prix = 2)',
  "SELECT 'l''été', \"titre\", COALESCE(prix, 0) FROM jeux",
  'SELECT id FROM jeux ORDER BY prix ASC NULLS LAST',
  "INSERT INTO genres (id, nom) VALUES (100, 'Course'), (101, NULL)",
  'INSERT INTO genres SELECT id + 1000, nom FROM studios',
  "UPDATE jeux SET prix = prix * 0.5, titre = 'Solde' WHERE annee < 2010",
  'DELETE FROM parties WHERE score < 10',
  'DELETE FROM parties',
];

const SQLITE = [
  'SELECT id FROM jeux WHERE titre == \'a\' AND id != 3',
  'SELECT id FROM jeux LIMIT 2, 5',
  'SELECT [titre], `prix` FROM "jeux"',
  "SELECT titre || ' (' || annee || ')' FROM jeux",
  "SELECT 'a' || 1 + 2, ('a' || 1) * 2, 'a' || (1 + 2)",
  'SELECT id FROM jeux WHERE titre GLOB \'H*\' AND prix ISNULL',
  "INSERT OR IGNORE INTO genres (id, nom) VALUES (1, 'x')",
  "REPLACE INTO genres (id, nom) VALUES (1, 'x')",
  "INSERT INTO genres (id, nom) VALUES (1, 'x') ON CONFLICT (id) DO UPDATE SET nom = excluded.nom",
  'SELECT id FROM jeux WHERE id IS NOT 3 AND prix IS 4',
  'SELECT 1 < 2 = 1, 1 < (2 = 1)',
];

const POSTGRES = [
  "SELECT id::text, prix::numeric(10,2) FROM jeux WHERE titre ILIKE 'h%'",
  "SELECT 'a' || (1 + 2), donnees->>'cle', donnees->'a'->>'b' FROM jeux",
  'SELECT Titre, "Titre" FROM Jeux',
  'SELECT id FROM public.jeux WHERE id = ANY(liste)',
  'SELECT a IS DISTINCT FROM b FROM t',
  'SELECT id FROM t OFFSET 5',
  'SELECT x::timestamp with time zone, y::double precision, z::int[] FROM t',
  'SELECT id FROM t WHERE a < 1 IS TRUE',
];

describe('aller-retour entre le texte et l’arbre', () => {
  it.each([...COMMUNES, ...SQLITE])('sqlite : %s', (sql) => {
    expect(morceauxLibres(allerRetour(sql, 'sqlite'))).toBe(0);
  });

  it.each([...COMMUNES, ...POSTGRES])('postgres : %s', (sql) => {
    expect(morceauxLibres(allerRetour(sql, 'postgres'))).toBe(0);
  });
});

describe('la requête réécrite donne le même résultat', () => {
  const base = new DatabaseSync(':memory:');
  base.exec(`
    CREATE TABLE studios (id INTEGER PRIMARY KEY, nom TEXT, annee INTEGER);
    CREATE TABLE genres (id INTEGER PRIMARY KEY, nom TEXT);
    CREATE TABLE jeux (id INTEGER PRIMARY KEY, titre TEXT, studio_id INTEGER, genre_id INTEGER, annee INTEGER, prix REAL);
    CREATE TABLE parties (id INTEGER PRIMARY KEY, jeu_id INTEGER, score INTEGER);
    CREATE TABLE succes (id INTEGER PRIMARY KEY);
    INSERT INTO studios VALUES (1, 'A', 1999), (2, 'B', 2005), (3, 'C', 2012), (4, 'D', 2016);
    INSERT INTO genres VALUES (1, 'Action'), (2, 'Réflexion'), (3, 'Gestion');
    INSERT INTO jeux VALUES (1, 'Hades', 1, 1, 2020, 25), (2, 'Celeste', 2, 1, 2018, 20), (3, 'Factorio', 3, 3, 2020, 32),
      (4, 'Portal', 1, 2, 2007, 0), (5, 'Titre l''été', 2, 1, 1995, 9.5), (6, 'Hue', 4, 1, 2016, NULL);
    INSERT INTO parties VALUES (1, 1, 50), (2, 1, 5), (3, 2, 80), (4, 3, 12), (5, 5, NULL);
  `);

  /** Les valeurs seules : le nom d'une colonne calculée suit le texte de la requête. */
  const lignes = (sql: string) => {
    const s = base.prepare(sql);
    s.setReturnArrays(true);
    return s.all();
  };

  it.each([...COMMUNES, ...SQLITE].filter((s) => /^(SELECT|WITH)/.test(s) && s !== 'SELECT *'))('%s', (sql) => {
    const apres = ecrire(lire(sql, { dialecte: 'sqlite' }), 'sqlite');
    expect(lignes(apres), apres).toEqual(lignes(sql));
  });
});
