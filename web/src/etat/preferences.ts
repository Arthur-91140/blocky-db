/** Langue, thème et zoom. Gardés dans le navigateur, et connus du serveur pour la langue. */

import { create } from 'zustand';
import { en } from '../langue/en.ts';
import { fr } from '../langue/fr.ts';
import type { Textes } from '../langue/fr.ts';

export type Langue = 'fr' | 'en';
export type Theme = 'auto' | 'clair' | 'sombre';

export const TEXTES: Record<Langue, Textes> = { fr, en };

/** Niveaux de zoom de tout l'affichage. 1 est la taille d'origine. */
export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

export function lireLocal(cle: string): string | null {
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}

export function ecrireLocal(cle: string, valeur: string | null): void {
  try {
    if (valeur === null) localStorage.removeItem(cle);
    else localStorage.setItem(cle, valeur);
  } catch {
    // Navigation privée ou stockage plein : on s'en passe
  }
}

/** Ce qui est gardé sous ce préfixe. */
export function clesLocales(prefixe: string): string[] {
  try {
    return Object.keys(localStorage).filter((cle) => cle.startsWith(prefixe));
  } catch {
    return [];
  }
}

/** Efface tout ce qui commence par ce préfixe. */
export function oublierLocal(prefixe: string): void {
  for (const cle of clesLocales(prefixe)) ecrireLocal(cle, null);
}

const systeme = matchMedia('(prefers-color-scheme: dark)');

function langueInitiale(): Langue {
  const choisie = lireLocal('langue');
  if (choisie === 'fr' || choisie === 'en') return choisie;
  return navigator.language.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

function themeInitial(): Theme {
  const choisi = lireLocal('theme');
  return choisi === 'clair' || choisi === 'sombre' ? choisi : 'auto';
}

function zoomInitial(): number {
  const choisi = Number(lireLocal('zoom'));
  return ZOOMS.includes(choisi) ? choisi : 1;
}

const estSombre = (t: Theme) => t === 'sombre' || (t === 'auto' && systeme.matches);

interface Preferences {
  langue: Langue;
  theme: Theme;
  sombre: boolean;
  zoom: number;
  changerLangue: (l: Langue) => void;
  changerTheme: (t: Theme) => void;
  changerZoom: (z: number) => void;
}

export const usePreferences = create<Preferences>((set, get) => {
  systeme.addEventListener('change', () => set({ sombre: estSombre(get().theme) }));
  const theme = themeInitial();
  return {
    langue: langueInitiale(),
    theme,
    sombre: estSombre(theme),
    zoom: zoomInitial(),
    changerLangue: (langue) => {
      ecrireLocal('langue', langue);
      set({ langue });
    },
    changerTheme: (choix) => {
      ecrireLocal('theme', choix === 'auto' ? null : choix);
      set({ theme: choix, sombre: estSombre(choix) });
    },
    changerZoom: (zoom) => {
      ecrireLocal('zoom', zoom === 1 ? null : String(zoom));
      set({ zoom });
    },
  };
});

function appliquer({ langue, sombre, zoom }: Preferences): void {
  document.documentElement.lang = langue;
  document.documentElement.dataset.theme = sombre ? 'sombre' : 'clair';
  document.documentElement.style.setProperty('--zoom', String(zoom));
  // Le serveur choisit ainsi la base d'exemple dans la bonne langue
  document.cookie = `langue=${langue}; path=/; max-age=31536000; samesite=lax`;
}
appliquer(usePreferences.getState());
usePreferences.subscribe(appliquer);

/** Prévient quand le zoom change, avec le rapport entre le nouveau et l'ancien. */
export const surZoom = (faire: (rapport: number) => void): (() => void) =>
  usePreferences.subscribe((apres, avant) => {
    if (apres.zoom !== avant.zoom) faire(apres.zoom / avant.zoom);
  });

export const useTextes = (): Textes => TEXTES[usePreferences((p) => p.langue)];
export const textes = (): Textes => TEXTES[usePreferences.getState().langue];

export function nombre(n: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(usePreferences.getState().langue, options).format(n);
}

export function duree(ms: number): string {
  if (ms < 1) return `< 1 ms`;
  if (ms < 1000) return `${nombre(Math.round(ms))} ms`;
  return `${nombre(ms / 1000, { maximumFractionDigits: 1 })} s`;
}
