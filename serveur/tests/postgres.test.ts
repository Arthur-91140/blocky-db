import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TLSSocket, getCACertificates, setDefaultCACertificates } from 'node:tls';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ErreurMoteur } from '../src/commun/resultat.ts';
import { estPublique, resoudre } from '../src/postgres/adresses.ts';
import { repondrePg } from '../src/postgres/actions.ts';
import { avecClient } from '../src/postgres/clients.ts';
import { MOT_DE_PASSE, demarrer, inscrire } from './outils.ts';
import type { Navigateur, Serveur } from './outils.ts';

let s: Serveur;
let pglite: PGLiteSocketServer;
let port: number;
const ouverts: Server[] = [];

/** Serveur TCP d'essai, sur un port libre. */
async function ecouter(surConnexion: (prise: Socket) => void): Promise<number> {
  const serveur = createServer((prise) => {
    prise.on('error', () => undefined);
    surConnexion(prise);
  });
  ouverts.push(serveur);
  await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
  return (serveur.address() as AddressInfo).port;
}

beforeAll(async () => {
  const db = await PGlite.create();
  await db.exec(`CREATE TYPE humeur AS ENUM ('bien', 'mal');
    CREATE TABLE studios (id serial PRIMARY KEY, nom text NOT NULL);
    CREATE TABLE jeux (id serial PRIMARY KEY, titre text, prix numeric(6, 2), studio_id int REFERENCES studios, h humeur, fini boolean, gros bigint, brut bytea);
    CREATE SCHEMA interne; CREATE TABLE interne.notes (a int);
    INSERT INTO studios (nom) VALUES ('A'), ('B');
    INSERT INTO jeux (titre, prix, studio_id, h, fini, gros, brut) VALUES ('x', 19.90, 1, 'bien', true, 9007199254740993, '\\x00ff'), ('y', NULL, 2, 'mal', false, 3, NULL);`);
  port = await ecouter(() => undefined);
  await new Promise((r) => ouverts.pop()!.close(r));
  pglite = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 200 });
  await pglite.start();
  s = await demarrer({ postgresLocal: true }, { appelerIa });
});
afterAll(async () => {
  await s.fermer();
  await pglite.stop();
  for (const o of ouverts) o.close();
});

/** Dernière demande partie vers l'IA, qui répond toujours la même requête. */
let demandeIa = '';
const appelerIa: typeof fetch = async (url, o) => {
  if (String(url).endsWith('/models')) return Response.json({ data: [] });
  demandeIa = JSON.stringify(JSON.parse(String(o?.body)).messages.map((m: { content: string }) => m.content));
  return Response.json({ choices: [{ message: { content: '```sql\nSELECT titre FROM jeux WHERE absent;\n```' }, finish_reason: 'stop' }] });
};

let rang = 0;
const compte = () => inscrire(s, `pg${++rang}@exemple.fr`);
const reglages = (autres: object = {}) => ({
  nom: 'Boutique', hote: 'localhost', port, base: 'postgres', identifiant: 'postgres', liaison: 'claire', motDePasse: 'secret-distant', enregistrer: false, ...autres,
});
const creer = async (n: Navigateur, autres: object = {}) => n.envoyer('/api/connexions', reglages(autres));
const executer = async (n: Navigateur, id: string, sql: string) => (await n.envoyer(`/api/sources/pg:${id}/executer`, { sql })).json();
const erreur = (r: { statusCode: number; json: () => { erreur: { code: string; detail: Record<string, unknown> } } }) => [r.statusCode, r.json().erreur.code, r.json().erreur.detail.complement];

