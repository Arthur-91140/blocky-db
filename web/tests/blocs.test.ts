import { copier, ecrire, lire } from '@blocky-db/sql';
import type { Dialecte, Instruction } from '@blocky-db/sql';
import * as Blockly from 'blockly/core';
import * as fr from 'blockly/msg/fr';
import { beforeAll, describe, expect, it } from 'vitest';
import { definirLesBlocs } from '../src/blocs/definitions.ts';
import { VersArbre, lireValeur } from '../src/blocs/versArbre.ts';
import { VersBlocs } from '../src/blocs/versBlocs.ts';
import { useSources } from '../src/etat/sources.ts';

beforeAll(() => {
  Blockly.setLocale(fr as unknown as Record<string, string>);
  definirLesBlocs();
});

/** Pose les instructions en blocs, puis relit ces blocs. */
function parLesBlocs(instructions: Instruction[], dialecte: Dialecte): Instruction[] {
  useSources.setState({ dialecte });
  const espace = new Blockly.Workspace();
  const versBlocs = new VersBlocs(dialecte);
  for (const n of instructions) Blockly.serialization.blocks.append(versBlocs.instruction(n), espace);
  const lecteur = new VersArbre(dialecte);
  const lues = espace.getTopBlocks(false).map((b) => lecteur.instruction(b)).filter((n) => n !== null);
  espace.dispose();
  return lues;
}

const COMMUNES = [
  'SELECT 1',
  'SELECT * FROM jeux',
  'SELECT DISTINCT genre_id, titre AS nom FROM jeux AS j',
  'SELECT j.*, s.nom FROM jeux AS j JOIN studios AS s ON s.id = j.studio_id',
  'SELECT j.titre FROM jeux AS j LEFT JOIN parties AS p ON p.jeu_id = j.id AND p.score > 10 WHERE p.id IS NULL',
  'SELECT * FROM jeux JOIN parties USING (id, titre) NATURAL LEFT JOIN genres CROSS JOIN studios',
  "SELECT id FROM jeux WHERE prix > 10 AND annee >= 2015 AND (titre LIKE 'H%' OR titre LIKE 'C%')",
  'SELECT id FROM jeux WHERE NOT (prix > 10 OR annee >= 2015)',
  'SELECT id FROM jeux WHERE prix BETWEEN 5 AND 20 AND annee NOT BETWEEN 1990 AND 2000',
  "SELECT id FROM jeux WHERE titre IN ('Hades', 'l''été') OR id NOT IN (1, 2)",
  'SELECT id FROM jeux WHERE studio_id IN (SELECT id FROM studios WHERE annee > 2000 ORDER BY id LIMIT 3)',
  'SELECT id FROM jeux AS j WHERE EXISTS (SELECT 1 FROM parties AS p WHERE p.jeu_id = j.id) AND NOT EXISTS (SELECT 1 FROM succes)',
  'SELECT genre_id, COUNT(*), COUNT(DISTINCT studio_id) AS n FROM jeux GROUP BY genre_id, annee HAVING COUNT(*) > 2 AND SUM(prix) < 9 ORDER BY 2 DESC, genre_id ASC NULLS LAST LIMIT 5 OFFSET 2',
  'SELECT AVG(prix) FROM (SELECT prix FROM jeux WHERE prix > 0) AS payants',
  'SELECT (SELECT COUNT(*) FROM parties) AS total, titre FROM jeux',
  "SELECT CASE WHEN prix = 0 THEN 'gratuit' WHEN prix < 10 THEN 'petit' ELSE 'plein' END AS tarif, CASE genre_id WHEN 1 THEN 'a' END FROM jeux",
  'SELECT CAST(prix AS INTEGER), ROUND(prix * 1.2 + 3, 2), -5, COALESCE(prix, NULL) FROM jeux',
  'SELECT titre, ROW_NUMBER() OVER (PARTITION BY genre_id, annee ORDER BY prix DESC, id) AS rang, SUM(prix) OVER (ORDER BY id ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) FROM jeux',
  'WITH RECURSIVE n (x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 5), m AS (SELECT 2) SELECT x FROM n',
  'SELECT id FROM jeux UNION SELECT id FROM studios UNION ALL SELECT id FROM genres EXCEPT SELECT 1 ORDER BY id',
  "INSERT INTO genres (id, nom) VALUES (100, 'Course'), (101, NULL)",
  'INSERT INTO genres SELECT id + 1000, nom FROM studios',
  "UPDATE jeux AS j SET prix = prix * 0.5, titre = 'Solde' WHERE annee < 2010 AND id > 3",
  'DELETE FROM parties WHERE score < 10',
  'DELETE FROM parties',
  'CREATE TABLE t (id INTEGER PRIMARY KEY, nom TEXT); SELECT id FROM t; DROP TABLE t',
];
const SQLITE = [
  "SELECT 'a' || 1 + 2, ('a' || 1) * 2, x'0F', titre COLLATE NOCASE FROM jeux WHERE titre GLOB 'H*' AND id IS NOT 3",
  "INSERT OR IGNORE INTO genres (id) VALUES (1) ON CONFLICT (id) DO NOTHING RETURNING id",
  'SELECT COUNT(*) FILTER (WHERE prix > 10), json_extract(a, \'$.b\') FROM jeux',
];
const POSTGRES = [
  "SELECT id::text, donnees->>'cle', \"Titre\", STRING_AGG(nom, ', ' ORDER BY nom) FROM public.jeux WHERE titre ILIKE 'h%' AND a IS DISTINCT FROM b",
  "SELECT RANK() OVER w FROM generate_series(1, 5) AS g WHERE jour > now() - INTERVAL '7 days' WINDOW w AS (ORDER BY g) ORDER BY 1 FOR UPDATE",
];

