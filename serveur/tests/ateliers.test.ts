import type { ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ErreurMoteur } from '../src/commun/resultat.ts';
import { Ateliers } from '../src/sqlite/ateliers.ts';
import type { CommandeExecuter } from '../src/sqlite/protocole.ts';

const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-'));
const fichier = path.join(dossier, 'essai.sqlite');
const dehors = path.join(tmpdir(), `blocky-dehors-${process.pid}.sqlite`);
let ateliers: Ateliers;

beforeAll(() => {
  ateliers = new Ateliers({ nombre: 1, ecriture: [dossier] });
});
afterAll(() => {
  ateliers.arreter();
  rmSync(dossier, { recursive: true, force: true });
  rmSync(dehors, { force: true });
});
beforeEach(() => {
  rmSync(fichier, { force: true });
  const db = new DatabaseSync(fichier);
  db.exec(`CREATE TABLE studios (id INTEGER PRIMARY KEY, nom TEXT NOT NULL);
    CREATE TABLE jeux (id INTEGER PRIMARY KEY, titre TEXT, studio_id INTEGER REFERENCES studios);
    CREATE VIEW titres AS SELECT titre FROM jeux;
    INSERT INTO studios VALUES (1, 'A'), (2, 'B'); INSERT INTO jeux VALUES (1, 'x', 1), (2, 'y', 2), (3, 'z', 2);`);
  db.close();
});

const executer = (instructions: string[], options: Partial<CommandeExecuter> = {}, delai = 5000) =>
  ateliers.lancer(
    { action: 'executer', fichier, ecriture: false, atomique: false, instructions, lignesMax: 100, poidsMax: 1e6, tailleMax: 1e7, complet: false, ...options },
    delai,
  );
const echec = async (p: Promise<unknown>): Promise<ErreurMoteur> => {
  try {
    await p;
  } catch (e) {
    return e as ErreurMoteur;
  }
  throw new Error('aucune erreur');
};
const compter = async (table: string) => (await executer([`SELECT COUNT(*) FROM ${table}`])).resultats[0]!.lignes[0]![0];

describe('exécution', () => {
  it('renvoie colonnes, lignes et origine des colonnes', async () => {
    const { resultats } = await executer(['SELECT j.titre AS nom, s.nom FROM jeux j JOIN studios s ON s.id = j.studio_id ORDER BY j.id']);
    expect(resultats[0]).toMatchObject({
      colonnes: [{ nom: 'nom', table: 'jeux', type: 'TEXT' }, { nom: 'nom', table: 'studios', type: 'TEXT' }],
      lignes: [['x', 'A'], ['y', 'B'], ['z', 'B']], tronque: false, modifiees: null,
    });
  });

  it('décrit les valeurs qui ne passent pas en JSON', async () => {
    const { resultats } = await executer(["SELECT 9007199254740993, x'0fff', 1.5, NULL, replace(hex(zeroblob(1500)), '0', 'a')"]);
    expect(resultats[0]!.lignes[0]).toEqual([
      { entier: '9007199254740993' }, { octets: 2, debut: '0fff' }, 1.5, null, { texte: 'a'.repeat(2000), longueur: 3000 },
    ]);
  });

  it('s’arrête au plafond de lignes', async () => {
    const { resultats } = await executer(['WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT x FROM n']);
    expect(resultats[0]).toMatchObject({ tronque: true });
    expect(resultats[0]!.lignes).toHaveLength(100);
  });

  it('compte les lignes modifiées, RETURNING compris', async () => {
    const { resultats } = await executer(["UPDATE jeux SET titre = 'w' WHERE id > 1", 'DELETE FROM jeux WHERE id = 1 RETURNING titre'], { ecriture: true });
    expect(resultats.map((r) => r.modifiees)).toEqual([2, 1]);
    expect(resultats[1]!.lignes).toEqual([['x']]);
  });

  it('annule tout si une instruction échoue', async () => {
    const e = await echec(executer(['DELETE FROM jeux', 'SELECT * FROM absente'], { ecriture: true, atomique: true }));
    expect(e).toMatchObject({ code: 'sql', detail: { instruction: 1 } });
    expect(e.message).toContain('no such table: absente');
    expect(await compter('jeux')).toBe(3);
  });

  it('signale une transaction laissée ouverte et l’annule', async () => {
    expect((await echec(executer(['BEGIN', 'DELETE FROM jeux'], { ecriture: true }))).code).toBe('transaction_ouverte');
    expect(await compter('jeux')).toBe(3);
  });
});

