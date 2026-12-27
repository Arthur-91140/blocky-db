/** Contrôle une requête proposée sans l'exécuter, et relève des exemples de valeurs. */

import { ecrireNom, remplacerVariables } from '@blocky-db/sql';
import type { TableSchema } from '@blocky-db/sql';
import { preparer } from '../bases/script.ts';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Cellule } from '../commun/resultat.ts';
import type { Source } from '../sources.ts';
import { abreger } from './consigne.ts';

export type EtatRequete =
  | 'verifiee'
  /** La suite dépend de tables que le script crée lui-même : seul son début a pu être contrôlé. */
  | 'partielle'
  | 'refusee'
  /** La base n'a pas répondu. */
  | 'inconnue';

export interface Verdict {
  etat: EtatRequete;
  erreur: string | null;
}

export async function verifier(source: Source, sql: string): Promise<Verdict> {
  // Une variable n'a pas encore de valeur : on contrôle avec NULL à sa place
  const { instructions } = preparer(remplacerVariables(sql, source.dialecte, {}), source.dialecte);
  const rang = instructions.findIndex((i) => i.nature === 'structure');
  const sures = rang < 0 ? instructions : instructions.slice(0, rang + 1);
  try {
    await source.valider(sures.map((i) => i.texte).join(';\n'));
    return { etat: sures.length < instructions.length ? 'partielle' : 'verifiee', erreur: null };
  } catch (e) {
    if (!(e instanceof ErreurMoteur)) throw e;
    if (e.code === 'sql') return { etat: 'refusee', erreur: e.message };
    if (e.code === 'interdit') return { etat: 'refusee', erreur: `Interdit sur ce site : ${e.detail.complement ?? e.message}` };
    return { etat: 'inconnue', erreur: null };
  }
}

const LIGNES = 50;
const PAR_COLONNE = 5;
const TABLES_MAX = 60;
const VALEUR_MAX = 60;
const POIDS_MAX = 40_000;

/** Une valeur courte, ou null si elle n'apprend rien. */
function lisible(c: Cellule): string | null {
  if (c === null || (typeof c === 'object' && 'octets' in c)) return null;
  const v = typeof c !== 'object' ? c : 'entier' in c ? c.entier : c.texte;
  if (v === '') return null;
  return abreger(typeof v === 'string' && v.length > VALEUR_MAX ? `${v.slice(0, VALEUR_MAX)}…` : v);
}

/** Lit le début de chaque table. Une table illisible, faute de droits par exemple, n'empêche pas de lire les autres. */
async function lire(source: Source, tables: TableSchema[]): Promise<string[]> {
  if (tables.length === 0) return [];
  const nom = (t: TableSchema) => [t.schema, t.nom].filter((x) => x !== null).map((x) => ecrireNom(x, source.dialecte)).join('.');
  try {
    const { resultats } = await source.executer(tables.map((t) => `SELECT * FROM ${nom(t)} LIMIT ${LIGNES}`).join(';\n'), { lignes: LIGNES, poids: 4_000_000 });
    return resultats.flatMap((r, k) =>
      r.colonnes.flatMap((c, n) => {
        const vues = [...new Set(r.lignes.map((l) => lisible(l[n]!)))].filter((v) => v !== null).slice(0, PAR_COLONNE);
        return vues.length ? [`${tables[k]!.nom}.${c.nom} : ${vues.join(', ')}`] : [];
      }),
    );
  } catch (e) {
    if (!(e instanceof ErreurMoteur)) throw e;
    if (e.code !== 'sql' || tables.length === 1) return [];
    const milieu = Math.ceil(tables.length / 2);
    return [...(await lire(source, tables.slice(0, milieu))), ...(await lire(source, tables.slice(milieu)))];
  }
}

export async function releverDesValeurs(source: Source, tables: TableSchema[]): Promise<string> {
  const lignes = await lire(source, tables.filter((t) => t.genre === 'table').slice(0, TABLES_MAX));
  let poids = 0;
  return lignes.filter((l) => (poids += l.length + 1) <= POIDS_MAX).join('\n');
}
