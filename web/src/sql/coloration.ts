/**
 * Colore le SQL par clause : SELECT est du même bleu que son bloc et que son
 * étape dans le wireframe. On part des jetons et non de l'arbre, pour que la
 * couleur suive aussi une requête en cours de frappe.
 */

import { ErreurSql, decouperEnJetons, estAgregat } from '@blocky-db/sql';
import type { Dialecte, Jeton } from '@blocky-db/sql';

export type Teinte = 'select' | 'source' | 'filtre' | 'groupe' | 'tri' | 'calcul' | 'ecrit' | 'neutre' | 'valeur' | 'note';

export interface Tache {
  debut: number;
  fin: number;
  teinte: Teinte;
}

/** Mots qui ouvrent une clause : ceux qui suivent en gardent la couleur. */
const CLAUSES: Record<string, Teinte> = {
  SELECT: 'select', WITH: 'select', UNION: 'select', INTERSECT: 'select', EXCEPT: 'select', RETURNING: 'select',
  FROM: 'source', JOIN: 'source', INNER: 'source', LEFT: 'source', RIGHT: 'source', FULL: 'source', CROSS: 'source',
  NATURAL: 'source', ON: 'source', USING: 'source',
  WHERE: 'filtre', HAVING: 'filtre',
  GROUP: 'groupe', WINDOW: 'groupe',
  ORDER: 'tri', LIMIT: 'tri', OFFSET: 'tri', FETCH: 'tri',
  INSERT: 'ecrit', UPDATE: 'ecrit', DELETE: 'ecrit', REPLACE: 'ecrit', INTO: 'ecrit', VALUES: 'ecrit', SET: 'ecrit',
  MERGE: 'ecrit', TRUNCATE: 'ecrit', DROP: 'ecrit',
  CREATE: 'neutre', ALTER: 'neutre', BEGIN: 'neutre', COMMIT: 'neutre', ROLLBACK: 'neutre', PRAGMA: 'neutre', EXPLAIN: 'neutre',
};

/** Mots-clés qui prennent la couleur de la clause où ils se trouvent. */
const SUIVEURS = new Set(
  `AS AND OR NOT IN IS NULL LIKE ILIKE GLOB BETWEEN EXISTS DISTINCT ALL BY ASC DESC NULLS FIRST LAST OUTER RECURSIVE
   TRUE FALSE ESCAPE COLLATE SIMILAR TO ROWS RANGE GROUPS PRECEDING FOLLOWING UNBOUNDED CURRENT ROW PARTITION
   DEFAULT CONFLICT DO NOTHING TABLE VIEW INDEX TRIGGER PRIMARY KEY FOREIGN REFERENCES UNIQUE CHECK CONSTRAINT IF
   ADD COLUMN RENAME TRANSACTION CASCADE TEMP TEMPORARY MATERIALIZED LATERAL FOR ONLY`.split(/\s+/),
);

const CALCULS = new Set(['CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST', 'OVER', 'FILTER', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP']);

/** Mots-clés qui sont aussi des noms de colonnes courants : on ne les colore qu'à leur place. */
const AMBIGUS = new Set(['FIRST', 'LAST', 'KEY', 'ROW', 'ROWS', 'RANGE', 'GROUPS', 'CURRENT', 'IF', 'DO', 'COLUMN', 'VIEW', 'INDEX', 'TEMP', 'REPLACE', 'SET', 'BEGIN', 'END']);

function jetonsDe(texte: string, dialecte: Dialecte) {
  try {
    return { ...decouperEnJetons(texte, dialecte), reste: null };
  } catch (e) {
    if (!(e instanceof ErreurSql)) throw e;
    // Un texte ou un commentaire resté ouvert : on colore ce qui précède, et le reste d'un seul tenant
    const avant = decouperEnJetons(texte.slice(0, e.debut), dialecte);
    return { ...avant, reste: { debut: e.debut, fin: texte.length, teinte: e.code === 'commentaire_ouvert' ? 'note' : 'valeur' } as Tache };
  }
}

export function colorer(texte: string, dialecte: Dialecte): Tache[] {
  const { jetons, commentaires, reste } = jetonsDe(texte, dialecte);
  const taches: Tache[] = commentaires.map((c) => ({ debut: c.debut, fin: c.fin, teinte: 'note' }));
  /** La clause en cours à chaque niveau de parenthèses. */
  const pile: Teinte[] = ['neutre'];
  const poser = (j: Jeton, teinte: Teinte) => taches.push({ debut: j.debut, fin: j.fin, teinte });

  jetons.forEach((j, k) => {
    if (j.genre === 'texte' || j.genre === 'nombre' || j.genre === 'brut' || j.genre === 'parametre') return poser(j, 'valeur');
    if (j.genre === 'signe') {
      if (j.texte === '(') pile.push(pile.at(-1)!);
      else if (j.texte === ')' && pile.length > 1) pile.pop();
      else if (j.texte === ';') pile.splice(0, pile.length, 'neutre');
      return;
    }
    if (j.genre !== 'mot') return;
    const suivant = jetons[k + 1];
    const precedent = jetons[k - 1];
    const appel = suivant?.texte === '(';
    // `t.order` ou `order.id` : ici, le mot n'est qu'un nom
    if (precedent?.texte === '.' || suivant?.texte === '.') return;
    if (appel && estAgregat(j.valeur)) return poser(j, 'groupe');
    if (CALCULS.has(j.valeur)) return poser(j, 'calcul');
    const clause = CLAUSES[j.valeur];
    if (clause && !(appel && ['LEFT', 'RIGHT', 'REPLACE'].includes(j.valeur)) && !(AMBIGUS.has(j.valeur) && precedent?.texte === ',')) {
      pile[pile.length - 1] = clause;
      return poser(j, clause);
    }
    if (SUIVEURS.has(j.valeur)) {
      if (AMBIGUS.has(j.valeur) && !(precedent?.genre === 'mot')) return;
      return poser(j, pile.at(-1)!);
    }
    if (appel) poser(j, 'calcul');
  });
  if (reste) taches.push(reste);
  return taches.sort((a, b) => a.debut - b.debut);
}
