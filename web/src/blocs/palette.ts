/** Palette de gauche : une entrée par clause, avec les blocs qui vont avec. */

import * as Blockly from 'blockly/core';
import { textes } from '../etat/preferences.ts';
import { schemaActuel } from '../etat/sources.ts';
import { conditionVide } from './definitions.ts';
import type { StyleBloc } from './rendu.ts';
import { pile, simple, tableSimple } from './versBlocs.ts';
import type { Etat } from './versBlocs.ts';

type Contenu = Etat | string;

const fente = (texte = '') => ({ shadow: simple(texte) });
const bloc = (type: string, reste: Partial<Etat> = {}): Etat => ({ type, ...reste }) as Etat;
const condition = (op: string, genre: string, inputs: Etat['inputs'], n = 0): Etat =>
  bloc('sql_condition', { fields: { OP: op }, extraState: { genre, n }, inputs: { A: fente(), ...inputs } });
const agregat = (nom: string, valeur = ''): Etat => bloc('sql_agregat', { fields: { NOM: nom }, extraState: { n: 1, distinct: false }, inputs: { ARG0: fente(valeur) } });
const requeteCourte = (table: string, colonne = '*'): Etat =>
  pile([
    bloc('sql_select', { extraState: { distinct: false, alias: [false] }, inputs: { COL0: fente(colonne) } }),
    bloc('sql_from', { extraState: { alias: false }, inputs: { SOURCE: { shadow: tableSimple(table) } } }),
  ]);
const conditions = (type: string): Etat => bloc(type, { extraState: { n: 1 }, inputs: { C0: { shadow: simple(), block: conditionVide() } } });
const jointure = (genre: string, mode: string): Etat =>
  bloc('sql_join', {
    fields: { GENRE: genre }, extraState: { alias: false, mode, naturelle: false },
    inputs: { SOURCE: { shadow: tableSimple() }, ...(mode === 'on' ? { CONDITION: { shadow: simple(), block: conditionVide() } } : {}) },
  });

const FILTRES = (): Contenu[] => [
  conditionVide(),
  condition('LIKE', 'simple', { B: fente("'%'") }),
  condition('IN', 'liste', { ITEM0: fente(), ITEM1: fente() }, 2),
  condition('BETWEEN', 'entre', { MIN: fente(), MAX: fente() }),
  condition('IS NULL', 'nul', {}),
  bloc('sql_logique', { fields: { OP: 'OR' }, extraState: { n: 2 }, inputs: { C0: { shadow: simple(), block: conditionVide() }, C1: { shadow: simple(), block: conditionVide() } } }),
  bloc('sql_non', { inputs: { X: { shadow: simple(), block: conditionVide() } } }),
];

const VALEURS = (): Contenu[] => [
  simple(),
  bloc('sql_calcul', { fields: { OP: '+' }, inputs: { A: fente(), B: fente() } }),
  bloc('sql_fonction', { fields: { NOM: 'ROUND' }, extraState: { n: 2, distinct: false }, inputs: { ARG0: fente(), ARG1: fente('1') } }),
  bloc('sql_cas', {
    extraState: { n: 1, base: false, sinon: true },
    inputs: { QUAND0: { shadow: simple(), block: conditionVide() }, ALORS0: fente(), SINON: fente() },
  }),
  bloc('sql_conversion', { fields: { TYPE: 'TEXT' }, inputs: { X: fente() } }),
];

export interface Categorie {
  nom: string;
  style: StyleBloc;
  contenu: () => Contenu[];
}

/** Une table à proposer par défaut : la première de la base. */
const premiereTable = () => schemaActuel().tables.find((x) => x.genre === 'table')?.nom ?? '';

