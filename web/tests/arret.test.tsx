import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Onglets } from '../src/composants/Onglets.tsx';
import { useDocuments } from '../src/etat/documents.ts';
import { useExecutions } from '../src/etat/execution.ts';
import { useSources } from '../src/etat/sources.ts';
import { Resultats } from '../src/resultats/Resultats.tsx';

interface Appel {
  url: string;
  corps: { sql?: string; execution?: string };
  repondre: (corps: object, statut?: number) => void;
}
let appels: Appel[] = [];
let racine: Root;
let page: HTMLElement;
/** Les arrêts restent sans réponse, comme si le serveur ne répondait plus. */
let muet = false;

const initial = useExecutions.getState();
const bouton = () => page.querySelector<HTMLButtonElement>('.onglets > button')!;
const cliquer = (detail = 1) => act(async () => void bouton().dispatchEvent(new MouseEvent('click', { bubbles: true, detail })));
const passer = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const vers = (action: string) => appels.filter((a) => a.url.endsWith(`/${action}`));
const ARRETEE = { erreur: { code: 'moteur_arret', message: 'stopped', detail: {} } };

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  appels = [];
  muet = false;
  useExecutions.setState(initial, true);
  useSources.setState({ cle: 'exemple:fr', donnees: true });
  useDocuments.setState({ cle: '' });
  useDocuments.getState().ouvrir('exemple:fr', 'sqlite', [{ nom: 'Une', sql: 'SELECT 1' }, { nom: 'Deux', sql: 'SELECT 2' }]);
  vi.stubGlobal('fetch', (url: string, o: RequestInit = {}) =>
    new Promise<Response>((reussir, echouer) => {
      o.signal?.addEventListener('abort', () => echouer(new Error('coupé')));
      const repondre: Appel['repondre'] = (corps, statut = 200) => reussir(new Response(JSON.stringify(corps), { status: statut }));
      appels.push({ url, corps: JSON.parse(String(o.body ?? '{}')), repondre });
      if (url.endsWith('/arreter')) return muet ? echouer(new Error('réseau')) : repondre({ fait: true });
    }));
  page = document.body.appendChild(document.createElement('div'));
  racine = createRoot(page);
  act(() => racine.render(<><Onglets /><Resultats /></>));
});
afterEach(() => {
  act(() => racine.unmount());
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('arrêter une requête', () => {
  it('propose d’arrêter une requête qui dure, puis le confirme', async () => {
    await cliquer();
    expect([bouton().textContent, bouton().disabled]).toEqual(['En cours…', true]);
    await passer(500);
    expect([bouton().textContent, bouton().disabled]).toEqual(['Arrêter', false]);
    await cliquer();
    expect(vers('arreter').map((a) => a.corps.execution)).toEqual([vers('executer')[0]!.corps.execution]);
    await act(async () => vers('executer')[0]!.repondre(ARRETEE, 422));
    expect(bouton().textContent).toBe('Exécuter');
    expect(page.querySelector('[role=status]')!.textContent).toBe('Requête arrêtée.');
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('ne relance pas la requête au second clic d’un double clic', async () => {
    await cliquer();
    await passer(500);
    await cliquer(1);
    await act(async () => vers('executer')[0]!.repondre(ARRETEE, 422));
    await cliquer(2);
    expect(vers('executer')).toHaveLength(1);
    await cliquer(1);
    expect(vers('executer')).toHaveLength(2);
  });

  it('montre le résultat s’il arrive malgré l’arrêt', async () => {
    await cliquer();
    await passer(500);
    await cliquer();
    const resultat = { colonnes: [], lignes: [], tronque: false, duree: 1, modifiees: 3 };
    await act(async () => vers('executer')[0]!.repondre({ resultats: [resultat], ecrit: false, annulables: 0 }));
    expect(page.querySelector('.resultats')!.textContent).toContain('3');
  });

  it('raccroche si le serveur ne répond plus', async () => {
    muet = true;
    await cliquer();
    await passer(500);
    await cliquer();
    expect(page.querySelector('[role=alert]')!.textContent).toContain('serveur');
    expect(bouton().textContent).toBe('Exécuter');
  });

  it('arrête la requête d’un onglet qu’on ferme, pas celle des autres', async () => {
    await cliquer();
    const [une, deux] = useDocuments.getState().onglets;
    await act(async () => useDocuments.getState().activer(deux!.id));
    expect(bouton().textContent).toBe('Exécuter');
    await cliquer();
    await act(async () => page.querySelector<HTMLButtonElement>('.onglet-fermer')!.click());
    expect(useDocuments.getState().onglets.map((o) => o.id)).not.toContain(une!.id);
    expect(vers('arreter').map((a) => a.corps.execution)).toEqual([vers('executer')[0]!.corps.execution]);
  });
});
