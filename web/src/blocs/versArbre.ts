/**
 * Des blocs à l'arbre. Une fente vide ne produit rien : la requête se construit
 * morceau par morceau, et le SQL ne montre que ce qui est complet.
 */

import { ErreurSql, LIENS, lireExpression, requete, selection } from '@blocky-db/sql';
import type {
  Affectation, ColonneSortie, Cte, Dialecte, ElementTri, Expression, GenreJointure, Instruction, Jointure, Lien, NomClause, Requete,
  Selection, Table, TableNommee,
} from '@blocky-db/sql';
import type { Block } from 'blockly/core';

/** État propre à chaque type de bloc : nombre de lignes, options affichées… */
interface Forme {
  n?: number;
  alias?: boolean | boolean[];
  distinct?: boolean;
  recursif?: boolean;
  naturelle?: boolean;
  mode?: 'on' | 'using' | 'aucun';
  option?: Cte['option'];
  partition?: number;
  tri?: number;
  genre?: 'simple' | 'nul' | 'entre' | 'liste';
}

export type AvecForme = Block & { forme?: Forme };

const forme = (b: Block): Forme => (b as AvecForme).forme ?? {};
const champ = (b: Block, nom: string): string => ((b.getFieldValue(nom) as string | null) ?? '').trim();
const noms = (texte: string): string[] => texte.split(',').map((n) => n.trim()).filter((n) => n);
const rangs = (n = 0) => Array.from({ length: n }, (_, k) => k);

const memoire = new Map<string, Expression>();

/** Lit le contenu d'un champ blanc. Ce qui n'est pas du SQL valable reste tel quel. */
export function lireValeur(texte: string, dialecte: Dialecte): Expression | null {
  const t = texte.trim();
  if (!t) return null;
  const cle = `${dialecte}:${t}`;
  let e = memoire.get(cle);
  if (!e) {
    if (t === '*') e = { type: 'etoile', table: null };
    else {
      try {
        e = lireExpression(t, { dialecte });
      } catch (x) {
        if (!(x instanceof ErreurSql)) throw x;
        e = { type: 'libre', texte: t };
      }
    }
    if (memoire.size > 2000) memoire.clear();
    memoire.set(cle, e);
  }
  // Une copie : chaque emploi a son bloc et sa place dans le texte
  return structuredClone(e);
}

export class VersArbre {
  private readonly dialecte: Dialecte;

  constructor(dialecte: Dialecte) {
    this.dialecte = dialecte;
  }

  // ---------------------------------------------------------------- instructions

  /** Blocs d'une pile, de haut en bas. */
  private suite(premier: Block | null): Block[] {
    const blocs: Block[] = [];
    for (let b = premier; b; b = b.getNextBlock()) if (!b.isInsertionMarker()) blocs.push(b);
    return blocs;
  }

