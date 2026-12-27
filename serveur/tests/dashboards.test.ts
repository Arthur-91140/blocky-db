import type { Dashboard } from '@blocky-db/graphiques';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
beforeAll(async () => {
  s = await demarrer();
});
afterAll(() => s.fermer());

const dashboard = (nom: string, id = 'd1'): Dashboard => ({
  id, nom, rythme: 5, quand: 3, variables: [{ nom: 'pays', libelle: 'Pays', genre: 'texte', defaut: ['France'] }],
  tuiles: [{ id: 't1', genre: 'graphique', titre: 'Parties', place: { x: 0, y: 0, l: 6, h: 5 }, source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT 1 AS a', graphique: { type: 'chiffre', champs: { y: [{ colonne: 'a' }] } } }],
});
const code = (r: { statusCode: number; json: () => { erreur?: { code: string } } }) => [r.statusCode, r.json().erreur?.code];
const garder = (n: Navigateur, d: unknown, vu = 0, id = 'd1') => n.demander('PUT', `/api/dashboards/${id}`, { dashboard: d, vu });

it('garde, relit et efface les dashboards d’un compte', async () => {
  const n = await inscrire(s, 'dash@exemple.fr');
  const { vu } = (await garder(n, dashboard('Suivi'))).json();
  expect((await n.lire('/api/dashboards')).json()).toEqual({ dashboards: [{ id: 'd1', nom: 'Suivi', vu }] });
  expect((await n.lire('/api/dashboards/d1')).json()).toEqual({ dashboard: dashboard('Suivi'), vu });
  expect((await n.demander('DELETE', '/api/dashboards/d1')).statusCode).toBe(200);
  expect(code(await n.lire('/api/dashboards/d1'))).toEqual([404, 'dashboard_absent']);
});

it('n’écrase pas une version plus récente, et la rend', async () => {
  const n = await inscrire(s, 'deux@exemple.fr');
  const { vu } = (await garder(n, dashboard('Un'))).json();
  const { vu: apres } = (await garder(n, dashboard('Deux'), vu)).json();
  const refus = await garder(n, dashboard('Trois'), vu);
  expect(code(refus)).toEqual([409, 'dashboard_change']);
  expect(refus.json().erreur.detail).toEqual({ dashboard: dashboard('Deux'), vu: apres });
});

it('sépare les comptes, même quand deux dashboards portent le même repère', async () => {
  const [a, b] = [await inscrire(s, 'a@exemple.fr'), await inscrire(s, 'b@exemple.fr')];
  await garder(a, dashboard('Celui de A'));
  expect(code(await b.lire('/api/dashboards/d1'))).toEqual([404, 'dashboard_absent']);
  expect((await garder(b, dashboard('Celui de B'))).statusCode).toBe(200);
  expect((await a.lire('/api/dashboards/d1')).json().dashboard.nom).toBe('Celui de A');
  expect(code(await new Navigateur(s.app).lire('/api/dashboards'))).toEqual([401, 'connexion_requise']);
});

it('refuse ce qui n’est pas un dashboard et nettoie le reste', async () => {
  const n = await inscrire(s, 'propre@exemple.fr');
  for (const faux of [{ nom: 'x' }, { ...dashboard('x'), id: 'autre' }]) expect(code(await garder(n, faux))).toEqual([400, 'demande_invalide']);
  await garder(n, { ...dashboard('Net'), intrus: 1, tuiles: [...dashboard('').tuiles, { id: 't2', genre: 'virus' }] });
  expect((await n.lire('/api/dashboards/d1')).json().dashboard).toEqual(dashboard('Net'));
  const lourd = { ...dashboard('Lourd'), tuiles: Array.from({ length: 60 }, (_, k) => ({ ...dashboard('').tuiles[0]!, id: `t${k}`, sql: 'x'.repeat(14_000) })) };
  expect(code(await garder(n, lourd, 0, 'd1'))).toEqual([413, 'trop_volumineux']);
});

it('garde avec une requête son graphique et la tuile qu’elle modifie', async () => {
  const n = await inscrire(s, 'onglet@exemple.fr');
  const onglet = { id: 'a', nom: 'Une', sql: 'SELECT 1', places: {}, quand: 1, graphique: dashboard('').tuiles[0]!.graphique, tuile: { dashboard: 'd1', id: 't1' } };
  expect((await n.demander('PUT', '/api/classeurs/exemple:fr', { onglets: [onglet], vu: 0 })).statusCode).toBe(200);
  expect((await n.lire('/api/classeurs/exemple:fr')).json().onglets).toEqual([onglet]);
});
