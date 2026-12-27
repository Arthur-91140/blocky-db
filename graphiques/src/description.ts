/**
 * La description d'un graphique : ce qu'on garde, qu'on partage et que l'IA propose.
 * Elle cite des colonnes par leur nom et ne contient aucune donnée.
 */

import { booleen, entier, estObjet, liste, nombre, objet, parNom, parmi, texte } from './lecture.ts';
import type { Lecteur } from './lecture.ts';

export const TYPES = [
  'barres', 'lignes', 'aires', 'secteurs', 'nuage',
  'chiffre', 'jauge', 'radar', 'calendrier', 'chandeliers',
  'histogramme', 'boites', 'chaleur', 'bulles',
  'treemap', 'sunburst', 'sankey', 'entonnoir', 'reseau',
  'pays', 'points',
] as const;
export type Type = (typeof TYPES)[number];

export const FAMILLES = {
  courants: ['barres', 'lignes', 'aires', 'secteurs', 'nuage'],
  suivi: ['chiffre', 'jauge', 'radar', 'calendrier', 'chandeliers'],
  statistiques: ['histogramme', 'boites', 'chaleur', 'bulles'],
  hierarchies: ['treemap', 'sunburst', 'sankey', 'entonnoir', 'reseau'],
  cartes: ['pays', 'points'],
} as const satisfies Record<string, readonly Type[]>;
export type Famille = keyof typeof FAMILLES;

/** Façons de résumer plusieurs lignes en une valeur. */
export const CALCULS = ['compte', 'distincts', 'somme', 'moyenne', 'mediane', 'min', 'max', 'ecart_type'] as const;
export type Calcul = (typeof CALCULS)[number];

/** Périodes qui se suivent, de la plus longue à la plus courte. */
export const PERIODES = ['annee', 'trimestre', 'mois', 'semaine', 'jour', 'heure', 'minute'] as const;
/** Positions qui reviennent : tous les lundis ensemble, toutes les fins de journée ensemble. */
export const CYCLES = ['mois_annee', 'jour_semaine', 'heure_jour'] as const;
export const PAS = [...PERIODES, ...CYCLES] as const;
export type Periode = (typeof PERIODES)[number];
export type Cycle = (typeof CYCLES)[number];
export type Pas = (typeof PAS)[number];

export const estCycle = (p: Pas | undefined): p is Cycle => (CYCLES as readonly (Pas | undefined)[]).includes(p);

/** Désigne la ligne entière, qu'on ne peut que compter. */
export const LIGNE = '*';

/** Une colonne du résultat, posée dans un emplacement du graphique. */
export interface Champ {
  colonne: string;
  /** Absent : la valeur telle quelle, une par ligne. */
  calcul?: Calcul;
  /** Regroupe une date. Absent : la date telle quelle. */
  pas?: Pas;
  /** Regroupe des nombres par tranches de cette largeur. */
  tranche?: number;
  /** Remplace le nom de la colonne à l'affichage. */
  nom?: string;
  /** Tracé propre à cette valeur, quand il diffère du reste du graphique. */
  trace?: 'barres' | 'ligne' | 'aire';
  /** Mesurée sur le second axe vertical. */
  droite?: boolean;
}

export const ROLES = ['x', 'y', 'serie', 'vers', 'taille', 'detail', 'multiples', 'latitude', 'longitude', 'infobulle'] as const;
export type Role = (typeof ROLES)[number];

export interface Emplacement {
  role: Role;
  /** `dimension` sépare, `mesure` additionne ou compte, `nombre` prend les valeurs une à une. */
  accepte: 'dimension' | 'date' | 'mesure' | 'nombre';
  min: number;
  max: number;
}

