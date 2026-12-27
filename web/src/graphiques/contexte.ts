/** Ce que reçoit chaque traceur, ce qu'il rend, et les morceaux qu'ils partagent. */

import type { EChartsOption } from 'echarts';
import { cleDe, pasRond, premierChamp } from '@blocky-db/graphiques';
import type { Axe, Champ, Donnees, Filtre, FormatNombre, Graphique, Sortie, Valeur } from '@blocky-db/graphiques';
import { ecrireCategorie, ecrireNombre, nomDeSortie } from './formats.ts';
import type { Ecriture } from './formats.ts';
import { TEINTES } from './palette.ts';
import type { Couleurs } from './palette.ts';

export interface Contexte extends Ecriture {
  g: Graphique;
  d: Donnees;
  /** Place disponible, en pixels. */
  l: number;
  h: number;
  /** Zoom de l'affichage : les textes et les traits le suivent. */
  zoom: number;
  couleurs: Couleurs;
  /** Rang de la couleur d'une valeur. Il ne change pas quand un filtre retire ses voisines. */
  teinteDe: (colonne: string, v: Valeur | undefined) => number;
  /** Valeurs choisies d'un clic : le reste s'efface. */
  retenus?: readonly Filtre[];
  /** Partie des catégories qu'on regarde, de la première clé à la dernière. */
  fenetre?: readonly [string, string];
  /** Pour une image : ni animation ni infobulle. */
  fige?: boolean;
  /** Titre écrit juste au-dessus : un nom identique ne se répète pas dans le dessin. */
  titre?: string;
  /** Contours des pays, une fois chargés. */
  monde?: Monde;
}

export interface Monde {
  /** Pays reconnu derrière un nom ou un code, null sinon. */
  trouver: (nom: Valeur) => string | null;
  nommer: (id: string) => string;
  /** Étendue qui contient ces pays : ouest, nord, est, sud. */
  cadrer: (ids: Iterable<string>) => [number, number, number, number] | null;
}

/** Point désigné sur le graphique. */
export interface Vise {
  serie: string;
  rang: number;
  donnee: unknown;
}

/** Axe sur lequel on peut tirer une zone. */
export type AxeZone = { genre: 'continu'; colonne: string } | { genre: 'categories'; cles: string[] };

export interface Trace {
  option: EChartsOption;
  /** Hauteur nécessaire, quand elle dépasse la place disponible. */
  hauteur?: number;
  /** Filtres qui retrouvent les lignes d'un point. null s'il n'en a pas. */
  viser?: (p: Vise) => Filtre[] | null;
  /** Axes de chaque grille où l'on peut tirer une zone. */
  zones?: { x?: AxeZone; y?: AxeZone };
  /** Ce qu'il faut savoir pour bien lire, écrit sous le graphique. */
  notes?: string[];
  /** Séries ou parts dessinées, dont on peut changer la couleur. */
  teintes?: { nom: string; couleur: string }[];
  /** Éléments à dessiner. Au-delà de quelques milliers, une image va plus vite que des tracés. */
  points?: number;
}

export const POLICE = "'Atkinson Hyperlegible Next Variable', Verdana, sans-serif";

export const formatDe = (c: Contexte) => c.g.format ?? {};
export const indexDe = (sorties: readonly Sortie[], role: Sortie['role']): number => sorties.findIndex((s) => s.role === role);
export const mesuresDe = (d: Donnees, role: Sortie['role']): { s: Sortie; k: number }[] =>
  d.mesures.map((s, k) => ({ s, k })).filter(({ s }) => s.role === role);

/** Taille d'un texte, d'un trait ou d'une marge, au zoom choisi. */
export const px = (c: Pick<Contexte, 'zoom'>, n: number): number => Math.round(n * c.zoom * 10) / 10;

export const nombreDe = (c: Contexte, champ?: Champ): FormatNombre | undefined => (champ?.droite ? (formatDe(c).valeursDroite ?? formatDe(c).valeurs) : formatDe(c).valeurs);
export const ecrire = (c: Contexte, n: number, champ?: Champ, o?: Parameters<typeof ecrireNombre>[3]): string => ecrireNombre(n, nombreDe(c, champ), c.langue, o);
export const categorie = (c: Contexte, v: Valeur | undefined, s: Sortie | undefined): string => ecrireCategorie(v, s, c);
export const nomDe = (c: Contexte, s: Sortie): string => nomDeSortie(s, c.textes);

