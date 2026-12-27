/** Les blocs : leur forme, leurs champs et leurs façons de s'emboîter. */

import { AGREGATS, FONCTIONS, FONCTIONS_FENETRE, GENRES_JOINTURE, LIENS, lireExpression } from '@blocky-db/sql';
import * as Blockly from 'blockly/core';
import { textes } from '../etat/preferences.ts';
import { schemaActuel } from '../etat/sources.ts';
import { ChampBouton, ChampChoix, ChampMot, ChampNom, ChampSql, ChampTitre } from './champs.ts';
import type { Choix } from './champs.ts';
import { choixDeColonnesVisees, choixDeTables, choixDeValeurs, interpreter } from './portee.ts';
import type { StyleBloc } from './rendu.ts';
import { VersBlocs, estSimple, simple } from './versBlocs.ts';
import type { Etat } from './versBlocs.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- chaque type de bloc a sa propre forme
type Forme = Record<string, any>;

export interface BlocSql extends Blockly.BlockSvg {
  forme: Forme;
}

const t = () => textes().blocs;
const CARRE = 3;

// ------------------------------------------------------------------ changer la forme d'un bloc

type EtatComplet = Etat & { extraState: Forme; inputs: NonNullable<Etat['inputs']>; fields: NonNullable<Etat['fields']> };

/**
 * Change la forme d'un bloc : on enregistre son état, on le modifie, et on
 * reconstruit le bloc à la même place. Les blocs imbriqués et la suite de la
 * pile reviennent avec lui.
 */
export function remodeler(bloc: Blockly.BlockSvg, modifier: (e: EtatComplet) => void, ouvrir?: string): void {
  const { workspace } = bloc;
  const etat = Blockly.serialization.blocks.save(bloc, { addCoordinates: true }) as EtatComplet;
  etat.extraState ??= {};
  etat.inputs ??= {};
  etat.fields ??= {};
  modifier(etat);
  const parent = (bloc.outputConnection ?? bloc.previousConnection)?.targetConnection ?? undefined;
  const groupe = Blockly.Events.getGroup();
  if (!groupe) Blockly.Events.setGroup(true);
  bloc.dispose(false);
  const neuf = Blockly.serialization.blocks.appendInternal(etat, workspace, parent ? { parentConnection: parent } : {}) as Blockly.BlockSvg;
  Blockly.Events.setGroup(groupe);
  if ('getSvgRoot' in neuf) {
    void Blockly.renderManagement.finishQueuedRenders().then(() => {
      if (neuf.isDisposed()) return;
      // Supprimer l'ancien bloc a donné la main à son voisin : on la reprend
      Blockly.getFocusManager().focusNode(neuf);
      if (!ouvrir) return;
      // Ouvre tout de suite le champ qui vient d'apparaître
      const champ = neuf.getField(ouvrir) ?? neuf.getInputTargetBlock(ouvrir)?.getField('V') ?? neuf.getInputTargetBlock(ouvrir)?.getInputTargetBlock('A')?.getField('V');
      champ?.showEditor();
    });
  }
}

interface Rangs {
  entrees?: string[];
  champs?: string[];
}

function retirerRang(e: EtatComplet, { entrees = [], champs = [] }: Rangs, rang: number, total: number): void {
  const decaler = (objet: Record<string, unknown>, prefixe: string) => {
    for (let k = rang; k < total; k++) {
      const suivant = objet[`${prefixe}${k + 1}`];
      if (k + 1 < total && suivant !== undefined) objet[`${prefixe}${k}`] = suivant;
      else delete objet[`${prefixe}${k}`];
    }
  };
  for (const p of entrees) decaler(e.inputs, p);
  for (const p of champs) decaler(e.fields, p);
}

const vide = () => ({ shadow: simple() });
export const conditionVide = (): Etat => ({
  type: 'sql_condition', fields: { OP: '=' }, extraState: { genre: 'simple', n: 1 }, inputs: { A: vide(), B: vide() },
});

// ------------------------------------------------------------------ morceaux communs

const plus = (b: BlocSql, texte: string, modifier: (e: EtatComplet) => void, ouvrir?: string) =>
  new ChampBouton(texte, () => remodeler(b, modifier, ouvrir));