describe('structure', () => {
  it('décrit tables, vues et clés étrangères', async () => {
    const { tables } = await ateliers.lancer({ action: 'schema', fichier }, 5000);
    expect(tables.map((t) => [t.nom, t.genre, t.lignes])).toEqual([['jeux', 'table', 3], ['studios', 'table', 2], ['titres', 'vue', null]]);
    expect(tables[0]).toMatchObject({
      colonnes: [{ nom: 'id', cle: true }, { nom: 'titre', cle: false }, { nom: 'studio_id' }],
      cles: [{ colonnes: ['studio_id'], table: 'studios' }],
    });
  });
});

describe('définitions', () => {
  const NOTEE = "CREATE TABLE notes (id INTEGER PRIMARY KEY, jeu INTEGER NOT NULL REFERENCES jeux ON DELETE CASCADE, avis TEXT UNIQUE CHECK (avis IN ('bon', 'nul')))";
  const [OUVRIR, FERMER] = ['PRAGMA writable_schema = ON', 'PRAGMA writable_schema = RESET'];
  const elargir = "UPDATE sqlite_master SET sql = replace(sql, '''nul''', '''nul'', ''moyen''') WHERE type = 'table' AND name = 'notes'";
  const ecrire = (...sql: string[]) => executer(sql, { ecriture: true });
  const lire = (sql: string) => {
    const db = new DatabaseSync(fichier, { readOnly: true });
    try {
      return db.prepare(sql).all().map((l) => Object.values(l));
    } finally {
      db.close();
    }
  };
  const schema = () => lire('SELECT rowid, * FROM sqlite_schema ORDER BY rowid');
  beforeEach(() => ecrire(NOTEE, 'CREATE INDEX notes_jeu ON notes (jeu)', "INSERT INTO notes VALUES (1, 1, 'bon'), (2, 2, 'nul')"));

  it('élargit une contrainte au milieu d’un script, sans perdre les lignes liées', async () => {
    const { resultats } = await ecrire(
      'PRAGMA foreign_keys = ON', 'BEGIN IMMEDIATE', OUVRIR, elargir, FERMER, "INSERT INTO notes VALUES (3, 3, 'moyen')", 'COMMIT', 'PRAGMA integrity_check', 'PRAGMA foreign_key_check',
    );
    expect(resultats[3]).toMatchObject({ colonnes: [], modifiees: 1 });
    expect(resultats.slice(-2).map((r) => r.lignes)).toEqual([[['ok']], []]);
    expect(lire('SELECT id, avis FROM notes ORDER BY id')).toEqual([[1, 'bon'], [2, 'nul'], [3, 'moyen']]);
    expect((await echec(ecrire("INSERT INTO notes VALUES (4, 3, 'autre')"))).message).toContain('CHECK constraint failed');
  });

  it('accepte les anciens textes entre guillemets doubles', async () => {
    const db = new DatabaseSync(fichier, { enableDoubleQuotedStringLiterals: true });
    db.exec('CREATE TABLE lieux (genre TEXT CHECK (genre IN ("carte","rattachement")))');
    db.close();
    await ecrire(OUVRIR, `UPDATE "main"."sqlite_schema" SET sql = replace(sql, '"rattachement"', '"rattachement","fiche"') WHERE name = 'lieux'`, FERMER, "INSERT INTO lieux VALUES ('fiche')");
    expect(lire('SELECT genre FROM lieux')).toEqual([['fiche']]);
  });

  it.each([
    ['une colonne de plus', "SET sql = replace(sql, 'avis TEXT', 'plus TEXT, avis TEXT') WHERE name = 'notes'", 'colonnes'],
    ['un autre type', "SET sql = replace(sql, 'avis TEXT', 'avis BLOB') WHERE name = 'notes'", 'colonnes'],
    ['une unicité en moins', "SET sql = replace(sql, 'UNIQUE ', '') WHERE name = 'notes'", 'colonnes'],
    ['une clé qui se numérote', "SET sql = replace(sql, 'PRIMARY KEY', 'PRIMARY KEY AUTOINCREMENT') WHERE name = 'notes'", 'colonnes'],
    ['un autre nom', "SET sql = replace(sql, 'TABLE notes', 'TABLE autres') WHERE name = 'notes'", 'colonnes'],
    ['une requête à la place', "SET sql = 'SELECT 1' WHERE name = 'notes'", 'colonnes'],
    ['une contrainte que des lignes ne respectent pas', "SET sql = replace(sql, '''nul''', '''rien''') WHERE name = 'notes'", 'lignes'],
    ['une définition effacée', "SET sql = NULL WHERE name = 'notes'", 'objet'],
    ['une page déplacée', "SET rootpage = 2 WHERE name = 'notes'", 'objet'],
    ['un rang déplacé', "SET rowid = 99 WHERE name = 'notes'", 'objet'],
    ['une vue', "SET sql = replace(sql, 'titre', 'id') WHERE name = 'titres'", 'objet'],
    ['un index', "SET sql = replace(sql, 'jeu)', 'avis)') WHERE name = 'notes_jeu'", 'objet'],
  ])('refuse %s, et ne laisse rien derrière', async (_quoi, suite, raison) => {
    const avant = schema();
    // Hors transaction : ce qui a précédé est déjà validé
    const e = await echec(ecrire('BEGIN', 'COMMIT', OUVRIR, `UPDATE sqlite_master ${suite}`));
    expect(e).toMatchObject({ code: 'definition', detail: { raison, instruction: 3 } });
    expect(schema()).toEqual(avant);
    expect(lire('PRAGMA integrity_check')).toEqual([['ok']]);
  });

  it('ne garde d’une définition que la table, pas ce qui la suit', async () => {
    await ecrire(OUVRIR, "UPDATE sqlite_master SET sql = replace(sql, '''nul''', '''nul'', ''moyen''') || '; DROP TABLE studios' WHERE name = 'notes'", FERMER);
    expect(lire("SELECT sql FROM sqlite_schema WHERE name = 'notes'")[0]![0]).toBe(NOTEE.replace("'nul'", "'nul', 'moyen'"));
    expect(await compter('studios')).toBe(2);
  });

  it('n’ouvre rien d’autre', async () => {
    const avant = schema();
    for (const [sql, ...suite] of [
      [elargir], [OUVRIR, FERMER, elargir], [OUVRIR, "DELETE FROM sqlite_master WHERE name = 'notes'"], [OUVRIR, "INSERT INTO sqlite_master VALUES ('table', 'x', 'x', 2, 'CREATE TABLE x (a)')"],
      [OUVRIR, "WITH a AS (SELECT 1) UPDATE sqlite_master SET rootpage = 2 WHERE name = 'notes'"],
    ] as [string, ...string[]][]) {
      expect((await echec(ecrire(sql, ...suite))).message).toContain('may not be modified');
    }
    // Les fonctions et les fichiers interdits le restent dans une définition
    expect((await echec(ecrire(OUVRIR, `UPDATE sqlite_master SET sql = 'ATTACH ''${dehors}'' AS x' WHERE name = 'notes'`))).code).toBe('interdit');
    expect((await echec(executer([OUVRIR]))).code).toBe('interdit');
    expect([schema(), existsSync(dehors)]).toEqual([avant, false]);
  });

  it('valide un tel script sans l’exécuter', async () => {
    const avant = schema();
    expect(await ateliers.lancer({ action: 'valider', fichier, instructions: [OUVRIR, elargir, FERMER, 'SELECT avis FROM notes'] }, 5000)).toEqual({ valide: true });
    expect((await echec(ateliers.lancer({ action: 'valider', fichier, instructions: [OUVRIR, FERMER, elargir] }, 5000))).message).toContain('may not be modified');
    expect(schema()).toEqual(avant);
  });
});

