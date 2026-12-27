/** Page affichée, d'après l'adresse : l'éditeur, la liste des dashboards ou l'un d'eux. */

import { create } from 'zustand';

export type Route = { page: 'editeur' } | { page: 'dashboards'; id: string | null };

function lire(): Route {
  const m = /^\/d(?:\/([\w-]{1,40}))?\/?$/.exec(location.pathname);
  return m ? { page: 'dashboards', id: m[1] ?? null } : { page: 'editeur' };
}

export const useRoute = create<{ route: Route }>(() => ({ route: lire() }));

export const adresseDe = (r: Route): string => (r.page === 'editeur' ? '/' : r.id ? `/d/${r.id}` : '/d');

/** Change de page sans recharger le site : les requêtes et leurs résultats restent là. */
export function aller(route: Route): void {
  if (adresseDe(route) !== location.pathname) history.pushState(null, '', adresseDe(route));
  useRoute.setState({ route });
}

addEventListener('popstate', () => useRoute.setState({ route: lire() }));
