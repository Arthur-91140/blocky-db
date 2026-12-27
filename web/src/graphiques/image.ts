/** Le graphique en fichier : une image nette à toute taille, ou les valeurs qu'il montre. */

import { AUTRES } from '@blocky-db/graphiques';
import type { Valeur } from '@blocky-db/graphiques';
import { enregistrerFichier } from '../api.ts';
import { dessinerHtml, tracer as balise } from '../image/dessin.ts';
import type { Dessin } from '../image/fichier.ts';
import { nomDe, px, POLICE } from './contexte.ts';
import type { Contexte } from './contexte.ts';
import { tracer } from './tracer.ts';

/** Redessine un graphique en SVG autonome, sans rien prendre de ce qui est à l'écran. */
export async function enSvg(c: Contexte, l = c.l, h = c.h): Promise<{ svg: SVGElement; l: number; h: number }> {
  const { init } = await import('./moteur.ts');
  const { fenetre: _, ...reste } = c;
  const trace = tracer({ ...reste, ...(c.fenetre ? { fenetre: c.fenetre } : {}), l, h, fige: true });
  const haut = Math.round(Math.max(h, trace.hauteur ?? h));
  const d = init(null, null, { renderer: 'svg', ssr: true, width: l, height: haut });
  try {
    d.setOption({ ...trace.option, animation: false });
    const lu = new DOMParser().parseFromString(d.renderToSVGString(), 'image/svg+xml').documentElement;
    return { svg: document.importNode(lu, true) as unknown as SVGElement, l, h: haut };
  } finally {
    d.dispose();
  }
}

/** Le chiffre clé et la carte à fond de rues ne passent pas par ECharts : on les reprend de la page. */
export async function dessinDe(c: Contexte, place: HTMLElement): Promise<{ contenu: SVGElement[]; l: number; h: number }> {
  if (c.g.type === 'chiffre') {
    const chiffre = place.querySelector('.chiffre');
    if (!chiffre) return { contenu: [], l: c.l, h: c.h };
    const r = chiffre.getBoundingClientRect();
    const groupe = balise('g', {});
    dessinerHtml(chiffre, { x: r.left, y: r.top, echelle: 1 }, groupe);
    return { contenu: [groupe], l: c.l, h: c.h };
  }
  const cadre = place.querySelector<HTMLElement>('.carte-cadre');
  if (cadre) {
    const { cartes } = await import('./CarteRues.tsx');
    const carte = cartes.get(cadre);
    const image = balise('image', { x: 0, y: 0, width: c.l, height: c.h, href: carte?.getCanvas().toDataURL('image/png') ?? '' });
    const mention = balise('text', { x: c.l - 6, y: c.h - 6, 'text-anchor': 'end', 'font-family': POLICE, 'font-size': 10, fill: c.couleurs.doux });
    mention.textContent = '© OpenStreetMap, OpenMapTiles, OpenFreeMap';
    return { contenu: [image, mention], l: c.l, h: c.h };
  }
  const { svg, l, h } = await enSvg(c);
  return { contenu: [svg], l, h };
}

/** Pose un texte dans un dessin, coupé à la largeur donnée. */
export function ecrireDans(texte: string, x: number, y: number, { taille, gras = false, couleur }: { taille: number; gras?: boolean; couleur: string }): SVGElement {
  const t = balise('text', { x, y, 'font-family': POLICE, 'font-size': taille, 'font-weight': gras ? 600 : 400, fill: couleur });
  t.textContent = texte;
  return t;
}

/** Image d'un graphique seul, avec son titre. */
export async function imageDuGraphique(c: Contexte, place: HTMLElement): Promise<Dessin> {
  const { contenu, l, h } = await dessinDe(c, place);
  const { titre, sousTitre } = c.g.format ?? {};
  const textes: SVGElement[] = [];
  let haut = 0;
  if (titre) textes.push(ecrireDans(titre, 0, (haut += px(c, 18)), { taille: px(c, 17), gras: true, couleur: c.couleurs.texte }));
  if (sousTitre) textes.push(ecrireDans(sousTitre, 0, (haut += px(c, 19)), { taille: px(c, 13), couleur: c.couleurs.doux }));
  if (haut) haut += px(c, 12);
  const groupe = balise('g', { transform: `translate(0 ${haut})` });
  groupe.append(...contenu);
  return { contenu: [...textes, groupe], cadre: { x: 0, y: 0, largeur: l, hauteur: h + haut }, fond: '--fond' };
}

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

