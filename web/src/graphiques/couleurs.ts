/** Retient la couleur de chaque valeur : « France » garde la sienne d'un filtre à l'autre, et d'une tuile à l'autre. */

import { cleDe } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';

const registres = new Map<string, Map<string, Map<string, number>>>();

/** `ensemble` réunit les graphiques qui partagent leurs couleurs : une requête, ou un dashboard entier. */
export function teintesDe(ensemble: string): (colonne: string, v: Valeur | undefined) => number {
  let parColonne = registres.get(ensemble);
  if (!parColonne) registres.set(ensemble, (parColonne = new Map()));
  const registre = parColonne;
  return (colonne, v) => {
    let rangs = registre.get(colonne);
    if (!rangs) registre.set(colonne, (rangs = new Map()));
    const cle = cleDe(v);
    let rang = rangs.get(cle);
    if (rang === undefined) rangs.set(cle, (rang = rangs.size));
    return rang;
  };
}
