import { describe, expect, it } from 'vitest';
import { ErreurSql, ecrire, lire, lireExpression } from '../src/index.ts';
import type { Dialecte, InstructionRequete, Requete } from '../src/index.ts';

const requete = (sql: string, dialecte: Dialecte = 'sqlite', tolerant = false): Requete =>
  (lire(sql, { dialecte, tolerant })[0] as InstructionRequete).requete;

const erreur = (sql: string, dialecte: Dialecte = 'sqlite'): ErreurSql => {
  try {
    lire(sql, { dialecte });
  } catch (e) {
    return e as ErreurSql;
  }
  throw new Error(`aucune erreur pour : ${sql}`);
};

describe('SQL libre', () => {
  it('ne garde en texte que la partie particulière', () => {
    const s = requete("SELECT id, EXTRACT(YEAR FROM jour) AS an FROM t WHERE jour > now() - INTERVAL '7 days' AND id > 3", 'postgres').selections[0]!;
    expect(s.colonnes[0]!.expression.type).toBe('colonne');
    expect(s.colonnes[1]).toMatchObject({ expression: { type: 'libre', texte: 'EXTRACT(YEAR FROM jour)' }, alias: 'an' });
    expect(s.filtre).toMatchObject({
      type: 'logique',
      termes: [{ type: 'binaire', droite: { type: 'binaire', droite: { type: 'libre', texte: "INTERVAL '7 days'" } } }, { type: 'binaire' }],
    });
  });

  it.each([
    ["STRING_AGG(nom, ', ' ORDER BY nom)", 'postgres'],
    ['PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY prix)', 'postgres'],
    ['RANK() OVER w', 'postgres'],
    ['ARRAY[1, 2, 3]', 'postgres'],
    ['liste[1]', 'postgres'],
    ["jour AT TIME ZONE 'UTC'", 'postgres'],
    ["E'a\\nb'", 'postgres'],
    ['(a, b)', 'sqlite'],
    ['nom COLLATE NOCASE', 'sqlite'],
    ["X'0FF0'", 'sqlite'],
  ] as const)('%s', (texte, dialecte) => {
    expect(lireExpression(texte, { dialecte })).toMatchObject({ type: 'libre', texte });
  });

  it('garde en texte les sources de table particulières', () => {
    const s = requete('SELECT * FROM generate_series(1, 5) AS g JOIN LATERAL (SELECT 1) x ON true', 'postgres').selections[0]!;
    expect(s.source).toMatchObject({ type: 'table_libre', texte: 'generate_series(1, 5)', alias: 'g' });
    expect(s.jointures[0]!.table.type).toBe('table_libre');
  });

  it('garde en texte les instructions hors des vues', () => {
    const sql = 'CREATE TABLE t (id INTEGER PRIMARY KEY);\nSELECT 1;\nUPDATE a SET x = 1 FROM b WHERE a.id = b.id;';
    expect(lire(sql, { dialecte: 'sqlite' }).map((i) => i.type)).toEqual(['instruction_libre', 'lecture', 'instruction_libre']);
  });

  it('en mode tolérant, isole le morceau incompris sans perdre le reste', () => {
    const sql = 'SELECT id, prix ~~~ 3 AS x FROM jeux WHERE a BIZARRE b ORDER BY id';
    expect(erreur(sql).code).toBe('inattendu');
    const r = requete(sql, 'sqlite', true);
    expect(r.selections[0]!.colonnes[0]!.expression.type).toBe('colonne');
    expect(r.selections[0]!.colonnes[1]!.expression).toMatchObject({ type: 'libre', texte: 'prix ~~~ 3 AS x' });
    expect(r.selections[0]!.filtre).toMatchObject({ type: 'libre', texte: 'a BIZARRE b' });
    expect(r.tri).toHaveLength(1);
  });
});

