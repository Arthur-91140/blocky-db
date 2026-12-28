/**
 * Change les contraintes d'une table sans la recréer. SQLite le permet en écrivant
 * dans `sqlite_schema`, au risque de rendre le fichier illisible. Ici, le script du
 * visiteur n'écrit que dans une copie : on compare, puis on applique nous-mêmes ce
 * qui ne touche pas à la façon dont les lignes sont rangées.
 */

import type { DatabaseSync } from 'node:sqlite';
import { ErreurMoteur } from '../commun/resultat.ts';
import { ouvrir, traduireErreur } from './gardien.ts';
import type { BaseGardee } from './gardien.ts';

const REGLAGE = /^PRAGMA\s+(?:main\s*\.\s*)?writable_schema\s*(?:=\s*|\(\s*)['"]?(\w+)['"]?\s*\)?$/i;
const CIBLE = /^UPDATE\s+(?:["`[]?main["`\]]?\s*\.\s*)?["`[]?sqlite_(?:master|schema)["`\]]?(?=\s+SET\b)/i;
const COPIE = 'temp.definitions_a_changer';

/** Vrai si l'instruction ouvre l'écriture des définitions, faux si elle la ferme, null si elle parle d'autre chose. */
export function ouvreLesDefinitions(sql: string): boolean | null {
  const valeur = REGLAGE.exec(sql.trim())?.[1];
  return valeur === undefined ? null : /^(?:on|yes|true|[1-9]\d*)$/i.test(valeur);
}

export const changeLesDefinitions = (sql: string): boolean => CIBLE.test(sql.trim());

/** `raison` : `objet`, `colonnes` ou `lignes`. */
const refuser = (raison: string, nom: string, message: string) => new ErreurMoteur('definition', message, { raison, complement: nom });

/** Tout ce qui décide du rangement des lignes et des index automatiques. Deux définitions qui le partagent lisent le même fichier. */
function rangement(db: DatabaseSync, nom: string): string {
  const objets = db.prepare('SELECT type, name FROM main.sqlite_schema ORDER BY type, name').all() as { type: string; name: string }[];
  return JSON.stringify([
    objets,
    db.prepare("SELECT type, wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ?").all(nom),
    db.prepare('SELECT cid, name, type, dflt_value, pk, hidden FROM pragma_table_xinfo(?)').all(nom),
    objets.filter((o) => o.type === 'index').map((o) => db.prepare('SELECT * FROM pragma_index_xinfo(?)').all(o.name)),
  ]);
}

/** Essaie une définition dans une base vide. SQLite la relit et la réécrit : rien d'autre qu'une table n'en ressort. */
function essayer(sql: string, nom: string): { sql: string; rangement: string } | null {
  const { db, refus, fermer } = ouvrir(':memory:', { ecriture: true, anciensTextes: true });
  try {
    db.prepare(sql).run();
    const table = db.prepare("SELECT sql FROM main.sqlite_schema WHERE type = 'table' AND name = ?").get(nom) as { sql: string } | undefined;
    return table ? { sql: table.sql, rangement: rangement(db, nom) } : null;
  } catch (e) {
    throw traduireErreur(e, refus());
  } finally {
    fermer();
  }
}

function changer({ db, sansGarde }: BaseGardee, sql: string): number {
  db.exec(`CREATE TEMP TABLE definitions_a_changer (type TEXT, name TEXT, tbl_name TEXT, rootpage INT, sql TEXT);
    INSERT INTO ${COPIE} (rowid, type, name, tbl_name, rootpage, sql) SELECT rowid, type, name, tbl_name, rootpage, sql FROM main.sqlite_schema`);
  db.prepare(sql.trim().replace(CIBLE, `UPDATE ${COPIE} AS sqlite_master`)).run();
  const changees = db.prepare(`SELECT s.type, s.name AS nom, s.sql AS avant, c.sql AS apres,
      (c.type, c.name, c.tbl_name, c.rootpage) IS (s.type, s.name, s.tbl_name, s.rootpage) AS place
    FROM main.sqlite_schema s LEFT JOIN ${COPIE} c ON c.rowid = s.rowid
    WHERE NOT place OR c.sql IS NOT s.sql`).all() as { type: string; nom: string; avant: string; apres: string | null; place: number }[];
  db.exec(`DROP TABLE ${COPIE}`);

  for (const { type, nom, avant, apres, place } of changees) {
    if (!place || type !== 'table' || !apres || /^CREATE\s+VIRTUAL\b/i.test(avant)) throw refuser('objet', nom, 'only the definition of a table can be changed');
    const neuve = essayer(apres, nom);
    if (!neuve || neuve.rangement !== essayer(avant, nom)?.rangement) throw refuser('colonnes', nom, 'columns and keys must stay the same');
    sansGarde(() => {
      db.exec('PRAGMA writable_schema = ON');
      try {
        db.prepare("UPDATE main.sqlite_schema SET sql = ? WHERE type = 'table' AND name = ?").run(neuve.sql, nom);
      } finally {
        // RESET relit aussi les définitions, pour que la suite du script voie la nouvelle
        db.exec('PRAGMA writable_schema = RESET');
      }
    });
    const [souci] = db.prepare('SELECT integrity_check AS constat FROM pragma_integrity_check(?)').all(nom) as { constat: string }[];
    if (souci && souci.constat !== 'ok') throw refuser('lignes', nom, souci.constat);
  }
  return changees.length;
}

/** Applique un `UPDATE sqlite_schema` qui ne change que des contraintes, et rend le nombre de tables touchées. Au moindre refus, rien n'en reste. */
export function changerLesDefinitions(base: BaseGardee, sql: string): number {
  base.db.exec('SAVEPOINT definitions');
  try {
    const tables = changer(base, sql);
    base.db.exec('RELEASE definitions');
    return tables;
  } catch (e) {
    // Le script a pu valider ce qui précède : sans cela, une définition refusée resterait
    if (base.db.isTransaction) base.db.exec('ROLLBACK TO definitions; RELEASE definitions');
    throw e;
  }
}
