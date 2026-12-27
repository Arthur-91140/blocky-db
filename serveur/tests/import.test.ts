import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Fichiers } from '../src/bases/fichiers.ts';
import type { Feuille } from '../src/import/tableaux.ts';
import { Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
let dossier: string;
beforeAll(async () => {
  s = await demarrer();
  dossier = mkdtempSync(path.join(tmpdir(), 'blocky-import-'));
});
afterAll(async () => {
  await s.fermer();
  rmSync(dossier, { recursive: true, force: true });
});

let rang = 0;
const compte = (profil = 'courant') => inscrire(s, `import${++rang}@exemple.fr`, profil);
const code = (r: { statusCode: number; json: () => { erreur?: { code: string } } }) => [r.statusCode, r.json().erreur?.code];

/** Fabrique une vraie base SQLite et rend ses octets. */
function base(sql: string): Buffer {
  const f = path.join(dossier, `${++rang}.sqlite`);
  const db = new DatabaseSync(f);
  db.exec(sql);
  db.close();
  return readFileSync(f);
}

const lignes = async (n: Navigateur, id: string, sql: string) => {
  const r = await n.envoyer(`/api/sources/base:${id}/executer`, { sql });
  return r.statusCode === 200 ? r.json().resultats.at(-1).lignes : r.json().erreur;
};

/** Accepte la proposition du serveur telle quelle. */
const accepter = (feuilles: Feuille[]) =>
  feuilles.map((f) => ({ feuille: f.rang, nom: f.nom, titres: f.titres, colonnes: f.colonnes.map((c) => ({ nom: c.nom, type: c.type, garder: true })) }));

describe('bases SQLite', () => {
  it('importe une base et la garde pour son seul propriétaire', async () => {
    const n = await compte();
    const r = await n.deposer('ma biblio.db', base("CREATE TABLE livres (titre TEXT); INSERT INTO livres VALUES ('Dune')"));
    expect(r.statusCode).toBe(201);
    const { id, nom } = r.json().base;
    expect(nom).toBe('ma biblio');
    expect(await lignes(n, id, 'SELECT titre FROM livres')).toEqual([['Dune']]);
    const autre = await compte();
    expect(code(await autre.lire(`/api/sources/base:${id}/schema`))).toEqual([404, 'source_inconnue']);
    expect(code(await autre.demander('DELETE', `/api/bases/${id}`))).toEqual([404, 'source_inconnue']);
    expect(code(await new Navigateur(s.app).lire(`/api/sources/base:${id}/schema`))).toEqual([401, 'connexion_requise']);
  });

  it('ouvre une base en mode WAL', async () => {
    const n = await compte();
    const { id } = (await n.deposer('wal.sqlite', base('PRAGMA journal_mode = WAL; CREATE TABLE t (a); INSERT INTO t VALUES (1)'))).json().base;
    expect(await lignes(n, id, 'SELECT a FROM t')).toEqual([[1]]);
  });

  it('écrit, revient en arrière, renomme, télécharge et supprime', async () => {
    const n = await compte();
    const { id } = (await n.deposer('a.sqlite', base('CREATE TABLE t (a); INSERT INTO t VALUES (1)'))).json().base;
    await lignes(n, id, 'INSERT INTO t VALUES (2)');
    expect(await lignes(n, id, 'SELECT COUNT(*) FROM t')).toEqual([[2]]);
    expect((await n.lire(`/api/sources/base:${id}/schema`)).json().annulables).toBe(1);
    expect((await n.envoyer(`/api/sources/base:${id}/annuler`)).json()).toEqual({ fait: true, annulables: 0 });
    expect(await lignes(n, id, 'SELECT COUNT(*) FROM t')).toEqual([[1]]);
    await n.demander('PATCH', `/api/bases/${id}`, { nom: 'Comptabilité' });
    expect((await n.lire('/api/bases')).json()).toMatchObject({ bases: [{ id, nom: 'Comptabilité' }], max: 5 });
    const f = await n.lire(`/api/sources/base:${id}/fichier`);
    expect([f.headers['content-disposition'], f.rawPayload.subarray(0, 15).toString()]).toEqual([
      "attachment; filename=\"Comptabilite.sqlite\"; filename*=UTF-8''Comptabilit%C3%A9.sqlite", 'SQLite format 3',
    ]);
    await n.demander('DELETE', `/api/bases/${id}`);
    expect((await n.lire('/api/bases')).json().bases).toEqual([]);
  });

  it.each([
    ['photo.png', 'x', 415, 'format_inconnu'],
    ['fausse.sqlite', 'ceci n’est pas une base, mais un texte assez long pour en avoir la taille', 422, 'moteur_fichier'],
  ])('refuse %s', async (nom, contenu, statut, attendu) => {
    const n = await compte();
    expect(code(await n.deposer(nom, contenu))).toEqual([statut, attendu]);
    expect((await n.lire('/api/bases')).json().bases).toEqual([]);
  });

  it('demande un compte', async () => {
    expect(code(await new Navigateur(s.app).deposer('a.csv', 'a,b'))).toEqual([401, 'connexion_requise']);
  });

  it('respecte les limites du profil', async () => {
    const n = await compte('leger');
    for (let k = 0; k < 3; k++) expect((await n.deposer('a.sql', 'CREATE TABLE t (a);')).statusCode).toBe(201);
    expect((await n.lire('/api/bases')).json().bases.map((b: { nom: string }) => b.nom)).toEqual(['a', 'a 2', 'a 3']);
    const r = await n.deposer('a.sql', 'CREATE TABLE t (a);');
    expect([...code(r), r.json().erreur.detail]).toEqual([409, 'trop_de_bases', { max: 3 }]);
    const gros = await (await compte('leger')).deposer('gros.csv', Buffer.alloc(21 * 1024 * 1024, 'a,b\n'));
    expect(code(gros)).toEqual([413, 'trop_volumineux']);
  });
});

describe('scripts SQL', () => {
  it('rejoue un export de SQLite', async () => {
    const n = await compte();
    const script = "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE t (a INTEGER, b TEXT);\nINSERT INTO t VALUES (1, 'é;');\nCREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END;\nCOMMIT;\n";
    const { id } = (await n.deposer('export.sql', Buffer.from(script, 'latin1'))).json().base;
    expect(await lignes(n, id, 'SELECT * FROM t')).toEqual([[1, 'é;']]);
  });

  it.each([
    ['CREATE TABLE t (a);\nINSERT INTO absente VALUES (1);', 'moteur_sql'],
    ["ATTACH '/etc/passwd' AS x;", 'moteur_interdit'],
  ])('refuse « %s » sans laisser de base', async (script, attendu) => {
    const n = await compte();
    expect(code(await n.deposer('x.sql', script))).toEqual([422, attendu]);
    expect((await n.lire('/api/bases')).json().bases).toEqual([]);
  });
});

describe('tableaux', () => {
  it('décrit un CSV puis en fait une base', async () => {
    const n = await compte();
    const r = await n.deposer('Ventes 2025.csv', 'Réf;Date;Prix\nA1;03/04/2025;19,90\nB2;28/04/2025;5\n');
    expect(r.statusCode).toBe(200);
    const { depot, feuilles } = r.json();
    expect(feuilles).toEqual([{
      rang: 0, origine: 'Ventes 2025', nom: 'ventes_2025', titres: true, virguleDecimale: true, lignes: 2,
      colonnes: [{ titre: 'Réf', nom: 'ref', type: 'TEXT' }, { titre: 'Date', nom: 'date', type: 'DATE_JM' }, { titre: 'Prix', nom: 'prix', type: 'REAL' }],
      apercu: [['A1', '03/04/2025', '19,90'], ['B2', '28/04/2025', '5']],
    }]);
    const [t] = accepter(feuilles);
    t!.colonnes[0]!.garder = false;
    const { base } = (await n.envoyer('/api/bases/tableaux', { depot, nom: 'Boutique', tables: [t] })).json();
    expect(await lignes(n, base.id, 'SELECT * FROM ventes_2025 ORDER BY prix')).toEqual([['2025-04-28', 5], ['2025-04-03', 19.9]]);
    // Un dépôt ne sert qu'une fois
    expect(code(await n.envoyer('/api/bases/tableaux', { depot, nom: 'Boutique', tables: [t] }))).toEqual([410, 'depot_perime']);
  });

  it('verse la première ligne quand elle ne donne pas les titres', async () => {
    const n = await compte();
    const { depot, feuilles } = (await n.deposer('villes.csv', 'Nîmes,Gard\nLyon,Rhône\n')).json();
    const tables = accepter(feuilles);
    tables[0]!.titres = false;
    const { base } = (await n.envoyer('/api/bases/tableaux', { depot, nom: 'Villes', tables })).json();
    expect(await lignes(n, base.id, 'SELECT COUNT(*) FROM villes')).toEqual([[2]]);
  });

  it('ajoute les feuilles d’un classeur à une base ouverte, tout ou rien', async () => {
    const n = await compte();
    const { id } = (await n.deposer('a.sql', 'CREATE TABLE clients (a);')).json().base;
    const { depot, feuilles } = (await n.deposer('classeur.xlsx', readFileSync(new URL('./fichiers/ventes.xlsx', import.meta.url)))).json();
    expect(feuilles.map((f: Feuille) => [f.rang, f.nom, f.lignes])).toEqual([[0, 'ventes_2025', 2], [1, 'clients', 1]]);
    expect(feuilles[0].apercu).toEqual([['A-01', '2025-03-14', 3, 19.9], ['B-02', '2025-04-01', 12, null]]);
    const tables = accepter(feuilles);
    const refus = await n.envoyer('/api/bases/tableaux', { depot, base: id, tables });
    expect(refus.json().erreur).toMatchObject({ code: 'moteur_sql', message: 'table "clients" already exists' });
    expect((await n.lire(`/api/sources/base:${id}/schema`)).json().tables.map((t: { nom: string }) => t.nom)).toEqual(['clients']);
    tables[1]!.nom = 'clients_2';
    expect((await n.envoyer('/api/bases/tableaux', { depot, base: id, tables })).statusCode).toBe(201);
    expect(await lignes(n, id, 'SELECT nom, ville FROM clients_2')).toEqual([['Zoé', 'Nîmes']]);
    // Et l'on peut revenir sur l'ajout
    expect((await n.envoyer(`/api/sources/base:${id}/annuler`)).json().fait).toBe(true);
  });

  it('refuse un fichier vide ou un faux classeur', async () => {
    const n = await compte();
    expect((await n.deposer('vide.csv', '\n\n')).json().erreur).toMatchObject({ code: 'moteur_fichier', detail: { complement: 'vide' } });
    expect((await n.deposer('faux.xlsx', 'pas un zip')).json().erreur).toMatchObject({ code: 'moteur_fichier', detail: { complement: 'xlsx' } });
  });
});

it('garde la base des comptes hors de portée des processus SQLite', () => {
  const { lecture, ecriture } = new Fichiers(s.donnees).acces;
  for (const f of ['application.sqlite', 'cle-secrete']) {
    const chemin = path.join(s.donnees, f);
    expect([...lecture, ...ecriture].some((d) => chemin.startsWith(d))).toBe(false);
  }
});

it('efface les fichiers avec le compte', async () => {
  const email = `import${rang + 1}@exemple.fr`;
  const n = await compte();
  const { id } = (await n.deposer('a.sql', 'CREATE TABLE t (a);')).json().base;
  await lignes(n, id, 'INSERT INTO t VALUES (1)');
  const traces = () => [path.join(s.donnees, 'bases', `${id}.sqlite`), path.join(s.donnees, 'instantanes', id)].map((f) => existsSync(f));
  expect(traces()).toEqual([true, true]);
  expect((await n.demander('DELETE', '/api/compte', { email })).statusCode).toBe(200);
  expect(traces()).toEqual([false, false]);
});
