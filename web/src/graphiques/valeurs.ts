/** Les valeurs qu'un graphique montre, en tableau ou en CSV. Rien ici ne sait dessiner : l'éditeur s'en sert sans charger les graphiques. */

import { AUTRES } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';
import { enregistrerFichier } from '../api.ts';
import { nomDe } from './contexte.ts';
import type { Contexte } from './contexte.ts';

/** Les valeurs dessinées, regroupements compris, telles qu'on les lit dans les infobulles. */
export function tableauDesValeurs(c: Contexte): { entetes: string[]; lignes: (string | number | null)[][] } {
  const { d } = c;
  const t = c.textes.graphiques;
  const brute = (v: Valeur): string | number | null => (v === AUTRES ? t.autres : typeof v === 'boolean' ? String(v) : v);
  if (d.resume) {
    const separent = d.dimensions.slice(1);
    return {
      entetes: [t.reperes.de, t.reperes.a, ...separent.map((s) => nomDe(c, s)), t.lignes, ...d.mesures.flatMap((m) => ['min', 'moyenne', 'max'].map((k) => `${nomDe(c, m)} (${t.calculs[k]!.toLowerCase()})`))],
      lignes: d.resume.map((q) => [...[q.de, q.a].map((x) => (d.dimensions[0]!.genre === 'date' ? new Date(x).toISOString().slice(0, 19).replace('T', ' ') : x)), ...q.separent.map(brute), q.n, ...q.valeurs.flat()]),
    };
  }
  if (d.largeur !== undefined) {
    const [mesure] = d.mesures;
    return { entetes: [`${nomDe(c, mesure!)} ≥`, ...d.dimensions.map((s) => nomDe(c, s)), t.lignes], lignes: d.lignes.map((l) => l.map(brute)) };
  }
  if (d.ecartes) {
    return { entetes: [d.dimensions[0] ? nomDe(c, d.dimensions[0]) : '', t.boite.bas, t.boite.q1, t.boite.mediane, t.boite.q3, t.boite.haut, t.lignes, t.calculs.moyenne!], lignes: d.lignes.map((l) => l.map(brute)) };
  }
  return { entetes: [...d.dimensions, ...d.mesures].map((s) => nomDe(c, s)), lignes: d.lignes.map((l) => l.map(brute)) };
}

/** CSV des valeurs. En français, Excel attend un point-virgule et une virgule décimale. */
export function enregistrerLesValeurs(c: Contexte, nom: string): void {
  const { entetes, lignes } = tableauDesValeurs(c);
  const excel = c.langue === 'fr';
  const separateur = excel ? ';' : ',';
  const champ = (v: string | number | null) => {
    if (v === null) return '';
    const texte = typeof v === 'number' ? (excel ? String(v).replace('.', ',') : String(v)) : v;
    return /["\r\n;,]/.test(texte) ? `"${texte.replaceAll('"', '""')}"` : texte;
  };
  const contenu = [entetes, ...lignes].map((l) => l.map(champ).join(separateur)).join('\r\n');
  enregistrerFichier(`\ufeff${contenu}\r\n`, `${nom}.csv`, 'text/csv;charset=utf-8');
}

/** Les mêmes valeurs, à la forme du tableau des résultats : c'est la lecture sans dessin du graphique. */
export const enTableau = (c: Contexte) => {
  const { entetes, lignes } = tableauDesValeurs(c);
  return { colonnes: entetes.map((nom) => ({ nom, table: null, type: '' })), lignes, tronque: false, modifiees: null, duree: 0 };
};

