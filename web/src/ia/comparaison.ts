/** Ce qui change entre la requête ouverte et celle que propose l'IA, ligne par ligne. */

import type { Dialecte } from '@blocky-db/sql';
import { colorer } from '../sql/coloration.ts';
import type { Teinte } from '../sql/coloration.ts';

export interface Morceau {
  texte: string;
  teinte: Teinte | null;
}

export type Ligne =
  | { genre: 'ajoutee' | 'retiree' | 'gardee'; morceaux: Morceau[] }
  /** Suite de lignes identiques, repliée. */
  | { genre: 'pli'; nombre: number };

/** Au-delà, on replie : deux lignes tiennent moins de place que la phrase qui les remplacerait. */
const GARDEES_MAX = 2;
/** Comparer deux très longs scripts prendrait trop de temps. */
const CALCUL_MAX = 4_000_000;

/** Découpe un texte en lignes, chacune en morceaux d'une seule couleur. */
export function enLignes(texte: string, dialecte: Dialecte): Morceau[][] {
  const taches = colorer(texte, dialecte);
  let debut = 0;
  let k = 0;
  return texte.split('\n').map((ligne) => {
    const fin = debut + ligne.length;
    const morceaux: Morceau[] = [];
    let ou = debut;
    const poser = (jusqua: number, teinte: Teinte | null) => {
      if (jusqua > ou) morceaux.push({ texte: texte.slice(ou, jusqua), teinte });
      ou = Math.max(ou, jusqua);
    };
    while (k < taches.length && taches[k]!.debut < fin) {
      const t = taches[k]!;
      poser(Math.max(t.debut, ou), null);
      poser(Math.min(t.fin, fin), t.teinte);
      // Un texte ou un commentaire peut continuer sur la ligne suivante
      if (t.fin > fin) break;
      k++;
    }
    poser(fin, null);
    debut = fin + 1;
    return morceaux;
  });
}

type Pas = ['ajoutee' | 'retiree' | 'gardee', number];

/** Plus longue suite de lignes communes. */
function aligner(a: string[], b: string[]): Pas[] {
  let tete = 0;
  while (tete < a.length && tete < b.length && a[tete] === b[tete]) tete++;
  let queue = 0;
  while (queue < a.length - tete && queue < b.length - tete && a.at(-1 - queue) === b.at(-1 - queue)) queue++;
  const [n, m] = [a.length - tete - queue, b.length - tete - queue];
  const milieu: Pas[] = [];
  const calculable = n * m <= CALCUL_MAX;
  const l = Array.from({ length: calculable ? n + 1 : 0 }, () => new Uint32Array(m + 1));
  if (calculable) {
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) l[i]![j] = a[tete + i] === b[tete + j] ? l[i + 1]![j + 1]! + 1 : Math.max(l[i + 1]![j]!, l[i]![j + 1]!);
    }
  }
  let [i, j] = [0, 0];
  while (i < n || j < m) {
    if (calculable && i < n && j < m && a[tete + i] === b[tete + j]) {
      milieu.push(['gardee', tete + j++]);
      i++;
    } else if (i < n && (j >= m || !calculable || l[i + 1]![j]! >= l[i]![j + 1]!)) milieu.push(['retiree', tete + i++]);
    else milieu.push(['ajoutee', tete + j++]);
  }
  return [
    ...Array.from({ length: tete }, (_, k): Pas => ['gardee', k]),
    ...milieu,
    ...Array.from({ length: queue }, (_, k): Pas => ['gardee', b.length - queue + k]),
  ];
}

const premierMot = (ligne: string) => /[\w"]+/.exec(ligne)?.[0].toUpperCase() ?? ligne;

/** Dans un passage modifié, met chaque ligne retirée juste avant celle qui la remplace : `GROUP BY` face à `GROUP BY`. */
function rapprocher(pas: Pas[], a: string[], b: string[]): Pas[] {
  const suite: Pas[] = [];
  for (let k = 0; k < pas.length; ) {
    if (pas[k]![0] === 'gardee') {
      suite.push(pas[k++]!);
      continue;
    }
    let fin = k;
    while (fin < pas.length && pas[fin]![0] !== 'gardee') fin++;
    const passage = pas.slice(k, fin);
    const ajoutees = passage.filter(([genre]) => genre === 'ajoutee');
    for (const retiree of passage.filter(([genre]) => genre === 'retiree')) {
      const rang = ajoutees.findIndex(([, n]) => premierMot(b[n]!) === premierMot(a[retiree[1]]!));
      suite.push(...ajoutees.splice(0, Math.max(rang, 0)), retiree, ...(rang < 0 ? [] : ajoutees.splice(0, 1)));
    }
    suite.push(...ajoutees);
    k = fin;
  }
  return suite;
}

/** Sans rien de commun, il n'y a pas de changement à montrer : on rend la nouvelle requête telle quelle. */
export function comparer(avant: string, apres: string, dialecte: Dialecte): Ligne[] {
  const [a, b] = [avant.trim(), apres.trim()];
  const neuves = enLignes(b, dialecte);
  const [lignesA, lignesB] = [a.split('\n').map((x) => x.trimEnd()), b.split('\n').map((x) => x.trimEnd())];
  const pas = rapprocher(aligner(lignesA, lignesB), lignesA, lignesB);
  const communes = pas.some(([genre, k]) => genre === 'gardee' && /\w/.test(lignesB[k]!));
  if (!communes || a === b) return neuves.map((morceaux) => ({ genre: 'gardee', morceaux }));

  const anciennes = enLignes(a, dialecte);
  const lignes: Ligne[] = [];
  for (let k = 0; k < pas.length; ) {
    let fin = k;
    while (fin < pas.length && pas[fin]![0] === 'gardee') fin++;
    if (fin - k > GARDEES_MAX) {
      lignes.push({ genre: 'pli', nombre: fin - k });
      k = fin;
      continue;
    }
    const [genre, rang] = pas[k++]!;
    lignes.push({ genre, morceaux: (genre === 'retiree' ? anciennes : neuves)[rang]! });
  }
  return lignes;
}
