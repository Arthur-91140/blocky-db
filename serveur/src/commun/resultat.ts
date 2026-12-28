/** Forme commune des résultats, quel que soit le moteur. */

export interface ColonneResultat {
  nom: string;
  /** Table d'origine, quand le moteur la connaît. */
  table: string | null;
  type: string;
}

/**
 * Une valeur prête à partir en JSON. Les cas qui ne passent pas tels quels sont
 * décrits : entier trop grand, texte coupé, données binaires.
 */
export type Cellule =
  | null
  | string
  | number
  | boolean
  | { entier: string }
  | { texte: string; longueur: number }
  | { octets: number; debut: string };

export interface Resultat {
  colonnes: ColonneResultat[];
  lignes: Cellule[][];
  /** Il restait des lignes après le plafond. */
  tronque: boolean;
  /** Lignes ajoutées, modifiées ou supprimées. null pour une lecture. */
  modifiees: number | null;
  /** En millisecondes. */
  duree: number;
  /** Tout ce qui précède, déjà écrit en JSON et comprimé. `lignes` est alors vide. Ne sort jamais du serveur. */
  json?: Uint8Array;
}

export type CodeMoteur =
  /** Le moteur a refusé l'instruction. */
  | 'sql'
  | 'delai'
  /** Le visiteur a arrêté la requête, ou quitté la page. */
  | 'arret'
  | 'memoire'
  | 'taille'
  | 'interdit'
  | 'lecture_seule'
  | 'transaction_ouverte'
  /** Une définition de table ne peut pas être changée ainsi. `raison` dit pourquoi. */
  | 'definition'
  | 'surcharge'
  | 'connexion'
  | 'fichier'
  | 'interne';

export interface DetailMoteur {
  /** Rang de l'instruction fautive dans le script. */
  instruction?: number;
  /** Place de la faute dans l'instruction, en caractères. */
  position?: number;
  /** Code propre au moteur (SQLSTATE pour PostgreSQL). */
  origine?: string;
  complement?: string;
  [cle: string]: unknown;
}

export class ErreurMoteur extends Error {
  readonly code: CodeMoteur;
  readonly detail: DetailMoteur;

  constructor(code: CodeMoteur, message: string, detail: DetailMoteur = {}) {
    super(message);
    this.name = 'ErreurMoteur';
    this.code = code;
    this.detail = detail;
  }
}

const TEXTE_MAX = 2000;

/** Prépare une valeur pour l'affichage, et dit combien d'octets elle pèse à peu près. */
export function enCellule(v: unknown, texteMax = TEXTE_MAX): { cellule: Cellule; poids: number } {
  if (v === null || v === undefined) return { cellule: null, poids: 4 };
  if (typeof v === 'string') {
    return v.length <= texteMax
      ? { cellule: v, poids: v.length + 2 }
      : { cellule: { texte: v.slice(0, texteMax), longueur: v.length }, poids: texteMax + 30 };
  }
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isSafeInteger(n) ? { cellule: n, poids: 8 } : { cellule: { entier: String(v) }, poids: 30 };
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? { cellule: v, poids: 10 } : { cellule: { texte: String(v), longueur: 0 }, poids: 20 };
  }
  if (typeof v === 'boolean') return { cellule: v, poids: 5 };
  if (v instanceof Uint8Array) {
    return { cellule: { octets: v.byteLength, debut: Buffer.from(v.subarray(0, 16)).toString('hex') }, poids: 60 };
  }
  const texte = JSON.stringify(v);
  return { cellule: texte, poids: texte.length };
}