describe('passage par les blocs', () => {
  const verifier = (sql: string, dialecte: Dialecte) => {
    const avant = lire(sql, { dialecte });
    const attendu = ecrire(copier(avant), dialecte);
    expect(ecrire(parLesBlocs(avant, dialecte), dialecte)).toBe(attendu);
  };
  it.each([...COMMUNES, ...SQLITE])('sqlite : %s', (sql) => verifier(sql, 'sqlite'));
  it.each([...COMMUNES, ...POSTGRES])('postgres : %s', (sql) => verifier(sql, 'postgres'));

  it('garde les commentaires de chaque clause', () => {
    const sql = '-- les chers\nSELECT id\nFROM jeux\n-- depuis\n-- vingt euros\nWHERE prix > 20;';
    expect(ecrire(parLesBlocs(lire(sql, { dialecte: 'sqlite' }), 'sqlite'), 'sqlite')).toBe(sql);
  });
});

describe('blocs incomplets', () => {
  it('n’écrit que ce qui est complet', () => {
    const espace = new Blockly.Workspace();
    const condition = { type: 'sql_condition', fields: { OP: '=' }, extraState: { genre: 'simple', n: 1 }, inputs: { A: { shadow: { type: 'sql_simple', fields: { V: 'prix' } } }, B: { shadow: { type: 'sql_simple' } } } };
    Blockly.serialization.blocks.append({
      type: 'sql_select', extraState: { distinct: false, alias: [false, true] },
      inputs: { COL0: { shadow: { type: 'sql_simple', fields: { V: 'titre' } } }, COL1: { shadow: { type: 'sql_simple' } } },
      next: { block: { type: 'sql_from', inputs: { SOURCE: { shadow: { type: 'sql_table', fields: { T: 'jeux' } } } }, next: { block: { type: 'sql_where', inputs: { C0: { block: condition } } } } } },
    }, espace);
    const n = new VersArbre('sqlite').instruction(espace.getTopBlocks(false)[0]!)!;
    expect(ecrire([n], 'sqlite')).toBe('SELECT titre\nFROM jeux;');
  });

  it('ignore une clause posée toute seule', () => {
    const espace = new Blockly.Workspace();
    Blockly.serialization.blocks.append({ type: 'sql_from', inputs: { SOURCE: { shadow: { type: 'sql_table', fields: { T: 'jeux' } } } } }, espace);
    expect(new VersArbre('sqlite').instruction(espace.getTopBlocks(false)[0]!)).toBeNull();
  });
});

describe('champs', () => {
  it('comprend colonnes, nombres et textes, et garde le reste tel quel', () => {
    const type = (v: string) => lireValeur(v, 'sqlite')?.type ?? null;
    expect(['j.titre', '12', "'a b'", 'NULL', '*', 'a b', ''].map(type)).toEqual(['colonne', 'nombre', 'texte', 'constante', 'etoile', 'libre', null]);
  });
});

describe('emboîtement', () => {
  it('refuse les clauses dans le désordre', () => {
    const espace = new Blockly.Workspace();
    const [from, where, order] = ['sql_from', 'sql_where', 'sql_order'].map((t) => espace.newBlock(t));
    const possible = (dessus: Blockly.Block, dessous: Blockly.Block) =>
      espace.connectionChecker.canConnect(dessus.nextConnection, dessous.previousConnection, false);
    expect(possible(from!, where!)).toBe(true);
    expect(possible(where!, order!)).toBe(true);
    expect(possible(order!, where!)).toBe(false);
    expect(possible(where!, from!)).toBe(false);
  });
});
