import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FiletDeLaPage, protegerActions, protegerPanneau } from '../src/composants/Filet.tsx';
import { repartirDeZero, toutesLesRequetes, useDocuments } from '../src/etat/documents.ts';

let racine: Root;
let page: HTMLElement;
let casse = true;
const Fragile = () => {
  if (casse) throw new Error('champ absent');
  return <p>tout va bien</p>;
};
const Panneau = protegerPanneau(Fragile);
const Actions = protegerActions(Fragile);

const d = () => useDocuments.getState();
const afficher = (contenu: React.ReactNode) => act(() => racine.render(contenu));
const bouton = (nom: string) => [...page.querySelectorAll('button')].find((b) => b.textContent === nom)!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // React écrit dans la console les erreurs qu'on rattrape
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  casse = true;
  localStorage.clear();
  d().ouvrir(`essai:${Math.random()}`, 'sqlite', [{ nom: 'Une', sql: 'SELECT 1' }]);
  page = document.body.appendChild(document.createElement('div'));
  racine = createRoot(page);
});
afterEach(() => {
  act(() => racine.unmount());
  page.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('un panneau en panne', () => {
  it('laisse les autres en place, et revient quand on réessaie', () => {
    afficher(<><Panneau /><p>voisin</p></>);
    expect(page.querySelector('[role=alert]')!.textContent).toContain('champ absent');
    expect(page.textContent).toContain('voisin');
    act(() => bouton('Réessayer').click());
    expect(page.querySelector('[role=alert]')).not.toBeNull();
    casse = false;
    act(() => bouton('Réessayer').click());
    expect(page.textContent).toBe('tout va bienvoisin');
  });

  it('revient de lui-même quand la requête change', () => {
    afficher(<Panneau />);
    casse = false;
    act(() => d().taper('SELECT 2'));
    expect(page.textContent).toBe('tout va bien');
  });

  it('retire ses boutons sans rien dire de plus', () => {
    afficher(<><Actions /><p>titre</p></>);
    expect(page.textContent).toBe('titre');
  });
});

describe('la page en panne', () => {
  it('explique quoi faire au lieu de rester blanche', () => {
    afficher(<FiletDeLaPage><Fragile /></FiletDeLaPage>);
    expect(page.querySelector('h1')!.textContent).toBe('L’affichage s’est arrêté');
    for (const nom of ['Recharger la page', 'Enregistrer mes requêtes', 'Repartir de zéro']) expect(bouton(nom), nom).toBeTruthy();
  });

  it('rend toutes les requêtes du navigateur, même fermées ou d’une autre base', () => {
    const autre = (sql: string, nom = '') => ({ id: sql, nom, sql, places: {}, quand: 1 });
    localStorage.setItem('requetes:base:x', JSON.stringify({ onglets: [autre('SELECT 3;', 'Trois'), autre(' ')], fermes: [autre('SELECT 4 -- fin')] }));
    localStorage.setItem('requetes:abimee', '{');
    d().ajouter('Deux', 'SELECT 2');
    d().fermer(d().actif);
    expect(toutesLesRequetes()).toBe('-- Une\nSELECT 1;\n\n-- Deux\nSELECT 2;\n\n-- Trois\nSELECT 3;\n\n-- Sans titre\nSELECT 4 -- fin\n;\n');
  });

  it('repart de zéro sans toucher aux autres réglages', () => {
    vi.useFakeTimers();
    for (const cle of ['requetes:base:x', 'disposition', 'ia:modele', 'theme']) localStorage.setItem(cle, 'x');
    d().taper('SELECT 5');
    repartirDeZero();
    vi.advanceTimersByTime(1000);
    vi.useRealTimers();
    expect(Object.keys(localStorage).sort()).toEqual(['ia:modele', 'theme']);
  });
});
