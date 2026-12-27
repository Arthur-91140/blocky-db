/**
 * De l'arbre aux blocs. Chaque nœud retient l'identifiant de son bloc, ce qui
 * permet de surligner la même clause dans toutes les vues.
 */

import { copier, ecrireExpression, estAgregat } from '@blocky-db/sql';
import type {
  Dialecte, Expression, Fonction, Instruction, Logique, NomClause, Requete, Selection, Table, TableNommee,
} from '@blocky-db/sql';
import * as Blockly from 'blockly/core';

export type Etat = Blockly.serialization.blocks.State;
type Entree = Blockly.serialization.blocks.ConnectionState;

const uid = () => Blockly.utils.idGenerator.genUid();

/** Colonne, valeur ou constante : ce qui tient dans un champ blanc. */
export const estSimple = (e: Expression): boolean => ['colonne', 'etoile', 'nombre', 'texte', 'constante'].includes(e.type);

export const simple = (texte = ''): Etat => ({ type: 'sql_simple', id: uid(), fields: { V: texte } });
export const tableSimple = (nom = ''): Etat => ({ type: 'sql_table', id: uid(), fields: { T: nom } });

/** Opérateurs présentés par le bloc de condition. Les autres vont dans le bloc de calcul. */
const CONDITIONS = new Set([
  '=', '<>', '<', '<=', '>', '>=', 'LIKE', 'NOT LIKE', 'ILIKE', 'NOT ILIKE', 'GLOB', 'NOT GLOB', 'REGEXP', 'NOT REGEXP', 'MATCH', 'NOT MATCH',
  'SIMILAR TO', 'NOT SIMILAR TO', 'IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM', '~', '~*', '!~', '!~*', '@>', '<@', '&&',
]);

/** Enchaîne des blocs les uns sous les autres. */
export function pile(blocs: Etat[]): Etat {
  return blocs.reduceRight((suite, b) => ({ ...b, next: { block: suite } }));
}

export class VersBlocs {
  private readonly dialecte: Dialecte;

  constructor(dialecte: Dialecte) {
    this.dialecte = dialecte;
  }

  private ecrire(e: Expression): string {
    // Sur une copie : écrire remplace les emplacements, qui désignent ici le texte de l'éditeur
    return ecrireExpression(copier(e), this.dialecte);
  }

  // ---------------------------------------------------------------- instructions

  instruction(n: Instruction): Etat {
    const blocs = this.blocsDe(n);
    const [premier] = blocs;
    if (n.notes?.length) this.noter(premier!, n.notes);
    n.bloc = premier!.id!;
    return pile(blocs);
  }

  private blocsDe(n: Instruction): Etat[] {
    switch (n.type) {
      case 'lecture':
        return this.requete(n.requete);
      case 'instruction_libre':
        return [{ type: 'sql_instruction', id: uid(), fields: { SQL: n.texte } }];
      case 'insertion': {
        const fields: Record<string, string> = { TABLE: this.nomDe(n.table), CONFLIT: n.conflit ?? '' };
        n.colonnes.forEach((c, k) => (fields[`COL${k}`] = c));
        const blocs: Etat[] = [{ type: 'sql_insert', id: uid(), fields, extraState: { n: n.colonnes.length } }];
        if (n.requete) blocs.push(...this.requete(n.requete));
        for (const l of n.lignes) {
          blocs.push({ type: 'sql_values', id: uid(), extraState: { n: l.length }, inputs: this.fentes('V', l) });
        }
        return this.avecFin(blocs, n.fin);
      }
      case 'mise_a_jour': {
        const set: Etat = { type: 'sql_set', id: uid(), fields: {}, extraState: { n: n.affectations.length }, inputs: this.fentes('V', n.affectations.map((a) => a.valeur)) };
        n.affectations.forEach((a, k) => (set.fields![`COL${k}`] = a.colonne));
        const blocs = [this.ecriture('sql_update', n.table), this.clause(n, 'affectations', set)];
        if (n.filtre) blocs.push(this.clause(n, 'filtre', this.conditions('sql_where', n.filtre)));
        return this.avecFin(blocs, n.fin);
      }
      case 'suppression': {
        const blocs = [this.ecriture('sql_delete', n.table)];
        if (n.filtre) blocs.push(this.clause(n, 'filtre', this.conditions('sql_where', n.filtre)));
        return this.avecFin(blocs, n.fin);
      }
    }
  }