describe('erreurs', () => {
  it.each([
    ['SELECT', 'fin'],
    ['SELECT id FROM', 'fin'],
    ['SELECT id FROM jeux WHERE', 'fin'],
    ['SELECT id FROM jeux WHERE prix >', 'fin'],
    ['SELECT id FROM jeux WHERE prix IN (1, 2', 'parenthese_ouverte'],
    ['SELECT id FROM jeux ORDER id', 'attendu'],
    ['SELECT id FROM jeux)', 'inattendu'],
    ["SELECT 'abc", 'texte_ouvert'],
    ['SELECT # FROM jeux', 'caractere'],
    ['SELECT id, FROM jeux', 'attendu'],
  ] as const)('%s → %s', (sql, code) => {
    expect(erreur(sql).code).toBe(code);
  });

  it('situe la faute dans le texte', () => {
    const sql = 'SELECT id FROM jeux WHERE prix > > 3';
    const e = erreur(sql);
    expect(sql.slice(e.debut, e.fin)).toBe('>');
    expect(e.debut).toBe(33);
  });

  it('montre la parenthèse restée ouverte, pas la fin du texte', () => {
    expect(erreur('SELECT COUNT(id FROM jeux').code).toBe('attendu');
    expect(erreur('SELECT id FROM jeux WHERE id IN (SELECT 1').debut).toBe(32);
  });

  it('reste une erreur en mode tolérant quand la requête est inachevée', () => {
    expect(() => lire('SELECT id FROM jeux WHERE', { dialecte: 'sqlite', tolerant: true })).toThrow(ErreurSql);
  });
});

describe('commentaires', () => {
  it('suivent leur clause après réécriture', () => {
    const sql = `-- Les jeux récents
SELECT titre -- le nom
FROM jeux
/* depuis
   cinq ans */
WHERE annee > 2020
-- les plus chers d'abord
ORDER BY prix DESC`;
    expect(ecrire(lire(sql, { dialecte: 'sqlite' }), 'sqlite')).toBe(`-- Les jeux récents
-- le nom
SELECT titre
FROM jeux
-- depuis
-- cinq ans
WHERE annee > 2020
-- les plus chers d'abord
ORDER BY prix DESC;`);
  });
});

describe('mise en forme', () => {
  it('aligne les colonnes et les conditions', () => {
    const sql = `select j.titre, count(*) parties, round(avg(p.duree_min)) duree_moy from parties p inner join jeux j on j.id=p.jeu_id
      where p.debut>='2026-01-01' and p.score>10 group by j.titre having count(*)>40 order by parties desc limit 10`;
    expect(ecrire(lire(sql, { dialecte: 'sqlite' }), 'sqlite')).toBe(`SELECT j.titre,
       COUNT(*) AS parties,
       ROUND(AVG(p.duree_min)) AS duree_moy
FROM parties AS p
JOIN jeux AS j ON j.id = p.jeu_id
WHERE p.debut >= '2026-01-01'
  AND p.score > 10
GROUP BY j.titre
HAVING COUNT(*) > 40
ORDER BY parties DESC
LIMIT 10;`);
  });

  it('indente les sous-requêtes et les CTE', () => {
    const sql = 'with r as (select id from jeux where annee > 2020) select * from r where id in (select jeu_id from parties)';
    expect(ecrire(lire(sql, { dialecte: 'sqlite' }), 'sqlite')).toBe(`WITH r AS (
  SELECT id
  FROM jeux
  WHERE annee > 2020
)
SELECT *
FROM r
WHERE id IN (
  SELECT jeu_id
  FROM parties
);`);
  });

  it('met entre guillemets les noms qui en ont besoin', () => {
    expect(ecrire(lire('SELECT "Nom complet", "order", "Titre" FROM "t"', { dialecte: 'postgres' }), 'postgres')).toBe(
      'SELECT "Nom complet", "order", "Titre"\nFROM t;',
    );
  });
});

describe('emplacements', () => {
  it('relie chaque clause à son texte, avant et après réécriture', () => {
    const sql = 'select id from jeux where prix > 10 order by id';
    const lu = lire(sql, { dialecte: 'sqlite' });
    const r = (lu[0] as InstructionRequete).requete;
    const p = r.selections[0]!.posDe!.filtre!;
    expect(sql.slice(p.debut, p.fin)).toBe('where prix > 10');
    const texte = ecrire(lu, 'sqlite');
    const q = r.selections[0]!.posDe!.filtre!;
    expect(texte.slice(q.debut, q.fin)).toBe('WHERE prix > 10');
    expect(texte.slice(r.posDe!.tri!.debut, r.posDe!.tri!.fin)).toBe('ORDER BY id');
  });
});
