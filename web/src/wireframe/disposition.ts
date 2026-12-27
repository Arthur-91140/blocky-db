/**
 * Place les étapes d'elle-même, selon la forme du panneau :
 * - large, elles se suivent de gauche à droite, comme sur la maquette ;
 * - étroit, elles descendent en colonnes à côté des tables.
 */

import type { Etape, Plan } from '@blocky-db/sql';

export interface Place {
  x: number;
  y: number;
}

export interface Taille {
  largeur: number;
  hauteur: number;
}

export const LARGEUR_TABLE = 190;
export const LARGEUR_ETAPE = 190;
const MARGE = 24;
const ECART = 40;
const DESCENTE = 26;
/** En dessous de cette échelle, le texte ne se lit plus bien. */
const LISIBLE = 0.85;

type Places = Record<string, Place>;
type Mesure = (e: Etape) => Taille;

const parties = (etapes: Etape[], n: number) => {
  const miennes = etapes.filter((e) => e.selection === n);
  return {
    tables: miennes.filter((e) => e.genre === 'table'),
    jointures: miennes.filter((e) => e.genre === 'jointure'),
    suite: miennes.filter((e) => ['filtre', 'groupes', 'filtreGroupe', 'colonnes'].includes(e.genre)),
  };
};

/** Une ligne par sélection ; tri et limite descendent sous la dernière étape. */
function enLigne(etapes: Etape[], taille: Mesure, nombre: number): Places {
  const places: Places = {};
  const poser = (e: Etape, x: number, y: number) => {
    places[e.id] = { x, y };
    return { x: x + taille(e).largeur, y: y + taille(e).hauteur };
  };
  let haut = MARGE;
  let droite = MARGE;
  let derniere: Etape | null = null;

  for (let n = 0; n < nombre; n++) {
    const { tables, jointures, suite } = parties(etapes, n);
    const [source, ...autres] = tables;
    let x = MARGE;
    let bas = haut;
    if (source) {
      const coin = poser(source, x, haut);
      bas = coin.y;
      // La première table jointe se range sous la table de départ
      if (autres[0]) bas = poser(autres[0], x, coin.y + MARGE).y;
      x = coin.x + ECART + 18;
    }
    const rang = jointures.length ? haut + 66 : haut + 18;
    jointures.forEach((j, k) => {
      const coin = poser(j, x, rang);
      // Les suivantes, sous la jointure qui précède la leur
      const suivante = autres[k + 1];
      bas = Math.max(bas, coin.y, suivante ? poser(suivante, x, coin.y + 46).y : 0);
      x = Math.max(coin.x, suivante ? x + taille(suivante).largeur : 0) + ECART;
    });
    for (const e of suite) {
      const coin = poser(e, x, rang);
      bas = Math.max(bas, coin.y);
      x = coin.x + ECART;
      derniere = e;
    }
    droite = Math.max(droite, x);
    haut = bas + 56;
  }
  return finir(etapes, taille, places, droite, derniere);
}

/** Les tables à gauche, les étapes en colonnes de haut en bas. */
function enColonnes(etapes: Etape[], taille: Mesure, nombre: number, hauteur: number): Places {
  const places: Places = {};
  let haut = MARGE;
  let droite = MARGE;
  let derniere: Etape | null = null;

  for (let n = 0; n < nombre; n++) {
    const { tables, jointures, suite } = parties(etapes, n);
    let y = haut;
    for (const e of tables) {
      places[e.id] = { x: MARGE, y };
      y += taille(e).hauteur + 20;
    }
    const plafond = Math.max(hauteur, y - 20 - haut);
    let bas = y;
    let x = tables.length ? MARGE + LARGEUR_TABLE + 58 : MARGE;
    y = haut;
    const file = [...jointures, ...suite, ...(nombre === 1 ? etapes.filter((e) => e.genre === 'tri' || e.genre === 'limite') : [])];
    for (const e of file) {
      if (y > haut && y + taille(e).hauteur > haut + plafond) {
        x += LARGEUR_ETAPE + ECART;
        y = haut;
      }
      places[e.id] = { x, y };
      y += taille(e).hauteur + DESCENTE;
      bas = Math.max(bas, y);
      derniere = e;
    }
    droite = Math.max(droite, x + LARGEUR_ETAPE + ECART);
    haut = bas + 30;
  }
  return finir(etapes, taille, places, droite, derniere);
}

/** Pose ce qui vient après toutes les sélections : réunions, tri et limite. */
function finir(etapes: Etape[], taille: Mesure, places: Places, droite: number, derniere: Etape | null): Places {
  let x = droite;
  // UNION réunit les branches à droite, à mi-hauteur
  for (const l of etapes.filter((e) => e.genre === 'lien')) {
    const branches = etapes.filter((e) => e.genre === 'colonnes' && e.selection <= l.selection).map((e) => places[e.id]!.y);
    places[l.id] = { x, y: (Math.min(...branches) + Math.max(...branches)) / 2 };
    x += taille(l).largeur + ECART;
    derniere = l;
  }
  for (const e of etapes.filter((k) => (k.genre === 'tri' || k.genre === 'limite') && !places[k.id])) {
    const p = derniere ? places[derniere.id]! : { x: MARGE, y: MARGE };
    places[e.id] = { x: p.x, y: p.y + (derniere ? taille(derniere).hauteur + DESCENTE : 0) };
    derniere = e;
  }
  return places;
}

export function disposer({ etapes }: Plan, taille: Mesure, cadre: Taille): { places: Places; enColonnes: boolean } {
  const nombre = Math.max(0, ...etapes.map((e) => e.selection)) + 1;
  const ligne = enLigne(etapes, taille, nombre);
  const largeur = Math.max(0, ...etapes.map((e) => ligne[e.id]!.x + taille(e).largeur)) + MARGE;
  if (largeur * LISIBLE <= cadre.largeur) return { places: ligne, enColonnes: false };
  return { places: enColonnes(etapes, taille, nombre, cadre.hauteur / LISIBLE - 2 * MARGE), enColonnes: true };
}

/**
 * Cadrage qui montre un plan entier, sans l'agrandir au-delà du zoom de l'affichage.
 * La marge est celle que `disposer` réserve à la plus petite échelle. React Flow la lit en pixels.
 */
export const planEntier = (zoom: number) => ({ padding: MARGE * LISIBLE * zoom, maxZoom: zoom });

/** Le fil descend-il d'une étape à celle du dessous, plutôt que d'aller à droite ? */
export function descend(de: Place, vers: Place): boolean {
  return Math.abs(de.x - vers.x) < 70 && vers.y > de.y + 30;
}