  /** Une pile forme une instruction si elle commence par un bloc qui peut en ouvrir une. */
  instruction(premier: Block): Instruction | null {
    const blocs = this.suite(premier);
    const reste = blocs.slice(1);
    let n: Instruction | null = null;
    switch (premier.type) {
      case 'sql_with':
      case 'sql_select': {
        const r = this.requete(blocs);
        n = r && { type: 'lecture', requete: r };
        break;
      }
      case 'sql_instruction':
        n = champ(premier, 'SQL') ? { type: 'instruction_libre', texte: champ(premier, 'SQL').replace(/;\s*$/, '') } : null;
        break;
      case 'sql_insert': {
        const table = this.tableDe(premier);
        if (!table) return null;
        const valeurs = reste.filter((b) => b.type === 'sql_values');
        n = {
          type: 'insertion', table, conflit: champ(premier, 'CONFLIT') || null,
          colonnes: rangs(forme(premier).n).map((k) => champ(premier, `COL${k}`)).filter((c) => c),
          lignes: valeurs.map((b) => rangs(forme(b).n).map((k) => this.valeur(b, `V${k}`) ?? { type: 'constante', valeur: 'NULL' })),
          requete: valeurs.length ? null : this.requete(reste.filter((b) => b.type !== 'sql_clause_libre')),
          fin: this.fin(reste),
        };
        if (!n.requete && n.lignes.length === 0) return null;
        break;
      }
      case 'sql_update': {
        const table = this.tableDe(premier);
        if (!table) return null;
        n = { type: 'mise_a_jour', table, affectations: [], filtre: null, fin: this.fin(reste) };
        for (const b of reste) {
          if (b.type === 'sql_set') {
            for (const k of rangs(forme(b).n)) {
              const colonne = champ(b, `COL${k}`);
              const valeur = this.valeur(b, `V${k}`);
              if (colonne && valeur) n.affectations.push({ type: 'affectation', colonne, valeur } satisfies Affectation);
            }
            this.clause(n, 'affectations', b);
          } else if (b.type === 'sql_where') {
            n.filtre = this.conditions(b);
            this.clause(n, 'filtre', b);
          }
        }
        if (n.affectations.length === 0) return null;
        break;
      }
      case 'sql_delete': {
        const table = this.tableDe(premier);
        if (!table) return null;
        n = { type: 'suppression', table, filtre: null, fin: this.fin(reste) };
        const ou = reste.find((b) => b.type === 'sql_where');
        if (ou) {
          n.filtre = this.conditions(ou);
          this.clause(n, 'filtre', ou);
        }
        break;
      }
    }
    if (!n) return null;
    n.bloc = premier.id;
    // Une clause garde son commentaire ; les autres vont à l'instruction
    if (!['sql_select', 'sql_with'].includes(premier.type)) n.notes = this.notes(premier);
    return n;
  }

  private notes(b: Block): string[] {
    const texte = b.getCommentText()?.trim();
    return texte ? texte.split('\n') : [];
  }

  private clause(n: Selection | Requete | Extract<Instruction, { type: 'mise_a_jour' | 'suppression' }>, nom: NomClause, b: Block): void {
    (n.blocDe ??= {})[nom] = b.id;
    const notes = this.notes(b);
    if (notes.length) (n.notesDe ??= {})[nom] = notes;
  }

  private fin(blocs: Block[]): string | null {
    const textes = blocs.filter((b) => b.type === 'sql_clause_libre').map((b) => champ(b, 'SQL')).filter((t) => t && !/^window\b/i.test(t));
    return textes.length ? textes.join('\n') : null;
  }

  private nommee(texte: string, alias: string | null): TableNommee | null {
    const nom = texte.trim();
    if (!nom) return null;
    // Un point sépare l'espace de noms de la table, sauf si une table porte ce nom entier
    const point = nom.indexOf('.');
    return point > 0
      ? { type: 'table', schema: nom.slice(0, point), nom: nom.slice(point + 1), alias }
      : { type: 'table', schema: null, nom, alias };
  }

  private tableDe(b: Block): TableNommee | null {
    return this.nommee(champ(b, 'TABLE'), forme(b).alias ? champ(b, 'ALIAS') || null : null);
  }

  // ---------------------------------------------------------------- requêtes

  requete(blocs: Block[]): Requete | null {
    const r = requete({ selections: [] });
    let lien: Lien | null = null;
    let s: Selection | null = null;
    for (const b of blocs) {
      const f = forme(b);
      switch (b.type) {
        case 'sql_with': {
          const corps = this.corps(b);
          const nom = champ(b, 'NOM');
          if (f.recursif) r.recursif = true;
          if (corps && nom) {
            r.ctes.push({ type: 'cte', nom, colonnes: noms(champ(b, 'COLONNES')), option: f.option ?? null, requete: corps, bloc: b.id, notes: this.notes(b) });
          }
          break;
        }
        case 'sql_lien':
          lien = (LIENS as readonly string[]).includes(champ(b, 'LIEN')) ? (champ(b, 'LIEN') as Lien) : 'UNION';
          break;
        case 'sql_select':
          s = selection({ lien: r.selections.length ? (lien ?? 'UNION') : null, distinct: f.distinct ?? false, colonnes: this.sorties(b) });
          this.clause(s, 'colonnes', b);
          r.selections.push(s);
          lien = null;
          break;
        case 'sql_from':
          if (s) {
            s.source = this.source(b);
            this.clause(s, 'source', b);
          }
          break;
        case 'sql_join': {
          const j = this.jointure(b);
          if (s?.source && j) s.jointures.push(j);
          break;
        }
        case 'sql_where':
          if (s) {
            s.filtre = this.conditions(b);
            this.clause(s, 'filtre', b);
          }
          break;
        case 'sql_group':
          if (s) {
            s.groupes = this.valeurs(b, 'G', f.n);
            this.clause(s, 'groupes', b);
          }
          break;
        case 'sql_having':
          if (s) {
            s.filtreGroupe = this.conditions(b);
            this.clause(s, 'filtreGroupe', b);
          }
          break;
        case 'sql_order':
          r.tri = this.tris(b, f.n);
          this.clause(r, 'tri', b);
          break;
        case 'sql_limit':
          r.limite = this.valeur(b, 'N');
          r.decalage = f.alias === undefined && b.getInput('M') ? this.valeur(b, 'M') : null;
          this.clause(r, 'limite', b);
          break;
        case 'sql_clause_libre': {
          const m = /^window\s+(.+)$/is.exec(champ(b, 'SQL'));
          if (m && s) s.fenetres = m[1]!;
          break;
        }
      }
    }
    r.fin = this.fin(blocs);
    return r.selections.length ? r : null;
  }

