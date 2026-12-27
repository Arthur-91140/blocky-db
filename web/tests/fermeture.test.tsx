import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Annonce } from '../src/composants/Annonce.tsx';
import { Onglets } from '../src/composants/Onglets.tsx';
import { useCompte } from '../src/etat/compte.ts';
import { useDocuments } from '../src/etat/documents.ts';
import { useIa } from '../src/etat/ia.ts';

let racine: Root;
let page: HTMLElement;
let effacees: string[] = [];

const noms = () => [...page.querySelectorAll('[role=tab]')].map((o) => o.textContent);
const bouton = (nom: string) => [...page.querySelectorAll<HTMLButtonElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === nom);
const cliquer = (nom: string) => act(async () => bouton(nom)!.click());
const annonce = () => page.querySelector('.annonce')?.textContent ?? null;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  effacees = [];
  vi.stubGlobal('fetch', async (url: string, o: RequestInit = {}) => {
    if (o.method === 'DELETE') effacees.push(url);
    return new Response('{}');
  });
  useCompte.setState({ compte: { email: 'a@exemple.fr', langue: 'fr', profil: 'courant', motDePasse: true }, annonce: null });
  useDocuments.setState({ cle: '' });
  localStorage.removeItem('requetes:exemple:fr');
  useDocuments.getState().ouvrir('exemple:fr', 'sqlite', [{ nom: 'Une', sql: 'SELECT 1' }, { nom: 'Deux', sql: 'SELECT 2' }]);
  page = document.body.appendChild(document.createElement('div'));
  racine = createRoot(page);
  act(() => racine.render(<><Onglets /><Annonce /></>));
});
afterEach(() => {
  act(() => racine.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

it('propose tout de suite de rouvrir la requête fermée d’un clic du milieu', async () => {
  const une = page.querySelector('[role=tab]')!;
  await act(async () => void une.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })));
  expect([noms(), annonce()]).toEqual([['Deux'], '« Une » est fermée.Rouvrir']);
  await cliquer('Rouvrir');
  expect([noms(), annonce()]).toEqual([['Deux', 'Une'], null]);
  expect(effacees).toEqual([]);
});

it('garde la liste des requêtes fermées, avec leur discussion, jusqu’à ce qu’on l’efface', async () => {
  expect(bouton('Requêtes fermées')).toBeUndefined();
  const [une, deux] = useDocuments.getState().onglets.map((o) => o.id) as [string, string];
  useIa.setState({ discussions: { [`exemple:fr/${une}`]: [], [`exemple:fr/${deux}`]: [] } });
  await cliquer('Fermer Une');
  await cliquer('Fermer Deux');
  expect(noms()).toEqual(['Sans titre']);
  await cliquer('Requêtes fermées');
  await act(async () => [...page.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((e) => e.textContent === 'UneSELECT 1')!.click());
  expect(noms()).toEqual(['Une']);
  expect(effacees).toEqual([]);
  await cliquer('Requêtes fermées');
  await cliquer('Effacer cette liste');
  expect(effacees).toEqual([`/api/ia/discussions/exemple:fr/${deux}`]);
  expect(Object.keys(useIa.getState().discussions)).toEqual([`exemple:fr/${une}`]);
  expect(bouton('Requêtes fermées')).toBeUndefined();
});

it('ne propose rien pour un onglet vide, et oublie sa discussion', async () => {
  await cliquer('Nouvelle requête');
  const { actif } = useDocuments.getState();
  await cliquer('Fermer Sans titre');
  expect([noms(), annonce()]).toEqual([['Une', 'Deux'], null]);
  expect(effacees).toEqual([`/api/ia/discussions/exemple:fr/${actif}`]);
});

it('interrompt la réponse que l’IA préparait', async () => {
  const { actif } = useDocuments.getState();
  const arret = new AbortController();
  useIa.setState({ attentes: { [`exemple:fr/${actif}`]: { demande: 'x', arret } } });
  await cliquer('Fermer Une');
  expect(arret.signal.aborted).toBe(true);
});
