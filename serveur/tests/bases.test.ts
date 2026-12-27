import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Fichiers } from '../src/bases/fichiers.ts';
import { preparer } from '../src/bases/script.ts';
import { MoteurSqlite } from '../src/bases/sqlite.ts';
import type { CibleSqlite } from '../src/bases/sqlite.ts';
import { genererExemple } from '../src/exemple/generer.ts';
import { Ateliers } from '../src/sqlite/ateliers.ts';

const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-bases-'));
const fichiers = new Fichiers(dossier);
let ateliers: Ateliers;
let moteur: MoteurSqlite;
const limites = { octets: 10_000_000, delai: 5000 };
const plafonds = { lignes: 100, poids: 1e6 };

beforeAll(async () => {
  await fichiers.preparer();
  genererExemple(fichiers.exemple('fr'), 'fr');
  ateliers = new Ateliers({ nombre: 2, ecriture: [dossier] });
  moteur = new MoteurSqlite(ateliers, fichiers);
});
afterAll(() => {
  ateliers.arreter();
  rmSync(dossier, { recursive: true, force: true });
});

const essai = fichiers.essai('visiteur');
/** Base d'exemple d'un visiteur : commune en lecture, copiée à la première écriture. */
const cible: CibleSqlite = {
  lecture: async () => ((await fichiers.existe(essai)) ? essai : fichiers.exemple('fr')),
  ecriture: async () => {
    if (!(await fichiers.existe(essai))) await fichiers.copier(fichiers.exemple('fr'), essai);
    return essai;
  },
};
beforeEach(() => fichiers.supprimer(essai));

const jouer = (sql: string, l = limites) => moteur.executer(cible, sql, l, plafonds);
const compter = async (table: string) => (await jouer(`SELECT COUNT(*) FROM ${table}`)).resultats[0]!.lignes[0]![0];

describe('base d’exemple', () => {
  it('ne copie rien tant qu’on ne fait que lire', async () => {
    expect(await compter('jeux')).toBe(68);
    expect(await fichiers.existe(essai)).toBe(false);
  });

  it('laisse la base commune intacte quand un visiteur écrit', async () => {
    const bilan = await jouer("DELETE FROM amis; UPDATE jeux SET prix = 0 WHERE prix > 50");
    expect(bilan).toMatchObject({ ecrit: true, annulables: 1 });
    expect(bilan.resultats[0]!.modifiees).toBe(412);
    expect(await compter('amis')).toBe(0);
    const commune = new DatabaseSync(fichiers.exemple('fr'), { readOnly: true });
    expect(commune.prepare('SELECT COUNT(*) n FROM amis').get()!.n).toBe(412);
    commune.close();
  });

  it('refuse d’effacer une ligne encore référencée', async () => {
    await expect(jouer('DELETE FROM jeux WHERE id = 1')).rejects.toMatchObject({ code: 'sql' });
    expect(await compter('jeux')).toBe(68);
  });
});

describe('retour en arrière', () => {
  it('annule les écritures une par une, de la plus récente à la plus ancienne', async () => {
    await jouer('DELETE FROM amis WHERE joueur_id < 50');
    const reste = await compter('amis');
    await jouer('DROP TABLE amis');
    await expect(compter('amis')).rejects.toMatchObject({ code: 'sql' });
    expect(await moteur.annuler(cible)).toEqual({ fait: true, annulables: 1 });
    expect(await compter('amis')).toBe(reste);
    expect(await moteur.annuler(cible)).toEqual({ fait: true, annulables: 0 });
    expect(await compter('amis')).toBe(412);
    expect(await moteur.annuler(cible)).toEqual({ fait: false, annulables: 0 });
  });

  it('n’enregistre pas d’étape pour une écriture qui échoue', async () => {
    await jouer('DELETE FROM amis WHERE joueur_id = 1');
    await expect(jouer('DELETE FROM amis; SELECT * FROM absente')).rejects.toMatchObject({ code: 'sql', detail: { instruction: 1 } });
    expect((await jouer('SELECT 1')).annulables).toBe(1);
    expect(await compter('amis')).toBeGreaterThan(300);
  });

  it('garde au plus cinq étapes', async () => {
    for (let k = 1; k <= 7; k++) await jouer(`DELETE FROM amis WHERE joueur_id = ${k}`);
    expect((await jouer('SELECT 1')).annulables).toBe(5);
  });

  it('retrouve une base saine après une écriture coupée par le délai', async () => {
    await jouer('DELETE FROM amis WHERE joueur_id = 1');
    const lourde = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) INSERT INTO genres (nom) SELECT hex(randomblob(300)) FROM n';
    await expect(jouer(lourde, { octets: 200_000_000, delai: 700 })).rejects.toMatchObject({ code: 'delai' });
    expect(await fichiers.existe(fichiers.journal(essai))).toBe(false);
    expect(await compter('genres')).toBe(14);
    expect((await jouer('PRAGMA integrity_check')).resultats[0]!.lignes).toEqual([['ok']]);
  });
});

describe('préparation d’un script', () => {
  it('reconnaît ce qui écrit et ce qui gère ses transactions', () => {
    expect(preparer('SELECT 1; SELECT 2', 'sqlite')).toMatchObject({ ecrit: false, gereSesTransactions: false });
    expect(preparer('BEGIN; DELETE FROM a; COMMIT', 'sqlite')).toMatchObject({ ecrit: true, gereSesTransactions: true });
    expect(preparer('CREATE INDEX i ON a (b)', 'sqlite').ecrit).toBe(true);
  });

  it('laisse le moteur juger un texte illisible', async () => {
    await expect(jouer("SELECT 'abc")).rejects.toMatchObject({ code: 'sql', message: expect.stringContaining('unrecognized token') });
  });
});