  private corps(b: Block): Requete | null {
    return this.requete(this.suite(b.getInputTargetBlock('CORPS')));
  }

  private sorties(b: Block): ColonneSortie[] {
    const alias = (forme(b).alias as boolean[] | undefined) ?? [];
    const colonnes = alias.flatMap((montre, k): ColonneSortie[] => {
      const expression = this.valeur(b, `COL${k}`);
      if (!expression) return [];
      return [{ type: 'sortie', expression, alias: montre ? champ(b, `ALIAS${k}`) || null : null, ...(expression.bloc ? { bloc: expression.bloc } : {}) }];
    });
    // SELECT sans colonne n'existe pas : on montre tout en attendant
    return colonnes.length ? colonnes : [{ type: 'sortie', expression: { type: 'etoile', table: null }, alias: null }];
  }

  private source(b: Block): Table | null {
    const alias = forme(b).alias ? champ(b, 'ALIAS') || null : null;
    const interieur = b.getInputTargetBlock('SOURCE');
    if (!interieur || interieur.isInsertionMarker()) return null;
    let t: Table | null = null;
    if (interieur.type === 'sql_table') t = this.nommee(champ(interieur, 'T'), alias);
    else if (interieur.type === 'sql_sous_requete') {
      const r = this.corps(interieur);
      t = r && { type: 'table_requete', requete: r, alias };
    } else if (interieur.type === 'sql_table_libre') t = champ(interieur, 'SQL') ? { type: 'table_libre', texte: champ(interieur, 'SQL'), alias } : null;
    if (t) t.bloc = interieur.id;
    return t;
  }

  private jointure(b: Block): Jointure | null {
    const table = this.source(b);
    if (!table) return null;
    const { mode = 'aucun', naturelle = false } = forme(b);
    const condition = mode === 'on' ? this.valeur(b, 'CONDITION') : null;
    const communes = mode === 'using' ? noms(champ(b, 'COMMUNES')) : [];
    let genre = (champ(b, 'GENRE') || 'INNER') as GenreJointure;
    // Sans condition, seule la jointure croisée est permise partout
    if (!condition && !communes.length && !naturelle) genre = 'CROSS';
    return { type: 'jointure', genre, naturelle, table, condition, communes, bloc: b.id, notes: this.notes(b) };
  }

  private conditions(b: Block): Expression | null {
    return this.assembler(this.valeurs(b, 'C', forme(b).n), 'AND');
  }

  private assembler(termes: Expression[], operateur: 'AND' | 'OR'): Expression | null {
    if (termes.length < 2) return termes[0] ?? null;
    const plats = termes.flatMap((t) => (t.type === 'logique' && t.operateur === operateur ? t.termes : [t]));
    return { type: 'logique', operateur, termes: plats };
  }

  private tris(b: Block, n = 0): ElementTri[] {
    return rangs(n).flatMap((k): ElementTri[] => {
      const expression = this.valeur(b, `T${k}`);
      if (!expression) return [];
      const m = /^(ASC|DESC)?\s*(?:NULLS (FIRST|LAST))?$/.exec(champ(b, `SENS${k}`));
      return [{ type: 'tri', expression, sens: (m?.[1] as ElementTri['sens']) ?? null, nuls: (m?.[2] as ElementTri['nuls']) ?? null }];
    });
  }