const place = (role: Role, accepte: Emplacement['accepte'], min: number, max: number): Emplacement => ({ role, accepte, min, max });
const MULTIPLES = place('multiples', 'dimension', 0, 1);
const INFOBULLE = place('infobulle', 'mesure', 0, 4);
const COURBES = [place('x', 'dimension', 1, 4), place('y', 'mesure', 1, 8), place('serie', 'dimension', 0, 1), MULTIPLES, INFOBULLE];
const PARTS = [place('x', 'dimension', 1, 4), place('y', 'mesure', 1, 1), INFOBULLE];
const LIENS = [place('x', 'dimension', 1, 1), place('vers', 'dimension', 1, 1), place('y', 'mesure', 0, 1)];
const nuage = (taille: number) => [
  place('x', 'nombre', 1, 1), place('y', 'nombre', 1, 1), place('taille', 'nombre', taille, 1), place('serie', 'dimension', 0, 1),
  place('detail', 'dimension', 0, 1), MULTIPLES, place('infobulle', 'nombre', 0, 4),
];

/** Ce que chaque type attend, dans l'ordre où on le remplit. */
export const EMPLACEMENTS: Record<Type, readonly Emplacement[]> = {
  barres: COURBES,
  lignes: COURBES,
  aires: COURBES,
  secteurs: [place('x', 'dimension', 1, 4), place('y', 'mesure', 1, 1), MULTIPLES, INFOBULLE],
  nuage: nuage(0),
  bulles: nuage(1),
  chiffre: [place('y', 'mesure', 1, 1), place('x', 'date', 0, 1)],
  jauge: [place('y', 'mesure', 1, 1)],
  radar: [place('x', 'dimension', 1, 1), place('y', 'mesure', 1, 6), place('serie', 'dimension', 0, 1)],
  calendrier: [place('x', 'date', 1, 1), place('y', 'mesure', 1, 1), INFOBULLE],
  chandeliers: [place('x', 'dimension', 1, 1), place('y', 'mesure', 4, 4)],
  histogramme: [place('x', 'nombre', 1, 1), place('serie', 'dimension', 0, 1)],
  boites: [place('x', 'dimension', 0, 1), place('y', 'nombre', 1, 1)],
  chaleur: [place('x', 'dimension', 1, 1), place('serie', 'dimension', 1, 1), place('y', 'mesure', 1, 1), INFOBULLE],
  treemap: PARTS,
  sunburst: PARTS,
  sankey: LIENS,
  reseau: LIENS,
  entonnoir: [place('x', 'dimension', 1, 1), place('y', 'mesure', 1, 1), INFOBULLE],
  pays: [place('x', 'dimension', 1, 1), place('y', 'mesure', 1, 1), INFOBULLE],
  points: [
    place('latitude', 'nombre', 1, 1), place('longitude', 'nombre', 1, 1), place('taille', 'nombre', 0, 1), place('serie', 'dimension', 0, 1),
    place('detail', 'dimension', 0, 1), place('infobulle', 'nombre', 0, 4),
  ],
};

export interface Tri {
  /** `x` : par nom ou par date. `y` : par valeur. `requete` : dans l'ordre de la requête. */
  par: 'x' | 'y' | 'requete';
  sens: 'asc' | 'desc';
}

export interface Limite {
  n: number;
  /** Les plus grandes ou les plus petites valeurs, les premières ou les dernières catégories. */
  garder: 'grandes' | 'petites' | 'premieres' | 'dernieres';
  /** Réunit le reste dans une catégorie « Autres », au lieu de l'écarter. */
  autres: boolean;
}

export interface Axe {
  titre?: string;
  min?: number;
  max?: number;
  log?: boolean;
  cache?: boolean;
  sansGrille?: boolean;
  inverse?: boolean;
}

export const STYLES_NOMBRE = ['auto', 'entier', 'decimal', 'compact', 'pourcent', 'monnaie', 'octets', 'duree'] as const;

export interface FormatNombre {
  style?: (typeof STYLES_NOMBRE)[number];
  decimales?: number;
  /** Code ISO, comme EUR. */
  devise?: string;
  avant?: string;
  apres?: string;
}