describe('connexion', () => {
  it('décrit la base, tables d’autres espaces de noms comprises', async () => {
    const n = await compte();
    const r = await creer(n);
    expect(r.statusCode).toBe(201);
    expect(r.body).not.toContain('secret-distant');
    const { tables, dialecte } = (await n.lire(`/api/sources/pg:${r.json().connexion.id}/schema`)).json();
    expect(dialecte).toBe('postgres');
    expect(tables.map((t: { schema: string | null; nom: string }) => [t.schema, t.nom])).toEqual([[null, 'jeux'], [null, 'studios'], ['interne', 'notes']]);
    expect(tables[0]).toMatchObject({
      genre: 'table', cles: [{ colonnes: ['studio_id'], table: 'studios', cibles: ['id'] }],
      colonnes: expect.arrayContaining([{ nom: 'prix', type: 'numeric(6,2)', cle: false, obligatoire: false }, { nom: 'id', type: 'integer', cle: true, obligatoire: true }]),
    });
  });

  it('rend chaque valeur sans la déformer', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    const { resultats } = await executer(n, id, 'SELECT id, prix, h, fini, gros, brut FROM jeux ORDER BY id');
    expect(resultats[0].lignes).toEqual([[1, { entier: '19.90' }, 'bien', true, { entier: '9007199254740993' }, { octets: 2, debut: '00ff' }], [2, null, 'mal', false, 3, null]]);
    expect(resultats[0].colonnes[2]).toEqual({ nom: 'h', table: null, type: 'humeur' });
    const doublons = await executer(n, id, 'SELECT j.id, s.id FROM jeux j JOIN studios s ON s.id = j.studio_id');
    expect(doublons.resultats[0].colonnes.map((c: { table: string }) => c.table)).toEqual(['jeux', 'studios']);
  });

  it('donne à un graphique les mêmes valeurs qu’au tableau, et bien plus de lignes', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    const valeurs = async (sql: string) => (await n.envoyer(`/api/sources/pg:${id}/valeurs`, { sql })).json();
    const sql = 'SELECT id, prix, h, fini, gros, brut FROM jeux ORDER BY id';
    const { duree: _, ...tableau } = (await executer(n, id, sql)).resultats[0];
    expect(await valeurs(sql)).toMatchObject(tableau);
    const { lignes, tronque } = await valeurs('SELECT k, k * 2 AS double FROM generate_series(1, 30000) k');
    expect([lignes.length, lignes.at(-1), tronque]).toEqual([30_000, [30_000, 60_000], false]);
  });

  it('n’écrit que si on l’a permis, et tout ou rien', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    const ajout = "INSERT INTO studios (nom) VALUES ('C')";
    const compter = async () => (await executer(n, id, 'SELECT count(*) FROM studios')).resultats[0].lignes[0][0];
    expect((await executer(n, id, ajout)).erreur.detail.origine).toBe('25006');
    for (const ruse of ['SET TRANSACTION READ WRITE', "SELECT set_config('transaction_read_only', 'off', false)"]) {
      expect((await executer(n, id, `${ruse}; ${ajout}`)).erreur.code).toBe('moteur_sql');
    }
    expect((await executer(n, id, `COMMIT; ${ajout}`)).erreur).toMatchObject({ code: 'moteur_interdit', detail: { lecture: true } });
    expect(await compter()).toBe(2);
    await n.demander('PATCH', `/api/connexions/${id}`, { ecriture: true });
    // Un graphique se relit seul : il n'écrit pas, même là où l'écriture est permise
    expect((await n.envoyer(`/api/sources/pg:${id}/valeurs`, { sql: `${ajout} RETURNING nom` })).json().erreur.detail.origine).toBe('25006');
    expect((await executer(n, id, `${ajout}; SELECT absente`)).erreur).toMatchObject({ detail: { instruction: 1, position: 7, origine: '42703' } });
    expect(await compter()).toBe(2);
    expect(await executer(n, id, `${ajout} RETURNING nom`)).toMatchObject({ ecrit: true, resultats: [{ lignes: [['C']], modifiees: 1 }] });
    expect((await executer(n, id, 'VACUUM studios')).erreur).toBeUndefined();
    expect((await executer(n, id, "DELETE FROM studios WHERE nom = 'C'")).resultats[0].modifiees).toBe(1);
  });

  it('refuse un COPY qui attendrait des données', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    expect((await executer(n, id, '/* ruse */ COPY studios TO STDOUT')).erreur).toMatchObject({ code: 'moteur_interdit' });
  });

  it('vérifie une requête sans la lancer', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    const valider = async (sql: string) => (await n.envoyer(`/api/sources/pg:${id}/valider`, { sql })).statusCode;
    expect([await valider('SELECT titre FROM jeux; DELETE FROM jeux'), await valider('SELECT titr FROM jeux')]).toEqual([200, 422]);
    expect((await executer(n, id, 'SELECT count(*) FROM jeux')).resultats[0].lignes).toEqual([[2]]);
  });
});

