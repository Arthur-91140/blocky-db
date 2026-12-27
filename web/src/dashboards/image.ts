/** Le dashboard entier en une image, ou en pages à imprimer. */

import { dessinerHtml, tracer as balise } from '../image/dessin.ts';
import { enregistrerDessin } from '../image/fichier.ts';
import { useCompte } from '../etat/compte.ts';
import { useDashboards } from '../etat/dashboards.ts';
import { textes, usePreferences } from '../etat/preferences.ts';
import { dessinDe, ecrireDans } from '../graphiques/image.ts';
import { lireCouleurs } from '../graphiques/palette.ts';
import { dessinees, enFichier } from './Tuile.tsx';

interface Morceau {
  haut: number;
  bas: number;
  svg: SVGElement;
}

let numero = 0;

/** Le papier est blanc : on y dessine toujours en clair, quel que soit le thème de l'écran. */
async function enClair<T>(faire: () => Promise<T>): Promise<T> {
  const { dataset } = document.documentElement;
  const avant = dataset.theme;
  dataset.theme = 'clair';
  try {
    return await faire();
  } finally {
    dataset.theme = avant;
  }
}

/** Redessine chaque tuile à la place qu'elle occupe à l'écran. */
async function decouper(): Promise<{ morceaux: Morceau[]; largeur: number }> {
  const grille = document.querySelector<HTMLElement>('.grille .react-grid-layout');
  const { ouvert } = useDashboards.getState();
  if (!grille || !ouvert) throw new Error('rien à dessiner');
  const origine = grille.getBoundingClientRect();
  const { zoom } = usePreferences.getState();
  const c = lireCouleurs();
  const morceaux: Morceau[] = [];
  for (const t of ouvert.tuiles) {
    const d = dessinees.get(t.id);
    if (!d) continue;
    const r = d.element.getBoundingClientRect();
    const [x, y] = [r.left - origine.left, r.top - origine.top];
    const groupe = balise('g', {});
    if (t.genre !== 'texte') groupe.append(balise('rect', { x: x + 0.5, y: y + 0.5, width: r.width - 1, height: r.height - 1, rx: 3, fill: c.fond, stroke: c.ligne }));
    if (t.titre) groupe.append(ecrireDans(t.titre, x + 12 * zoom, y + 20 * zoom, { taille: 14 * zoom, gras: true, couleur: c.texte }));
    const place = d.element.querySelector<HTMLElement>('.graphique-place');
    if (t.genre === 'graphique' && place && d.contexte.current) {
      const p = place.getBoundingClientRect();
      const { contenu } = await dessinDe({ ...d.contexte.current, couleurs: c }, place);
      const dedans = balise('g', { transform: `translate(${p.left - origine.left} ${p.top - origine.top})` });
      dedans.append(...contenu);
      groupe.append(dedans);
    } else {
      const corps = d.element.querySelector<HTMLElement>('.tuile-corps')!;
      const p = corps.getBoundingClientRect();
      const id = `coupe-${++numero}`;
      // Un tableau qui défile s'arrête au bord de sa tuile
      const coupe = balise('clipPath', { id });
      coupe.append(balise('rect', { x: p.left - origine.left, y: p.top - origine.top, width: p.width, height: p.height }));
      const cadre = balise('g', { 'clip-path': `url(#${id})` });
      const dedans = balise('g', { transform: `translate(${p.left - origine.left} ${p.top - origine.top}) scale(${zoom})` });
      dessinerHtml(corps, { x: p.left, y: p.top, echelle: zoom }, dedans);
      cadre.append(dedans);
      groupe.append(coupe, cadre);
    }
    morceaux.push({ haut: y, bas: y + r.height, svg: groupe });
  }
  return { morceaux, largeur: origine.width };
}