export const CATEGORIES: Categorie[] = [
  {
    nom: 'SELECT', style: 'select',
    contenu: () => [requeteCourte(premiereTable()), bloc('sql_select', { extraState: { distinct: false, alias: [false] }, inputs: { COL0: fente('*') } }), textes().blocs.autres, ...VALEURS()],
  },
  {
    nom: 'FROM', style: 'source',
    contenu: () => [
      bloc('sql_from', { extraState: { alias: false }, inputs: { SOURCE: { shadow: tableSimple(premiereTable()) } } }),
      bloc('sql_sous_requete', { inputs: { CORPS: { block: requeteCourte(premiereTable()) } } }),
    ],
  },
  { nom: 'JOIN', style: 'source', contenu: () => [jointure('INNER', 'on'), jointure('LEFT', 'on'), jointure('CROSS', 'aucun')] },
  {
    nom: 'WHERE', style: 'filtre',
    contenu: () => [conditions('sql_where'), ...FILTRES(), bloc('sql_existe', { inputs: { CORPS: { block: requeteCourte(premiereTable(), '1') } } })],
  },
  {
    nom: 'GROUP BY', style: 'groupe',
    contenu: () => [
      bloc('sql_group', { extraState: { n: 1 }, inputs: { G0: fente() } }),
      agregat('COUNT', '*'), agregat('SUM'), agregat('AVG'), agregat('MIN'), agregat('MAX'),
      bloc('sql_fenetre', { fields: { NOM: 'ROW_NUMBER' }, extraState: { n: 0, distinct: false, partition: 1, tri: 1, cadre: false }, inputs: { P0: fente(), T0: fente() } }),
    ],
  },
  { nom: 'HAVING', style: 'filtre', contenu: () => [conditions('sql_having'), agregat('COUNT', '*'), conditionVide()] },
  { nom: 'ORDER BY', style: 'tri', contenu: () => [bloc('sql_order', { extraState: { n: 1 }, inputs: { T0: fente() } })] },
  { nom: 'LIMIT', style: 'tri', contenu: () => [bloc('sql_limit', { extraState: { decalage: false }, inputs: { N: fente('10') } })] },
  {
    nom: 'WITH', style: 'select',
    contenu: () => [bloc('sql_with', { fields: { NOM: 'etape' }, extraState: { recursif: false, colonnes: false, option: null }, inputs: { CORPS: { block: requeteCourte(premiereTable()) } } })],
  },
  {
    nom: 'UNION', style: 'select',
    contenu: () => ['UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT'].map((l) => pile([bloc('sql_lien', { fields: { LIEN: l } }), requeteCourte(premiereTable())])),
  },
  {
    nom: 'INSERT', style: 'ecrit',
    contenu: () => [
      pile([bloc('sql_insert', { extraState: { n: 2 }, fields: { TABLE: premiereTable() } }), bloc('sql_values', { extraState: { n: 2 }, inputs: { V0: fente(), V1: fente() } })]),
      bloc('sql_values', { extraState: { n: 2 }, inputs: { V0: fente(), V1: fente() } }),
    ],
  },
  {
    nom: 'UPDATE', style: 'ecrit',
    contenu: () => [
      pile([bloc('sql_update', { extraState: { alias: false }, fields: { TABLE: premiereTable() } }), bloc('sql_set', { extraState: { n: 1 }, inputs: { V0: fente() } }), conditions('sql_where')]),
      bloc('sql_set', { extraState: { n: 1 }, inputs: { V0: fente() } }),
    ],
  },
  { nom: 'DELETE', style: 'ecrit', contenu: () => [pile([bloc('sql_delete', { extraState: { alias: false }, fields: { TABLE: premiereTable() } }), conditions('sql_where')])] },
  { nom: '', style: 'libre', contenu: () => [bloc('sql_instruction'), bloc('sql_clause_libre'), bloc('sql_libre'), bloc('sql_table_libre')] },
];

/** Un filet sépare la lecture, l'écriture et le SQL libre. */
const OUVRENT_UN_GROUPE = new Set(['INSERT', '']);

const cle = (c: Categorie) => `PALETTE_${c.nom || 'LIBRE'}`;

/** Carré de couleur devant le nom, au lieu du filet de Blockly. */
class CategorieColoree extends Blockly.ToolboxCategory {
  override setSelected(choisie: boolean): void {
    super.setSelected(choisie);
    if (this.rowDiv_) this.rowDiv_.style.backgroundColor = '';
  }
}

Blockly.registry.register(Blockly.registry.Type.TOOLBOX_ITEM, Blockly.ToolboxCategory.registrationName, CategorieColoree, true);

export function definitionPalette(): Blockly.utils.toolbox.ToolboxDefinition {
  return {
    kind: 'categoryToolbox',
    contents: CATEGORIES.flatMap((c) => [
      ...(OUVRENT_UN_GROUPE.has(c.nom) ? [{ kind: 'sep' }] : []),
      { kind: 'category', name: c.nom || textes().blocs.libre, custom: cle(c), cssConfig: { row: `blocklyToolboxCategory ${c.style}` } },
    ]),
  } as unknown as Blockly.utils.toolbox.ToolboxDefinition;
}

export function brancherPalette(espace: Blockly.WorkspaceSvg): void {
  for (const c of CATEGORIES) {
    espace.registerToolboxCategoryCallback(cle(c), () =>
      c.contenu().map((x) => (typeof x === 'string' ? { kind: 'label', text: x } : { kind: 'block', ...x })) as Blockly.utils.toolbox.FlyoutDefinition,
    );
  }
}
