/** Ce qu'une instruction fait, ce qu'elle risque, et les colonnes qu'elle a sous la main. */

import type { Colonne, Expression, Instruction, Requete, Selection, Table } from './arbre.ts';
import { ecrireNom } from './dialecte.ts';
import type { Dialecte } from './dialecte.ts';
import { decouperEnJetons } from './lexique.ts';
import { memeNom, trouverTable } from './schema.ts';
import type { Schema } from './schema.ts';

export type Nature = 'lecture' | 'ecriture' | 'structure' | 'transaction' | 'reglage';

const NATURES: Record<Exclude<Nature, 'ecriture'>, string[]> = {
  lecture: ['SELECT', 'VALUES', 'TABLE', 'EXPLAIN', 'SHOW'],
  structure: ['CREATE', 'ALTER', 'DROP', 'COMMENT', 'GRANT', 'REVOKE', 'REINDEX', 'ANALYZE', 'VACUUM', 'CLUSTER', 'REFRESH'],
  transaction: ['BEGIN', 'START', 'COMMIT', 'END', 'ROLLBACK', 'ABORT', 'SAVEPOINT', 'RELEASE'],
  reglage: ['PRAGMA', 'SET', 'RESET'],
};

/** Mots du premier niveau d'une instruction, parenthèses exclues. */
function motsDuPremierNiveau(texte: string, dialecte: Dialecte): string[] {
  let niveau = 0;
  const mots: string[] = [];
  for (const j of decouperEnJetons(texte, dialecte).jetons) {
    if (j.texte === '(') niveau++;
    else if (j.texte === ')') niveau--;
    else if (niveau === 0 && j.genre === 'mot') mots.push(j.valeur);
  }
  return mots;
}

export function nature(n: Instruction, dialecte: Dialecte): Nature {
  if (n.type === 'lecture') return 'lecture';
  if (n.type !== 'instruction_libre') return 'ecriture';
  const mots = motsDuPremierNiveau(n.texte, dialecte);
  const premier = mots[0] ?? '';
  const modifie = mots.some((m) => ['INSERT', 'UPDATE', 'DELETE', 'MERGE', 'REPLACE'].includes(m));
  if (premier === 'WITH') return modifie ? 'ecriture' : 'lecture';
  // EXPLAIN ANALYZE exécute vraiment la requête
  if (premier === 'EXPLAIN') return modifie && mots.includes('ANALYZE') ? 'ecriture' : 'lecture';
  if (texteCommencePar(n.texte, '(')) return 'lecture';
  for (const [genre, premiers] of Object.entries(NATURES)) if (premiers.includes(premier)) return genre as Nature;
  return 'ecriture';
}

const texteCommencePar = (t: string, debut: string) => t.trimStart().startsWith(debut);

export interface Danger {
  genre: 'tout_supprimer' | 'tout_modifier' | 'perdre_structure';
  /** Table ou objet visé. */
  objet: string;
  /** Requête qui compte les lignes concernées, quand il y en a. */
  comptage: string | null;
}

/** Repère ce qui mérite une confirmation avant de partir. */
export function danger(n: Instruction, dialecte: Dialecte): Danger | null {
  if ((n.type === 'suppression' || n.type === 'mise_a_jour') && !n.filtre && !n.fin?.toUpperCase().includes('LIMIT')) {
    const objet = [n.table.schema, n.table.nom].filter((p) => p !== null).map((p) => ecrireNom(p, dialecte)).join('.');
    return { genre: n.type === 'suppression' ? 'tout_supprimer' : 'tout_modifier', objet, comptage: `SELECT COUNT(*) FROM ${objet}` };
  }
  if (n.type !== 'instruction_libre') return null;
  const jetons = decouperEnJetons(n.texte, dialecte).jetons.slice(0, -1);
  const mots = jetons.map((j) => (j.genre === 'mot' ? j.valeur : ''));
  const nomApres = (rang: number): string => {
    let i = rang;
    while (['IF', 'EXISTS', 'ONLY', 'CONCURRENTLY'].includes(mots[i] ?? '')) i++;
    let nom = jetons[i]?.texte ?? '';
    while (jetons[i + 1]?.texte === '.' && jetons[i + 2]) {
      nom += `.${jetons[i + 2]!.texte}`;
      i += 2;
    }
    return nom;
  };
  if (mots[0] === 'DROP') {
    const objet = nomApres(mots[1] === 'MATERIALIZED' ? 3 : 2);
    return { genre: 'perdre_structure', objet, comptage: mots[1] === 'TABLE' ? `SELECT COUNT(*) FROM ${objet}` : null };
  }
  if (mots[0] === 'TRUNCATE') {
    const objet = nomApres(mots[1] === 'TABLE' ? 2 : 1);
    return { genre: 'tout_supprimer', objet, comptage: `SELECT COUNT(*) FROM ${objet}` };
  }
  if (mots[0] === 'ALTER' && mots[1] === 'TABLE' && mots.includes('DROP')) {
    return { genre: 'perdre_structure', objet: nomApres(2), comptage: null };
  }
  return null;
}

