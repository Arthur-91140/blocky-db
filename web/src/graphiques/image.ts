/** Le graphique en image, nette à toute taille. */

import { dessinerHtml, tracer as balise } from '../image/dessin.ts';
import type { Dessin } from '../image/fichier.ts';
import { px, POLICE } from './contexte.ts';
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