  private avecFin(blocs: Etat[], fin: string | null): Etat[] {
    if (fin) blocs.push({ type: 'sql_clause_libre', id: uid(), fields: { SQL: fin } });
    return blocs;
  }

  private ecriture(type: string, t: TableNommee): Etat {
    return { type, id: uid(), fields: { TABLE: this.nomDe(t), ALIAS: t.alias ?? '' }, extraState: { alias: t.alias !== null } };
  }

  private nomDe(t: TableNommee): string {
    return t.schema ? `${t.schema}.${t.nom}` : t.nom;
  }

  private noter(b: Etat, notes: string[]): void {
    const avant = (b.icons as { comment?: { text: string } } | undefined)?.comment?.text;
    b.icons = { comment: { text: [avant, ...notes].filter((x) => x).join('\n'), pinned: false } };
  }

  /** Relie le bloc d'une clause à son porteur, avec ses commentaires. */
  private clause(porteur: Selection | Requete | Extract<Instruction, { type: 'mise_a_jour' | 'suppression' }>, nom: NomClause, b: Etat): Etat {
    (porteur.blocDe ??= {})[nom] = b.id!;
    const notes = porteur.notesDe?.[nom];
    if (notes?.length) this.noter(b, notes);
    return b;
  }

  // ---------------------------------------------------------------- requêtes

  requete(r: Requete): Etat[] {
    const blocs: Etat[] = [];
    r.ctes.forEach((c, k) => {
      const b: Etat = {
        type: 'sql_with', id: uid(), fields: { NOM: c.nom, COLONNES: c.colonnes.join(', ') },
        extraState: { recursif: r.recursif && k === 0, colonnes: c.colonnes.length > 0, option: c.option },
        inputs: { CORPS: { block: pile(this.requete(c.requete)) } },
      };
      c.bloc = b.id!;
      if (c.notes?.length) this.noter(b, c.notes);
      blocs.push(b);
    });
    for (const s of r.selections) {
      if (s.lien) blocs.push({ type: 'sql_lien', id: uid(), fields: { LIEN: s.lien } });
      blocs.push(...this.selection(s));
    }
    if (r.tri.length) {
      const fields: Record<string, string> = {};
      r.tri.forEach((t, k) => (fields[`SENS${k}`] = [t.sens, t.nuls && `NULLS ${t.nuls}`].filter((x) => x).join(' ')));
      blocs.push(this.clause(r, 'tri', {
        type: 'sql_order', id: uid(), fields, extraState: { n: r.tri.length }, inputs: this.fentes('T', r.tri.map((t) => t.expression)),
      }));
    }
    if (r.limite || r.decalage) {
      blocs.push(this.clause(r, 'limite', {
        type: 'sql_limit', id: uid(), extraState: { decalage: r.decalage !== null },
        inputs: { N: this.fente(r.limite), ...(r.decalage ? { M: this.fente(r.decalage) } : {}) },
      }));
    }
    return this.avecFin(blocs, r.fin);
  }