describe('limites', () => {
  it.each([
    [`ATTACH '${dehors}' AS x`],
    [`VACUUM INTO '${dehors}'`],
    ['PRAGMA max_page_count = 1000000'],
    ['PRAGMA journal_mode = OFF'],
    ['PRAGMA writable_schema'],
    ["SELECT load_extension('x')"],
  ])('refuse %s', async (sql) => {
    expect((await echec(executer([sql], { ecriture: true }))).code).toBe('interdit');
    expect(existsSync(dehors)).toBe(false);
  });

  it('refuse d’écrire en lecture seule', async () => {
    expect((await echec(executer(['DELETE FROM jeux']))).code).toBe('lecture_seule');
  });

  it('arrête une requête trop longue, puis continue de servir', async () => {
    const debut = Date.now();
    const e = await echec(executer(['WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT COUNT(*) FROM n'], {}, 400));
    expect(e.code).toBe('delai');
    expect(Date.now() - debut).toBeLessThan(1500);
    expect(await compter('jeux')).toBe(3);
  });

  it('plafonne la mémoire d’une valeur et celle d’un tri', async () => {
    expect((await echec(executer(['SELECT hex(zeroblob(100000000))']))).code).toBe('memoire');
    const tri = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 9000000) SELECT x, randomblob(200) AS b FROM n ORDER BY b';
    expect((await echec(executer([tri], {}, 20_000))).code).toBe('memoire');
    expect(await compter('jeux')).toBe(3);
  });

  it('plafonne la taille de la base', async () => {
    const remplir = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 3000) INSERT INTO studios (nom) SELECT hex(randomblob(500)) FROM n';
    expect((await echec(executer([remplir], { ecriture: true, tailleMax: 500_000 }))).code).toBe('taille');
    expect(statSync(fichier).size).toBeLessThanOrEqual(500_000);
    expect(await compter('studios')).toBe(2);
  });

  it('refuse un fichier qui n’est pas une base', async () => {
    const faux = path.join(dossier, 'faux.sqlite');
    await import('node:fs/promises').then((fs) => fs.writeFile(faux, 'bonjour '.repeat(200)));
    expect((await echec(ateliers.lancer({ action: 'verifier', fichier: faux }, 5000))).code).toBe('fichier');
  });

  it('ne laisse pas sortir du dossier des bases', async () => {
    expect((await echec(ateliers.lancer({ action: 'schema', fichier: dehors }, 5000))).code).toBe('interne');
  });
});

