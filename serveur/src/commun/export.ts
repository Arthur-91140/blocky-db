/** Transforme un résultat en fichier. */

import type { Cellule, Resultat } from './resultat.ts';

export const FORMATS = ['csv', 'csv-excel', 'json'] as const;
export type Format = (typeof FORMATS)[number];

function enTexte(c: Cellule): string {
  if (c === null) return '';
  if (typeof c !== 'object') return String(c);
  if ('entier' in c) return c.entier;
  if ('texte' in c) return c.texte;
  return `0x${c.debut}${c.octets * 2 > c.debut.length ? '…' : ''}`;
}

function enCsv(r: Resultat, separateur: string): string {
  const champ = (t: string) => (new RegExp(`["\\r\\n${separateur}]`).test(t) || /^\s|\s$/.test(t) ? `"${t.replaceAll('"', '""')}"` : t);
  const ligne = (valeurs: string[]) => valeurs.map(champ).join(separateur);
  return [ligne(r.colonnes.map((c) => c.nom)), ...r.lignes.map((l) => ligne(l.map(enTexte)))].join('\r\n') + '\r\n';
}

/** Deux colonnes de même nom se perdraient dans un objet : on numérote les suivantes. */
function nomsUniques(noms: string[]): string[] {
  const vus = new Map<string, number>();
  return noms.map((nom) => {
    const n = (vus.get(nom) ?? 0) + 1;
    vus.set(nom, n);
    return n === 1 ? nom : `${nom}_${n}`;
  });
}

function enJson(r: Resultat): string {
  const noms = nomsUniques(r.colonnes.map((c) => c.nom));
  const objets = r.lignes.map((l) =>
    JSON.stringify(Object.fromEntries(l.map((c, k) => [noms[k], c !== null && typeof c === 'object' ? enTexte(c) : c]))),
  );
  return objets.length ? `[\n  ${objets.join(',\n  ')}\n]\n` : '[]\n';
}

export function exporter(r: Resultat, format: Format): { contenu: string; type: string; extension: string } {
  switch (format) {
    case 'csv':
      return { contenu: enCsv(r, ','), type: 'text/csv; charset=utf-8', extension: 'csv' };
    case 'csv-excel':
      // Excel en français attend un point-virgule, et la marque d'encodage pour lire les accents
      return { contenu: `\ufeff${enCsv(r, ';')}`, type: 'text/csv; charset=utf-8', extension: 'csv' };
    case 'json':
      return { contenu: enJson(r), type: 'application/json; charset=utf-8', extension: 'json' };
  }
}
