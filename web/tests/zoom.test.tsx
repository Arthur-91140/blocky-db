import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Entete } from '../src/composants/Entete.tsx';
import { ZOOMS, surZoom, usePreferences } from '../src/etat/preferences.ts';

const choisir = (z: number) => usePreferences.getState().changerZoom(z);
const surLaPage = () => document.documentElement.style.getPropertyValue('--zoom');

afterEach(() => choisir(1));

describe('zoom de l’affichage', () => {
  it('va du plus petit au plus grand, en passant par la taille d’origine', () => {
    expect(ZOOMS).toEqual([...ZOOMS].sort((a, b) => a - b));
    expect(ZOOMS.slice(1, -1)).toContain(1);
  });

  it('s’applique à la page et se retient dans le navigateur', () => {
    choisir(1.25);
    expect([surLaPage(), localStorage.getItem('zoom')]).toEqual(['1.25', '1.25']);
    choisir(1);
    expect([surLaPage(), localStorage.getItem('zoom')]).toEqual(['1', null]);
  });

  it.each([['1.5', 1.5], ['0.67', 0.67], ['3', 1], ['grand', 1], [null, 1]])('au retour, lit %s comme %d', async (garde, attendu) => {
    if (garde) localStorage.setItem('zoom', garde);
    vi.resetModules();
    const neuves = await import('../src/etat/preferences.ts');
    expect([neuves.usePreferences.getState().zoom, surLaPage()]).toEqual([attendu, String(attendu)]);
  });

  it('prévient du rapport, et seulement quand le zoom change', () => {
    const vus: number[] = [];
    const arreter = surZoom((rapport) => vus.push(rapport));
    choisir(2);
    usePreferences.getState().changerTheme('sombre');
    usePreferences.getState().changerTheme('auto');
    choisir(2);
    choisir(0.5);
    arreter();
    choisir(1);
    expect(vus).toEqual([2, 0.25]);
  });
});

describe('menu du zoom', () => {
  let racine: Root;
  let page: HTMLElement;
  const menus = () => [...page.querySelectorAll<HTMLButtonElement>('[aria-haspopup=menu]')];
  const bouton = () => menus().find((b) => b.getAttribute('aria-label')?.startsWith('Zoom'))!;
  // Le français sépare le nombre du signe par une espace insécable
  const lire = (e: Element) => e.textContent!.replace(/\s/g, ' ');
  const ouvrir = () => {
    act(() => bouton().click());
    return [...page.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')];
  };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    page = document.body.appendChild(document.createElement('div'));
    racine = createRoot(page);
    act(() => racine.render(<Entete />));
  });
  afterEach(() => {
    act(() => racine.unmount());
    page.remove();
    vi.unstubAllGlobals();
  });

  it('se tient à côté de « Panneaux »', () => {
    const noms = menus().map(lire);
    expect(noms.indexOf('100 %')).toBe(noms.indexOf('Panneaux') + 1);
  });

  it('propose chaque niveau et coche celui qui sert', () => {
    const niveaux = ouvrir();
    expect(niveaux.map(lire)).toEqual(ZOOMS.map((z) => `${Math.round(z * 100)} %`));
    expect(niveaux.filter((n) => n.getAttribute('aria-checked') === 'true').map(lire)).toEqual(['100 %']);
  });

  it('applique le niveau choisi et le montre', () => {
    const niveau = ouvrir().find((n) => lire(n) === '125 %')!;
    act(() => niveau.click());
    expect([surLaPage(), lire(bouton())]).toEqual(['1.25', '125 %']);
    expect(page.querySelector('[role=menu]')).toBeNull();
  });
});

describe('feuilles de style', () => {
  const dossier = path.join(import.meta.dirname, '../src/styles');
  const css = readdirSync(dossier).map((f) => readFileSync(path.join(dossier, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');
  const agrandis = [...css.matchAll(/([^{}]+)\{[^{}]*zoom: var\(--zoom\)/g)].flatMap(([, s]) => s!.split(',').map((x) => x.trim()));

  it('n’agrandissent aucun cadre où une bibliothèque compte en pixels de l’écran', () => {
    // Un bloc, un nœud ou un séparateur qu'on tire ne suivrait plus la souris
    const comptes = [
      'html', 'body', '#racine', '.application', '.application > main', '.dockview-theme-etabli', '.panneau',
      '.vue-blocs', '.vue-blocs-cadre', '.injectionDiv', '.blocklyToolbox', '.blocklyDropDownDiv', '.blocklyWidgetDiv', '.blocklyTooltipDiv',
      '.wireframe', '.wireframe-plan', '.schema', '.react-flow', '.etape', '.editeur-sql', '.editeur-sql-cadre', '.cm-editor', '.cm-tooltip',
    ];
    expect(agrandis).toContain('.entete');
    expect(agrandis.filter((s) => comptes.includes(s))).toEqual([]);
  });
});