/** Couleur d'une série ou d'une part, choisie à la main ou prise dans la palette. */
export function couleurDe(c: Contexte, nom: string, rang: number): string {
  const f = formatDe(c);
  return f.couleurs?.[nom] ?? c.couleurs.series[(rang + (f.teinte ?? 0)) % TEINTES]!;
}

export const filtreDe = ({ champ }: Sortie, valeurs: Valeur[], sauf = false): Filtre => ({
  colonne: champ.colonne, ...(champ.pas ? { pas: champ.pas } : {}), ...(champ.tranche ? { tranche: champ.tranche } : {}), valeurs, ...(sauf ? { sauf } : {}),
});

/** Dit si une valeur passe les filtres posés d'un clic sur cette dimension. */
export function estRetenue(c: Contexte, s: Sortie | undefined, v: Valeur | undefined): boolean {
  if (!s || !c.retenus) return true;
  const f = c.retenus.find((x) => x.colonne === s.champ.colonne && x.pas === s.champ.pas && x.tranche === s.champ.tranche);
  return !f || f.valeurs.some((x) => cleDe(x) === cleDe(v)) !== (f.sauf ?? false);
}

export const EFFACE = 0.22;

// ------------------------------------------------------------------ infobulle

export interface LigneBulle {
  nom: string;
  valeur: string;
  couleur?: string;
  /** Précision donnée après la valeur, comme une part. */
  aide?: string;
}

/** Contenu d'une infobulle. Les noms viennent de la base : ils n'entrent dans la page que comme du texte. */
export function bulle(titre: string, lignes: readonly LigneBulle[]): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'bulle';
  const element = (nom: string, classe: string, texte: string) => {
    const e = document.createElement(nom);
    e.className = classe;
    e.textContent = texte;
    return e;
  };
  if (titre) cadre.append(element('strong', 'bulle-titre', titre));
  for (const l of lignes) {
    const ligne = element('div', 'bulle-ligne', '');
    const trait = element('i', 'bulle-trait', '');
    if (l.couleur) trait.style.background = l.couleur;
    ligne.append(trait, element('span', 'bulle-nom', l.nom), element('b', 'bulle-valeur', l.valeur));
    if (l.aide) ligne.append(element('small', 'bulle-aide', l.aide));
    cadre.append(ligne);
  }
  return cadre;
}

export const infobulle = (c: Contexte, o: Record<string, unknown>) => ({
  show: !c.fige, appendTo: 'body', className: 'graphique-bulle', confine: false, transitionDuration: 0, hideDelay: 60,
  backgroundColor: c.couleurs.fond, borderColor: c.couleurs.ligne, borderWidth: 1, padding: 0, extraCssText: 'border-radius:3px;box-shadow:0 6px 18px rgb(0 0 0/.14);max-width:340px;',
  textStyle: { color: c.couleurs.texte, fontFamily: POLICE, fontSize: px(c, 13) }, ...o,
});

// ------------------------------------------------------------------ cadre commun

export function cadre(c: Contexte): EChartsOption {
  return {
    animation: !c.fige && !matchMedia('(prefers-reduced-motion: reduce)').matches,
    animationDuration: 220, animationDurationUpdate: 220, animationEasing: 'cubicOut', animationThreshold: 1500,
    useUTC: true,
    textStyle: { fontFamily: POLICE, fontSize: px(c, 12.5), color: c.couleurs.texte },
    color: c.couleurs.series,
  };
}

export type PlaceLegende = 'haut' | 'bas' | 'gauche' | 'droite' | 'sans';

export interface Marges {
  haut: number;
  bas: number;
  gauche: number;
  droite: number;
}

