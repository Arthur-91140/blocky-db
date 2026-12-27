/** Un petit dessin par type de graphique, au même trait que les autres icônes. */

import type { ReactNode } from 'react';
import type { Genre, Type } from '@blocky-db/graphiques';

const plein = { fill: 'currentColor', stroke: 'none' } as const;
const pale = { fill: 'currentColor', stroke: 'none', opacity: 0.35 } as const;

const DESSINS: Record<Type, ReactNode> = {
  barres: <path {...plein} d="M2.5 8.5h3.6V14H2.5zM8.2 3h3.6v11H8.2zM13.9 6h3.6v8h-3.6z" />,
  lignes: <path d="M2 12l5-5.5 4 3L18 3" />,
  aires: <><path {...pale} d="M2 14v-3l5-5 4 3 7-6v11z" /><path d="M2 11l5-5 4 3 7-6" /></>,
  secteurs: <><path {...pale} d="M9 9V2.5A6.2 6.2 0 1 0 15.5 9z" /><path {...plein} d="M11.3 6.7V1.2A5.7 5.7 0 0 1 16.8 6.7z" /></>,
  nuage: <path {...plein} d="M3 11.5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M6 6.5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M9.4 9.4a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M12.4 4.2a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M14.8 8a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0" />,
  chiffre: <path d="M4 5.2L6.8 3v10.5M10.8 5.7a2.8 2.8 0 0 1 5.6 0c0 2.7-5.6 4.6-5.6 7.8h6" />,
  jauge: <><path d="M3 13a7 7 0 0 1 14 0" /><path d="M10 13l3.2-5" /></>,
  radar: <><path d="M10 1.5l7.2 5.2-2.7 8H5.5l-2.7-8z" /><path {...pale} d="M10 4.5l3.6 3-1.2 4.6H8L6 7.4z" /></>,
  calendrier: <><path {...pale} d="M2 2.5h3v3H2zM6.3 2.5h3v3h-3zM14.9 2.5h3v3h-3zM2 6.6h3v3H2zM10.6 6.6h3v3h-3zM6.3 10.7h3v3h-3zM14.9 10.7h3v3h-3z" /><path {...plein} d="M10.6 2.5h3v3h-3zM6.3 6.6h3v3h-3zM14.9 6.6h3v3h-3zM2 10.7h3v3H2zM10.6 10.7h3v3h-3z" /></>,
  chandeliers: <><path d="M4.5 1.5v13M10 3v11M15.5 1.5v10" /><path {...plein} d="M3 4.5h3v6H3zM8.5 6h3v5h-3zM14 3.5h3v5h-3z" /></>,
  histogramme: <path {...plein} d="M1.5 11h3.1v3H1.5zM5 7.5h3.1V14H5zM8.5 3h3.1v11H8.5zM12 6h3.1v8H12zM15.5 10.5h3.1V14h-3.1z" />,
  boites: <><path d="M6 1.5v3M6 11.5v3M14 3v2.5M14 12v2.5M3.5 4.5h5v7h-5zM11.5 5.5h5V12h-5z" /><path d="M3.5 7.5h5M11.5 9.5h5" /></>,
  chaleur: <><path {...plein} d="M2.5 2h4.6v3.7H2.5zM12.9 6.2h4.6v3.7h-4.6zM7.7 10.4h4.6V14H7.7z" /><path {...pale} d="M7.7 2h4.6v3.7H7.7zM12.9 2h4.6v3.7h-4.6zM2.5 6.2h4.6v3.7H2.5zM7.7 6.2h4.6v3.7H7.7zM2.5 10.4h4.6V14H2.5zM12.9 10.4h4.6V14h-4.6z" /></>,
  bulles: <><circle {...pale} cx="6.5" cy="9.5" r="4.3" /><circle {...plein} cx="13.5" cy="5" r="2.9" /><circle {...plein} cx="15" cy="12" r="1.5" /></>,
  treemap: <><path {...plein} d="M2 2h8.5v12H2z" /><path {...pale} d="M11.5 2H18v6.2h-6.5zM11.5 9.2h3V14h-3zM15.5 9.2H18V14h-2.5z" /></>,
  sunburst: <><circle cx="10" cy="8" r="2" /><path d="M10 3.6A4.4 4.4 0 0 1 14.4 8M10 12.4A4.4 4.4 0 0 1 5.6 8M10 1a7 7 0 0 1 7 7M10 15A7 7 0 0 1 5 3.1" /></>,
  sankey: <><path {...pale} d="M4 2.5c6 0 6 6 12 6v4c-6 0-6-5-12-5z" /><path d="M4 11.5c6 0 6-7 12-7" strokeWidth="2.2" /><path d="M3 2v12M17 2v12" /></>,
  entonnoir: <path {...plein} d="M2 2h16l-2 3.3H4zM4.6 6.2h10.8l-1.8 3.3H6.4zM7 10.4h6l-1.4 3.4H8.4z" />,
  reseau: <><path d="M5 4.5l9.5 1M5 4.5L9 12M14.5 5.5L9 12" /><circle {...plein} cx="5" cy="4.5" r="2" /><circle {...plein} cx="15" cy="5.5" r="2" /><circle {...plein} cx="9" cy="12.2" r="2" /></>,
  pays: <><circle cx="10" cy="8" r="6.4" /><path d="M3.6 8h12.8M10 1.6c-4 4-4 8.8 0 12.8M10 1.6c4 4 4 8.8 0 12.8" /></>,
  points: <><path d="M10 14.5c-3-3.6-4.6-5.9-4.6-8.2a4.6 4.6 0 0 1 9.2 0c0 2.3-1.6 4.6-4.6 8.2z" /><circle {...plein} cx="10" cy="6.2" r="1.6" /></>,
};