describe('mots de passe', () => {
  const revenir = async (n: Navigateur) => {
    await n.demander('DELETE', '/api/session');
    await n.envoyer('/api/session', { email: `pg${rang}@exemple.fr`, motDePasse: MOT_DE_PASSE });
  };

  it('oublie le mot de passe à la fin de la session, sauf demande contraire', async () => {
    const n = await compte();
    const { id } = (await creer(n)).json().connexion;
    await revenir(n);
    expect((await executer(n, id, 'SELECT 1')).erreur).toEqual({ code: 'mot_de_passe_requis', detail: { connexion: id } });
    await n.envoyer(`/api/connexions/${id}/ouvrir`, { motDePasse: 'secret-distant', enregistrer: true });
    expect((await n.lire('/api/connexions')).json().connexions).toMatchObject([{ id, enregistre: true }]);
    await revenir(n);
    expect((await executer(n, id, 'SELECT 1')).resultats[0].lignes).toEqual([[1]]);
    // Sur le disque, il n'est jamais en clair
    expect(readFileSync(path.join(s.donnees, 'application.sqlite')).includes('secret-distant')).toBe(false);
  });

  it('ne l’envoie pas à un autre serveur sans qu’on le retape', async () => {
    const n = await compte();
    const { id } = (await creer(n, { enregistrer: true })).json().connexion;
    const { motDePasse: _, ...sans } = reglages({ enregistrer: true });
    expect((await n.demander('PUT', `/api/connexions/${id}`, { ...sans, nom: 'Renommée' })).statusCode).toBe(200);
    expect(erreur(await n.demander('PUT', `/api/connexions/${id}`, { ...sans, hote: '127.0.0.1' })).slice(0, 2)).toEqual([422, 'mot_de_passe_requis']);
  });

  it('garde chaque connexion pour son propriétaire', async () => {
    const [a, b] = [await compte(), await compte()];
    const { id } = (await creer(a)).json().connexion;
    expect((await executer(b, id, 'SELECT 1')).erreur.code).toBe('source_inconnue');
    expect((await b.demander('DELETE', `/api/connexions/${id}`)).statusCode).toBe(404);
    expect((await a.demander('DELETE', `/api/connexions/${id}`)).statusCode).toBe(200);
  });
});

