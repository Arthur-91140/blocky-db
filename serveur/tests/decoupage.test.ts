import { describe, expect, it } from 'vitest';
import { decouperScript, finDesInstructions } from '../src/import/decoupage.ts';

const DECLENCHEUR = "CREATE TRIGGER g AFTER INSERT ON t BEGIN\n  UPDATE t SET a = CASE WHEN 1 THEN 2 END;\n  SELECT ';';\nEND;";

describe('fin des instructions', () => {
  it.each([
    ['SELECT 1; SELECT 2', 'SELECT 1;'],
    ["SELECT 'a;b'", ''],
    ["SELECT 'c''est; ici'; x", "SELECT 'c''est; ici';"],
    ['SELECT "a;b", [c;d], `e;f`; x', 'SELECT "a;b", [c;d], `e;f`;'],
    ['SELECT 1 -- a; b\n; x', 'SELECT 1 -- a; b\n;'],
    ['/* a; */ SELECT 1; /* b;', '/* a; */ SELECT 1;'],
    [`${DECLENCHEUR} SELECT 1`, DECLENCHEUR],
    [DECLENCHEUR.slice(0, -4), ''],
    ["/* note */ CREATE TEMP TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; -- fin\nEND /* oui */ ;", "/* note */ CREATE TEMP TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; -- fin\nEND /* oui */ ;"],
    ['SELECT trigger, end FROM t; x', 'SELECT trigger, end FROM t;'],
  ])('%j', (texte, attendu) => {
    expect(texte.slice(0, finDesInstructions(texte))).toBe(attendu);
  });
});

it('ne perd rien et ne coupe jamais une instruction, quelle que soit la taille des morceaux', () => {
  const instructions = ["INSERT INTO t VALUES ('a;', 1);", '\n-- note;\nINSERT INTO t VALUES (2);', `\n${DECLENCHEUR}`, '\nSELECT "x;y";', '\nSELECT 3'];
  const script = instructions.join('');
  const fins = instructions.map((_, k) => instructions.slice(0, k + 1).join('').length);
  for (let pas = 1; pas < 60; pas++) {
    const entree = script.match(new RegExp(`[\\s\\S]{1,${pas}}`, 'g'))!;
    const morceaux = [...decouperScript(entree, 5)];
    expect(morceaux.join('')).toBe(script);
    let place = 0;
    for (const m of morceaux) expect(fins).toContain((place += m.length));
  }
});
