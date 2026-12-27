/** Devine le type de chaque colonne d'un tableau, et convertit les valeurs. Sert aussi à l'interface, pour l'aperçu. */

/** Les deux genres de date diffèrent par l'ordre du jour et du mois quand il n'est pas évident. */
export const TYPES = ['INTEGER', 'REAL', 'TEXT', 'DATE_JM', 'DATE_MJ'] as const;
export type TypeColonne = (typeof TYPES)[number];

/** Valeur lue dans un fichier : texte d'un CSV, ou valeur déjà typée d'un classeur Excel. */
export type Brute = string | number | boolean | Date | null;

export interface Usages {
  /** « 3,14 » est un nombre. Faux si la virgule sépare les colonnes : « 1,234 » y vaut mille et quelques. */
  virguleDecimale: boolean;
  /** Ordre retenu quand « 01/02/2025 » peut se lire des deux façons. */
  moisDAbord: boolean;
}

// Un « + » en tête annonce un numéro de téléphone, pas un nombre ; un zéro, un code postal
const ENTIER = /^-?(?:0|[1-9]\d{0,17})$/;
const DECIMAL_POINT = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const DECIMAL_VIRGULE = /^-?(?:0|[1-9]\d*)(?:[.,]\d+)?(?:[eE][+-]?\d+)?$/;
const DATE_ISO = /^\d{4}-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const DATE_LOCALE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

const vide = (v: Brute | undefined): v is null | undefined | '' => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const jourEtMois = (jour: string, mois: string) => Number(jour) >= 1 && Number(jour) <= 31 && Number(mois) >= 1 && Number(mois) <= 12;

function accepte(v: Exclude<Brute, null>, type: TypeColonne, virgule: boolean): boolean {
  if (type === 'TEXT') return true;
  const date = type === 'DATE_JM' || type === 'DATE_MJ';
  if (typeof v === 'number') return type === 'REAL' || (type === 'INTEGER' && Number.isSafeInteger(v));
  if (typeof v === 'boolean') return type === 'INTEGER';
  if (v instanceof Date) return date;
  const t = v.trim();
  if (type === 'INTEGER') return ENTIER.test(t);
  if (type === 'REAL') return (virgule ? DECIMAL_VIRGULE : DECIMAL_POINT).test(t);
  const iso = DATE_ISO.exec(t);
  if (iso) return jourEtMois(iso[2]!, iso[1]!);
  const m = DATE_LOCALE.exec(t);
  return m !== null && (type === 'DATE_JM' ? jourEtMois(m[1]!, m[2]!) : jourEtMois(m[2]!, m[1]!));
}

/** Écarte un à un les types qui ne conviennent pas, à mesure que les valeurs passent. */
export class Devin {
  private possibles: TypeColonne[];
  private readonly virgule: boolean;
  private vu = false;

  constructor({ virguleDecimale, moisDAbord }: Usages) {
    this.virgule = virguleDecimale;
    this.possibles = ['INTEGER', 'REAL', ...(moisDAbord ? (['DATE_MJ', 'DATE_JM'] as const) : (['DATE_JM', 'DATE_MJ'] as const))];
  }

  voir(v: Brute | undefined): void {
    if (vide(v)) return;
    this.vu = true;
    if (!this.possibles.every((t) => accepte(v, t, this.virgule))) this.possibles = this.possibles.filter((t) => accepte(v, t, this.virgule));
  }

  /** Vaut TEXT si rien d'autre ne convient, ou si la colonne est vide. */
  get type(): TypeColonne {
    return this.vu ? (this.possibles[0] ?? 'TEXT') : 'TEXT';
  }
}

const deux = (n: string) => n.padStart(2, '0');

/** Prépare une valeur pour la base. Ce qui ne convient pas au type demandé reste en texte. */
export function convertir(v: Brute | undefined, type: TypeColonne, virgule: boolean): string | number | null {
  if (vide(v)) return null;
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
  }
  if (typeof v === 'boolean') return type === 'TEXT' ? String(v) : Number(v);
  if (typeof v === 'number') return type === 'TEXT' ? String(v) : v;
  if (type === 'TEXT' || !accepte(v, type, virgule)) return v;
  const t = v.trim();
  if (type === 'DATE_JM' || type === 'DATE_MJ') {
    const m = DATE_LOCALE.exec(t);
    if (!m) return t;
    const [jour, mois] = type === 'DATE_JM' ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
    const heure = m[4] ? ` ${deux(m[4])}:${m[5]}${m[6] ? `:${m[6]}` : ''}` : '';
    // Au format ISO, les dates se trient et se comparent correctement
    return `${m[3]}-${deux(mois)}-${deux(jour)}${heure}`;
  }
  const n = Number(t.replace(',', '.'));
  return type === 'INTEGER' && !Number.isSafeInteger(n) ? t : n;
}

/** Fait d'un titre de colonne un nom simple à employer en SQL : `Date d'achat` devient `date_d_achat`. */
export function nomSimple(titre: string, repli: string): string {
  const n = titre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return !n ? repli : /^\d/.test(n) ? `_${n}` : n;
}

/** Ajoute un numéro aux noms répétés. */
export function sansDoublon(noms: readonly string[]): string[] {
  const vus = new Set<string>();
  return noms.map((nom) => {
    let n = nom;
    for (let k = 2; vus.has(n); k++) n = `${nom}_${k}`;
    vus.add(n);
    return n;
  });
}

/** Noms de colonnes tirés des titres. Une colonne sans titre reçoit un numéro. */
export function nommerColonnes(titres: readonly string[], langue: 'fr' | 'en'): string[] {
  return sansDoublon(titres.map((t, k) => nomSimple(t, `${langue === 'fr' ? 'colonne' : 'column'}_${k + 1}`)));
}