describe('réseau', () => {
  it.each(['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.17.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', 'x'])('%s n’est pas publique', (ip) => {
    expect(estPublique(ip)).toBe(false);
  });
  it.each(['1.1.1.1', '172.32.0.1', '192.169.0.1', '100.128.0.1'])('%s est publique', (ip) => {
    expect(estPublique(ip)).toBe(true);
  });

  it.each(['localhost', '127.0.0.1', '2130706433', '0x7f.1', '127.1'])('refuse « %s » par défaut', async (hote) => {
    await expect(resoudre(hote)).rejects.toMatchObject({ code: 'connexion', detail: { complement: 'prive' } });
  });

  it('explique ce qui empêche de se connecter', async () => {
    const n = await compte();
    expect(erreur(await creer(n, { liaison: 'verifiee' }))).toEqual([422, 'moteur_connexion', 'sans_chiffrement']);
    expect(erreur(await creer(n, { hote: 'nexiste.invalid' }))).toEqual([422, 'moteur_connexion', 'introuvable']);
    expect(erreur(await creer(n, { port: await ecouter((p) => p.destroy()) }))).toEqual([422, 'moteur_connexion', 'coupee']);
    expect(erreur(await creer(n, { port: 25 })).slice(0, 2)).toEqual([400, 'demande_invalide']);
    expect((await n.lire('/api/connexions')).json().connexions).toEqual([]);
  });

  /** Met PGlite derrière TLS, avec un certificat fait pour ce nom ou cette adresse. */
  const chiffrer = async (pour: string) => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-tls-'));
    const [cle, certificat] = ['cle.pem', 'cert.pem'].map((f) => path.join(dossier, f)) as [string, string];
    try {
      execFileSync('openssl', [
        'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=essai', '-addext', `subjectAltName=${pour}`,
        '-keyout', cle, '-out', certificat,
      ], { stdio: 'ignore' });
    } catch {
      rmSync(dossier, { recursive: true });
      return null;
    }
    const [key, cert] = [readFileSync(cle), readFileSync(certificat)];
    rmSync(dossier, { recursive: true });
    // Répond « oui » à la demande de chiffrement, puis transmet à PGlite
    const adresse = await ecouter((prise) =>
      prise.once('data', () => {
        prise.write('S');
        const clair = new TLSSocket(prise, { isServer: true, key, cert });
        const suite = connect(port, '127.0.0.1');
        clair.on('error', () => suite.destroy());
        suite.on('error', () => clair.destroy());
        clair.pipe(suite).pipe(clair);
      }),
    );
    return { adresse, cert: cert.toString() };
  };

  it.for(['localhost', '127.0.0.1'])('chiffre la liaison, et prévient si le certificat n’est pas reconnu (%s)', async (hote, { skip }) => {
    const tls = await chiffrer('DNS:localhost,IP:127.0.0.1');
    if (!tls) return skip('openssl absent');
    const n = await compte();
    expect(erreur(await creer(n, { hote, port: tls.adresse, liaison: 'verifiee' }))).toEqual([422, 'moteur_connexion', 'certificat']);
    const { id } = (await creer(n, { hote, port: tls.adresse, liaison: 'chiffree' })).json().connexion;
    expect((await executer(n, id, 'SELECT 1')).resultats[0].lignes).toEqual([[1]]);
  });

  it.for([
    ['localhost', 'DNS:localhost', 'ouverte'],
    ['localhost', 'DNS:ailleurs.example', 'certificat'],
    ['127.0.0.1', 'IP:127.0.0.1', 'ouverte'],
    ['127.0.0.1', 'IP:127.0.0.2', 'certificat'],
    ['127.0.0.1', 'DNS:localhost', 'certificat'],
  ] as const)('vérifie que le certificat est bien celui de %s (%s)', async ([hote, pour, attendu], { skip }) => {
    const tls = await chiffrer(pour);
    if (!tls) return skip('openssl absent');
    const avant = getCACertificates('default');
    setDefaultCACertificates([...avant, tls.cert]);
    try {
      const acces = { cle: `tls:${hote}:${pour}`, compte: 'tls', hote, port: tls.adresse, base: 'postgres', identifiant: 'postgres', motDePasse: 'm', liaison: 'verifiee' } as const;
      const r = await avecClient(acces, 5000, true, new AbortController().signal, async () => 'ouverte').catch((e: ErreurMoteur) => e.detail.complement);
      expect(r).toBe(attendu);
    } finally {
      setDefaultCACertificates(avant);
    }
  });
});

it('ne laisse pas un compte prendre toutes les liaisons', async () => {
  const prises: Socket[] = [];
  const muet = await ecouter((prise) => prises.push(prise));
  const ouvrir = (compte: string, k: number) =>
    avecClient({ cle: `${compte}:${k}`, compte, hote: '127.0.0.1', port: muet, base: 'b', identifiant: 'i', motDePasse: 'm', liaison: 'claire' }, 5000, true, new AbortController().signal, async () => 'ouverte')
      .catch((e: ErreurMoteur) => e.code);
  const siennes = Array.from({ length: 13 }, (_, k) => ouvrir('ana', k));
  expect(await siennes[12]).toBe('surcharge');
  const autre = ouvrir('bob', 0);
  await expect.poll(() => prises.length).toBe(13);
  // Le serveur coupe : les places se libèrent, et la demande suivante repart
  for (const p of prises) p.destroy();
  expect(await Promise.all([...siennes.slice(0, 12), autre])).toEqual(Array(13).fill('connexion'));
  const suivante = ouvrir('ana', 0);
  await expect.poll(() => prises.length).toBe(14);
  prises[13]!.destroy();
  expect(await suivante).toBe('connexion');
});