it('ne relance pas en boucle un processus qui ne démarre pas', async () => {
  const a = new Ateliers({ nombre: 1, ecriture: [dossier] });
  const poste = () => (a as unknown as { postes: { processus: ChildProcess }[] }).postes[0]!.processus;
  const premier = poste();
  premier.kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 400));
  expect(poste()).toBe(premier);
  // Le remplaçant arrive ensuite, et traite ce qui attendait
  expect((await a.lancer({ action: 'schema', fichier }, 5000)).tables.length).toBe(3);
  expect(poste()).not.toBe(premier);
  a.arreter();
});

it('ne sort pas des dossiers ouverts, et n’écrit pas dans ceux qui se lisent', async () => {
  const [lisible, ferme] = ['lisible', 'ferme'].map((d) => path.join(dossier, '..', `${path.basename(dossier)}-${d}`)) as [string, string];
  for (const d of [lisible, ferme]) {
    mkdirSync(d);
    copyFileSync(fichier, path.join(d, 'x.sqlite'));
  }
  const a = new Ateliers({ nombre: 1, lecture: [lisible], ecriture: [dossier] });
  const lancer = (d: string, sql: string, ecriture = false) =>
    a.lancer({ action: 'executer', fichier: path.join(d, 'x.sqlite'), ecriture, atomique: false, instructions: [sql], lignesMax: 9, poidsMax: 1e6, tailleMax: 1e7, complet: false }, 5000);
  try {
    expect((await lancer(lisible, 'SELECT COUNT(*) FROM jeux')).resultats[0]!.lignes).toEqual([[3]]);
    await expect(lancer(lisible, 'DELETE FROM jeux', true)).rejects.toThrow(/restricted/);
    await expect(lancer(ferme, 'SELECT * FROM jeux')).rejects.toThrow(/restricted/);
  } finally {
    a.arreter();
    for (const d of [lisible, ferme]) rmSync(d, { recursive: true });
  }
});