/** Mise en forme. Tout est facultatif : ce qui manque prend la valeur la plus lisible. */
export interface Format {
  titre?: string;
  sousTitre?: string;
  /** Barres couchées. Absent : selon la place que prennent les noms. */
  couche?: boolean;
  empilement?: 'cote' | 'empile' | 'pourcent';
  courbe?: 'droite' | 'lisse' | 'escalier';
  /** Marque chaque point d'une ligne. */
  marques?: boolean;
  anneau?: boolean;
  legende?: 'auto' | 'haut' | 'bas' | 'gauche' | 'droite' | 'sans';
  etiquettes?: 'auto' | 'toutes' | 'sans';
  /** Ce qu'on montre là où une période n'a pas de ligne. */
  manques?: 'auto' | 'zero' | 'trou' | 'relie';
  /** Couleur choisie pour une série ou une catégorie, par son nom. */
  couleurs?: Record<string, string>;
  /** Rang de la couleur de départ dans la palette. */
  teinte?: number;
  axeX?: Axe;
  axeY?: Axe;
  axeDroite?: Axe;
  valeurs?: FormatNombre;
  valeursDroite?: FormatNombre;
  dates?: 'auto' | 'courtes' | 'longues' | 'iso';
  /** Nombre de tranches d'un histogramme. */
  classes?: number;
  /** Petits multiples par rangée. */
  parRangee?: number;
  /** Petits multiples : chacun sa propre échelle. */
  echellesLibres?: boolean;
  /** Bornes d'une jauge. */
  de?: number;
  a?: number;
  objectif?: number;
  /** Pour un chiffre clé : ce qu'une hausse veut dire. */
  hausse?: 'bonne' | 'mauvaise' | 'neutre';
  /** Fond d'une carte de points. */
  fond?: 'rues' | 'contours';
}

export const METHODES = ['lineaire', 'exponentielle', 'logarithmique', 'puissance', 'polynome'] as const;
export type Methode = (typeof METHODES)[number];

/** Repères ajoutés par l'analyse. Sans `serie`, ils portent sur chacune. */
export type Repere =
  | { genre: 'valeur'; valeur: number; nom?: string }
  | { genre: 'bande'; de: number; a: number; nom?: string }
  | { genre: 'moyenne' | 'mediane' | 'min' | 'max'; serie?: string }
  | { genre: 'tendance'; methode: Methode; serie?: string }
  | { genre: 'mobile'; fenetre: number; serie?: string }
  | { genre: 'prevision'; pas: number; serie?: string };
export type GenreRepere = Repere['genre'];

export interface Graphique {
  type: Type;
  champs: Partial<Record<Role, Champ[]>>;
  tri?: Tri;
  limite?: Limite;
  format?: Format;
  reperes?: Repere[];
}

export const champsDe = (g: Graphique, role: Role): Champ[] => g.champs[role] ?? [];
export const premierChamp = (g: Graphique, role: Role): Champ | undefined => g.champs[role]?.[0];

/** Emplacement encore vide alors que le type en a besoin. */
export const manqueDe = (g: Graphique): Emplacement | undefined => EMPLACEMENTS[g.type].find((e) => champsDe(g, e.role).length < e.min);

/** Le même graphique, sans les champs que son type n'emploie pas. */
export function champsUtiles(g: Graphique): Graphique {
  const champs: Graphique['champs'] = {};
  for (const { role, max } of EMPLACEMENTS[g.type]) {
    const poses = champsDe(g, role).slice(0, max);
    if (poses.length) champs[role] = poses;
  }
  return { ...g, champs };
}

// ------------------------------------------------------------------ lecture

const NOM = 200;

const lireChampEntier = objet<Champ>(
  { colonne: texte(NOM), calcul: parmi(CALCULS), pas: parmi(PAS), tranche: nombre(1e-9), nom: texte(NOM), trace: parmi(['barres', 'ligne', 'aire']), droite: booleen },
  ['colonne'],
);
/** Une colonne seule se passe d'accolades : les IA écrivent volontiers `"x": "pays"`. */
export const lireChamp: Lecteur<Champ> = (x) => lireChampEntier(typeof x === 'string' ? { colonne: x } : x);

const lireAxe = objet<Axe>({ titre: texte(NOM), min: nombre(), max: nombre(), log: booleen, cache: booleen, sansGrille: booleen, inverse: booleen });

const devise: Lecteur<string> = (x) => (typeof x === 'string' && /^[A-Z]{3}$/.test(x) ? x : undefined);
const couleur: Lecteur<string> = (x) => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : undefined);

const lireNombre = objet<FormatNombre>({ style: parmi(STYLES_NOMBRE), decimales: entier(0, 10), devise, avant: texte(20), apres: texte(20) });

