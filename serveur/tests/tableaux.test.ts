import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { devinerEncodage, devinerSeparateur, lireCsv, morceaux } from '../src/import/csv.ts';
import { Devin, convertir, nomSimple, sansDoublon } from '../src/import/types.ts';
import type { Brute, TypeColonne } from '../src/import/types.ts';

const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-csv-'));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

const fichier = (contenu: Uint8Array | string) => {
  const f = path.join(dossier, 'x.csv');
  writeFileSync(f, contenu);
  return f;
};
const lire = (texte: string, s = ',') => [...lireCsv([texte], s)];

describe('CSV', () => {
  it.each([
    ['simple', 'a,b\n1,2\n', [['a', 'b'], ['1', '2']]],
    ['fins de ligne de Windows et vieux Mac', 'a,b\r\n1,2\r3,4', [['a', 'b'], ['1', '2'], ['3', '4']]],
    ['guillemets', '"a ""b""","c,d"\n"x\ny",z', [['a "b"', 'c,d'], ['x\ny', 'z']]],
    ['champs vides', ',\n"",\n', [['', ''], ['', '']]],
    ['lignes vides ignorées', 'a\n\n\r\nb\n', [['a'], ['b']]],
    ['guillemet au milieu d’un texte', '5" de large,b', [['5" de large', 'b']]],
    ['guillemet jamais fermé', '"a,b\nc', [['a,b\nc']]],
  ])('%s', (_, texte, attendu) => {
    expect(lire(texte)).toEqual(attendu);
  });

  it('donne le même résultat où que le texte soit coupé', () => {
    const texte = 'nom,"mot ""cité"""\r\n"a\r\nb",2\r\n';
    const entier = lire(texte);
    for (let k = 1; k < texte.length; k++) expect([...lireCsv([texte.slice(0, k), texte.slice(k)], ',')]).toEqual(entier);
  });

  it.each([
    [',', 'a,b,c\n1,"2;3",4\n'],
    [';', 'a;b\n1,5;2\n2,5;3\n'],
    ['\t', 'a\tb, c\n1\t2\n'],
    ['|', 'a|b\n1|2\n'],
    [',', 'une seule colonne\nx\n'],
  ])('reconnaît le séparateur « %s »', (separateur, texte) => {
    expect(devinerSeparateur(texte)).toBe(separateur);
  });

  it.each([
    ['utf-8', Buffer.from('\ufeffété;1')],
    ['windows-1252', Buffer.from('été;1', 'latin1')],
    ['utf-16le', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('été;1', 'utf16le')])],
  ])('reconnaît %s et retire la marque de début', (encodage, octets) => {
    const f = fichier(octets);
    expect(devinerEncodage(f)).toBe(encodage);
    expect([...morceaux(f, encodage)].join('')).toBe('été;1');
  });
});

describe('types', () => {
  const type = (valeurs: Brute[], virguleDecimale = true, moisDAbord = false): TypeColonne => {
    const d = new Devin({ virguleDecimale, moisDAbord });
    for (const v of valeurs) d.voir(v);
    return d.type;
  };

  it.each([
    [['1', '-20', '', '300'], 'INTEGER'],
    [['1', '2,5'], 'REAL'],
    [['1.5e3', '2'], 'REAL'],
    [['01234', '75001'], 'TEXT'],
    [['+33612345678'], 'TEXT'],
    [['12', 'douze'], 'TEXT'],
    [['2025-01-31', '2025-02-01 08:30'], 'DATE_JM'],
    [['2025-13-01'], 'TEXT'],
    [['31/01/2025', '01/02/2025'], 'DATE_JM'],
    [['01/31/2025', '02/01/2025'], 'DATE_MJ'],
    [['', null], 'TEXT'],
    [[3, 4.5], 'REAL'],
    [[new Date('2025-01-01')], 'DATE_JM'],
    [[true, false], 'INTEGER'],
  ] as [Brute[], TypeColonne][])('%j donne %s', (valeurs, attendu) => {
    expect(type(valeurs)).toBe(attendu);
  });

  it('ne prend pas « 1,234 » pour un décimal quand la virgule sépare les colonnes', () => {
    expect(type(['1,234'], false)).toBe('TEXT');
  });

  it('suit l’usage de la langue quand le jour et le mois se confondent', () => {
    expect([type(['01/02/2025']), type(['01/02/2025'], true, true)]).toEqual(['DATE_JM', 'DATE_MJ']);
  });

  it.each([
    ['01/02/2025', 'DATE_JM', '2025-02-01'],
    ['01/02/2025', 'DATE_MJ', '2025-01-02'],
    ['3.4.2025 9:05', 'DATE_JM', '2025-04-03 09:05'],
    ['19,90', 'REAL', 19.9],
    [' 12 ', 'INTEGER', 12],
    ['9007199254740993', 'INTEGER', '9007199254740993'],
    ['inconnu', 'INTEGER', 'inconnu'],
    ['  ', 'TEXT', null],
    [new Date('2025-03-14T08:30:00Z'), 'DATE_JM', '2025-03-14 08:30:00'],
    [7, 'TEXT', '7'],
  ] as [Brute, TypeColonne, unknown][])('convertit %j en %s', (v, t, attendu) => {
    expect(convertir(v, t, true)).toBe(attendu);
  });

  it('propose des noms simples et distincts', () => {
    expect(['Date d’achat', 'Prix (€)', '2025', '  ', 'Œuvre'].map((n) => nomSimple(n, 'colonne_4'))).toEqual(['date_d_achat', 'prix', '_2025', 'colonne_4', 'uvre']);
    expect(sansDoublon(['prix', 'prix', 'prix_2'])).toEqual(['prix', 'prix_2', 'prix_2_2']);
  });
});