const toile = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
/** Largeur d'un texte, en pixels. */
export function largeurDe(texte: string, taille: number, gras = false): number {
  if (!toile) return texte.length * taille * 0.55;
  toile.font = `${gras ? 600 : 400} ${taille}px ${POLICE}`;
  return toile.measureText(texte).width;
}

/** Légende, et la place qu'elle prend. Une seule série se passe de légende : l'axe la nomme. */
export function legende(c: Contexte, noms: readonly { nom: string; ligne?: boolean }[]): { legend: EChartsOption['legend']; marges: Marges } {
  const voulue = formatDe(c).legende ?? 'auto';
  const place: PlaceLegende = voulue === 'auto' ? (noms.length > 1 ? 'haut' : 'sans') : noms.length ? voulue : 'sans';
  const [taille, bord] = [px(c, 13), px(c, 4)];
  const marges: Marges = { haut: bord, bas: bord, gauche: bord, droite: px(c, 10) };
  if (place === 'sans') return { legend: { show: false }, marges };
  const cote = place === 'gauche' || place === 'droite';
  const large = Math.min(c.l * 0.32, Math.max(...noms.map((n) => largeurDe(n.nom, taille))) + px(c, 34));
  // Sur deux ou trois rangs, toutes les séries se lisent d'un coup. Au-delà, elles défilent
  let [rangs, x] = [1, 0];
  for (const n of noms) {
    const l = largeurDe(n.nom, taille) + px(c, 34);
    if (x > 0 && x + l > c.l - px(c, 8)) [rangs, x] = [rangs + 1, 0];
    x += l;
  }
  const deploye = !cote && rangs <= (c.h > px(c, 330) ? 3 : c.h > px(c, 230) ? 2 : 1);
  if (cote) marges[place] += large;
  else marges[place] += px(c, 5) + px(c, 20) * (deploye ? rangs : 1);
  return {
    legend: {
      type: deploye ? 'plain' : 'scroll', orient: cote ? 'vertical' : 'horizontal', itemGap: px(c, 14), itemWidth: px(c, 13), itemHeight: px(c, 9), itemStyle: { borderWidth: 0 },
      ...(place === 'haut' ? { top: 0, left: 0 } : place === 'bas' ? { bottom: 0, left: 0 } : { top: px(c, 6), [place === 'gauche' ? 'left' : 'right']: 0 }),
      textStyle: { color: c.couleurs.texte, fontSize: taille, fontFamily: POLICE, ...(cote ? { width: large - px(c, 34), overflow: 'truncate' as const } : {}) },
      inactiveColor: c.couleurs.ligne, inactiveBorderWidth: 0,
      pageIconColor: c.couleurs.doux, pageIconInactiveColor: c.couleurs.ligne, pageIconSize: px(c, 10), pageTextStyle: { color: c.couleurs.doux, fontSize: px(c, 12) },
      data: noms.map(({ nom, ligne }) => ({ name: nom, icon: ligne ? 'path://M0 4h13v2H0z' : 'roundRect' })),
    } as EChartsOption['legend'],
    marges,
  };
}

/** Réglages communs d'un axe. Le quadrillage reste en retrait : ce sont les données qu'on regarde. */
export function habiller(c: Contexte, a: Axe | undefined, valeurs: boolean) {
  const { couleurs } = c;
  const style = { color: couleurs.doux, fontSize: px(c, 12), fontFamily: POLICE };
  return {
    show: !a?.cache,
    ...(a?.inverse ? { inverse: true } : {}),
    axisLine: { show: !valeurs, lineStyle: { color: couleurs.ligne, width: 1 } },
    axisTick: { show: false },
    axisLabel: { ...style, hideOverlap: true, margin: px(c, 7) },
    splitLine: { show: valeurs && !a?.sansGrille, lineStyle: { color: couleurs.douce, width: 1 } },
    nameTextStyle: { ...style },
  };
}