  private selection(s: Selection): Etat[] {
    const fields: Record<string, string> = {};
    s.colonnes.forEach((c, k) => {
      if (c.alias !== null) fields[`ALIAS${k}`] = c.alias;
    });
    const blocs = [
      this.clause(s, 'colonnes', {
        type: 'sql_select', id: uid(), fields, extraState: { distinct: s.distinct, alias: s.colonnes.map((c) => c.alias !== null) },
        inputs: this.fentes('COL', s.colonnes.map((c) => c.expression)),
      }),
    ];
    if (s.source) {
      blocs.push(this.clause(s, 'source', {
        type: 'sql_from', id: uid(), fields: s.source.alias ? { ALIAS: s.source.alias } : {}, extraState: { alias: s.source.alias !== null },
        inputs: { SOURCE: this.source(s.source) },
      }));
    }
    for (const j of s.jointures) {
      const mode = j.communes.length ? 'using' : j.genre === 'CROSS' || j.naturelle || !j.condition ? 'aucun' : 'on';
      const b: Etat = {
        type: 'sql_join', id: uid(),
        fields: { GENRE: j.genre, ALIAS: j.table.alias ?? '', ...(j.communes.length ? { COMMUNES: j.communes.join(', ') } : {}) },
        extraState: { alias: j.table.alias !== null, mode, naturelle: j.naturelle },
        inputs: { SOURCE: this.source(j.table), ...(j.condition ? { CONDITION: this.fente(j.condition) } : {}) },
      };
      j.bloc = b.id!;
      if (j.notes?.length) this.noter(b, j.notes);
      blocs.push(b);
    }
    if (s.filtre) blocs.push(this.clause(s, 'filtre', this.conditions('sql_where', s.filtre)));
    if (s.groupes.length) {
      blocs.push(this.clause(s, 'groupes', { type: 'sql_group', id: uid(), extraState: { n: s.groupes.length }, inputs: this.fentes('G', s.groupes) }));
    }
    if (s.filtreGroupe) blocs.push(this.clause(s, 'filtreGroupe', this.conditions('sql_having', s.filtreGroupe)));
    if (s.fenetres) blocs.push({ type: 'sql_clause_libre', id: uid(), fields: { SQL: `WINDOW ${s.fenetres}` } });
    return blocs;
  }

  private source(t: Table): Entree {
    let b: Etat;
    switch (t.type) {
      case 'table':
        b = tableSimple(this.nomDe(t));
        t.bloc = b.id!;
        return { shadow: b };
      case 'table_requete':
        b = { type: 'sql_sous_requete', id: uid(), inputs: { CORPS: { block: pile(this.requete(t.requete)) } } };
        break;
      case 'table_libre':
        b = { type: 'sql_table_libre', id: uid(), fields: { SQL: t.texte } };
        break;
    }
    t.bloc = b.id!;
    return { shadow: tableSimple(), block: b };
  }

  /** Une ligne par condition reliée par AND. */
  private conditions(type: 'sql_where' | 'sql_having', e: Expression): Etat {
    const lignes = e.type === 'logique' && e.operateur === 'AND' ? e.termes : [e];
    return { type, id: uid(), extraState: { n: lignes.length }, inputs: this.fentes('C', lignes) };
  }

  // ---------------------------------------------------------------- expressions

  private fentes(prefixe: string, expressions: (Expression | null)[]): Record<string, Entree> {
    return Object.fromEntries(expressions.map((e, k) => [`${prefixe}${k}`, this.fente(e)]));
  }

  /** Remplit une entrée : un champ blanc si la valeur est simple, sinon un bloc posé par-dessus. */
  fente(e: Expression | null): Entree {
    if (e === null) return { shadow: simple() };
    if (!estSimple(e)) return { shadow: simple(), block: this.expression(e) };
    const b = simple(this.ecrire(e));
    e.bloc = b.id!;
    return { shadow: b };
  }

  expression(e: Expression): Etat {
    const b = this.contenu(e);
    b.id ??= uid();
    e.bloc = b.id;
    return b;
  }