const lireFormat = objet<Format>({
  titre: texte(NOM), sousTitre: texte(400), couche: booleen, empilement: parmi(['cote', 'empile', 'pourcent']), courbe: parmi(['droite', 'lisse', 'escalier']),
  marques: booleen, anneau: booleen, legende: parmi(['auto', 'haut', 'bas', 'gauche', 'droite', 'sans']), etiquettes: parmi(['auto', 'toutes', 'sans']),
  manques: parmi(['auto', 'zero', 'trou', 'relie']), couleurs: parNom(couleur, 200), teinte: entier(0, 11), axeX: lireAxe, axeY: lireAxe, axeDroite: lireAxe,
  valeurs: lireNombre, valeursDroite: lireNombre, dates: parmi(['auto', 'courtes', 'longues', 'iso']), classes: entier(2, 200), parRangee: entier(1, 8),
  echellesLibres: booleen, de: nombre(), a: nombre(), objectif: nombre(), hausse: parmi(['bonne', 'mauvaise', 'neutre']), fond: parmi(['rues', 'contours']),
});

const serie = texte(NOM);
const LECTEURS_REPERE: Record<GenreRepere, Lecteur<Repere>> = {
  valeur: objet<Repere & { genre: 'valeur' }>({ genre: parmi(['valeur']), valeur: nombre(), nom: texte(NOM) }, ['genre', 'valeur']),
  bande: objet<Repere & { genre: 'bande' }>({ genre: parmi(['bande']), de: nombre(), a: nombre(), nom: texte(NOM) }, ['genre', 'de', 'a']),
  moyenne: objet<Repere & { genre: 'moyenne' }>({ genre: parmi(['moyenne']), serie }, ['genre']),
  mediane: objet<Repere & { genre: 'mediane' }>({ genre: parmi(['mediane']), serie }, ['genre']),
  min: objet<Repere & { genre: 'min' }>({ genre: parmi(['min']), serie }, ['genre']),
  max: objet<Repere & { genre: 'max' }>({ genre: parmi(['max']), serie }, ['genre']),
  tendance: objet<Repere & { genre: 'tendance' }>({ genre: parmi(['tendance']), methode: parmi(METHODES), serie }, ['genre', 'methode']),
  mobile: objet<Repere & { genre: 'mobile' }>({ genre: parmi(['mobile']), fenetre: entier(2, 365), serie }, ['genre', 'fenetre']),
  prevision: objet<Repere & { genre: 'prevision' }>({ genre: parmi(['prevision']), pas: entier(1, 365), serie }, ['genre', 'pas']),
};

const lireRepere: Lecteur<Repere> = (x) => {
  const genre = estObjet(x) ? parmi(Object.keys(LECTEURS_REPERE) as GenreRepere[])(x.genre) : undefined;
  return genre && LECTEURS_REPERE[genre](x);
};

const lireChamps: Lecteur<Graphique['champs']> = (x) => {
  if (!estObjet(x)) return undefined;
  const champs: Graphique['champs'] = {};
  for (const role of ROLES) {
    // Un champ seul se passe de crochets : les IA les oublient souvent
    const brut = Array.isArray(x[role]) ? x[role] : x[role] === undefined ? [] : [x[role]];
    const lus = liste(lireChamp, 12)(brut)!;
    if (lus.length) champs[role] = lus;
  }
  return champs;
};

const lire = objet<Graphique>(
  {
    type: parmi(TYPES), champs: lireChamps,
    tri: objet<Tri>({ par: parmi(['x', 'y', 'requete']), sens: parmi(['asc', 'desc']) }, ['par', 'sens']),
    limite: objet<Limite>({ n: entier(1, 1000), garder: parmi(['grandes', 'petites', 'premieres', 'dernieres']), autres: booleen }, ['n', 'garder', 'autres']),
    format: lireFormat, reperes: liste(lireRepere, 20),
  },
  ['type', 'champs'],
);

/** Lit la description d'un graphique. Rend null si elle n'en est pas une. */
export const lireGraphique = (x: unknown): Graphique | null => lire(x) ?? null;