// ------------------------------------------------------------------ portée

export interface SourceVisible {
  /** Nom à utiliser devant les colonnes : l'alias, sinon le nom de la table. */
  nom: string;
  table: Table;
  /** null quand on ne peut pas connaître les colonnes. */
  colonnes: { nom: string; type: string }[] | null;
}

type Ctes = { nom: string; colonnes: { nom: string; type: string }[] | null }[];

function colonnesDe(t: Table, schema: Schema, ctes: Ctes): SourceVisible['colonnes'] {
  if (t.type === 'table_libre') return null;
  if (t.type === 'table_requete') return colonnesDeSortie(t.requete, schema, ctes);
  const cte = t.schema === null ? ctes.findLast((c) => memeNom(c.nom, t.nom, schema.dialecte)) : undefined;
  if (cte) return cte.colonnes;
  return trouverTable(schema, t.nom, t.schema)?.colonnes ?? null;
}

/** CTE visibles depuis le corps d'une requête, celles de l'extérieur comprises. */
export function ctesDe(r: Requete, schema: Schema, dehors: Ctes = []): Ctes {
  const ctes = [...dehors];
  for (const c of r.ctes) {
    const noms = c.colonnes.map((nom) => ({ nom, type: '' }));
    // Une CTE récursive se voit elle-même
    if (r.recursif) ctes.push({ nom: c.nom, colonnes: noms.length ? noms : null });
    const sorties = colonnesDeSortie(c.requete, schema, ctes);
    ctes.push({ nom: c.nom, colonnes: noms.length ? noms.map((n, i) => ({ ...n, type: sorties?.[i]?.type ?? '' })) : sorties });
  }
  return ctes;
}

export function sourcesVisibles(s: Selection, schema: Schema, ctes: Ctes = []): SourceVisible[] {
  const tables = [s.source, ...s.jointures.map((j) => j.table)].filter((t) => t !== null);
  return tables.map((t) => ({
    nom: t.alias ?? (t.type === 'table' ? t.nom : ''),
    table: t,
    colonnes: colonnesDe(t, schema, ctes),
  }));
}

/** Type d'une expression quand il se déduit simplement, sinon une chaîne vide. */
function typeDe(e: Expression, sources: SourceVisible[], schema: Schema): string {
  if (e.type === 'colonne') return colonneVisible(e, sources, schema)?.type ?? '';
  if (e.type === 'conversion') return e.typeSql;
  if (e.type === 'fonction' && e.nom === 'COUNT') return schema.dialecte === 'sqlite' ? 'INTEGER' : 'bigint';
  return '';
}

export function colonneVisible(c: Colonne, sources: SourceVisible[], schema: Schema): { nom: string; type: string } | undefined {
  for (const s of sources) {
    if (c.table !== null && !memeNom(c.table, s.nom, schema.dialecte)) continue;
    const trouvee = s.colonnes?.find((k) => memeNom(k.nom, c.nom, schema.dialecte));
    if (trouvee) return trouvee;
  }
  return undefined;
}

export function colonnesDeSortie(r: Requete, schema: Schema, dehors: Ctes = []): SourceVisible['colonnes'] {
  const ctes = ctesDe(r, schema, dehors);
  const s = r.selections[0];
  if (!s) return null;
  const sources = sourcesVisibles(s, schema, ctes);
  const sorties: { nom: string; type: string }[] = [];
  for (const { expression, alias } of s.colonnes) {
    if (expression.type === 'etoile') {
      for (const src of sources) {
        if (expression.table !== null && !memeNom(expression.table, src.nom, schema.dialecte)) continue;
        if (!src.colonnes) return null;
        sorties.push(...src.colonnes.map(({ nom, type }) => ({ nom, type })));
      }
    } else {
      const nom = alias ?? (expression.type === 'colonne' ? expression.nom : '');
      sorties.push({ nom, type: typeDe(expression, sources, schema) });
    }
  }
  return sorties;
}

// ------------------------------------------------------------------ parcours

/** Appelle `visiter` sur chaque nœud, avec son chemin (`0.requete.selections.0.filtre`). */
export function parcourir(racine: unknown, visiter: (noeud: { type: string }, chemin: string) => void | false, chemin = ''): void {
  if (Array.isArray(racine)) {
    racine.forEach((x, k) => parcourir(x, visiter, chemin ? `${chemin}.${k}` : String(k)));
    return;
  }
  if (!racine || typeof racine !== 'object') return;
  if ('type' in racine && typeof racine.type === 'string' && visiter(racine as { type: string }, chemin) === false) return;
  for (const [cle, valeur] of Object.entries(racine)) {
    if (valeur && typeof valeur === 'object' && !cle.endsWith('De') && cle !== 'pos') parcourir(valeur, visiter, chemin ? `${chemin}.${cle}` : cle);
  }
}

/** Expressions d'une sélection, sans descendre dans ses sous-requêtes. */
export function parcourirExpressions(racine: unknown, visiter: (e: Expression) => void | false): void {
  parcourir(racine, (n) => {
    if (n.type === 'requete') return false;
    return visiter(n as Expression);
  });
}
