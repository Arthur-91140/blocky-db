/** Assemble un dessin en fichier SVG ou PNG, polices comprises. */

import { enregistrerFichier } from '../api.ts';
import { couleur, tracer } from './dessin.ts';

export interface Dessin {
  /** Éléments à montrer, dans leurs propres coordonnées. */
  contenu: SVGElement[];
  cadre: { x: number; y: number; largeur: number; hauteur: number };
  /** Couleur de la feuille de style posée derrière : celle du panneau à l'écran. */
  fond: '--fond' | '--plan';
}

const MARGE = 24;
/** Deux points par pixel : l'image reste nette sur un écran fin et à l'impression. */
const FINESSE = 2;
/** Au-delà, les navigateurs refusent de créer l'image. */
const COTE_MAX = 16_000;

let polices: Promise<string> | null = null;

/** Vrai si la police dessine les lettres courantes : les fichiers sont découpés par alphabet. */
const alphabetCourant = (plages: string) =>
  plages.split(',').some((p) => {
    const m = /U\+([0-9A-F]+)(?:-([0-9A-F]+))?/i.exec(p);
    return m !== null && Number.parseInt(m[1]!, 16) <= 0x61 && Number.parseInt(m[2] ?? m[1]!, 16) >= 0x61;
  });

/** Les deux polices du site, incorporées : une image ne peut pas les demander au serveur. */
async function incorporerPolices(): Promise<string> {
  const regles = [...document.styleSheets].flatMap((f) => {
    try {
      return [...f.cssRules];
    } catch {
      return [];
    }
  });
  const utiles = regles.filter((r): r is CSSFontFaceRule => r instanceof CSSFontFaceRule && alphabetCourant(r.style.getPropertyValue('unicode-range')) && r.style.getPropertyValue('font-style') !== 'italic');
  const lues = await Promise.all(
    utiles.map(async (r) => {
      const url = /url\("?([^")]+)"?\)/.exec(r.style.getPropertyValue('src'))?.[1];
      if (!url) return '';
      const fichier = await (await fetch(new URL(url, r.parentStyleSheet?.href ?? location.href))).blob();
      const contenu = await new Promise<string>((reussir) => {
        const lecteur = new FileReader();
        lecteur.onload = () => reussir(lecteur.result as string);
        lecteur.readAsDataURL(fichier);
      });
      return `@font-face{font-family:${r.style.getPropertyValue('font-family')};font-weight:${r.style.getPropertyValue('font-weight')};src:url(${contenu}) format("woff2")}`;
    }),
  );
  return lues.join('');
}

async function assembler({ contenu, cadre, fond }: Dessin): Promise<{ texte: string; largeur: number; hauteur: number }> {
  const [largeur, hauteur] = [Math.ceil(cadre.largeur + 2 * MARGE), Math.ceil(cadre.hauteur + 2 * MARGE)];
  const [x, y] = [cadre.x - MARGE, cadre.y - MARGE];
  const svg = tracer('svg', { width: largeur, height: hauteur, viewBox: `${x} ${y} ${largeur} ${hauteur}` });
  const style = tracer('style', {});
  style.textContent = await (polices ??= incorporerPolices());
  const teinte = getComputedStyle(document.documentElement).getPropertyValue(fond).trim();
  svg.append(style, tracer('rect', { x, y, width: largeur, height: hauteur, fill: couleur(teinte) ?? teinte }), ...contenu);
  return { texte: new XMLSerializer().serializeToString(svg), largeur, hauteur };
}

async function enPng(texte: string, largeur: number, hauteur: number): Promise<Blob> {
  const image = new Image();
  image.src = URL.createObjectURL(new Blob([texte], { type: 'image/svg+xml' }));
  try {
    await image.decode();
    const echelle = Math.min(FINESSE, COTE_MAX / largeur, COTE_MAX / hauteur);
    const toile = document.createElement('canvas');
    toile.width = Math.round(largeur * echelle);
    toile.height = Math.round(hauteur * echelle);
    toile.getContext('2d')!.drawImage(image, 0, 0, toile.width, toile.height);
    return await new Promise((reussir, echouer) => toile.toBlob((b) => (b ? reussir(b) : echouer(new Error('image vide'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

export async function enregistrerDessin(d: Dessin, nom: string, format: 'png' | 'svg'): Promise<void> {
  const { texte, largeur, hauteur } = await assembler(d);
  if (format === 'svg') enregistrerFichier(`<?xml version="1.0" encoding="UTF-8"?>\n${texte}\n`, `${nom}.svg`, 'image/svg+xml');
  else enregistrerFichier(await enPng(texte, largeur, hauteur), `${nom}.png`);
}
