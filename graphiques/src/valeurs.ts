/** Les valeurs d'un résultat, ramenées à ce qu'un graphique sait placer. */

export type Valeur = string | number | boolean | null;

/** Une case telle que le serveur l'envoie : certaines valeurs ne passent pas telles quelles en JSON. */
export type Cellule = Valeur | { entier: string } | { texte: string; longueur: number } | { octets: number; debut: string };

export interface ResultatLu {
  colonnes: readonly { nom: string; type: string }[];
  lignes: readonly (readonly Cellule[])[];
  tronque: boolean;
}

export function valeurDe(c: Cellule | undefined): Valeur {
  if (c === null || c === undefined) return null;
  if (typeof c !== 'object') return c;
  if ('entier' in c) return Number(c.entier);
  if ('texte' in c) return c.texte;
  return null;
}

/** Nombre, ou null si la valeur n'en est pas un. */
export function nombreDe(v: Valeur | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return Number(v);
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Clé qui distingue le nombre 1 du texte « 1 », et le vide de tout le reste. */
export const cleDe = (v: Valeur | undefined): string => (v === null || v === undefined ? 'n' : `${(typeof v)[0]}${v}`);
