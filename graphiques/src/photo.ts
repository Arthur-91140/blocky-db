/** Données figées au moment d'un partage. Ce qui n'a pas la forme attendue disparaît. */

import { CALCULS, PAS, ROLES, lireChamp } from './description.ts';
import type { Densite, Donnees, Tranche } from './donnees.ts';
import { booleen, entier, estObjet, liste, nombre, objet, parNom, parmi, texte } from './lecture.ts';
import type { Lecteur } from './lecture.ts';
import type { Filtre, Sortie } from './requetes.ts';
import type { Cellule, ResultatLu, Valeur } from './valeurs.ts';

/** Ce qu'une tuile ou une requête montrait : les valeurs de son graphique, ou les lignes de son tableau. */
export type Photo = { donnees: Donnees } | { resultat: ResultatLu };

/** Photo du résultat d'une requête. */
export interface PhotoDeRequete {
  quand: number;
  contenu: Photo;
}

/** Photo de tout un dashboard, avec les choix qui étaient faits. */
export interface PhotoDeDashboard {
  quand: number;
  /** Par repère de tuile. Une tuile absente n'avait rien à montrer. */
  tuiles: Record<string, Photo>;
  valeurs: Record<string, Valeur[]>;
  choix: { tuile: string; filtres: Filtre[] }[];
}

const LIGNES_MAX = 200_000;
const COLONNES_MAX = 300;

/** Une case garde toujours sa place dans la ligne : illisible, elle devient vide. */
const valeur: Lecteur<Valeur> = (x) => texte(4000)(x) ?? nombre()(x) ?? booleen(x) ?? null;
const lignes = liste(liste(valeur, COLONNES_MAX), LIGNES_MAX);

const cellule: Lecteur<Cellule> = (x) => {
  if (!estObjet(x)) return valeur(x);
  if (typeof x.entier === 'string' && /^-?\d{1,40}$/.test(x.entier)) return { entier: x.entier };
  if (typeof x.texte === 'string') return { texte: x.texte.slice(0, 4000), longueur: entier(0, 1e12)(x.longueur) ?? 0 };
  if (typeof x.debut === 'string') return { octets: entier(0, 1e12)(x.octets) ?? 0, debut: x.debut.slice(0, 200) };
  return null;
};

/** Suite de nombres d'une longueur fixe, vides permis ou non. */
const suite = <T extends (number | null)[]>(n: number, vides: boolean): Lecteur<T> => (x) =>
  Array.isArray(x) && x.length === n && x.every((v) => (typeof v === 'number' && Number.isFinite(v)) || (vides && v === null)) ? (x as T) : undefined;

const lireSortie = objet<Sortie>(
  { role: parmi(ROLES), champ: lireChamp, genre: parmi(['nombre', 'date', 'texte', 'booleen', 'autre']), forme: parmi(['mois', 'jour', 'instant']), calcul: parmi(CALCULS) },
  ['role', 'champ', 'genre'],
);

const lireTranche = objet<Tranche>(
  { separent: liste(valeur, 10), de: nombre(), a: nombre(), n: entier(0, Number.MAX_SAFE_INTEGER), valeurs: liste(suite<[number | null, number | null, number | null]>(3, true), 100) },
  ['separent', 'de', 'a', 'n', 'valeurs'],
);

const lireDensite = objet<Densite>({ cases: liste(suite<[number, number, number]>(3, false), LIGNES_MAX), x: suite<[number, number]>(2, false), y: suite<[number, number]>(2, false) }, ['cases', 'x', 'y']);

const lireDonnees: Lecteur<Donnees> = (x) => {
  const d = objet<Donnees>(
    {
      dimensions: liste(lireSortie, 20), mesures: liste(lireSortie, 60), regroupe: booleen, lignes, precision: parmi(['exacte', 'resumee', 'partielle']),
      representees: entier(0, Number.MAX_SAFE_INTEGER), rangs: liste(entier(0, Number.MAX_SAFE_INTEGER), LIGNES_MAX), largeur: nombre(), ecartes: lignes, resume: liste(lireTranche, LIGNES_MAX), densite: lireDensite,
      // Les requêtes envoyées à la base ne regardent pas celui qui reçoit la photo
      requetes: () => [],
    },
    ['dimensions', 'mesures', 'lignes', 'precision'],
  )(x);
  return d && { ...d, regroupe: d.regroupe ?? false, representees: d.representees ?? d.lignes.length, requetes: [] };
};

const lireResultat: Lecteur<ResultatLu> = (x) => {
  const r = objet<ResultatLu>(
    { colonnes: liste(objet<{ nom: string; type: string }>({ nom: texte(200), type: texte(80) }, ['nom', 'type']), COLONNES_MAX), lignes: liste(liste(cellule, COLONNES_MAX), LIGNES_MAX), tronque: booleen },
    ['colonnes', 'lignes'],
  )(x);
  return r && { ...r, tronque: r.tronque ?? false };
};

const lirePhoto: Lecteur<Photo> = (x) => {
  if (!estObjet(x)) return undefined;
  const donnees = lireDonnees(x.donnees);
  if (donnees) return { donnees };
  const resultat = lireResultat(x.resultat);
  return resultat && { resultat };
};

const quand = entier(0, Number.MAX_SAFE_INTEGER);

export function lirePhotoDeRequete(x: unknown): PhotoDeRequete | null {
  return objet<PhotoDeRequete>({ quand, contenu: lirePhoto }, ['quand', 'contenu'])(x) ?? null;
}

const lireFiltre = objet<Filtre>({ colonne: texte(200), pas: parmi(PAS), tranche: nombre(), valeurs: liste(valeur, 1000), sauf: booleen }, ['colonne', 'valeurs']);

const lireChoix = objet<PhotoDeDashboard['choix'][number]>({ tuile: texte(40), filtres: liste(lireFiltre, 10) }, ['tuile', 'filtres']);

export function lirePhotoDeDashboard(x: unknown): PhotoDeDashboard | null {
  const p = objet<PhotoDeDashboard>({ quand, tuiles: parNom(lirePhoto, 60), valeurs: parNom(liste(valeur, 200), 20), choix: liste(lireChoix, 60) }, ['quand', 'tuiles'])(x);
  return p ? { ...p, valeurs: p.valeurs ?? {}, choix: p.choix ?? [] } : null;
}
