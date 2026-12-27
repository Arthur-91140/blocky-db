/** Les rares icônes de l'interface, tracées au même trait. */

import type { SVGProps } from 'react';

const commun: SVGProps<SVGSVGElement> = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true };

/** Trois blocs emboîtés en base de données, dans l'ordre d'une requête : SELECT, FROM, WHERE. */
export const Marque = ({ taille = 24 }: { taille?: number }) => (
  <svg width={taille} height={taille} viewBox="0 0 48 48" aria-hidden>
    <path fill="var(--logo-select)" d="M6 10C6 6 14 4 24 4s18 2 18 6v6H27l-6 4h-3l-6-4H6z" />
    <path fill="var(--logo-source)" d="M6 18h5.4l6 4h4.2l6-4H42v12H27l-6 4h-3l-6-4H6z" />
    <path fill="var(--logo-filtre)" d="M6 32h5.4l6 4h4.2l6-4H42v6c0 4-8 6-18 6S6 42 6 38z" />
  </svg>
);

export const Chevron = () => (
  <svg {...commun} width="9" height="6" viewBox="0 0 9 6">
    <path d="M1 1l3.5 3.5L8 1" />
  </svg>
);

export const Lecture = () => (
  <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden>
    <path d="M0 0l10 6-10 6z" />
  </svg>
);

export const Arret = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden>
    <path d="M0 0h10v10H0z" />
  </svg>
);

export const Lune = () => (
  <svg {...commun} width="15" height="15" viewBox="0 0 16 16">
    <path d="M13.5 9.8A6 6 0 0 1 6.2 2.5 6 6 0 1 0 13.5 9.8z" />
  </svg>
);

export const Soleil = () => (
  <svg {...commun} width="15" height="15" viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="3" />
    <path d="M8 .8v2M8 13.2v2M.8 8h2M13.2 8h2M2.9 2.9l1.4 1.4M11.7 11.7l1.4 1.4M2.9 13.1l1.4-1.4M11.7 4.3l1.4-1.4" />
  </svg>
);

export const Croix = () => (
  <svg {...commun} width="9" height="9" viewBox="0 0 9 9">
    <path d="M1 1l7 7M8 1L1 8" />
  </svg>
);

export const Plus = () => (
  <svg {...commun} width="11" height="11" viewBox="0 0 11 11">
    <path d="M5.5 .5v10M.5 5.5h10" />
  </svg>
);

export const Horloge = () => (
  <svg {...commun} width="15" height="15" viewBox="0 0 16 16">
    <path d="M2.6 5.2a6 6 0 1 1-.6 2.8M2.2 2v3.4h3.4M8 4.8V8l2.3 1.6" />
  </svg>
);

export const Cocher = () => (
  <svg {...commun} width="11" height="9" viewBox="0 0 11 9">
    <path d="M1 4.5l3 3L10 1" />
  </svg>
);

export const Cle = () => (
  <svg {...commun} strokeWidth={1.3} width="12" height="12" viewBox="0 0 12 12">
    <circle cx="3.7" cy="8.3" r="2.5" />
    <path d="M5.5 6.5L11 1M8.5 3.5l1.7 1.7" />
  </svg>
);

export const Lignes = () => (
  <svg {...commun} width="12" height="11" viewBox="0 0 12 11">
    <path d="M.5 1.5h11M.5 5.5h11M.5 9.5h11" />
  </svg>
);
