import { afterAll, beforeAll, expect, it } from 'vitest';
import { Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
beforeAll(async () => {
  s = await demarrer();
});
afterAll(() => s.fermer());

const onglet = (sql: string) => ({ id: 'a', nom: 'Une', sql, places: { '0.requete/s0': { x: 1.5, y: -2 } }, quand: 12 });
const code = (r: { statusCode: number; json: () => { erreur?: { code: string } } }) => [r.statusCode, r.json().erreur?.code];

it('garde les requêtes d’un compte et refuse d’écraser une version plus récente', async () => {
  const n = await inscrire(s, 'classeur@exemple.fr');
  const url = '/api/classeurs/exemple:fr';
  expect((await n.lire(url)).json()).toEqual({ onglets: null, vu: 0 });
  const premier = (await n.demander('PUT', url, { onglets: [onglet('SELECT 1')], vu: 0 })).json().vu;
  const second = (await n.demander('PUT', url, { onglets: [onglet('SELECT 2')], vu: premier })).json().vu;
  expect(second).toBeGreaterThan(premier);
  const refus = await n.demander('PUT', url, { onglets: [onglet('SELECT 3')], vu: premier });
  expect(refus.statusCode).toBe(409);
  expect(refus.json().erreur).toEqual({ code: 'classeur_change', detail: { onglets: [onglet('SELECT 2')], vu: second } });
});

it('ne mélange ni les comptes ni les bases', async () => {
  const [a, b] = [await inscrire(s, 'a@exemple.fr'), await inscrire(s, 'b@exemple.fr')];
  const { id } = (await a.deposer('x.sql', 'CREATE TABLE t (a);')).json().base;
  expect((await a.demander('PUT', `/api/classeurs/base:${id}`, { onglets: [onglet('SELECT a FROM t')], vu: 0 })).statusCode).toBe(200);
  expect(code(await b.lire(`/api/classeurs/base:${id}`))).toEqual([404, 'source_inconnue']);
  expect((await b.lire('/api/classeurs/exemple:fr')).json().onglets).toBeNull();
  expect(code(await new Navigateur(s.app).lire('/api/classeurs/exemple:fr'))).toEqual([401, 'connexion_requise']);
  expect(code(await a.demander('PUT', '/api/classeurs/ailleurs', { onglets: [onglet('x')], vu: 0 }))).toEqual([400, 'demande_invalide']);
});

it('garde une requête fermée avec les autres', async () => {
  const n = await inscrire(s, 'fermee@exemple.fr');
  const url = '/api/classeurs/exemple:fr';
  const onglets = [onglet('SELECT 1'), { ...onglet('SELECT 2'), id: 'b', ferme: 34 }];
  expect((await n.demander('PUT', url, { onglets, vu: 0 })).statusCode).toBe(200);
  expect((await n.lire(url)).json().onglets).toEqual(onglets);
});
