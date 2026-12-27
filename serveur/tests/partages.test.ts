import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Partage } from '../src/routes/partages.ts';
import { Navigateur, demarrer, inscrire } from './outils.ts';
import type { Serveur } from './outils.ts';

let s: Serveur;
beforeAll(async () => {
  s = await demarrer();
});
afterAll(() => s.fermer());

const partage: Partage = {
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