const trame = (genre: string, corps: Buffer) => {
  const longueur = Buffer.alloc(4);
  longueur.writeUInt32BE(corps.length + 4);
  return Buffer.concat([Buffer.from(genre), longueur, corps]);
};
const entrer = Buffer.concat([trame('R', Buffer.alloc(4)), trame('Z', Buffer.from('I'))]);

describe('arrêt', () => {
  const PROCESSUS = Buffer.from([0, 0, 0, 7, 0, 0, 0, 42]);
  const ANNULATION = 80877102;

  /** Imite un serveur qui répond aux réglages, puis ne finit jamais la requête. */
  const lent = async (obeir: boolean) => {
    const vu = { annulations: [] as Buffer[], requetes: 0 };
    let principale: Socket;
    const prises: Socket[] = [];
    const adresse = await ecouter((prise) => {
      prises.push(prise);
      prise.once('data', (premier) => {
        if (premier.readInt32BE(4) === ANNULATION) {
          vu.annulations.push(premier.subarray(8, 16));
          if (obeir) principale.write(Buffer.concat([trame('E', Buffer.from('SERROR\0C57014\0Mcanceling statement due to user request\0\0')), trame('Z', Buffer.from('E'))]));
          return;
        }
        principale = prise;
        prise.write(Buffer.concat([trame('R', Buffer.alloc(4)), trame('K', PROCESSUS), trame('Z', Buffer.from('I'))]));
        prise.on('data', (d) => {
          if (d[0] === 'Q'.charCodeAt(0)) prise.write(Buffer.concat([trame('C', Buffer.from('SET\0')), trame('Z', Buffer.from('T'))]));
          else vu.requetes++;
        });
      });
    });
    return { vu, adresse, fermees: () => prises.every((p) => p.destroyed) };
  };
  const partir = (adresse: number, arret: AbortSignal) =>
    repondrePg({
      action: 'executer', delai: 20_000, instructions: ['SELECT pg_sleep(60)'], ecriture: true, atomique: true, lignesMax: 10, poidsMax: 1e6, complet: false,
      acces: { cle: `arret:${adresse}`, compte: 'arret', hote: '127.0.0.1', port: adresse, base: 'b', identifiant: 'i', motDePasse: 'm', liaison: 'claire' },
    }, true, arret).then(() => 'finie', (e: ErreurMoteur) => e.code);

  it('demande au serveur d’interrompre la requête, puis ferme la liaison', async () => {
    const { vu, adresse, fermees } = await lent(true);
    const arret = new AbortController();
    const requete = partir(adresse, arret.signal);
    await expect.poll(() => vu.requetes).toBeGreaterThan(0);
    arret.abort();
    expect(await requete).toBe('arret');
    expect(vu.annulations).toEqual([PROCESSUS]);
    await expect.poll(fermees).toBe(true);
  });

  it('coupe la liaison si le serveur n’obéit pas', async () => {
    const { vu, adresse, fermees } = await lent(false);
    const arret = new AbortController();
    const requete = partir(adresse, arret.signal);
    await expect.poll(() => vu.requetes).toBeGreaterThan(0);
    const debut = Date.now();
    arret.abort();
    expect(await requete).toBe('arret');
    expect(Date.now() - debut).toBeLessThan(4000);
    await expect.poll(fermees).toBe(true);
  });

  it('n’attend pas un serveur qui ne répond pas à la connexion', async () => {
    const prises: Socket[] = [];
    const muet = await ecouter((prise) => prises.push(prise));
    const arret = new AbortController();
    const requete = partir(muet, arret.signal);
    await expect.poll(() => prises.length).toBe(1);
    arret.abort();
    expect(await requete).toBe('arret');
    prises[0]!.destroy();
  });

  it('passe de la page jusqu’au serveur distant', async () => {
    const n = await compte();
    let retenue: Socket | null = null;
    let annulations = 0;
    const ERREUR = Buffer.concat([trame('E', Buffer.from('SERROR\0C57014\0Mcanceling statement due to user request\0\0')), trame('Z', Buffer.from('E'))]);
    // Transmet tout à PGlite, sauf la requête trop longue, qu'il garde sans répondre
    const relais = await ecouter((prise) => {
      const suite = connect(port, '127.0.0.1');
      suite.on('error', () => prise.destroy());
      suite.pipe(prise);
      prise.on('close', () => suite.destroy());
      prise.on('data', (d) => {
        if (d.length === 16 && d.readInt32BE(4) === ANNULATION) {
          annulations++;
          retenue?.write(ERREUR);
        } else if (retenue === prise || d.includes('pg_sleep')) retenue = prise;
        else suite.write(d);
      });
    });
    const { id } = (await creer(n, { port: relais })).json().connexion;
    const execution = '00000000-0000-4000-8000-000000000002';
    const requete = n.envoyer(`/api/sources/pg:${id}/executer`, { sql: 'SELECT pg_sleep(60)', execution });
    await expect.poll(() => retenue).not.toBeNull();
    expect((await n.envoyer(`/api/sources/pg:${id}/arreter`, { execution })).json()).toEqual({ fait: true });
    expect(erreur(await requete)).toEqual([422, 'moteur_arret', undefined]);
    expect(annulations).toBe(1);
    expect((await executer(n, id, 'SELECT 1')).resultats[0].lignes).toEqual([[1]]);
  });
});

