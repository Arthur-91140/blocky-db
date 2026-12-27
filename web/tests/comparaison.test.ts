import { describe, expect, it } from 'vitest';
import { comparer, enLignes } from '../src/ia/comparaison.ts';

/** Une ligne par entrée, précédée de son signe. */
const lire = (avant: string, apres: string) =>
  comparer(avant, apres, 'sqlite').map((l) =>
    l.genre === 'pli' ? `… ${l.nombre}` : `${{ ajoutee: '+', retiree: '-', gardee: ' ' }[l.genre]}${l.morceaux.map((m) => m.texte).join('')}`);

const AVANT = 'SELECT titre,\n       annee\nFROM jeux\nWHERE prix > 10\nGROUP BY titre\nORDER BY annee\nLIMIT 10;';

describe('comparaison de deux requêtes', () => {
  it('montre les changements et replie le reste', () => {
    const apres = 'SELECT titre,\n       annee\nFROM jeux\nWHERE prix > 10\n  AND annee > 2015\nGROUP BY titre, annee\nORDER BY annee\nLIMIT 10;';
    expect(lire(AVANT, apres)).toEqual(['… 4', '+  AND annee > 2015', '-GROUP BY titre', '+GROUP BY titre, annee', ' ORDER BY annee', ' LIMIT 10;']);
  });

  it('montre telle quelle une requête sans rien de commun avec la précédente', () => {
    expect(lire(AVANT, 'CREATE TABLE prets (\n  id INTEGER\n);')).toEqual([' CREATE TABLE prets (', '   id INTEGER', ' );']);
    expect(lire('', 'SELECT 1;')).toEqual([' SELECT 1;']);
  });

  it('ignore les espaces en bout de ligne et autour de la requête', () => {
    expect(lire('SELECT 1,  \n2\n', '\nSELECT 1,\n2,\n3')).toEqual([' SELECT 1,', '-2', '+2,', '+3']);
  });

  it('montre une ligne retirée sans remplaçante', () => {
    expect(lire(AVANT, AVANT.replace('WHERE prix > 10\n', ''))).toEqual(['… 3', '-WHERE prix > 10', '… 3']);
  });

  it('rend toujours toutes les lignes de la nouvelle requête, dans l’ordre', () => {
    const sortes = ['SELECT a', 'FROM t', 'WHERE x', 'AND y', 'LIMIT 1'];
    for (let graine = 1; graine < 200; graine++) {
      let n = graine;
      const tirer = () => Array.from({ length: 1 + ((n = (n * 48271) % 2147483647) % 7) }, () => sortes[(n = (n * 48271) % 2147483647) % sortes.length]!);
      const [a, b] = [tirer(), tirer()];
      const lignes = comparer(a.join('\n'), b.join('\n'), 'sqlite');
      const texte = (l: (typeof lignes)[number]) => (l.genre === 'pli' ? null : l.morceaux.map((m) => m.texte).join(''));
      const visibles = lignes.filter((l) => l.genre !== 'retiree');
      let rang = 0;
      for (const l of visibles) {
        if (l.genre === 'pli') rang += l.nombre;
        else expect(texte(l)).toBe(b[rang++]);
      }
      expect(rang).toBe(b.length);
    }
  });

  it('ne se bloque pas devant deux scripts énormes et différents', () => {
    const script = (mot: string) => ['SELECT 1;', ...Array.from({ length: 5000 }, (_, k) => `INSERT INTO t VALUES ('${mot}${k}');`)].join('\n');
    const debut = performance.now();
    expect(comparer(script('a'), script('b'), 'sqlite')).toHaveLength(10_001);
    expect(performance.now() - debut).toBeLessThan(3000);
  });
});

it('colore chaque ligne, même au milieu d’un texte qui en occupe plusieurs', () => {
  const [une, deux, trois] = enLignes("SELECT 'a\nb' AS x -- fin\nFROM t", 'sqlite');
  expect(une).toEqual([{ texte: 'SELECT', teinte: 'select' }, { texte: ' ', teinte: null }, { texte: "'a", teinte: 'valeur' }]);
  expect(deux!.map((m) => [m.texte, m.teinte])).toEqual([["b'", 'valeur'], [' ', null], ['AS', 'select'], [' x ', null], ['-- fin', 'note']]);
  expect(trois![0]).toEqual({ texte: 'FROM', teinte: 'source' });
});
