/**
 * L'arbre d'une requête. Les blocs, le wireframe et l'éditeur de code en sont
 * trois vues : chacun le lit, le modifie et le rend aux deux autres.
 */

export interface Position {
  debut: number;
  fin: number;
}

interface Noeud {
  /** Emplacement dans le texte d'origine. Absent quand l'arbre vient des blocs. */
  pos?: Position;
  /** Identifiant du bloc correspondant, quand l'arbre vient des blocs. */
  bloc?: string;
}

/** Une clause garde les commentaires écrits juste avant elle ou à l'intérieur. */
interface Clause extends Noeud {
  notes?: string[];
}

// ------------------------------------------------------------------ expressions

export interface Colonne extends Noeud {
  type: 'colonne';
  schema: string | null;
  table: string | null;
  nom: string;
}

export interface Etoile extends Noeud {
  type: 'etoile';
  table: string | null;
}

export interface Nombre extends Noeud {
  type: 'nombre';
  texte: string;
}

export interface Texte extends Noeud {
  type: 'texte';
  valeur: string;
}

export const CONSTANTES = ['NULL', 'TRUE', 'FALSE', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP'] as const;

export interface Constante extends Noeud {
  type: 'constante';
  valeur: (typeof CONSTANTES)[number];
}

/** Suite de AND ou de OR, à plat : `a AND b AND c` a trois termes. */
export interface Logique extends Noeud {
  type: 'logique';
  operateur: 'AND' | 'OR';
  termes: Expression[];
}

export interface Binaire extends Noeud {
  type: 'binaire';
  operateur: string;
  gauche: Expression;
  droite: Expression;
}

export interface Unaire extends Noeud {
  type: 'unaire';
  operateur: 'NOT' | '-' | '+' | '~';
  expression: Expression;
}

export interface Fenetre {
  partition: Expression[];
  tri: ElementTri[];
  /** Cadre (`ROWS BETWEEN …`), gardé tel quel. */
  cadre: string | null;
}

export interface Fonction extends Noeud {
  type: 'fonction';
  nom: string;
  distinct: boolean;
  arguments: Expression[];
  filtre: Expression | null;
  fenetre: Fenetre | null;
}

export interface Cas extends Noeud {
  type: 'cas';
  base: Expression | null;
  branches: { quand: Expression; alors: Expression }[];
  sinon: Expression | null;
}

export interface DansListe extends Noeud {
  type: 'dans_liste';
  expression: Expression;
  negation: boolean;
  liste: Expression[];
}

export interface DansRequete extends Noeud {
  type: 'dans_requete';
  expression: Expression;
  negation: boolean;
  requete: Requete;
}

export interface Entre extends Noeud {
  type: 'entre';
  expression: Expression;
  negation: boolean;
  min: Expression;
  max: Expression;
}

export interface EstNul extends Noeud {
  type: 'est_nul';
  expression: Expression;
  negation: boolean;
}

export interface Existe extends Noeud {
  type: 'existe';
  requete: Requete;
}

export interface SousRequete extends Noeud {
  type: 'sous_requete';
  requete: Requete;
}

export interface Conversion extends Noeud {
  type: 'conversion';
  expression: Expression;
  typeSql: string;
}

/** Morceau de SQL valide que les vues ne savent pas détailler. */
export interface ExpressionLibre extends Noeud {
  type: 'libre';
  texte: string;
}

export type Expression =
  | Colonne | Etoile | Nombre | Texte | Constante | Logique | Binaire | Unaire | Fonction | Cas
  | DansListe | DansRequete | Entre | EstNul | Existe | SousRequete | Conversion | ExpressionLibre;

// ------------------------------------------------------------------ requêtes

export interface ColonneSortie extends Noeud {
  type: 'sortie';
  expression: Expression;
  alias: string | null;
}

export interface TableNommee extends Noeud {
  type: 'table';
  schema: string | null;
  nom: string;
  alias: string | null;
}

export interface TableRequete extends Noeud {
  type: 'table_requete';
  requete: Requete;
  alias: string | null;
}

export interface TableLibre extends Noeud {
  type: 'table_libre';
  texte: string;
  alias: string | null;
}

export type Table = TableNommee | TableRequete | TableLibre;

export const GENRES_JOINTURE = ['INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS'] as const;
export type GenreJointure = (typeof GENRES_JOINTURE)[number];

export interface Jointure extends Clause {
  type: 'jointure';
  genre: GenreJointure;
  naturelle: boolean;
  table: Table;
  condition: Expression | null;
  /** Colonnes de USING. */
  communes: string[];
}

export interface ElementTri extends Noeud {
  type: 'tri';
  expression: Expression;
  sens: 'ASC' | 'DESC' | null;
  nuls: 'FIRST' | 'LAST' | null;
}

export interface Cte extends Clause {
  type: 'cte';
  nom: string;
  colonnes: string[];
  /** Indication propre à PostgreSQL. */
  option: 'MATERIALIZED' | 'NOT MATERIALIZED' | null;
  requete: Requete;
}

export const LIENS = ['UNION', 'UNION ALL', 'INTERSECT', 'INTERSECT ALL', 'EXCEPT', 'EXCEPT ALL'] as const;
export type Lien = (typeof LIENS)[number];

/** Clauses qui n'ont pas de nœud à elles : on garde ici leurs commentaires et leur emplacement. */
export type NomClause = 'colonnes' | 'source' | 'filtre' | 'groupes' | 'filtreGroupe' | 'tri' | 'limite' | 'affectations';

interface AvecClauses extends Clause {
  notesDe?: Partial<Record<NomClause, string[]>>;
  posDe?: Partial<Record<NomClause, Position>>;
  blocDe?: Partial<Record<NomClause, string>>;
}

export interface Selection extends AvecClauses {
  type: 'selection';
  /** Ce qui la relie à la précédente. Vaut null pour la première. */
  lien: Lien | null;
  distinct: boolean;
  colonnes: ColonneSortie[];
  source: Table | null;
  jointures: Jointure[];
  filtre: Expression | null;
  groupes: Expression[];
  filtreGroupe: Expression | null;
  /** Texte de la clause WINDOW, gardé tel quel. */
  fenetres: string | null;
}

export interface Requete extends AvecClauses {
  type: 'requete';
  recursif: boolean;
  ctes: Cte[];
  selections: Selection[];
  tri: ElementTri[];
  limite: Expression | null;
  decalage: Expression | null;
  /** Fin de requête gardée telle quelle (`FOR UPDATE`, `FETCH FIRST …`). */
  fin: string | null;
}

// ------------------------------------------------------------------ écriture

export interface Insertion extends Clause {
  type: 'insertion';
  /** `OR IGNORE`, `OR REPLACE`… propres à SQLite. */
  conflit: string | null;
  table: TableNommee;
  colonnes: string[];
  lignes: Expression[][];
  requete: Requete | null;
  /** `ON CONFLICT …` et `RETURNING …`, gardés tels quels. */
  fin: string | null;
}

export interface Affectation extends Noeud {
  type: 'affectation';
  colonne: string;
  valeur: Expression;
}

export interface MiseAJour extends AvecClauses {
  type: 'mise_a_jour';
  table: TableNommee;
  affectations: Affectation[];
  filtre: Expression | null;
  fin: string | null;
}

export interface Suppression extends AvecClauses {
  type: 'suppression';
  table: TableNommee;
  filtre: Expression | null;
  fin: string | null;
}

/** Instruction que les vues affichent en un seul bloc de texte. */
export interface InstructionLibre extends Clause {
  type: 'instruction_libre';
  texte: string;
}

export interface InstructionRequete extends Clause {
  type: 'lecture';
  requete: Requete;
}

export type Instruction = InstructionRequete | Insertion | MiseAJour | Suppression | InstructionLibre;

// ------------------------------------------------------------------ constructeurs

export const colonne = (nom: string, table: string | null = null): Colonne => ({ type: 'colonne', schema: null, table, nom });
export const etoile = (table: string | null = null): Etoile => ({ type: 'etoile', table });
export const nombre = (n: number | string): Nombre => ({ type: 'nombre', texte: String(n) });
export const texte = (valeur: string): Texte => ({ type: 'texte', valeur });
export const libre = (t: string): ExpressionLibre => ({ type: 'libre', texte: t });
export const binaire = (gauche: Expression, operateur: string, droite: Expression): Binaire => ({ type: 'binaire', operateur, gauche, droite });
export const fonction = (nom: string, ...args: Expression[]): Fonction => ({
  type: 'fonction', nom, distinct: false, arguments: args, filtre: null, fenetre: null,
});
export const sortie = (expression: Expression, alias: string | null = null): ColonneSortie => ({ type: 'sortie', expression, alias });
export const table = (nom: string, alias: string | null = null, schema: string | null = null): TableNommee => ({ type: 'table', schema, nom, alias });

export function selection(partielle: Partial<Selection> = {}): Selection {
  return {
    type: 'selection', lien: null, distinct: false, colonnes: [], source: null, jointures: [],
    filtre: null, groupes: [], filtreGroupe: null, fenetres: null, ...partielle,
  };
}

export function requete(partielle: Partial<Requete> = {}): Requete {
  return {
    type: 'requete', recursif: false, ctes: [], selections: [selection()], tri: [], limite: null,
    decalage: null, fin: null, ...partielle,
  };
}

/** Copie un arbre en profondeur. */
export function copier<T>(n: T): T {
  if (Array.isArray(n)) return n.map(copier) as T;
  if (n === null || typeof n !== 'object') return n;
  return Object.fromEntries(Object.entries(n).map(([cle, v]) => [cle, copier(v)])) as T;
}
