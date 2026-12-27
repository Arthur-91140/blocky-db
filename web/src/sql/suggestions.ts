/** Propose tables, colonnes, fonctions et mots-clés selon l'endroit où l'on tape. */

import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { AGREGATS, ErreurSql, FONCTIONS, FONCTIONS_FENETRE, decouperEnJetons, ecrireNom, memeNom, trouverTable } from '@blocky-db/sql';
import type { Dialecte, Jeton, Schema } from '@blocky-db/sql';

const MOTS: readonly string[] = [
  'SELECT', 'DISTINCT', 'FROM', 'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN', 'ON', 'USING', 'WHERE', 'GROUP BY',
  'HAVING', 'ORDER BY', 'LIMIT', 'OFFSET', 'UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT', 'WITH', 'WITH RECURSIVE', 'AS', 'AND', 'OR', 'NOT',
  'IN', 'BETWEEN', 'LIKE', 'IS NULL', 'IS NOT NULL', 'EXISTS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'ASC', 'DESC', 'OVER', 'PARTITION BY',
  'INSERT INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'ALTER TABLE', 'DROP TABLE', 'CREATE INDEX', 'CREATE VIEW',
];

function jetonsJusqua(texte: string, dialecte: Dialecte): Jeton[] {
  try {
    return decouperEnJetons(texte, dialecte).jetons.slice(0, -1);
  } catch (e) {
    if (e instanceof ErreurSql) return decouperEnJetons(texte.slice(0, e.debut), dialecte).jetons.slice(0, -1);
    throw e;
  }
}

/** Jetons de l'instruction où se trouve le curseur, même si elle est encore incorrecte. */
function instructionAutour(texte: string, position: number, dialecte: Dialecte): Jeton[] {
  const jetons = jetonsJusqua(texte, dialecte);
  const debut = jetons.findLastIndex((j) => j.texte === ';' && j.fin <= position) + 1;
  const fin = jetons.findIndex((j, k) => k >= debut && j.texte === ';');
  return jetons.slice(debut, fin < 0 ? undefined : fin);
}

interface Citee {
  nom: string;
  table: string;
}

/** Tables citées après FROM, JOIN, UPDATE ou INTO, avec leur alias. */
function tablesCitees(jetons: Jeton[]): Citee[] {
  const citees: Citee[] = [];
  const estNom = (j: Jeton | undefined) => j !== undefined && (j.genre === 'nom' || (j.genre === 'mot' && !APRES_TABLE.has(j.valeur)));
  jetons.forEach((j, k) => {
    if (j.genre !== 'mot' || !['FROM', 'JOIN', 'UPDATE', 'INTO'].includes(j.valeur)) return;
    let i = k + 1;
    do {
      if (!estNom(jetons[i])) return;
      let table = jetons[i]!;
      if (jetons[i + 1]?.texte === '.' && estNom(jetons[i + 2])) table = jetons[(i += 2)]!;
      i++;
      if (jetons[i]?.valeur === 'AS') i++;
      const alias = estNom(jetons[i]) ? jetons[i++]! : null;
      const texte = (x: Jeton) => (x.genre === 'nom' ? x.valeur : x.texte);
      citees.push({ nom: texte(alias ?? table), table: texte(table) });
    } while (j.valeur === 'FROM' && jetons[i++]?.texte === ',');
  });
  return citees;
}

const APRES_TABLE = new Set([
  'WHERE', 'ON', 'USING', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'NATURAL', 'GROUP', 'ORDER', 'HAVING', 'LIMIT', 'UNION',
  'INTERSECT', 'EXCEPT', 'SET', 'VALUES', 'SELECT', 'AS', 'RETURNING', 'WINDOW', 'OFFSET',
]);

export function suggerer(schema: () => Schema) {
  return (c: CompletionContext): CompletionResult | null => {
    const mot = c.matchBefore(/[\p{L}\p{N}_$]*/u)!;
    if (mot.from === mot.to && !c.explicit && c.state.sliceDoc(mot.from - 1, mot.from) !== '.') return null;
    const { dialecte } = schema();
    const texte = c.state.doc.toString();
    const autour = instructionAutour(texte, c.pos, dialecte);
    const avant = autour.filter((j) => j.fin <= mot.from);
    const precedent = avant.at(-1);
    // Au milieu d'un texte ou d'un commentaire, on ne propose rien
    if (autour.some((j) => (j.genre === 'texte' || j.genre === 'nombre') && j.debut < c.pos && c.pos <= j.fin)) return null;

    const nom = (n: string) => ecrireNom(n, dialecte);
    const colonnesDe = (x: Citee, rang: number): Completion[] =>
      (trouverTable(schema(), x.table)?.colonnes ?? []).map((k) => ({
        label: k.nom, apply: nom(k.nom), type: 'property', detail: `${x.nom} · ${k.type.toLowerCase()}`, boost: rang,
      }));
    const citees = tablesCitees(autour);
    const valide = /^[\p{L}\p{N}_$]*$/u;

    if (precedent?.texte === '.') {
      const devant = avant.at(-2);
      const cible = devant && citees.find((x) => memeNom(x.nom, devant.genre === 'nom' ? devant.valeur : devant.texte, dialecte));
      return cible ? { from: mot.from, options: colonnesDe(cible, 1), validFor: valide } : null;
    }

    const tables: Completion[] = schema().tables.map((t) => ({
      label: t.nom, apply: t.schema ? `${nom(t.schema)}.${nom(t.nom)}` : nom(t.nom), type: 'class', detail: t.genre === 'vue' ? 'vue' : 'table', boost: 1,
    }));
    if (precedent?.genre === 'mot' && ['FROM', 'JOIN', 'UPDATE', 'INTO', 'TABLE'].includes(precedent.valeur)) {
      return { from: mot.from, options: tables, validFor: valide };
    }

    const alias: Completion[] = citees.map((x) => ({ label: x.nom, apply: `${nom(x.nom)}.`, type: 'variable', detail: x.table, boost: 2 }));
    const fonctions: Completion[] = [...AGREGATS[dialecte], ...Object.keys(FONCTIONS[dialecte]), ...FONCTIONS_FENETRE].map((f) => ({
      label: f, type: 'function',
      apply: (vue, _c, de, a) => vue.dispatch({ changes: { from: de, to: a, insert: `${f}()` }, selection: { anchor: de + f.length + 1 } }),
    }));
    const mots: Completion[] = MOTS.map((m) => ({ label: m, type: 'keyword', boost: -1 }));
    // Sans table citée, les colonnes de toute la base ne feraient que du bruit
    const colonnes = citees.flatMap((x) => colonnesDe(x, 3));
    return { from: mot.from, options: [...colonnes, ...(citees.length > 1 ? alias : []), ...fonctions, ...mots, ...(citees.length ? [] : tables)], validFor: valide };
  };
}
