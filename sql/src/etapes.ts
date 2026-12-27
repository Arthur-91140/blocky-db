/**
 * Décompose une requête en étapes, dans l'ordre où le moteur la comprend :
 * tables, jointures, filtre, regroupement, colonnes, tri, limite.
 * Le wireframe dessine ce plan, et sait demander les données à chaque étape.
 */

import type { Expression, Fonction, Jointure, Requete, Selection, Table } from './arbre.ts';
import { copier, sortie } from './arbre.ts';
import { parcourirExpressions } from './analyse.ts';
import { FONCTIONS_FENETRE, estAgregat } from './dialecte.ts';
import type { Dialecte } from './dialecte.ts';
import { ecrireExpression, ecrireRequete } from './ecriture.ts';

export type GenreEtape =
  | 'table' | 'jointure' | 'filtre' | 'groupes' | 'filtreGroupe' | 'colonnes' | 'lien' | 'tri' | 'limite';

export interface Etape {
  /** Stable d'une modification à l'autre, pour garder la place du nœud à l'écran. */
  id: string;
  genre: GenreEtape;
  /** Rang de la sélection concernée. */
  selection: number;
  /** Rang de la jointure, pour une jointure ou la table qu'elle amène. -1 pour la table de FROM. */
  jointure: number;
}

export interface Fil {
  id: string;
  de: string;
  vers: string;
  /** Entrée du nœud d'arrivée : une jointure et un UNION en ont deux. */
  entree: 'a' | 'b';
  /** Colonne d'où part le fil, quand il sort d'une table. */
  colonne: string | null;
}

export interface Plan {
  etapes: Etape[];
  fils: Fil[];
}

export function nomDeTable(t: Table): string {
  return t.alias ?? (t.type === 'table' ? t.nom : '');
}

/** Égalités `a.x = b.y` d'une condition de jointure. */
function egalites(e: Expression | null): { table: string; colonne: string }[][] {
  if (!e) return [];
  if (e.type === 'logique' && e.operateur === 'AND') return e.termes.flatMap(egalites);
  if (e.type === 'binaire' && e.operateur === '=' && e.gauche.type === 'colonne' && e.droite.type === 'colonne') {
    const cote = (c: typeof e.gauche) => (c.type === 'colonne' ? { table: c.table ?? '', colonne: c.nom } : { table: '', colonne: '' });
    return [[cote(e.gauche), cote(e.droite)]];
  }
  return [];
}

/** Colonne par laquelle une table participe à une jointure. */
function colonneLiee(j: Jointure, table: string): string | null {
  if (j.communes[0]) return j.communes[0];
  for (const paire of egalites(j.condition)) {
    const cote = paire.find((c) => c.table === table);
    if (cote) return cote.colonne;
  }
  return null;
}

export function planDe(r: Requete): Plan {
  const etapes: Etape[] = [];
  const fils: Fil[] = [];
  const poser = (id: string, genre: GenreEtape, selection: number, jointure = -1) => {
    // Une table citée deux fois sans alias donnerait deux nœuds de même nom
    let unique = id;
    for (let k = 2; etapes.some((e) => e.id === unique); k++) unique = `${id}~${k}`;
    etapes.push({ id: unique, genre, selection, jointure });
    return unique;
  };
  const tirer = (de: string, vers: string, entree: 'a' | 'b' = 'a', colonne: string | null = null) => {
    fils.push({ id: `${de}>${vers}:${entree}`, de, vers, entree, colonne });
  };

  let resultat = '';
  r.selections.forEach((s, n) => {
    let courant = '';
    const avancer = (genre: GenreEtape) => {
      const id = poser(`${n}:${genre}`, genre, n);
      if (courant) tirer(courant, id);
      courant = id;
    };
    if (s.source) {
      courant = poser(`${n}:table:${nomDeTable(s.source)}`, 'table', n);
      s.jointures.forEach((j, k) => {
        const nom = nomDeTable(j.table);
        const table = poser(`${n}:table:${nom}`, 'table', n, k);
        const noeud = poser(`${n}:jointure:${nom}`, 'jointure', n, k);
        tirer(courant, noeud, 'a', k === 0 ? colonneLiee(j, nomDeTable(s.source!)) : null);
        tirer(table, noeud, 'b', colonneLiee(j, nom));
        courant = noeud;
      });
    }
    if (s.filtre) avancer('filtre');
    if (s.groupes.length) avancer('groupes');
    if (s.filtreGroupe) avancer('filtreGroupe');
    avancer('colonnes');
    if (n > 0) {
      const id = poser(`lien:${n}`, 'lien', n);
      tirer(resultat, id, 'a');
      tirer(courant, id, 'b');
      courant = id;
    }
    resultat = courant;
  });
  const derniere = r.selections.length - 1;
  for (const [genre, present] of [['tri', r.tri.length > 0], ['limite', !!(r.limite || r.decalage)]] as const) {
    if (!present) continue;
    const id = poser(genre, genre, derniere);
    tirer(resultat, id);
    resultat = id;
  }
  return { etapes, fils };
}

