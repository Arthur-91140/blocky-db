/** Ouvre un CSV ou un classeur Excel, le décrit, puis le verse dans une base. */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import readXlsxFile from 'read-excel-file/node';
import { ErreurMoteur } from '../commun/resultat.ts';
import { devinerEncodage, devinerSeparateur, lireCsv, morceaux } from './csv.ts';
import { Devin, convertir, nomSimple, nommerColonnes, sansDoublon } from './types.ts';
import type { Brute, TypeColonne } from './types.ts';

export type FormatTableau = 'csv' | 'xlsx';

export interface FichierTableau {
  depot: string;
  format: FormatTableau;
  /** Nom du fichier déposé, dont on tire celui de la table. */
  nom: string;
}

export interface Feuille {
  /** Rang de la feuille dans le fichier. */
  rang: number;
  /** Nom de la feuille Excel, ou du fichier CSV. */
  origine: string;
  /** Nom proposé pour la table. */
  nom: string;
  /** Vrai si la première ligne semble donner les titres des colonnes. */
  titres: boolean;
  virguleDecimale: boolean;
  colonnes: { titre: string; nom: string; type: TypeColonne }[];
  /** Premières lignes de données, avant conversion. */
  apercu: (string | number | null)[][];
  lignes: number;
}

export interface TableACreer {
  /** Rang de la feuille dans le fichier. */
  feuille: number;
  nom: string;
  /** Faux pour verser aussi la première ligne. */
  titres: boolean;
  colonnes: { nom: string; type: TypeColonne; garder: boolean }[];
}

const COLONNES_MAX = 500;
const APERCU = 6;
const ECHANTILLON = 20_000;

interface Contenu {
  origine: string;
  virguleDecimale: boolean;
  /** Relit les lignes depuis le début, à chaque appel. */
  lignes: () => Iterable<Brute[]>;
}

const sansExtension = (nom: string) => path.basename(nom, path.extname(nom));

async function ouvrirFichier({ depot, format, nom }: FichierTableau): Promise<Contenu[]> {
  if (format === 'csv') {
    const encodage = devinerEncodage(depot);
    let debut = '';
    for (const m of morceaux(depot, encodage)) {
      debut += m.slice(0, ECHANTILLON);
      if (debut.length >= ECHANTILLON) break;
    }
    const separateur = devinerSeparateur(debut);
    return [{
      origine: sansExtension(nom),
      virguleDecimale: separateur !== ',',
      lignes: () => lireCsv(morceaux(depot, encodage), separateur),
    }];
  }
  try {
    const feuilles = await readXlsxFile(readFileSync(depot));
    // Dans un classeur, les nombres sont déjà des nombres : un texte « 1,234 » reste ambigu
    return feuilles.map((f) => ({ origine: feuilles.length === 1 ? sansExtension(nom) : f.sheet, virguleDecimale: false, lignes: () => f.data as Brute[][] }));
  } catch (e) {
    throw new ErreurMoteur('fichier', String(e), { complement: 'xlsx' });
  }
}

/** Une première ligne sans aucun texte n'est pas une ligne de titres. */
function sontDesTitres(ligne: Brute[]): boolean {
  return ligne.some((v) => {
    if (typeof v !== 'string' || v.trim() === '') return false;
    const d = new Devin({ virguleDecimale: true, moisDAbord: false });
    d.voir(v);
    return d.type === 'TEXT';
  });
}

/** Les dates d'Excel deviennent du texte ISO, que tous les types de date acceptent. */
const enApercu = (v: Brute | undefined): string | number | null =>
  v instanceof Date || typeof v === 'boolean' ? convertir(v, 'INTEGER', false) : typeof v === 'string' ? v.slice(0, 200) : (v ?? null);

function decrireContenu(c: Contenu, langue: 'fr' | 'en'): Omit<Feuille, 'rang'> | null {
  let titres: string[] = [];
  const devins: Devin[] = [];
  const premieres: Brute[][] = [];
  let lignes = 0;
  for (const l of c.lignes()) {
    if (l.length > COLONNES_MAX) throw new ErreurMoteur('taille', `more than ${COLONNES_MAX} columns`, { complement: 'colonnes' });
    while (devins.length < l.length) devins.push(new Devin({ virguleDecimale: c.virguleDecimale, moisDAbord: langue === 'en' }));
    if (titres.length === 0 && lignes === 0 && sontDesTitres(l)) {
      titres = l.map((v) => String(v ?? '').trim());
      continue;
    }
    lignes++;
    if (premieres.length < APERCU) premieres.push(l);
    for (let k = 0; k < l.length; k++) devins[k]!.voir(l[k]);
  }
  if (devins.length === 0) return null;
  const noms = nommerColonnes(devins.map((_, k) => titres[k] ?? ''), langue);
  const colonnes = devins.map((d, k) => ({ titre: titres[k] ?? '', nom: noms[k]!, type: d.type }));
  return {
    origine: c.origine, nom: '', titres: titres.length > 0, virguleDecimale: c.virguleDecimale, colonnes, lignes,
    apercu: premieres.map((l) => colonnes.map((_, k) => enApercu(l[k]))),
  };
}

export async function decrire(f: FichierTableau, langue: 'fr' | 'en'): Promise<Feuille[]> {
  const feuilles = (await ouvrirFichier(f)).map((c, rang) => ({ rang, ...decrireContenu(c, langue)! })).filter((d) => d.colonnes);
  if (feuilles.length === 0) throw new ErreurMoteur('fichier', 'empty file', { complement: 'vide' });
  const noms = sansDoublon(feuilles.map((d, k) => nomSimple(d.origine, `table_${k + 1}`)));
  return feuilles.map((d, k) => ({ ...d, nom: noms[k]! }));
}

const entreGuillemets = (n: string) => `"${n.replaceAll('"', '""')}"`;
const EN_BASE: Record<TypeColonne, string> = { INTEGER: 'INTEGER', REAL: 'REAL', TEXT: 'TEXT', DATE_JM: 'DATE', DATE_MJ: 'DATE' };

/** Crée les tables demandées et les remplit. Tout ou rien. */
export async function verser(db: DatabaseSync, f: FichierTableau, tables: readonly TableACreer[]): Promise<number> {
  const contenus = await ouvrirFichier(f);
  let versees = 0;
  db.exec('BEGIN');
  for (const t of tables) {
    const c = contenus[t.feuille];
    const gardees = t.colonnes.map((col, k) => ({ ...col, k })).filter((col) => col.garder);
    if (!c || gardees.length === 0) continue;
    db.exec(`CREATE TABLE ${entreGuillemets(t.nom)} (${gardees.map((g) => `${entreGuillemets(g.nom)} ${EN_BASE[g.type]}`).join(', ')})`);
    const inserer = db.prepare(`INSERT INTO ${entreGuillemets(t.nom)} VALUES (${gardees.map(() => '?').join(', ')})`);
    let aPasser = t.titres;
    for (const l of c.lignes()) {
      if (aPasser) {
        aPasser = false;
        continue;
      }
      inserer.run(...gardees.map((g) => convertir(l[g.k], g.type, c.virguleDecimale)));
      versees++;
    }
  }
  db.exec('COMMIT');
  return versees;
}
