/** Ouvre une base SQLite en fermant tout ce qui pourrait sortir de son fichier. */

import { DatabaseSync, constants } from 'node:sqlite';
import { ErreurMoteur } from '../commun/resultat.ts';

/**
 * Taille maximale d'une valeur. La mémoire totale est surveillée par Ateliers :
 * Node compile SQLite sans suivi de mémoire, `hard_heap_limit` n'a aucun effet.
 */
const VALEUR_MAX = 20 * 1024 * 1024;

/**
 * Réglages qu'un visiteur peut consulter ou changer. Les autres sont refusés :
 * certains lèveraient nos plafonds ou permettraient d'abîmer le fichier.
 */
const PRAGMAS_PERMIS = new Set([
  'table_info', 'table_xinfo', 'table_list', 'index_list', 'index_info', 'index_xinfo', 'foreign_key_list',
  'foreign_key_check', 'foreign_keys', 'defer_foreign_keys', 'integrity_check', 'quick_check', 'user_version',
  'application_id', 'encoding', 'page_count', 'page_size', 'freelist_count', 'collation_list', 'function_list',
  'case_sensitive_like', 'recursive_triggers', 'reverse_unordered_selects', 'optimize', 'data_version', 'schema_version',
]);

const FONCTIONS_INTERDITES = new Set(['load_extension', 'fts3_tokenizer', 'readfile', 'writefile', 'edit', 'sqlite_dbpage']);

export interface OptionsOuverture {
  ecriture: boolean;
  tailleMax?: number;
  /** Base en cours de création, effacée au moindre échec : inutile de la protéger des coupures. */
  neuve?: boolean;
  /** Accepte les textes entre guillemets doubles, que d'anciennes définitions emploient. */
  anciensTextes?: boolean;
}

export interface BaseGardee {
  db: DatabaseSync;
  /** Dernier refus opposé par le gardien, pour expliquer l'erreur vague de SQLite. */
  refus: () => string | null;
  /** Pour ce que le site écrit lui-même. Aucun SQL de visiteur ne doit y passer. */
  sansGarde: (faire: () => void) => void;
  fermer: () => void;
}

export function ouvrir(fichier: string, { ecriture, tailleMax, neuve = false, anciensTextes = false }: OptionsOuverture): BaseGardee {
  const db = new DatabaseSync(fichier, { readOnly: !ecriture, allowExtension: false, defensive: true, enableDoubleQuotedStringLiterals: anciensTextes, timeout: 2000 });
  db.limits.length = VALEUR_MAX;
  // Les tris restent en mémoire, donc sous surveillance, au lieu de remplir le disque
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA trusted_schema = OFF; PRAGMA cell_size_check = ON;');
  if (neuve) db.exec('PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY;');
  if (ecriture && tailleMax) {
    const page = Number(Object.values(db.prepare('PRAGMA page_size').get()!)[0]);
    db.exec(`PRAGMA max_page_count = ${Math.max(1, Math.floor(tailleMax / page))}`);
  }

  let refus: string | null = null;
  const refuser = (quoi: string) => {
    refus = quoi;
    return constants.SQLITE_DENY;
  };
  const garde: Parameters<DatabaseSync['setAuthorizer']>[0] = (action, a, b) => {
    switch (action) {
      case constants.SQLITE_ATTACH:
      case constants.SQLITE_DETACH:
        return refuser('ATTACH');
      case constants.SQLITE_PRAGMA:
        return PRAGMAS_PERMIS.has((a ?? '').toLowerCase()) ? constants.SQLITE_OK : refuser(`PRAGMA ${a}`);
      case constants.SQLITE_FUNCTION:
        return FONCTIONS_INTERDITES.has((b ?? '').toLowerCase()) ? refuser(`${b}()`) : constants.SQLITE_OK;
      default:
        return constants.SQLITE_OK;
    }
  };
  db.setAuthorizer(garde);
  const sansGarde = (faire: () => void) => {
    db.setAuthorizer(null);
    db.enableDefensive(false);
    try {
      faire();
    } finally {
      db.enableDefensive(true);
      db.setAuthorizer(garde);
    }
  };
  return { db, refus: () => refus, sansGarde, fermer: () => db.close() };
}

interface ErreurSqlite extends Error {
  code?: string;
  errcode?: number;
}

/** Codes de https://sqlite.org/rescode.html, réduits à leur famille. */
export function traduireErreur(e: unknown, refus: string | null, detail: { instruction?: number } = {}): ErreurMoteur {
  if (e instanceof ErreurMoteur) return new ErreurMoteur(e.code, e.message, { ...detail, ...e.detail });
  const { message, errcode = 0, code } = e as ErreurSqlite;
  const famille = errcode & 0xff;
  if (refus && (famille === 23 || famille === 1)) return new ErreurMoteur('interdit', message, { ...detail, complement: refus });
  if (code !== 'ERR_SQLITE_ERROR') return new ErreurMoteur('interne', message, detail);
  switch (famille) {
    case 7:
    case 18:
      return new ErreurMoteur('memoire', message, detail);
    case 8:
      return new ErreurMoteur('lecture_seule', message, detail);
    case 13:
      return new ErreurMoteur('taille', message, detail);
    case 11:
    case 26:
      return new ErreurMoteur('fichier', message, detail);
    default:
      return new ErreurMoteur('sql', message, { ...detail, origine: String(errcode) });
  }
}
