import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Navigateur, demarrer } from './outils.ts';
import type { Serveur } from './outils.ts';

let serveur: Serveur;
beforeAll(async () => {
  serveur = await demarrer();
});
afterAll(() => serveur.fermer());

const visiteur = (langue?: string) => new Navigateur(serveur.app, langue);
const EXEMPLE = '/api/sources/exemple';

describe('base d’exemple', () => {
  it('suit la langue du navigateur', async () => {
    const noms = async (langue: string) => (await visiteur(langue).lire(`${EXEMPLE}/schema`)).json().tables.map((t: { nom: string }) => t.nom);
    expect(await noms('fr-FR,fr;q=0.9')).toContain('joueurs');
    expect(await noms('de')).toContain('players');
  });

  it('donne à chaque visiteur sa propre copie', async () => {
    const [ana, bob] = [visiteur(), visiteur()];
    const compter = async (v: Navigateur) =>
      (await v.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT COUNT(*) FROM amis' })).json().resultats[0].lignes[0][0];
    expect((await ana.envoyer(`${EXEMPLE}/executer`, { sql: 'DELETE FROM amis' })).json()).toMatchObject({ ecrit: true, annulables: 1 });
    expect([await compter(ana), await compter(bob)]).toEqual([0, 412]);
    expect((await ana.envoyer(`${EXEMPLE}/annuler`)).json()).toEqual({ fait: true, annulables: 0 });
    expect(await compter(ana)).toBe(412);
  });

  it('revient à l’état d’origine sur demande', async () => {
    const v = visiteur();
    await v.envoyer(`${EXEMPLE}/executer`, { sql: 'DROP TABLE amis' });
    await v.envoyer(`${EXEMPLE}/reinitialiser`);
    expect((await v.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT COUNT(*) FROM amis' })).statusCode).toBe(200);
  });
});

describe('erreurs', () => {
  it('décrit une erreur SQL sans la maquiller', async () => {
    const r = await visiteur().envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1; SELECT x FROM jeux' });
    expect(r.statusCode).toBe(422);
    expect(r.json().erreur).toMatchObject({ code: 'moteur_sql', message: 'no such column: x', detail: { instruction: 1 } });
  });

  it.each([
    ['GET', '/api/sources/base:inconnue/schema', undefined, 401, 'connexion_requise'],
    ['GET', '/api/sources/..%2F..%2Fetc/schema', undefined, 400, 'demande_invalide'],
    ['POST', `${EXEMPLE}/executer`, {}, 400, 'demande_invalide'],
    ['POST', `${EXEMPLE}/exporter`, { sql: 'DELETE FROM amis', format: 'csv' }, 422, 'rien_a_exporter'],
    ['GET', '/api/rien', undefined, 404, 'introuvable'],
  ] as const)('%s %s', async (methode, url, corps, statut, code) => {
    const r = await visiteur().demander(methode, url, corps);
    expect([r.statusCode, r.json().erreur.code]).toEqual([statut, code]);
  });

  it('refuse une demande venue d’un autre site', async () => {
    const r = await visiteur().envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' }, { origin: 'https://ailleurs.example' });
    expect([r.statusCode, r.json().erreur.code]).toEqual([403, 'origine_refusee']);
    expect((await visiteur().envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' }, { origin: 'http://localhost:5173' })).statusCode).toBe(200);
  });
});

describe('validation', () => {
  it('dit si une requête est correcte sans l’exécuter', async () => {
    const v = visiteur();
    expect((await v.envoyer(`${EXEMPLE}/valider`, { sql: 'DELETE FROM amis; SELECT 1 WHERE 2 NOTNULL' })).json()).toEqual({ valide: true });
    expect((await v.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT COUNT(*) FROM amis' })).json().resultats[0].lignes).toEqual([[412]]);
    expect((await v.envoyer(`${EXEMPLE}/valider`, { sql: 'SELECT 1; SELECT FROM' })).json().erreur).toMatchObject({ code: 'moteur_sql', detail: { instruction: 1 } });
  });
});

describe('export', () => {
  const exporter = (sql: string, format: string) => visiteur().envoyer(`${EXEMPLE}/exporter`, { sql, format });

  it('protège les champs CSV qui contiennent le séparateur, un guillemet ou un retour', async () => {
    const r = await exporter(`SELECT 'a,b' AS x, 'dit "oui"' AS y, 'deux' || char(10) || 'lignes' AS z, NULL AS n`, 'csv');
    expect(r.body).toBe('x,y,z,n\r\n"a,b","dit ""oui""","deux\nlignes",\r\n');
    expect(r.headers['content-disposition']).toContain('resultat.csv');
  });

  it('prépare un CSV qu’Excel ouvre sans réglage', async () => {
    const r = await exporter("SELECT 'été' AS saison, 'a;b' AS x", 'csv-excel');
    expect(r.body).toBe('\ufeffsaison;x\r\nété;"a;b"\r\n');
  });

  it('garde en JSON les colonnes de même nom et les textes longs', async () => {
    const r = await exporter("SELECT 1 AS n, 2 AS n, replace(hex(zeroblob(1500)), '0', 'a') AS long", 'json');
    expect(JSON.parse(r.body)).toEqual([{ n: 1, n_2: 2, long: 'a'.repeat(3000) }]);
  });
});

it('répond aux autres quand un visiteur occupe le serveur', async () => {
  const s = await demarrer({ ateliers: 2 });
  try {
    const [ana, bob] = [new Navigateur(s.app), new Navigateur(s.app)];
    const sansFin = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT COUNT(*) FROM n';
    // Sans cookie, chaque demande semble venir d'une nouvelle personne : c'est l'adresse qui compte
    for (let k = 0; k < 4; k++) void ana.envoyer(`${EXEMPLE}/executer`, { sql: sansFin });
    const reponse = bob.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' }).then((r) => r.statusCode);
    expect(await Promise.race([reponse, new Promise((fin) => setTimeout(() => fin('trop tard'), 2500))])).toBe(200);
  } finally {
    await s.fermer();
  }
});

describe('arrêt d’une requête', () => {
  const SANS_FIN = 'WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT COUNT(*) FROM n';
  const execution = '00000000-0000-4000-8000-000000000001';
  const pause = (ms: number) => new Promise((fin) => setTimeout(fin, ms));

  it('rend la main tout de suite, sans rien modifier', async () => {
    const [ana, bob] = [visiteur(), visiteur()];
    await ana.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' });
    await bob.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' });
    const longue = ana.envoyer(`${EXEMPLE}/executer`, { sql: `DELETE FROM amis; ${SANS_FIN}`, execution });
    await pause(400);
    // Un autre visiteur ne peut rien arrêter, même en connaissant le repère
    expect((await bob.envoyer(`${EXEMPLE}/arreter`, { execution })).json()).toEqual({ fait: false });
    const debut = Date.now();
    expect((await ana.envoyer(`${EXEMPLE}/arreter`, { execution })).json()).toEqual({ fait: true });
    const r = await longue;
    expect([r.statusCode, r.json().erreur.code]).toEqual([422, 'moteur_arret']);
    expect(Date.now() - debut).toBeLessThan(2000);
    expect((await ana.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT COUNT(*) FROM amis' })).json().resultats[0].lignes).toEqual([[412]]);
    expect((await ana.envoyer(`${EXEMPLE}/arreter`, { execution })).json()).toEqual({ fait: false });
  });

  it.each(['executer', 'exporter'])('arrête aussi quand la page se ferme (%s)', async (action) => {
    const s = await demarrer();
    try {
      const adresse = await s.app.listen({ port: 0, host: '127.0.0.1' });
      const depart = new AbortController();
      const corps = { sql: SANS_FIN, ...(action === 'exporter' ? { format: 'csv' } : {}) };
      const longue = fetch(`${adresse}${EXEMPLE}/${action}`, {
        method: 'POST', body: JSON.stringify(corps), headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' }, signal: depart.signal,
      }).then(() => 'répondu', () => 'fermée');
      await pause(500);
      depart.abort();
      expect(await longue).toBe('fermée');
      // Le seul processus est libre : la suite n'attend pas les 10 secondes permises
      const suite = new Navigateur(s.app).envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT 1' }).then((r) => r.statusCode);
      expect(await Promise.race([suite, pause(3000)])).toBe(200);
    } finally {
      await s.fermer();
    }
  });
});

describe('valeurs d’un graphique', () => {
  const lire = async (v: Navigateur, sql: string, entetes?: Record<string, string>) => v.envoyer(`${EXEMPLE}/valeurs`, { sql }, entetes);
  const SUITE = 'WITH RECURSIVE n (k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < 250000) SELECT k FROM n';

  it('en donne bien plus que le tableau, et dit quand il en manque', async () => {
    const r = (await lire(visiteur(), SUITE)).json();
    expect([r.lignes.length, r.tronque, r.lignes.at(-1)]).toEqual([200_000, true, [200_000]]);
  });

  it('les donne comme le tableau, comprimées si le navigateur le permet', async () => {
    const r = await lire(visiteur(), `${SUITE} LIMIT 20000`, { 'accept-encoding': 'gzip, deflate' });
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(JSON.parse(gunzipSync(r.rawPayload).toString()).lignes).toHaveLength(20_000);
    const sql = "SELECT 1 AS un, NULL AS rien, 'é\"\n' AS texte, 9007199254740993 AS grand, x'00ff' AS brut, 1e999 AS infini, count(*) FROM amis";
    const [v, sans] = [visiteur(), await lire(visiteur(), sql)];
    expect(sans.headers['content-encoding']).toBeUndefined();
    const { duree: _, ...tableau } = (await v.envoyer(`${EXEMPLE}/executer`, { sql })).json().resultats[0];
    expect(sans.json()).toMatchObject(tableau);
  });

  it.each(['DELETE FROM amis', 'BEGIN; DELETE FROM amis; COMMIT', 'INSERT INTO amis SELECT * FROM amis RETURNING *', 'WITH a AS (SELECT 1) DELETE FROM amis'])('n’écrit jamais : %s', async (sql) => {
    const v = visiteur();
    const r = await lire(v, sql);
    expect([r.statusCode, r.json().erreur.code]).toEqual([422, 'moteur_lecture_seule']);
    expect((await v.envoyer(`${EXEMPLE}/executer`, { sql: 'SELECT COUNT(*) FROM amis' })).json()).toMatchObject({ annulables: 0, resultats: [{ lignes: [[412]] }] });
  });
});