const estAgregation = (e: Expression): e is Fonction =>
  e.type === 'fonction' && !e.fenetre && estAgregat(e.nom) && !FONCTIONS_FENETRE.includes(e.nom);

/** Fonctions d'agrégation employées dans la requête, chacune une seule fois. */
export function agregationsDe(r: Requete, s: Selection, dialecte: Dialecte): Fonction[] {
  const vues = new Map<string, Fonction>();
  parcourirExpressions([s.colonnes, s.filtreGroupe, r.selections.length === 1 ? r.tri : []], (e) => {
    if (estAgregation(e)) {
      vues.set(ecrireExpression(copier(e), dialecte), e);
      return false;
    }
  });
  return [...vues.values()];
}

/** Requête qui donne les lignes à la sortie d'une étape. */
export function requeteALEtape(origine: Requete, etape: Etape, dialecte: Dialecte): Requete {
  const r = copier(origine);
  const s = r.selections[etape.selection]!;
  const seule = (selection: Selection): Requete => ({
    ...r, selections: [{ ...selection, lien: null }], tri: [], limite: null, decalage: null, fin: null,
  });
  const tout = [sortie({ type: 'etoile', table: null })];
  const nue: Selection = { ...s, distinct: false, colonnes: tout, filtre: null, groupes: [], filtreGroupe: null, fenetres: null };

  switch (etape.genre) {
    case 'table':
      return seule({ ...nue, source: etape.jointure < 0 ? s.source : s.jointures[etape.jointure]!.table, jointures: [] });
    case 'jointure':
      return seule({ ...nue, jointures: s.jointures.slice(0, etape.jointure + 1) });
    case 'filtre':
      return seule({ ...nue, filtre: s.filtre });
    case 'groupes':
    case 'filtreGroupe': {
      const colonnes = [...s.groupes, ...agregationsDe(origine, origine.selections[etape.selection]!, dialecte)].map((e) => sortie(copier(e)));
      return seule({ ...s, distinct: false, colonnes, filtreGroupe: etape.genre === 'groupes' ? null : s.filtreGroupe, fenetres: null });
    }
    case 'colonnes':
      return seule(s);
    case 'lien':
      return { ...r, selections: r.selections.slice(0, etape.selection + 1), tri: [], limite: null, decalage: null, fin: null };
    case 'tri':
      return { ...r, limite: null, decalage: null, fin: null };
    case 'limite':
      return r;
  }
}

/** SQL à exécuter pour montrer les données d'une étape, et pour les compter. */
export function apercuDeLEtape(r: Requete, etape: Etape, dialecte: Dialecte): { lignes: string; compte: string } {
  const lignes = ecrireRequete(requeteALEtape(r, etape, dialecte), dialecte);
  return { lignes, compte: `SELECT COUNT(*) FROM (\n${lignes}\n) AS etape` };
}