  // ---------------------------------------------------------------- expressions

  private valeurs(b: Block, prefixe: string, n = 0): Expression[] {
    return rangs(n).map((k) => this.valeur(b, `${prefixe}${k}`)).filter((e) => e !== null);
  }

  private valeur(b: Block, entree: string): Expression | null {
    const interieur = b.getInputTargetBlock(entree);
    return interieur && !interieur.isInsertionMarker() ? this.expression(interieur) : null;
  }

  expression(b: Block): Expression | null {
    const e = this.contenu(b);
    if (e) e.bloc = b.id;
    return e;
  }

  private contenu(b: Block): Expression | null {
    const f = forme(b);
    const v = (nom: string) => this.valeur(b, nom);
    switch (b.type) {
      case 'sql_simple':
        return lireValeur(champ(b, 'V'), this.dialecte);
      case 'sql_libre':
        return champ(b, 'SQL') ? { type: 'libre', texte: champ(b, 'SQL') } : null;
      case 'sql_logique':
        return this.assembler(this.valeurs(b, 'C', f.n), champ(b, 'OP') === 'OR' ? 'OR' : 'AND');
      case 'sql_non': {
        const x = v('X');
        return x && { type: 'unaire', operateur: 'NOT', expression: x };
      }
      case 'sql_condition':
        return this.condition(b, f);
      case 'sql_calcul': {
        const [gauche, droite] = [v('A'), v('B')];
        return gauche && droite && { type: 'binaire', operateur: champ(b, 'OP'), gauche, droite };
      }
      case 'sql_conversion': {
        const x = v('X');
        return x && { type: 'conversion', expression: x, typeSql: champ(b, 'TYPE') || 'TEXT' };
      }
      case 'sql_existe': {
        const r = this.corps(b);
        return r && { type: 'existe', requete: r };
      }
      case 'sql_sous_requete': {
        const r = this.corps(b);
        return r && { type: 'sous_requete', requete: r };
      }
      case 'sql_cas': {
        const branches = rangs(f.n).flatMap((k) => {
          const [quand, alors] = [v(`QUAND${k}`), v(`ALORS${k}`)];
          return quand && alors ? [{ quand, alors }] : [];
        });
        return branches.length ? { type: 'cas', base: v('BASE'), branches, sinon: v('SINON') } : null;
      }
      case 'sql_agregat':
      case 'sql_fonction':
      case 'sql_fenetre': {
        const nom = champ(b, 'NOM');
        if (!nom) return null;
        const args = this.valeurs(b, 'ARG', f.n);
        return {
          type: 'fonction', nom, distinct: f.distinct ?? false, arguments: args, filtre: null,
          fenetre: b.type === 'sql_fenetre' ? { partition: this.valeurs(b, 'P', f.partition), tri: this.tris(b, f.tri), cadre: champ(b, 'CADRE') || null } : null,
        };
      }
      default:
        return null;
    }
  }

  private condition(b: Block, f: Forme): Expression | null {
    const op = champ(b, 'OP');
    const expression = this.valeur(b, 'A');
    if (!expression) return null;
    const negation = op.startsWith('NOT ') || op === 'IS NOT NULL';
    switch (f.genre) {
      case 'nul':
        return { type: 'est_nul', expression, negation };
      case 'entre': {
        const [min, max] = [this.valeur(b, 'MIN'), this.valeur(b, 'MAX')];
        return min && max && { type: 'entre', expression, negation, min, max };
      }
      case 'liste': {
        const liste = this.valeurs(b, 'ITEM', f.n);
        const [seul] = liste;
        if (liste.length === 1 && seul!.type === 'sous_requete') return { type: 'dans_requete', expression, negation, requete: seul!.requete };
        return liste.length ? { type: 'dans_liste', expression, negation, liste } : null;
      }
      default: {
        const droite = this.valeur(b, 'B');
        return droite && { type: 'binaire', operateur: op, gauche: expression, droite };
      }
    }
  }
}
