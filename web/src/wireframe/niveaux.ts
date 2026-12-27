/**
 * Une requête peut en contenir d'autres : CTE, source de FROM, IN (SELECT …).
 * Le wireframe en montre une à la fois ; un niveau est le chemin de celle-ci.
 */

import { copier, parcourir } from '@blocky-db/sql';
import type { Etape, Instruction, Requete } from '@blocky-db/sql';

/** Suit un chemin dans l'arbre. */
export function suivre(racine: unknown, chemin: string): unknown {
  let n = racine;
  for (const pas of chemin.split('.')) {
    if (n === null || typeof n !== 'object') return undefined;
    n = (n as Record<string, unknown>)[pas];
  }
  return n;
}

export function requeteAu(instructions: readonly Instruction[], niveau: string): Requete | null {
  const n = suivre(instructions, niveau) as Requete | undefined;
  return n && typeof n === 'object' && n.type === 'requete' ? n : null;
}

/** Niveau de départ d'une instruction : sa requête, s'il y en a une à dessiner. */
export function racineDe(instructions: readonly Instruction[], rang: number): string | null {
  const n = instructions[rang];
  if (n?.type === 'lecture' || (n?.type === 'insertion' && n.requete)) return `${rang}.requete`;
  return null;
}

/** Requête la plus proche autour d'un nœud. */
export function niveauDuChemin(chemin: string): string | null {
  const pas = chemin.replace('#', '.').split('.');
  const fin = pas.lastIndexOf('requete');
  return fin < 0 ? null : pas.slice(0, fin + 1).join('.');
}

export interface Fille {
  niveau: string;
  /** Nom de la CTE ou de l'alias. null pour une sous-requête d'expression. */
  nom: string | null;
}

/** Requêtes directement contenues dans une partie de l'arbre. */
export function filles(partie: unknown, chemin: string): Fille[] {
  const trouvees: Fille[] = [];
  parcourir(partie, (n, c) => {
    if (n.type !== 'requete') return;
    const nom = /(?:^|\.)source\.requete$|table\.requete$/.test(c) ? ((suivre(partie, c.replace(/\.requete$/, '')) as { alias?: string | null }).alias ?? null) : null;
    trouvees.push({ niveau: `${chemin}.${c}`, nom });
    return false;
  });
  return trouvees;
}

/** Chemin de la clause que montre une étape, pour la surligner dans les autres vues. */
export function cheminDeLEtape(niveau: string, e: Etape): string {
  const selection = `${niveau}.selections.${e.selection}`;
  switch (e.genre) {
    case 'table':
      return e.jointure < 0 ? `${selection}#source` : `${selection}.jointures.${e.jointure}`;
    case 'jointure':
      return `${selection}.jointures.${e.jointure}`;
    case 'lien':
      return `${selection}#colonnes`;
    case 'tri':
    case 'limite':
      return `${niveau}#${e.genre}`;
    default:
      return `${selection}#${e.genre}`;
  }
}

/** Requête d'un niveau, avec les CTE définies plus haut dont elle peut dépendre. */
export function requeteAutonome(instructions: readonly Instruction[], niveau: string): Requete | null {
  const r = requeteAu(instructions, niveau);
  if (!r) return null;
  const autonome = copier(r);
  const pas = niveau.split('.');
  const meres = pas.flatMap((p, k) => (p === 'requete' && k < pas.length - 1 ? [k] : [])).reverse();
  for (const k of meres) {
    const mere = requeteAu(instructions, pas.slice(0, k + 1).join('.'));
    if (!mere) continue;
    // Depuis une CTE, seules les précédentes sont visibles, sauf si la liste est récursive
    const fin = pas[k + 1] === 'ctes' && !mere.recursif ? Number(pas[k + 2]) : mere.ctes.length;
    const prises = new Set(autonome.ctes.map((c) => c.nom));
    autonome.ctes = [...copier(mere.ctes.slice(0, fin)).filter((c) => !prises.has(c.nom)), ...autonome.ctes];
    autonome.recursif ||= mere.recursif;
  }
  return autonome;
}