describe('partage entre les personnes', () => {
  const SANS_FIN = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT COUNT(*) FROM n';
  const avec = async (nombre: number, essai: (pour: (qui: string, sql?: string, delai?: number, arret?: AbortSignal) => Promise<unknown>) => Promise<void>) => {
    const a = new Ateliers({ nombre, ecriture: [dossier] });
    const commande = { action: 'executer', fichier, ecriture: false, atomique: false, lignesMax: 9, poidsMax: 1e6, tailleMax: 1e7, complet: false } as const;
    try {
      await essai((qui, sql = 'SELECT 1', delai = 5000, arret) => a.lancer({ ...commande, instructions: [sql] }, delai, qui, arret));
    } finally {
      a.arreter();
    }
  };

  it('garde toujours un processus pour les autres', () =>
    avec(2, async (pour) => {
      // Les deux processus sont prêts : on ne mesure pas leur démarrage
      await Promise.all([pour('eve'), pour('zoé')]);
      let finies = 0;
      const longues = [1, 2, 3].map(() => echec(pour('ana', SANS_FIN, 700)).then(() => finies++));
      await pour('bob');
      expect(finies).toBe(0);
      await Promise.all(longues);
    }));

  it('sert chacun son tour, même derrière une longue file', () =>
    avec(1, async (pour) => {
      const ordre: string[] = [];
      const noter = (qui: string) => pour(qui).then(() => ordre.push(qui));
      await Promise.all(['ana', 'ana', 'ana', 'bob', 'bob', 'eve'].map(noter));
      expect(ordre).toEqual(['ana', 'bob', 'eve', 'ana', 'bob', 'ana']);
    }));

  it('ne laisse personne remplir la file', () =>
    avec(1, async (pour) => {
      const demandes = Array.from({ length: 25 }, () => pour('ana').then(() => 'faite', (e: ErreurMoteur) => e.code));
      const autre = pour('bob');
      const bilan = await Promise.all(demandes);
      // Une en cours et vingt qui attendent
      expect(bilan.filter((b) => b === 'faite')).toHaveLength(21);
      expect(bilan.filter((b) => b === 'surcharge')).toHaveLength(4);
      await autre;
    }));

  it('arrête ce qui tourne ou qui attend, et passe à la suite', () =>
    avec(1, async (pour) => {
      const [enCours, enAttente] = [new AbortController(), new AbortController()];
      const longue = echec(pour('ana', SANS_FIN, 5000, enCours.signal));
      const suivante = echec(pour('ana', SANS_FIN, 5000, enAttente.signal));
      const autre = pour('bob');
      enAttente.abort();
      expect((await suivante).code).toBe('arret');
      await new Promise((fin) => setTimeout(fin, 200));
      const debut = Date.now();
      enCours.abort();
      expect((await longue).code).toBe('arret');
      await autre;
      expect(Date.now() - debut).toBeLessThan(3000);
      expect((await echec(pour('ana', 'SELECT 1', 5000, enCours.signal))).code).toBe('arret');
    }));
});