const discret = (b: BlocSql, texte: string, aide: string, modifier: (e: EtatComplet) => void, ouvrir?: string) =>
  new ChampBouton(texte, () => remodeler(b, modifier, ouvrir), { discret: true, aide });

/** Petite croix qui retire une ligne, une colonne ou une valeur. */
const croix = (b: BlocSql, rangs: Rangs, rang: number, total: number, compteur = 'n') =>
  discret(b, '×', t().retirer, (e) => {
    retirerRang(e, rangs, rang, total);
    e.extraState[compteur] = total - 1;
  });

const operateurs = (liste: readonly string[]): Choix[] => liste.map((o) => ({ valeur: o, detail: t().operateurs[o] ?? '' }));

const champTable = (b: BlocSql, valeur = '') => new ChampChoix(valeur, { choix: () => choixDeTables(b), libre: (s) => (s ? [{ valeur: s }] : []) });
const champColonne = (b: BlocSql) => new ChampChoix('', { choix: () => choixDeColonnesVisees(b), libre: (s) => (s ? [{ valeur: s }] : []), indication: () => t().sansChoix });

const SENS = ['', 'ASC', 'DESC', 'ASC NULLS FIRST', 'ASC NULLS LAST', 'DESC NULLS FIRST', 'DESC NULLS LAST'];
const champSens = () =>
  new ChampChoix('', { choix: () => SENS.map((s) => ({ valeur: s, texte: s || 'ASC (auto)', detail: t().sens[s] ?? '' })), vide: 'ASC' });

/** Donne ou montre l'alias d'une table. */
function alias(b: BlocSql, entree: Blockly.Input, f: Forme): void {
  if (f.alias) entree.appendField(new ChampMot('AS')).appendField(new ChampNom(''), 'ALIAS');
  else entree.appendField(discret(b, 'AS', t().alias, (e) => (e.extraState.alias = true), 'ALIAS'));
}

// ------------------------------------------------------------------ enregistrement

interface Definition {
  style: StyleBloc;
  forme?: Forme;
  /** Types de blocs acceptés juste au-dessus. Absent pour une valeur. */
  apres?: string[] | null;
  /** Nom de cette clause pour celles qui la suivent. null si rien ne peut suivre. */
  soi?: string | null;
  /** Emplacements où une valeur s'emboîte. */
  sortie?: string[];
  classe?: string;
  construire: (b: BlocSql, f: Forme) => void;
}

function definir(type: string, d: Definition): void {
  const former = (b: BlocSql) => {
    for (const i of [...b.inputList]) b.removeInput(i.name);
    d.construire(b, b.forme);
  };
  Blockly.Blocks[type] = {
    init(this: BlocSql) {
      this.forme = structuredClone(d.forme ?? {});
      this.setStyle(d.style);
      this.setInputsInline(true);
      this.setTooltip(() => t().aide[type] ?? '');
      if (d.sortie) {
        this.setOutput(true, d.sortie);
        this.setOutputShape(CARRE);
      }
      if (d.apres !== undefined) this.setPreviousStatement(true, d.apres);
      if (d.soi) this.setNextStatement(true, d.soi);
      former(this);
      // Un espace sans affichage, comme dans les tests, n'a pas de style
      if (d.classe && 'addClass' in this) this.addClass(d.classe);
    },
    saveExtraState(this: BlocSql) {
      return this.forme;
    },
    loadExtraState(this: BlocSql, forme: Forme) {
      this.forme = { ...structuredClone(d.forme ?? {}), ...structuredClone(forme) };
      former(this);
    },
  };
}

const VALEUR = ['Valeur'];
const valeur = (b: BlocSql, nom: string) => b.appendValueInput(nom).setCheck(VALEUR);

/** Ce qui peut précéder la fin d'une requête. */
const LECTURE = ['select', 'from', 'join', 'where', 'group', 'having', 'libre'];