export const IconeType = ({ type }: { type: Type }) => (
  <svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    {DESSINS[type]}
  </svg>
);

const GENRES: Record<Genre, ReactNode> = {
  nombre: <path d="M4.5 1.5l-1.4 9M9 1.5l-1.4 9M1.5 4.3h9.2M1 7.7h9.2" />,
  date: <path d="M1.5 2.5h9v8h-9zM1.5 5h9M3.8 1v2.6M8.2 1v2.6" />,
  texte: <path d="M2 10.5L5.8 1.5h.4l3.8 9M3.4 7.3h5.2" />,
  booleen: <path d="M1.5 6.2l3 3 6-6.4" />,
  autre: <path d="M2.5 6h.1M6 6h.1M9.5 6h.1" strokeWidth="2" strokeLinecap="round" />,
};

export const IconeGenre = ({ genre }: { genre: Genre }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.2} aria-hidden="true">{GENRES[genre]}</svg>
);

const commun = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true } as const;

export const Detacher = () => <svg {...commun} width="14" height="14" viewBox="0 0 14 14"><path d="M4.5 4.5h8v8h-8zM9.5 2.2V1.5h-8v8h.7" /></svg>;
export const Reglages = () => <svg {...commun} width="14" height="14" viewBox="0 0 14 14"><path d="M1 3.5h6M11 3.5h2M1 10.5h2M7 10.5h6" /><circle cx="9" cy="3.5" r="1.9" /><circle cx="5" cy="10.5" r="1.9" /></svg>;
export const Agrandir = () => <svg {...commun} width="13" height="13" viewBox="0 0 13 13"><path d="M8 1.2h3.8V5M5 11.8H1.2V8M11.8 1.2L7.6 5.4M1.2 11.8l4.2-4.2" /></svg>;
export const Actualiser = () => <svg {...commun} width="14" height="14" viewBox="0 0 14 14"><path d="M12.2 7.6A5.3 5.3 0 1 1 11 3.4M11.4 .9v2.9H8.5" /></svg>;
export const Points = () => <svg width="13" height="4" viewBox="0 0 13 4" fill="currentColor" aria-hidden="true"><circle cx="1.8" cy="2" r="1.3" /><circle cx="6.5" cy="2" r="1.3" /><circle cx="11.2" cy="2" r="1.3" /></svg>;
