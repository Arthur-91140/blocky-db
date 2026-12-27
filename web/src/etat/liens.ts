/** Relie un même morceau de requête entre les vues, par son chemin dans l'arbre. */

import { parcourir } from '@blocky-db/sql';
import type { Instruction, NomClause, Position } from '@blocky-db/sql';

export type Teinte = 'select' | 'source' | 'filtre' | 'groupe' | 'tri' | 'calcul' | 'ecrit' | 'libre';

export const TEINTE_DE: Record<NomClause, Teinte> = {
  colonnes: 'select', source: 'source', filtre: 'filtre', groupes: 'groupe', filtreGroupe: 'filtre', tri: 'tri', limite: 'tri',
  affectations: 'ecrit',
};

/**
 * Une clause se désigne par `<chemin du porteur>#<clause>`, par exemple
 * `0.requete.selections.0#filtre`. Tout autre nœud se désigne par son chemin.
 */
interface Repere {
  chemin: string;
  pos: Position | undefined;
  bloc: string | undefined;
  teinte: Teinte;
}

interface NoeudVu {
  type: string;
  pos?: Position;
  bloc?: string;
  posDe?: Partial<Record<NomClause, Position>>;
  blocDe?: Partial<Record<NomClause, string>>;
}

const TEINTE_DU_TYPE: Record<string, Teinte> = {
  jointure: 'source', cte: 'select', insertion: 'ecrit', mise_a_jour: 'ecrit', suppression: 'ecrit', instruction_libre: 'libre',
};

export function reperes(instructions: readonly Instruction[]): Repere[] {
  const liste: Repere[] = [];
  parcourir(instructions, (n, chemin) => {
    const v = n as NoeudVu;
    if (v.type in TEINTE_DU_TYPE) liste.push({ chemin, pos: v.pos, bloc: v.bloc, teinte: TEINTE_DU_TYPE[v.type]! });
    const clauses = new Set([...Object.keys(v.posDe ?? {}), ...Object.keys(v.blocDe ?? {})] as NomClause[]);
    for (const c of clauses) liste.push({ chemin: `${chemin}#${c}`, pos: v.posDe?.[c], bloc: v.blocDe?.[c], teinte: TEINTE_DE[c] });
  });
  return liste;
}

/** Clause la plus précise autour du curseur. */
export function cheminAuCurseur(instructions: readonly Instruction[], position: number): string | null {
  let meilleur: Repere | null = null;
  for (const r of reperes(instructions)) {
    if (!r.pos || position < r.pos.debut || position > r.pos.fin) continue;
    if (!meilleur || r.pos.fin - r.pos.debut <= meilleur.pos!.fin - meilleur.pos!.debut) meilleur = r;
  }
  return meilleur?.chemin ?? null;
}

export function positionDuChemin(instructions: readonly Instruction[], chemin: string): { pos: Position; teinte: Teinte } | null {
  const r = reperes(instructions).find((x) => x.chemin === chemin);
  return r?.pos ? { pos: r.pos, teinte: r.teinte } : null;
}

export function blocDuChemin(instructions: readonly Instruction[], chemin: string): string | null {
  return reperes(instructions).find((x) => x.chemin === chemin)?.bloc ?? null;
}

/** Chemin de la clause qui contient ce bloc, directement ou par ses blocs imbriqués. */
export function cheminDuBloc(instructions: readonly Instruction[], parents: readonly string[]): string | null {
  const liste = reperes(instructions);
  for (const id of parents) {
    const r = liste.find((x) => x.bloc === id);
    if (r) return r.chemin;
  }
  return null;
}