export function definirLesBlocs(): void {
  if (Blockly.Blocks.sql_select) return;

  // ---------------------------------------------------------------- lecture

  definir('sql_with', {
    style: 'select', forme: { recursif: false, colonnes: false, option: null }, apres: ['with', 'corps'], soi: 'with',
    construire: (b, f) => {
      const e = b.appendDummyInput('TETE').appendField(new ChampTitre('WITH'));
      if (f.recursif) e.appendField(new ChampMot('RECURSIVE'));
      e.appendField(new ChampNom(''), 'NOM');
      if (f.colonnes) e.appendField(new ChampMot('(')).appendField(new ChampNom(''), 'COLONNES').appendField(new ChampMot(')'));
      e.appendField(new ChampMot('AS'));
      e.appendField(discret(b, 'RECURSIVE', t().recursif, (x) => (x.extraState.recursif = !f.recursif)));
      if (!f.colonnes) e.appendField(discret(b, '( )', t().colonnes, (x) => (x.extraState.colonnes = true), 'COLONNES'));
      b.appendStatementInput('CORPS').setCheck('corps');
    },
  });

  definir('sql_select', {
    style: 'select', forme: { distinct: false, alias: [false] }, apres: ['with', 'lien', 'insert', 'corps'], soi: 'select',
    construire: (b, f) => {
      const montres = f.alias as boolean[];
      const n = montres.length;
      montres.forEach((montre, k) => {
        const e = valeur(b, `COL${k}`);
        if (k === 0) {
          e.appendField(new ChampTitre('SELECT'));
          if (f.distinct) e.appendField(new ChampMot('DISTINCT'));
        } else e.appendField(new ChampTitre(''));
        const fin = b.appendEndRowInput(`FIN${k}`);
        if (montre) fin.appendField(new ChampMot('AS')).appendField(new ChampNom(''), `ALIAS${k}`);
        else fin.appendField(discret(b, 'AS', t().alias, (x) => (x.extraState.alias[k] = true), `ALIAS${k}`));
        if (n > 1) {
          fin.appendField(discret(b, '×', t().retirer, (x) => {
            retirerRang(x, { entrees: ['COL'], champs: ['ALIAS'] }, k, n);
            x.extraState.alias.splice(k, 1);
          }));
        }
        if (k === 0) fin.appendField(discret(b, 'DISTINCT', t().distinct, (x) => (x.extraState.distinct = !f.distinct)));
        if (k === n - 1) {
          fin.appendField(plus(b, t().colonne, (x) => {
            x.extraState.alias.push(false);
            x.inputs[`COL${n}`] = vide();
          }, `COL${n}`));
        }
      });
    },
  });

  definir('sql_from', {
    style: 'source', forme: { alias: false }, apres: ['select'], soi: 'from',
    construire: (b, f) => {
      b.appendValueInput('SOURCE').setCheck('Table').appendField(new ChampTitre('FROM'));
      alias(b, b.appendDummyInput('SUITE'), f);
    },
  });

  definir('sql_join', {
    style: 'source', forme: { alias: false, mode: 'on', naturelle: false }, apres: ['from', 'join'], soi: 'join',
    construire: (b, f) => {
      const genre = new ChampChoix('INNER', {
        choix: () => GENRES_JOINTURE.map((g) => ({ valeur: g, detail: t().genres[g]! })),
        valider: (g) => {
          if ((g === 'CROSS') === (b.getFieldValue('GENRE') === 'CROSS')) return true;
          remodeler(b, (e) => {
            e.fields.GENRE = g;
            e.extraState = { ...e.extraState, mode: g === 'CROSS' ? 'aucun' : 'on', naturelle: false };
            if (g === 'CROSS') delete e.inputs.CONDITION;
            else e.inputs.CONDITION = { shadow: simple(), block: conditionVide() };
          }, g === 'CROSS' ? undefined : 'CONDITION');
          return false;
        },
      });
      const e = b.appendValueInput('SOURCE').setCheck('Table').appendField(new ChampTitre('JOIN'));
      if (f.naturelle) e.appendField(new ChampMot('NATURAL'));
      e.appendField(genre, 'GENRE');
      alias(b, b.appendDummyInput('SUITE'), f);
      if (f.mode === 'on') {
        valeur(b, 'CONDITION').appendField(new ChampMot('ON'));
        b.appendDummyInput('BASCULE').appendField(discret(b, 'USING', t().using, (x) => {
          x.extraState.mode = 'using';
          delete x.inputs.CONDITION;
        }, 'COMMUNES'));
      } else if (f.mode === 'using') {
        b.appendDummyInput('CONDITION')
          .appendField(new ChampMot('USING')).appendField(new ChampNom(''), 'COMMUNES')
          .appendField(discret(b, 'ON', t().on, (x) => {
            x.extraState.mode = 'on';
            x.inputs.CONDITION = { shadow: simple(), block: conditionVide() };
          }, 'CONDITION'));
      }
    },
  });

  for (const [type, titre, apres, soi] of [
    ['sql_where', 'WHERE', ['select', 'from', 'join', 'delete', 'set'], 'where'],
    ['sql_having', 'HAVING', ['select', 'from', 'join', 'where', 'group'], 'having'],
  ] as const) {
    definir(type, {
      style: 'filtre', forme: { n: 1 }, apres: [...apres], soi,
      construire: (b, f) => {
        for (let k = 0; k < f.n; k++) {
          valeur(b, `C${k}`).appendField(new ChampTitre(k === 0 ? titre : 'AND'));
          const fin = b.appendEndRowInput(`FIN${k}`);
          if (f.n > 1) fin.appendField(croix(b, { entrees: ['C'] }, k, f.n));
          if (k === f.n - 1) {
            fin.appendField(plus(b, t().condition, (x) => {
              x.inputs[`C${f.n}`] = { shadow: simple(), block: conditionVide() };
              x.extraState.n = f.n + 1;
            }, `C${f.n}`));
          }
        }
      },
    });
  }

  definir('sql_group', {
    style: 'groupe', forme: { n: 1 }, apres: ['select', 'from', 'join', 'where'], soi: 'group',
    construire: (b, f) => {
      for (let k = 0; k < f.n; k++) {
        const e = valeur(b, `G${k}`);
        if (k === 0) e.appendField(new ChampTitre('GROUP BY'));
        if (f.n > 1) b.appendDummyInput(`FIN${k}`).appendField(croix(b, { entrees: ['G'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(plus(b, t().groupe, (x) => {
        x.inputs[`G${f.n}`] = vide();
        x.extraState.n = f.n + 1;
      }, `G${f.n}`));
    },
  });

  definir('sql_order', {
    style: 'tri', forme: { n: 1 }, apres: [...LECTURE], soi: 'order',
    construire: (b, f) => {
      for (let k = 0; k < f.n; k++) {
        const e = valeur(b, `T${k}`);
        if (k === 0) e.appendField(new ChampTitre('ORDER BY'));
        const fin = b.appendDummyInput(`FIN${k}`).appendField(champSens(), `SENS${k}`);
        if (f.n > 1) fin.appendField(croix(b, { entrees: ['T'], champs: ['SENS'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(plus(b, t().colonne, (x) => {
        x.inputs[`T${f.n}`] = vide();
        x.extraState.n = f.n + 1;
      }, `T${f.n}`));
    },
  });

  definir('sql_limit', {
    style: 'tri', forme: { decalage: false }, apres: [...LECTURE, 'order'], soi: 'limit',
    construire: (b, f) => {
      valeur(b, 'N').appendField(new ChampTitre('LIMIT'));
      if (f.decalage) {
        valeur(b, 'M').appendField(new ChampMot('OFFSET'));
        b.appendDummyInput('FIN').appendField(discret(b, '×', t().retirer, (x) => {
          x.extraState.decalage = false;
          delete x.inputs.M;
        }));
      } else {
        b.appendDummyInput('FIN').appendField(discret(b, 'OFFSET', textes().blocs.aide.sql_limit!, (x) => {
          x.extraState.decalage = true;
          x.inputs.M = { shadow: simple('10') };
        }));
      }
    },
  });

  definir('sql_lien', {
    style: 'select', apres: [...LECTURE], soi: 'lien',
    construire: (b) => {
      const choix = () => LIENS.filter((l) => schemaActuel().dialecte === 'postgres' || !/^(INTERSECT|EXCEPT) ALL$/.test(l)).map((l) => ({ valeur: l, detail: t().liens[l] ?? '' }));
      b.appendDummyInput('TETE').appendField(new ChampChoix('UNION', { choix, mot: true }), 'LIEN');
    },
  });

  // ---------------------------------------------------------------- écriture

  definir('sql_insert', {
    style: 'ecrit', forme: { n: 1 }, soi: 'insert',
    construire: (b, f) => {
      const e = b.appendDummyInput('TETE').appendField(new ChampTitre('INSERT'));
      e.appendField(new ChampChoix('', {
        choix: () => ['', 'OR IGNORE', 'OR REPLACE', 'OR ABORT', 'OR FAIL', 'OR ROLLBACK'].map((v) => ({ valeur: v, texte: v ? `${v} INTO` : 'INTO' })), vide: 'INTO',
        mot: true,
      }), 'CONFLIT').appendField(champTable(b), 'TABLE');
      for (let k = 0; k < f.n; k++) {
        const c = b.appendDummyInput(`C${k}`).appendField(champColonne(b), `COL${k}`);
        c.appendField(croix(b, { champs: ['COL'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(plus(b, t().colonne, (x) => (x.extraState.n = f.n + 1), `COL${f.n}`));
    },
  });

  definir('sql_values', {
    style: 'ecrit', forme: { n: 1 }, apres: ['insert', 'values'], soi: 'values',
    construire: (b, f) => {
      for (let k = 0; k < f.n; k++) {
        const e = valeur(b, `V${k}`);
        if (k === 0) e.appendField(new ChampTitre('VALUES'));
        if (f.n > 1) b.appendDummyInput(`FIN${k}`).appendField(croix(b, { entrees: ['V'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(plus(b, t().valeur, (x) => {
        x.inputs[`V${f.n}`] = vide();
        x.extraState.n = f.n + 1;
      }, `V${f.n}`));
    },
  });

  for (const [type, titre, soi] of [['sql_update', 'UPDATE', 'update'], ['sql_delete', 'DELETE FROM', 'delete']] as const) {
    definir(type, {
      style: 'ecrit', forme: { alias: false }, soi,
      construire: (b, f) => {
        const e = b.appendDummyInput('TETE').appendField(new ChampTitre(titre)).appendField(champTable(b), 'TABLE');
        alias(b, e, f);
      },
    });
  }

  definir('sql_set', {
    style: 'ecrit', forme: { n: 1 }, apres: ['update'], soi: 'set',
    construire: (b, f) => {
      for (let k = 0; k < f.n; k++) {
        valeur(b, `V${k}`).appendField(new ChampTitre(k === 0 ? 'SET' : '')).appendField(champColonne(b), `COL${k}`).appendField(new ChampMot('='));
        const fin = b.appendEndRowInput(`FIN${k}`);
        if (f.n > 1) fin.appendField(croix(b, { entrees: ['V'], champs: ['COL'] }, k, f.n));
        if (k === f.n - 1) {
          fin.appendField(plus(b, t().colonne, (x) => {
            x.inputs[`V${f.n}`] = vide();
            x.extraState.n = f.n + 1;
          }, `COL${f.n}`));
        }
      }
    },
  });

  // ---------------------------------------------------------------- SQL libre

  definir('sql_instruction', { style: 'libre', construire: (b) => void b.appendDummyInput('TETE').appendField(new ChampSql(''), 'SQL') });
  definir('sql_clause_libre', { style: 'libre', apres: null, soi: 'libre', construire: (b) => void b.appendDummyInput('TETE').appendField(new ChampSql(''), 'SQL') });
  definir('sql_libre', { style: 'libre', sortie: VALEUR, construire: (b) => void b.appendDummyInput('TETE').appendField(new ChampSql(''), 'SQL') });
  definir('sql_table_libre', { style: 'libre', sortie: ['Table'], construire: (b) => void b.appendDummyInput('TETE').appendField(new ChampSql(''), 'SQL') });

  // ---------------------------------------------------------------- valeurs

  definir('sql_simple', {
    style: 'suiveur', sortie: VALEUR, classe: 'bloc-puce',
    construire: (b) => {
      const champ = new ChampChoix('', {
        choix: () => choixDeValeurs(b),
        libre: interpreter,
        indication: () => t().sansTable,
        // Une expression composée devient de vrais blocs
        valider: (v) => {
          const { dialecte } = schemaActuel();
          if (v === '*' || v.endsWith('.*')) return true;
          const e = lireExpression(v, { dialecte });
          if (estSimple(e)) return true;
          const connexion = b.outputConnection?.targetConnection;
          const { workspace } = b;
          const etat = new VersBlocs(dialecte).expression(e);
          if (!b.isShadow()) b.dispose(false);
          Blockly.serialization.blocks.appendInternal(etat, workspace, connexion ? { parentConnection: connexion } : {});
          return false;
        },
      });
      b.appendDummyInput('TETE').appendField(champ, 'V');
    },
  });

  definir('sql_table', {
    style: 'suiveur', sortie: ['Table'], classe: 'bloc-puce',
    construire: (b) => void b.appendDummyInput('TETE').appendField(champTable(b), 'T'),
  });

  definir('sql_condition', {
    style: 'filtre', forme: { genre: 'simple', n: 1 }, sortie: VALEUR,
    construire: (b, f) => {
      const liste = () => {
        const communs = ['=', '<>', '<', '<=', '>', '>=', 'LIKE', 'NOT LIKE'];
        const propres = schemaActuel().dialecte === 'postgres' ? ['ILIKE', 'NOT ILIKE', '~', '~*', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM'] : ['GLOB', 'IS', 'IS NOT'];
        return operateurs([...communs, 'IN', 'NOT IN', 'BETWEEN', 'NOT BETWEEN', 'IS NULL', 'IS NOT NULL', ...propres]);
      };
      const genreDe = (op: string) => (/NULL$/.test(op) ? 'nul' : /BETWEEN$/.test(op) ? 'entre' : /(^| )IN$/.test(op) ? 'liste' : 'simple');
      valeur(b, 'A');
      const suite = b.appendDummyInput('SUITE');
      suite.appendField(new ChampChoix('=', {
        choix: liste,
        // Changer d'opérateur peut changer le nombre de valeurs à donner
        valider: (op) => {
          const genre = genreDe(op);
          if (genre === f.genre) return true;
          remodeler(b, (e) => {
            const droite = e.inputs.B ?? e.inputs.MIN ?? e.inputs.ITEM0 ?? vide();
            const A = e.inputs.A ?? vide();
            e.fields.OP = op;
            e.extraState = { genre, n: genre === 'liste' ? 1 : 0 };
            e.inputs = { A, ...(genre === 'simple' ? { B: droite } : genre === 'entre' ? { MIN: droite, MAX: vide() } : genre === 'liste' ? { ITEM0: droite } : {}) };
          });
          return false;
        },
      }), 'OP');
      if (f.genre === 'simple') valeur(b, 'B');
      if (f.genre === 'entre') {
        valeur(b, 'MIN');
        valeur(b, 'MAX').appendField(new ChampMot('AND'));
      }
      if (f.genre === 'liste') {
        for (let k = 0; k < f.n; k++) {
          valeur(b, `ITEM${k}`);
          if (f.n > 1) b.appendDummyInput(`FIN${k}`).appendField(croix(b, { entrees: ['ITEM'] }, k, f.n));
        }
        b.appendDummyInput('PLUS').appendField(plus(b, '+', (x) => {
          x.inputs[`ITEM${f.n}`] = vide();
          x.extraState.n = f.n + 1;
        }, `ITEM${f.n}`));
      }
    },
  });

  definir('sql_logique', {
    style: 'filtre', forme: { n: 2 }, sortie: VALEUR, classe: 'bloc-cadre',
    construire: (b, f) => {
      for (let k = 0; k < f.n; k++) {
        const e = valeur(b, `C${k}`);
        if (k === 1) e.appendField(new ChampChoix('OR', { choix: () => operateurs(['AND', 'OR']), mot: true }), 'OP');
        else if (k > 1) e.appendField(new ChampMot(String(b.getFieldValue('OP') ?? 'OR')));
        if (f.n > 2) b.appendDummyInput(`FIN${k}`).appendField(croix(b, { entrees: ['C'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(plus(b, '+', (x) => {
        x.inputs[`C${f.n}`] = { shadow: simple(), block: conditionVide() };
        x.extraState.n = f.n + 1;
      }, `C${f.n}`));
    },
  });

  definir('sql_non', { style: 'filtre', sortie: VALEUR, classe: 'bloc-cadre', construire: (b) => void valeur(b, 'X').appendField(new ChampMot('NOT')) });

  definir('sql_calcul', {
    style: 'calcul', sortie: VALEUR,
    construire: (b) => {
      const liste = () => operateurs(schemaActuel().dialecte === 'postgres' ? ['+', '-', '*', '/', '%', '^', '||', '->', '->>'] : ['+', '-', '*', '/', '%', '||', '->', '->>']);
      valeur(b, 'A');
      valeur(b, 'B').appendField(new ChampChoix('+', { choix: liste, libre: (s) => (s ? [{ valeur: s }] : []) }), 'OP');
    },
  });

  definir('sql_agregat', {
    style: 'groupe', forme: { n: 1, distinct: false }, sortie: VALEUR,
    construire: (b, f) => {
      const choix = () => AGREGATS[schemaActuel().dialecte].map((a) => ({ valeur: a, detail: t().agregats[a] ?? '' }));
      const e = b.appendDummyInput('TETE').appendField(new ChampChoix('COUNT', { choix, mot: true }), 'NOM');
      if (f.distinct) e.appendField(new ChampMot('DISTINCT'));
      for (let k = 0; k < f.n; k++) valeur(b, `ARG${k}`);
      b.appendDummyInput('FIN').appendField(discret(b, f.distinct ? '× DISTINCT' : 'DISTINCT', t().distinct, (x) => (x.extraState.distinct = !f.distinct)));
    },
  });

  definir('sql_fonction', {
    style: 'calcul', forme: { n: 1, distinct: false }, sortie: VALEUR,
    construire: (b, f) => {
      const choix = () => Object.keys(FONCTIONS[schemaActuel().dialecte]).map((n) => ({ valeur: n }));
      const nom = new ChampChoix('ROUND', {
        choix, libre: (s) => (/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(s) ? [{ valeur: s }] : []), mot: true,
        // Chaque fonction attend un nombre de valeurs habituel
        valider: (v) => {
          const n = FONCTIONS[schemaActuel().dialecte][v.toUpperCase()];
          if (n === undefined || n === f.n) return true;
          remodeler(b, (x) => {
            x.fields.NOM = v;
            for (let k = n; k < f.n; k++) delete x.inputs[`ARG${k}`];
            for (let k = f.n; k < n; k++) x.inputs[`ARG${k}`] = vide();
            x.extraState.n = n;
          });
          return false;
        },
      });
      const e = b.appendDummyInput('TETE').appendField(nom, 'NOM');
      if (f.distinct) e.appendField(new ChampMot('DISTINCT'));
      for (let k = 0; k < f.n; k++) {
        valeur(b, `ARG${k}`);
        if (f.n > 1) b.appendDummyInput(`FIN${k}`).appendField(croix(b, { entrees: ['ARG'] }, k, f.n));
      }
      b.appendDummyInput('PLUS').appendField(discret(b, '+', t().argument, (x) => {
        x.inputs[`ARG${f.n}`] = vide();
        x.extraState.n = f.n + 1;
      }, `ARG${f.n}`));
    },
  });

  definir('sql_fenetre', {
    style: 'groupe', forme: { n: 0, distinct: false, partition: 1, tri: 1, cadre: false }, sortie: VALEUR,
    construire: (b, f) => {
      const { dialecte } = schemaActuel();
      const choix = () => [...FONCTIONS_FENETRE, ...AGREGATS[dialecte]].map((n) => ({ valeur: n, detail: t().agregats[n] ?? '' }));
      const nom = new ChampChoix('ROW_NUMBER', {
        choix, mot: true,
        valider: (v) => {
          const sansValeur = ['ROW_NUMBER', 'RANK', 'DENSE_RANK', 'PERCENT_RANK', 'CUME_DIST'].includes(v);
          const n = sansValeur ? 0 : Math.max(1, f.n);
          if (n === f.n) return true;
          remodeler(b, (x) => {
            x.fields.NOM = v;
            for (let k = 0; k < f.n; k++) if (k >= n) delete x.inputs[`ARG${k}`];
            for (let k = f.n; k < n; k++) x.inputs[`ARG${k}`] = vide();
            x.extraState.n = n;
          });
          return false;
        },
      });
      const e = b.appendDummyInput('TETE').appendField(nom, 'NOM');
      if (f.distinct) e.appendField(new ChampMot('DISTINCT'));
      for (let k = 0; k < f.n; k++) valeur(b, `ARG${k}`);
      b.appendEndRowInput('OVER').appendField(new ChampMot('OVER'));
      for (let k = 0; k < f.partition; k++) {
        const p = valeur(b, `P${k}`);
        if (k === 0) p.appendField(new ChampMot('PARTITION BY'));
        b.appendDummyInput(`FINP${k}`).appendField(croix(b, { entrees: ['P'] }, k, f.partition, 'partition'));
      }
      b.appendEndRowInput('PLUSP').appendField(discret(b, f.partition ? '+' : '+ PARTITION BY', t().groupe, (x) => {
        x.inputs[`P${f.partition}`] = vide();
        x.extraState.partition = f.partition + 1;
      }, `P${f.partition}`));
      for (let k = 0; k < f.tri; k++) {
        const o = valeur(b, `T${k}`);
        if (k === 0) o.appendField(new ChampMot('ORDER BY'));
        b.appendDummyInput(`FINT${k}`).appendField(champSens(), `SENS${k}`).appendField(croix(b, { entrees: ['T'], champs: ['SENS'] }, k, f.tri, 'tri'));
      }
      const fin = b.appendEndRowInput('PLUST').appendField(discret(b, f.tri ? '+' : '+ ORDER BY', t().colonne, (x) => {
        x.inputs[`T${f.tri}`] = vide();
        x.extraState.tri = f.tri + 1;
      }, `T${f.tri}`));
      if (f.cadre) fin.appendField(new ChampNom(''), 'CADRE');
    },
  });

  definir('sql_cas', {
    style: 'calcul', forme: { n: 1, base: false, sinon: true }, sortie: VALEUR,
    construire: (b, f) => {
      if (f.base) valeur(b, 'BASE').appendField(new ChampMot('CASE'));
      else b.appendDummyInput('BASE').appendField(new ChampMot('CASE'));
      for (let k = 0; k < f.n; k++) {
        if (k > 0) valeur(b, `QUAND${k}`).appendField(new ChampMot('WHEN'));
        else valeur(b, `QUAND${k}`).appendField(new ChampMot('WHEN'));
        valeur(b, `ALORS${k}`).appendField(new ChampMot('THEN'));
        const fin = b.appendEndRowInput(`FIN${k}`);
        if (f.n > 1) fin.appendField(croix(b, { entrees: ['QUAND', 'ALORS'] }, k, f.n));
        if (k === f.n - 1) {
          fin.appendField(plus(b, t().cas, (x) => {
            x.inputs[`QUAND${f.n}`] = f.base ? vide() : { shadow: simple(), block: conditionVide() };
            x.inputs[`ALORS${f.n}`] = vide();
            x.extraState.n = f.n + 1;
          }, `QUAND${f.n}`));
        }
      }
      if (f.sinon) {
        valeur(b, 'SINON').appendField(new ChampMot('ELSE'));
        b.appendDummyInput('FINS').appendField(discret(b, '×', t().retirer, (x) => {
          x.extraState.sinon = false;
          delete x.inputs.SINON;
        }));
      } else {
        b.appendDummyInput('PLUSS').appendField(discret(b, t().sinon, t().sinon, (x) => {
          x.extraState.sinon = true;
          x.inputs.SINON = vide();
        }, 'SINON'));
      }
    },
  });

  definir('sql_conversion', {
    style: 'calcul', sortie: VALEUR,
    construire: (b) => {
      const types = () => (schemaActuel().dialecte === 'postgres' ? ['integer', 'bigint', 'numeric', 'text', 'date', 'timestamp', 'boolean', 'jsonb'] : ['INTEGER', 'REAL', 'TEXT', 'NUMERIC', 'BLOB']);
      valeur(b, 'X').appendField(new ChampMot('CAST'));
      b.appendDummyInput('FIN').appendField(new ChampMot('AS')).appendField(new ChampChoix('TEXT', { choix: () => types().map((v) => ({ valeur: v })), libre: (s) => (s ? [{ valeur: s }] : []) }), 'TYPE');
    },
  });

  definir('sql_existe', {
    style: 'filtre', sortie: VALEUR, classe: 'bloc-cadre',
    construire: (b) => {
      b.appendDummyInput('TETE').appendField(new ChampMot('EXISTS'));
      b.appendStatementInput('CORPS').setCheck('corps');
    },
  });

  definir('sql_sous_requete', {
    style: 'libre', sortie: ['Valeur', 'Table'], classe: 'bloc-sous-requete',
    construire: (b) => void b.appendStatementInput('CORPS').setCheck('corps'),
  });
}
