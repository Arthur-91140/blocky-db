import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Dashboard, PhotoDeDashboard, PhotoDeRequete } from '@blocky-db/graphiques';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PartageRequete } from '../src/routes/partages.ts';
import { Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
beforeAll(async () => {
  s = await demarrer();
});
afterAll(() => s.fermer());

const partage: PartageRequete = {
  titre: 'Clients', sql: 'SELECT nom FROM clients', dialecte: 'postgres', places: { 't0': { x: 1, y: 2 } }, exemple: null,
  tables: [{ schema: 'public', nom: 'clients', genre: 'table', lignes: null, colonnes: [{ nom: 'nom', type: 'text', cle: false, obligatoire: true }], cles: [] }],
};
const code = (r: { statusCode: number; json: () => { erreur?: { code: string } } }) => [r.statusCode, r.json().erreur?.code];

it('montre une requête partagée à qui a le lien', async () => {
  const { cle } = (await new Navigateur(s.app).envoyer('/api/partages', partage)).json();
  expect((await new Navigateur(s.app).lire(`/api/partages/${cle}`)).json()).toEqual(partage);
  expect(code(await new Navigateur(s.app).lire('/api/partages/AAAAAAAAAAAA'))).toEqual([404, 'partage_absent']);
});

it('ne garde rien qui ressemble à une donnée', async () => {
  const n = new Navigateur(s.app);
  const [table] = partage.tables;
  expect(code(await n.envoyer('/api/partages', { ...partage, tables: [{ ...table, lignes: 1204 }] }))).toEqual([400, 'demande_invalide']);
  // Un champ inconnu est retiré avant l'enregistrement
  const { cle } = (await n.envoyer('/api/partages', { ...partage, resultat: [['Ana']] })).json();
  expect((await n.lire(`/api/partages/${cle}`)).json()).toEqual(partage);
});

it('laisse chacun retirer ses liens, et seulement les siens', async () => {
  const [a, b] = [await inscrire(s, 'a@exemple.fr'), await inscrire(s, 'b@exemple.fr')];
  const { cle } = (await a.envoyer('/api/partages', partage)).json();
  expect((await a.lire('/api/partages')).json().partages).toMatchObject([{ cle, titre: 'Clients' }]);
  expect((await b.lire('/api/partages')).json().partages).toEqual([]);
  expect(code(await b.demander('DELETE', `/api/partages/${cle}`))).toEqual([404, 'partage_absent']);
  expect((await a.demander('DELETE', `/api/partages/${cle}`)).statusCode).toBe(200);
  expect(code(await a.lire(`/api/partages/${cle}`))).toEqual([404, 'partage_absent']);
});

it('ouvre la base d’exemple dans la langue du lien, quelle que soit celle du visiteur', async () => {
  const anglais = new Navigateur(s.app, 'en');
  const noms = async (cle: string) => (await anglais.lire(`/api/sources/${cle}/schema`)).json().nom;
  expect([await noms('exemple'), await noms('exemple:fr')]).toEqual(['video_games.sqlite', 'jeux_video.sqlite']);
});

const resultat = { colonnes: [{ nom: 'nom', type: 'text' }], lignes: [['Ana'], ['Zoé']], tronque: false };
const photo: PhotoDeRequete = { quand: 1_800_000_000_000, contenu: { resultat } };

it('garde le graphique d’une requête, et la photo de son résultat si on la joint', async () => {
  const n = await inscrire(s, 'photo@exemple.fr');
  const avec: PartageRequete = { ...partage, graphique: { type: 'barres', champs: { x: [{ colonne: 'nom' }], y: [{ colonne: '*', calcul: 'compte' }] } }, photo };
  const { cle } = (await n.envoyer('/api/partages', avec)).json();
  expect((await new Navigateur(s.app).lire(`/api/partages/${cle}`)).json()).toEqual(avec);
  expect((await n.lire('/api/partages')).json().partages).toMatchObject([{ cle, titre: 'Clients', dashboard: false, photo: true }]);
  // Retirer le lien efface aussi la photo
  await n.demander('DELETE', `/api/partages/${cle}`);
  expect(code(await new Navigateur(s.app).lire(`/api/partages/${cle}`))).toEqual([404, 'partage_absent']);
});

it('n’accepte une photo que d’un compte, qui pourra la retirer', async () => {
  const [passant, n] = [new Navigateur(s.app), await inscrire(s, 'pose@exemple.fr')];
  expect(code(await passant.envoyer('/api/partages', { ...partage, photo }))).toEqual([401, 'connexion_requise']);
  expect(code(await n.envoyer('/api/partages', { ...partage, photo: { quand: 1, contenu: { mystere: 1 } } }))).toEqual([400, 'demande_invalide']);
});

const dashboard: Dashboard = {
  id: 'd1', nom: 'Ventes', rythme: 0, quand: 4, variables: [],
  tuiles: [{ id: 't1', genre: 'tableau', titre: 'Clients', place: { x: 0, y: 0, l: 6, h: 5 }, source: 'base:00000000-0000-4000-8000-000000000000', dialecte: 'sqlite', sql: 'SELECT nom FROM clients' }],
};

it('partage un dashboard sans ses données, sauf si on joint une photo', async () => {
  const [passant, n] = [new Navigateur(s.app), await inscrire(s, 'tableau@exemple.fr')];
  const { cle } = (await passant.envoyer('/api/partages/dashboards', { dashboard: { ...dashboard, intrus: 1 }, resultat })).json();
  expect((await n.lire(`/api/partages/${cle}`)).json()).toEqual({ genre: 'dashboard', titre: 'Ventes', dashboard });
  const prise: PhotoDeDashboard = { quand: 8, tuiles: { t1: { resultat } }, valeurs: {}, choix: [] };
  expect(code(await passant.envoyer('/api/partages/dashboards', { dashboard, photo: prise }))).toEqual([401, 'connexion_requise']);
  const { cle: avec } = (await n.envoyer('/api/partages/dashboards', { dashboard, photo: prise })).json();
  expect((await passant.lire(`/api/partages/${avec}`)).json().photo).toEqual(prise);
  expect((await n.lire('/api/partages')).json().partages).toMatchObject([{ cle: avec, titre: 'Ventes', dashboard: true, photo: true }]);
  expect(code(await n.envoyer('/api/partages/dashboards', { dashboard: { nom: 'x' } }))).toEqual([400, 'demande_invalide']);
});

it('refuse une photo trop lourde au lieu de la couper, et compte la place de chacun', async () => {
  const n = await inscrire(s, 'lourd@exemple.fr');
  const deMo = (mo: number) => ({ dashboard, photo: { quand: 1, tuiles: { t1: { resultat: { ...resultat, lignes: Array.from({ length: mo * 1000 }, () => ['x'.repeat(996)]) } } } } });
  expect(code(await n.envoyer('/api/partages/dashboards', deMo(7)))).toEqual([413, 'trop_volumineux']);
  expect((await n.envoyer('/api/partages/dashboards', deMo(3))).statusCode).toBe(201);
  const db = new DatabaseSync(path.join(s.donnees, 'application.sqlite'));
  db.prepare("INSERT INTO partages (cle, utilisateur, contenu, cree_le) SELECT 'presqueplein', id, json_object('titre', '', 'bourre', ?), 0 FROM utilisateurs WHERE email = 'lourd@exemple.fr'").run('y'.repeat(56_000_000));
  db.close();
  expect(code(await n.envoyer('/api/partages/dashboards', deMo(3)))).toEqual([409, 'trop_de_partages']);
  expect((await n.envoyer('/api/partages/dashboards', { dashboard })).statusCode).toBe(201);
});
