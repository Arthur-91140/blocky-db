import { describe, expect, it } from 'vitest';
import { decouperEnInstructions, decouperEnJetons } from '../src/lexique.ts';

const valeurs = (s: string, d: 'sqlite' | 'postgres' = 'sqlite') =>
  decouperEnJetons(s, d).jetons.slice(0, -1).map((j) => `${j.genre}:${j.valeur}`);

describe('jetons', () => {
  it('sépare mots, noms, textes, nombres et signes', () => {
    expect(valeurs(`SELECT "Nom complet", 'l''été', 1.5e3 FROM t`)).toEqual([
      'mot:SELECT', 'nom:Nom complet', 'signe:,', "texte:l'été", 'signe:,', 'nombre:1.5e3', 'mot:FROM', 'mot:T',
    ]);
  });

  it('garde les commentaires à part, avec leur emplacement', () => {
    const { jetons, commentaires } = decouperEnJetons('-- un\nSELECT /* deux */ 1', 'sqlite');
    expect(commentaires.map((c) => c.texte)).toEqual(['un', 'deux']);
    expect(jetons.map((j) => j.debut)).toEqual([6, 24, 25]);
  });

  it('lit les noms entre crochets et accents graves pour SQLite', () => {
    expect(valeurs('[a b].`c d`')).toEqual(['nom:a b', 'signe:.', 'nom:c d']);
  });

  it('suit la règle des opérateurs de PostgreSQL', () => {
    expect(valeurs('a<-1', 'postgres')).toEqual(['mot:A', 'signe:<', 'signe:-', 'nombre:1']);
    expect(valeurs(`b->>'x'::int`, 'postgres')).toEqual(['mot:B', 'signe:->>', 'texte:x', 'signe:::', 'mot:INT']);
  });

  it('garde tels quels les littéraux particuliers', () => {
    expect(valeurs(`X'0F' E'a\\'b' $f$ a;b $f$`, 'postgres')).toEqual([`brut:X'0F'`, `brut:E'a\\'b'`, 'brut:$f$ a;b $f$']);
  });

  it('signale un texte jamais refermé', () => {
    expect(() => decouperEnJetons("SELECT 'abc", 'sqlite')).toThrowError(/texte_ouvert/);
  });
});

describe('découpe en instructions', () => {
  const textes = (s: string, d: 'sqlite' | 'postgres' = 'sqlite') => decouperEnInstructions(s, d).map((m) => m.texte);

  it('coupe aux points-virgules, sauf dans les textes et les commentaires', () => {
    expect(textes(`SELECT ';' ; -- a;b\nSELECT 2;;`)).toEqual([`SELECT ';'`, 'SELECT 2']);
  });

  it('garde un déclencheur en un seul morceau', () => {
    const t = 'CREATE TEMP TRIGGER x AFTER INSERT ON t BEGIN UPDATE t SET a = 1; DELETE FROM u; END';
    expect(textes(`${t}; SELECT 1`)).toEqual([t, 'SELECT 1']);
  });

  it('garde un corps de fonction PostgreSQL en un seul morceau', () => {
    expect(textes('CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; $$ LANGUAGE sql; SELECT 2', 'postgres')).toHaveLength(2);
  });
});
