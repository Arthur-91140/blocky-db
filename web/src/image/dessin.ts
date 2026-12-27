/**
 * Redessine une partie de la page en SVG autonome.
 *
 * Les blocs sont déjà du SVG ; le wireframe est fait d'éléments HTML. On relève
 * ce que le navigateur a calculé (places, couleurs, polices) et on le trace avec
 * des rectangles et du texte. L'image s'ouvre ainsi partout, y compris dans un
 * logiciel de dessin, ce qu'une capture du HTML ne permettrait pas.
 */

const NS = 'http://www.w3.org/2000/svg';

/** Point de la page qui devient l'origine du dessin, et échelle d'affichage à défaire. */
export interface Repere {
  x: number;
  y: number;
  echelle: number;
}

interface Boite {
  x: number;
  y: number;
  l: number;
  h: number;
}

export function tracer(nom: string, attributs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, nom);
  for (const [cle, valeur] of Object.entries(attributs)) e.setAttribute(cle, typeof valeur === 'number' ? String(Math.round(valeur * 100) / 100) : valeur);
  return e;
}

const pinceau = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;

/** Couleur dans une forme que tous les logiciels lisent ; null si elle est transparente. */
export function couleur(valeur: string): string | null {
  if (valeur === 'none' || valeur === 'transparent') return null;
  const enHexa = (rvb: number[]) => `#${rvb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  const simple = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(valeur);
  if (simple) return enHexa(simple.slice(1).map(Number));
  // Les mélanges de couleurs récents ne sont compris que des navigateurs
  pinceau.canvas.width = pinceau.canvas.height = 1;
  pinceau.fillStyle = valeur;
  pinceau.fillRect(0, 0, 1, 1);
  const [r, v, b, a] = pinceau.getImageData(0, 0, 1, 1).data as unknown as [number, number, number, number];
  return a === 0 ? null : a === 255 ? enHexa([r, v, b]) : `rgba(${r}, ${v}, ${b}, ${Math.round((a / 255) * 100) / 100})`;
}

const invisible = (s: CSSStyleDeclaration) => s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0';

// ------------------------------------------------------------------ SVG

const TRAITS = ['stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'fill-opacity', 'stroke-opacity', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'];
const DEFAUTS: Record<string, string> = {
  'stroke-width': '1px', 'stroke-dasharray': 'none', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'fill-opacity': '1', 'stroke-opacity': '1',
  opacity: '1', 'text-anchor': 'start', 'dominant-baseline': 'auto',
};
const GARDES = new Set(['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'transform', 'viewBox', 'dx', 'dy']);

/** Copie un élément SVG avec son apparence calculée, sans dépendre des feuilles de style. */
export function copierSvg(e: Element, ignorer = ''): SVGElement | null {
  const s = getComputedStyle(e);
  if (invisible(s) || (ignorer && e.matches(ignorer))) return null;
  const copie = document.createElementNS(NS, e.localName);
  for (const a of e.attributes) if (GARDES.has(a.name)) copie.setAttribute(a.name, a.value);
  const texte = e.localName === 'text' || e.localName === 'tspan';
  if (e.localName !== 'g' && e.localName !== 'svg') {
    copie.setAttribute('fill', couleur(s.fill) ?? 'none');
    const trait = couleur(s.stroke);
    if (trait) copie.setAttribute('stroke', trait);
  }
  for (const nom of TRAITS) {
    if ((nom.startsWith('font') || nom === 'text-anchor' || nom === 'dominant-baseline') && !texte) continue;
    const v = s.getPropertyValue(nom);
    if (v && v !== DEFAUTS[nom]) copie.setAttribute(nom, v);
  }
  for (const enfant of e.childNodes) {
    if (enfant.nodeType === Node.TEXT_NODE) copie.append(enfant.textContent ?? '');
    else if (enfant instanceof Element) {
      const c = copierSvg(enfant, ignorer);
      if (c) copie.append(c);
    }
  }
  // Un groupe vidé de tout ce qu'il montrait n'a plus d'intérêt
  return copie.localName === 'g' && copie.childNodes.length === 0 ? null : copie;
}

// ------------------------------------------------------------------ HTML

/** Rectangle dont chaque coin a son arrondi. */
function contour({ x, y, l, h }: Boite, [a, b, c, d]: number[]): string {
  return `M${x + a!} ${y}H${x + l - b!}q${b} 0 ${b} ${b}V${y + h - c!}q0 ${c} -${c} ${c}H${x + d!}q-${d} 0 -${d} -${d}V${y + a!}q0 -${a} ${a} -${a}z`;
}

function fondEtBord(s: CSSStyleDeclaration, b: Boite, sortie: SVGElement): void {
  const arrondi = (v: string) => (v.endsWith('%') ? (Number.parseFloat(v) / 100) * Math.min(b.l, b.h) : Math.min(Number.parseFloat(v) || 0, b.l / 2, b.h / 2));
  const coins = [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(arrondi);
  const fond = couleur(s.backgroundColor);
  const epais = Number.parseFloat(s.borderTopWidth);
  const bord = epais > 0 && s.borderTopStyle !== 'none' ? couleur(s.borderTopColor) : null;
  if (!fond && !bord) return;
  const m = bord ? epais / 2 : 0;
  sortie.append(tracer('path', {
    d: contour({ x: b.x + m, y: b.y + m, l: b.l - epais * (bord ? 1 : 0), h: b.h - epais * (bord ? 1 : 0) }, coins.map((c) => Math.max(0, c - m))),
    fill: fond ?? 'none', ...(bord ? { stroke: bord, 'stroke-width': epais } : {}),
  }));
}

/** Découpe un texte comme la page le fait : retours à la ligne et points de suspension. */
function lignesDuTexte(noeud: Text, parent: Element): { texte: string; rect: DOMRect }[] {
  const zone = document.createRange();
  const mesurer = (de: number, a: number) => {
    zone.setStart(noeud, de);
    zone.setEnd(noeud, a);
    return zone.getBoundingClientRect();
  };
  const { data } = noeud;
  const lignes: { de: number; a: number }[] = [];
  let haut = Number.NEGATIVE_INFINITY;
  for (let k = 0; k < data.length; k++) {
    const r = mesurer(k, k + 1);
    if (r.width === 0 && r.height === 0) continue;
    if (r.top > haut + 2) lignes.push({ de: k, a: k + 1 });
    else lignes.at(-1)!.a = k + 1;
    haut = Math.max(haut, r.top);
  }
  const limite = parent.scrollWidth > parent.clientWidth && getComputedStyle(parent).overflowX === 'hidden' ? parent.getBoundingClientRect().right : Infinity;
  return lignes.map(({ de, a }) => {
    let fin = a;
    let points = '';
    if (mesurer(de, a).right > limite + 0.5) {
      points = '…';
      const place = limite - mesurer(de, de + 1).width;
      while (fin > de && mesurer(de, fin).right > place) fin--;
    }
    return { texte: data.slice(de, fin).trimEnd() + points, rect: mesurer(de, Math.max(fin, de + 1)) };
  });
}

function ecrireTexte(texte: string, x: number, y: number, h: number, s: CSSStyleDeclaration, sortie: SVGElement): void {
  if (!texte.trim()) return;
  pinceau.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const { fontBoundingBoxAscent: monte, fontBoundingBoxDescent: descend } = pinceau.measureText('x');
  const t = tracer('text', {
    x, y: y + (h - monte - descend) / 2 + monte, fill: couleur(s.color) ?? '#000', 'font-family': s.fontFamily, 'font-size': s.fontSize, 'font-weight': s.fontWeight,
  });
  t.textContent = texte;
  sortie.append(t);
}

function caseACocher(e: HTMLInputElement, b: Boite, sortie: SVGElement): void {
  const encre = couleur(getComputedStyle(e).accentColor) ?? '#000';
  const plein = tracer('rect', { x: b.x + 0.5, y: b.y + 0.5, width: b.l - 1, height: b.h - 1, rx: 2, fill: e.checked ? encre : 'none', stroke: e.checked ? encre : '#767676' });
  sortie.append(plein);
  if (!e.checked) return;
  const [x, y, u] = [b.x, b.y, b.l / 13];
  const fond = couleur(getComputedStyle(document.documentElement).getPropertyValue('--fond').trim()) ?? '#fff';
  sortie.append(tracer('path', { d: `M${x + 3 * u} ${y + 6.8 * u}l${2.5 * u} ${2.5 * u}l${4.7 * u} -${5.3 * u}`, fill: 'none', stroke: fond, 'stroke-width': 1.7 * u }));
}

/** Redessine un élément HTML et tout ce qu'il contient. */
export function dessinerHtml(e: Element, r: Repere, sortie: SVGElement, ignorer = ''): void {
  const s = getComputedStyle(e);
  if (invisible(s) || (ignorer && e.matches(ignorer))) return;
  const q = e.getBoundingClientRect();
  const b: Boite = { x: (q.left - r.x) / r.echelle, y: (q.top - r.y) / r.echelle, l: q.width / r.echelle, h: q.height / r.echelle };
  if (e instanceof SVGSVGElement) {
    const icone = copierSvg(e);
    if (!icone) return;
    for (const [cle, v] of Object.entries({ x: b.x, y: b.y, width: b.l, height: b.h })) icone.setAttribute(cle, String(v));
    for (const trait of icone.querySelectorAll('path, circle')) trait.setAttribute('fill', trait.getAttribute('fill') ?? 'none');
    sortie.append(icone);
    return;
  }
  if (e instanceof HTMLInputElement && e.type === 'checkbox') return caseACocher(e, b, sortie);
  fondEtBord(s, b, sortie);
  if (e instanceof HTMLInputElement) return ecrireTexte(e.value, b.x + Number.parseFloat(s.paddingLeft), b.y, b.h, s, sortie);
  for (const enfant of e.childNodes) {
    if (enfant instanceof Text) {
      for (const l of lignesDuTexte(enfant, e)) ecrireTexte(l.texte, (l.rect.left - r.x) / r.echelle, (l.rect.top - r.y) / r.echelle, l.rect.height / r.echelle, s, sortie);
    } else if (enfant instanceof Element) dessinerHtml(enfant, r, sortie, ignorer);
  }
}