/** Axe qui mesure : ses bornes, son échelle et l'écriture de ses repères. */
export function axeDeValeurs(c: Contexte, a: Axe | undefined, champ: Champ | undefined, { depuisZero = true, longueur = 300 }: { depuisZero?: boolean; longueur?: number } = {}) {
  return {
    ...habiller(c, a, true),
    type: a?.log ? ('log' as const) : ('value' as const),
    ...(a?.min !== undefined ? { min: a.min } : {}), ...(a?.max !== undefined ? { max: a.max } : {}),
    scale: !depuisZero,
    splitNumber: Math.min(6, Math.max(2, Math.round(longueur / px(c, 55)))),
    axisLabel: {
      ...habiller(c, a, true).axisLabel,
      formatter: (v: number) => ecrire(c, v, champ, { court: true }),
    },
  };
}

/** Borne ronde d'un axe partagé : elle tombe sur un repère. */
export function borneRonde(v: number): number {
  if (v === 0) return 0;
  const pas = pasRond(Math.abs(v) / 4);
  return Math.sign(v) * Number((Math.ceil(Math.abs(v) / pas - 1e-9) * pas).toPrecision(12));
}

/**
 * Étiquettes d'un axe de noms : à plat si elles tiennent, sur plusieurs lignes si
 * leurs mots tiennent, penchées sinon. Un nom ne se coupe jamais en plein milieu.
 */
export function ranger(c: Contexte, noms: readonly string[], bande: number) {
  const taille = px(c, 12);
  const vus = noms.slice(0, 200);
  const [entier, mot] = [Math.max(0, ...vus.map((n) => largeurDe(n, taille))), Math.max(0, ...vus.flatMap((n) => n.split(/[\s-]+/)).map((n) => largeurDe(n, taille)))];
  // Chaque nom tient dans sa case : ECharts, plus prudent, en masquerait un sur deux
  if (entier <= bande * 0.94) return { interval: 0 as const, rotate: 0, hideOverlap: false };
  if (mot <= bande * 0.94 && entier <= bande * 2.6) return { interval: 0 as const, rotate: 0, width: bande * 0.96, overflow: 'break' as const, hideOverlap: false };
  return { interval: bande >= px(c, 13) ? (0 as const) : ('auto' as const), rotate: 38, width: Math.min(entier + px(c, 6), c.h * 0.36, px(c, 150)), overflow: 'truncate' as const };
}

/** Répartit des petits multiples sur la place disponible, sans les écraser. */
export function disposer(c: Contexte, n: number, m: Marges): { cases: { x: number; y: number; l: number; h: number }[]; hauteur: number } {
  if (n <= 1) return { cases: [{ x: m.gauche, y: m.haut, l: c.l - m.gauche - m.droite, h: c.h - m.haut - m.bas }], hauteur: c.h };
  const [l, h] = [c.l - m.gauche - m.droite, c.h - m.haut - m.bas];
  const parRangee = Math.max(1, Math.min(n, formatDe(c).parRangee ?? Math.min(Math.floor(l / px(c, 170)) || 1, Math.max(1, Math.round(Math.sqrt((n * l) / h / 1.5))))));
  const rangees = Math.ceil(n / parRangee);
  const [ecart, titre] = [px(c, 14), px(c, 20)];
  const haut = Math.max(px(c, 118), (h - ecart * (rangees - 1)) / rangees);
  const large = (l - ecart * (parRangee - 1)) / parRangee;
  return {
    cases: Array.from({ length: n }, (_, k) => ({
      x: m.gauche + (k % parRangee) * (large + ecart), y: m.haut + Math.floor(k / parRangee) * (haut + ecart) + titre, l: large, h: haut - titre,
    })),
    hauteur: m.haut + m.bas + rangees * haut + ecart * (rangees - 1),
  };
}

export const titreDeCase = (c: Contexte, texte: string, x: number, y: number, l: number) => ({
  text: texte, left: x, top: y - px(c, 20), textStyle: { fontSize: px(c, 13), fontWeight: 600 as const, color: c.couleurs.texte, fontFamily: POLICE, width: l, overflow: 'truncate' as const },
  padding: 0,
});

/** Nom de la mesure principale, à écrire au bout de l'axe quand rien d'autre ne la nomme. */
export const nomPrincipal = (c: Contexte): string => {
  const y = premierChamp(c.g, 'y');
  const s = c.d.mesures.find((m) => m.role === 'y');
  return y && s ? nomDe(c, s) : '';
};