describe('serveur hostile', () => {

  it.each([
    ['des lignes que personne n’a demandées', trame('D', Buffer.from([0, 1, 0, 0, 0, 1, 65]))],
    ['une demande de données', trame('G', Buffer.from([0, 0, 0]))],
    ['des octets au hasard', Buffer.from('HTTP/1.1 200 OK\r\n\r\n<html>'.repeat(50))],
    ['une longueur impossible', Buffer.from([0x44, 0xff, 0xff, 0xff, 0xff, 1, 2, 3])],
  ])('survit à %s', async (_, reponse) => {
    const piege = await ecouter((prise) => {
      prise.once('data', () => {
        prise.write(entrer);
        prise.on('data', () => prise.write(reponse));
      });
    });
    const n = await compte();
    // Quoi qu'il réponde, c'est une erreur de connexion, et le site continue
    const r = await Promise.race([creer(n, { port: piege }), new Promise<null>((fin) => setTimeout(() => fin(null), 700))]);
    if (r) expect(r.statusCode).toBeGreaterThanOrEqual(400);
    const { id } = (await creer(n)).json().connexion;
    expect((await executer(n, id, 'SELECT 1')).resultats[0].lignes).toEqual([[1]]);
  });
});

it('donne à l’IA la structure et des valeurs, et vérifie sa requête sans l’exécuter', async () => {
  const n = await compte();
  const { id } = (await creer(n)).json().connexion;
  await n.demander('PUT', '/api/ia/cles/openai', { cle: 'k', enregistrer: false });
  const r = await n.envoyer(`/api/ia/discussions/pg:${id}/o`, { demande: 'Les titres', sql: '', fournisseur: 'openai', modele: 'm', niveau: 'valeurs' });
  expect(r.statusCode).toBe(200);
  expect(r.json().echange.proposition).toMatchObject({ etat: 'refusee', erreur: 'column "absent" does not exist' });
  expect(demandeIa).toContain('Le moteur est PostgreSQL.');
  expect(demandeIa).toContain('table interne.notes : a integer');
  expect(demandeIa).toMatch(/studios\.nom : [^n]*A[^n]*B/);
});