  private contenu(e: Expression): Etat {
    switch (e.type) {
      case 'logique':
        return this.logique(e);
      case 'unaire':
        if (e.operateur === 'NOT') return { type: 'sql_non', inputs: { X: this.fente(e.expression) } };
        return this.libre(e);
      case 'binaire':
        return {
          type: CONDITIONS.has(e.operateur) ? 'sql_condition' : 'sql_calcul', fields: { OP: e.operateur },
          ...(CONDITIONS.has(e.operateur) ? { extraState: { genre: 'simple', n: 1 } } : {}),
          inputs: { A: this.fente(e.gauche), B: this.fente(e.droite) },
        };
      case 'est_nul':
        return {
          type: 'sql_condition', extraState: { genre: 'nul', n: 0 }, fields: { OP: e.negation ? 'IS NOT NULL' : 'IS NULL' },
          inputs: { A: this.fente(e.expression) },
        };
      case 'entre':
        return {
          type: 'sql_condition', extraState: { genre: 'entre', n: 0 }, fields: { OP: e.negation ? 'NOT BETWEEN' : 'BETWEEN' },
          inputs: { A: this.fente(e.expression), MIN: this.fente(e.min), MAX: this.fente(e.max) },
        };
      case 'dans_liste':
        return {
          type: 'sql_condition', extraState: { genre: 'liste', n: e.liste.length }, fields: { OP: e.negation ? 'NOT IN' : 'IN' },
          inputs: { A: this.fente(e.expression), ...this.fentes('ITEM', e.liste) },
        };
      case 'dans_requete':
        return {
          type: 'sql_condition', extraState: { genre: 'liste', n: 1 }, fields: { OP: e.negation ? 'NOT IN' : 'IN' },
          inputs: { A: this.fente(e.expression), ITEM0: { shadow: simple(), block: this.sousRequete(e.requete) } },
        };
      case 'existe':
        return { type: 'sql_existe', inputs: { CORPS: { block: pile(this.requete(e.requete)) } } };
      case 'sous_requete':
        return this.sousRequete(e.requete);
      case 'conversion':
        return { type: 'sql_conversion', fields: { TYPE: e.typeSql }, inputs: { X: this.fente(e.expression) } };
      case 'cas':
        return {
          type: 'sql_cas', extraState: { n: e.branches.length, base: e.base !== null, sinon: e.sinon !== null },
          inputs: {
            ...(e.base ? { BASE: this.fente(e.base) } : {}), ...this.fentes('QUAND', e.branches.map((b) => b.quand)),
            ...this.fentes('ALORS', e.branches.map((b) => b.alors)), ...(e.sinon ? { SINON: this.fente(e.sinon) } : {}),
          },
        };
      case 'fonction':
        return this.fonction(e);
      case 'libre':
        return { type: 'sql_libre', fields: { SQL: e.texte } };
      default:
        return simple(this.ecrire(e));
    }
  }

  private libre(e: Expression): Etat {
    return { type: 'sql_libre', fields: { SQL: this.ecrire(e) } };
  }

  private sousRequete(r: Requete): Etat {
    return { type: 'sql_sous_requete', id: uid(), inputs: { CORPS: { block: pile(this.requete(r)) } } };
  }

  private logique(e: Logique): Etat {
    return { type: 'sql_logique', fields: { OP: e.operateur }, extraState: { n: e.termes.length }, inputs: this.fentes('C', e.termes) };
  }

  private fonction(e: Fonction): Etat {
    // FILTER n'a pas de bloc : l'appel entier reste en SQL libre
    if (e.filtre) return this.libre(e);
    const args = this.fentes('ARG', e.arguments);
    if (e.fenetre) {
      const { partition, tri, cadre } = e.fenetre;
      const fields: Record<string, string> = { NOM: e.nom, CADRE: cadre ?? '' };
      tri.forEach((t, k) => (fields[`SENS${k}`] = [t.sens, t.nuls && `NULLS ${t.nuls}`].filter((x) => x).join(' ')));
      return {
        type: 'sql_fenetre', fields,
        extraState: { n: e.arguments.length, distinct: e.distinct, partition: partition.length, tri: tri.length, cadre: cadre !== null },
        inputs: { ...args, ...this.fentes('P', partition), ...this.fentes('T', tri.map((t) => t.expression)) },
      };
    }
    return {
      type: estAgregat(e.nom) ? 'sql_agregat' : 'sql_fonction', fields: { NOM: e.nom },
      extraState: { n: e.arguments.length, distinct: e.distinct }, inputs: args,
    };
  }
}
