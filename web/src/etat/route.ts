/** Page affichée, d'après l'adresse : l'éditeur, la liste des dashboards, l'un d'eux ou un lien partagé. */

import { create } from 'zustand';

export type Route = { page: 'editeur' } | { page: 'dashboards'; id: string | null } | { page: 'partage'; cle: string };

function lire(): Route {
  const lien = /^\/p\/([\w-]{12})$/.exec(location.pathname);
  if (lien) return { page: 'partage', cle: lien[1]! };
  const m = /^\/d(?:\/([\w-]{1,40}))?\/?$/.exec(location.pathname);
  return m ? { page: 'dashboards', id: m[1] ?? null } : { page: 'editeur' };
}

export const useRoute = create<{ route: Route }>(() => ({ route: lire() }));

export const adresseDe = (r: Route): string => (r.page === 'editeur' ? '/' : r.page === 'partage' ? `/p/${r.cle}` : r.id ? `/d/${r.id}` : '/d');

/** Change de page sans recharger le site : les requêtes et leurs résultats restent là. */
export function aller(route: Route): void {
  if (adresseDe(route) !== location.pathname) history.pushState(null, '', adresseDe(route));
  useRoute.setState({ route });
}

addEventListener('popstate', () => useRoute.setState({ route: lire() }));