/** Nom, filtres en cours et heure de lecture : une image se regarde loin de la page. */
function entete(largeur: number): { textes: SVGElement[]; hauteur: number } {
  const { ouvert, valeurs, luLe } = useDashboards.getState();
  const { langue } = usePreferences.getState();
  const c = lireCouleurs();
  const t = textes().dashboards;
  const choisies = ouvert!.variables.filter((v) => valeurs[v.nom]?.length).map((v) => `${v.libelle} : ${valeurs[v.nom]!.map(String).join(', ')}`);
  const note = [...choisies, t.luLe(new Date(luLe).toLocaleString(langue, { dateStyle: 'long', timeStyle: 'short' }))].join('   ·   ');
  return { textes: [ecrireDans(ouvert!.nom, 0, 20, { taille: 20, gras: true, couleur: c.texte }), ecrireDans(note.slice(0, Math.round(largeur / 6)), 0, 41, { taille: 13, couleur: c.doux })], hauteur: 58 };
}

export async function enregistrerLImage(format: 'png' | 'svg'): Promise<void> {
  try {
    const { morceaux, largeur } = await decouper();
    const { textes: tete, hauteur } = entete(largeur);
    const corps = balise('g', { transform: `translate(0 ${hauteur})` });
    corps.append(...morceaux.map((m) => m.svg));
    const bas = morceaux.reduce((m, x) => Math.max(m, x.bas), 0);
    await enregistrerDessin({ contenu: [...tete, corps], cadre: { x: 0, y: 0, largeur, hauteur: bas + hauteur }, fond: '--fond' }, enFichier(useDashboards.getState().ouvert!.nom), format);
  } catch {
    useCompte.getState().annoncer(textes().graphiques.imageRatee);
  }
}

/** Où couper les pages : jamais au milieu d'une tuile, sauf si elle est plus haute qu'une page. */
export function couperEnPages(tuiles: readonly { haut: number; bas: number }[], premiere: number, suivantes: number): [number, number][] {
  const fin = tuiles.reduce((m, t) => Math.max(m, t.bas), 0);
  const pages: [number, number][] = [];
  let de = 0;
  while (de < fin - 0.5) {
    const limite = de + (pages.length ? suivantes : premiere);
    if (limite >= fin) {
      pages.push([de, fin]);
      break;
    }
    const coupes = tuiles.map((t) => t.bas).filter((y) => y > de + 1 && y <= limite && !tuiles.some((t) => t.haut < y - 0.5 && t.bas > y + 0.5));
    const a = coupes.length ? Math.max(...coupes) : limite;
    pages.push([de, a]);
    de = a;
  }
  return pages;
}

/** Ouvre l'impression du navigateur, qui sait aussi enregistrer en PDF. Tout y reste vectoriel. */
export async function imprimer(): Promise<void> {
  try {
    const { morceaux, largeur, textes: tete, hauteur } = await enClair(async () => {
      const decoupe = await decouper();
      return { ...decoupe, ...entete(decoupe.largeur) };
    });
    // Une page A4 en paysage, marges déduites
    const page = largeur / (277 / 188);
    const feuilles = document.createElement('div');
    feuilles.className = 'impression';
    for (const [k, [de, a]] of couperEnPages(morceaux, page - hauteur, page).entries()) {
      const haut = k === 0 ? hauteur : 0;
      const svg = balise('svg', { viewBox: `0 0 ${largeur} ${a - de + haut}`, width: '100%' });
      const corps = balise('g', { transform: `translate(0 ${haut - de})` });
      corps.append(...morceaux.filter((m) => m.haut < a - 0.5 && m.bas > de + 0.5).map((m) => (m.bas <= a + 0.5 ? m.svg : (m.svg.cloneNode(true) as SVGElement))));
      if (k === 0) svg.append(...tete);
      svg.append(corps);
      feuilles.append(svg);
    }
    document.body.append(feuilles);
    addEventListener('afterprint', () => feuilles.remove(), { once: true });
    print();
  } catch {
    useCompte.getState().annoncer(textes().graphiques.imageRatee);
  }
}
