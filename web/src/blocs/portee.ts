/** Ce qu'un bloc peut citer : tables de sa requête, de celles qui l'entourent, et requêtes nommées. */

import { ctesDe, ecrireNom, ecrireTexte, lireExpression, sourcesVisibles, trouverTable } from '@blocky-db/sql';
import type { SourceVisible } from '@blocky-db/sql';
import type { Block } from 'blockly/core';
import { textes } from '../etat/preferences.ts';
import { schemaActuel } from '../etat/sources.ts';
import type { Choix } from './champs.ts';
import { VersArbre } from './versArbre.ts';
import { estSimple } from './versBlocs.ts';

/** Premier bloc de la pile où se trouve celui-ci. */
function tete(b: Block): Block {
  let t = b;
  for (let p = t.getPreviousBlock(); p && p.getNextBlock() === t; p = t.getPreviousBlock()) t = p;
  return t;
}

function pileDe(premier: Block): Block[] {
  const blocs: Block[] = [];
  for (let b: Block | null = premier; b; b = b.getNextBlock()) blocs.push(b);
  return blocs;
}

export interface Portee {
  /** Tables de la requête où se trouve le bloc. */
  sources: SourceVisible[];
  /** Tables des requêtes qui l'entourent. */
  dehors: SourceVisible[];
  /** Noms donnés dans SELECT, utilisables dans ORDER BY. */
  alias: string[];
  /** Requêtes nommées par WITH. */
  nommees: string[];
}

export function porteeDe(bloc: Block): Portee {
  const schema = schemaActuel();
  const lecteur = new VersArbre(schema.dialecte);
  // Du bloc vers l'extérieur : chaque pile traversée
  const piles: { blocs: Block[]; ici: Block }[] = [];
  let b: Block | null = bloc;
  while (b) {
    while (b?.outputConnection) b = b.getParent();
    if (!b) break;
    const debut = tete(b);
    piles.push({ blocs: pileDe(debut), ici: b });
    b = debut.getSurroundParent();
  }

  const portee: Portee = { sources: [], dehors: [], alias: [], nommees: [] };
  let ctes: ReturnType<typeof ctesDe> = [];
  for (const [profondeur, { blocs, ici }] of [...piles.entries()].reverse()) {
    let sources: SourceVisible[] = [];
    const ecriture = blocs.find((x) => ['sql_insert', 'sql_update', 'sql_delete'].includes(x.type));
    const requete = lecteur.requete(blocs);
    if (requete) {
      ctes = ctesDe(requete, schema, ctes);
      portee.nommees.push(...requete.ctes.map((c) => c.nom));
      const avant = blocs.slice(0, blocs.indexOf(ici) + 1).filter((x) => x.type === 'sql_select').length;
      const selection = requete.selections[Math.max(0, avant - 1)]!;
      sources = sourcesVisibles(selection, schema, ctes);
      if (profondeur === 0) portee.alias = requete.selections[0]!.colonnes.map((c) => c.alias).filter((a) => a !== null);
    }
    if (ecriture && (!requete || ici === ecriture)) {
      const nom = String(ecriture.getFieldValue('TABLE') ?? '');
      const table = trouverTable(schema, nom.split('.').at(-1)!, nom.includes('.') ? nom.split('.')[0]! : null);
      if (table) sources = [{ nom: String(ecriture.getFieldValue('ALIAS') || table.nom), table: { type: 'table', schema: null, nom: table.nom, alias: null }, colonnes: table.colonnes }];
    }
    if (profondeur === 0) portee.sources = sources;
    else portee.dehors.unshift(...sources);
  }
  return portee;
}

const CONSTANTES = ['NULL', 'TRUE', 'FALSE', 'CURRENT_DATE', 'CURRENT_TIMESTAMP'];

/** Colonnes et valeurs à proposer dans un champ blanc. */
export function choixDeValeurs(bloc: Block): Choix[] {
  const t = textes().blocs;
  const { dialecte } = schemaActuel();
  const { sources, dehors, alias } = porteeDe(bloc);
  const nom = (n: string) => ecrireNom(n, dialecte);
  const parent = bloc.getParent();
  const choix: Choix[] = [];

  if (parent?.type === 'sql_order') choix.push(...alias.map((a) => ({ valeur: nom(a), groupe: t.resultat })));
  const etoile = parent?.type === 'sql_select' || (parent?.type === 'sql_agregat' && parent.getFieldValue('NOM') === 'COUNT');
  if (etoile) choix.push({ valeur: '*', detail: t.toutes });
  for (const s of sources) {
    if (etoile && sources.length > 1 && parent?.type === 'sql_select') choix.push({ valeur: `${nom(s.nom)}.*`, groupe: s.nom, detail: t.toutes });
    for (const c of s.colonnes ?? []) {
      choix.push({ valeur: sources.length > 1 || dehors.length ? `${nom(s.nom)}.${nom(c.nom)}` : nom(c.nom), detail: c.type.toLowerCase(), groupe: s.nom });
    }
  }
  for (const s of dehors) {
    for (const c of s.colonnes ?? []) choix.push({ valeur: `${nom(s.nom)}.${nom(c.nom)}`, detail: c.type.toLowerCase(), groupe: t.dehors(s.nom) });
  }
  return [...choix, ...CONSTANTES.map((c) => ({ valeur: c, groupe: t.constantes }))];
}

/** Ce qu'un texte tapé peut vouloir dire. */
export function interpreter(saisie: string): Choix[] {
  if (!saisie) return [];
  const t = textes().blocs;
  const { dialecte } = schemaActuel();
  const enTexte: Choix = { valeur: ecrireTexte(saisie), detail: t.texte };
  try {
    const e = lireExpression(saisie, { dialecte });
    if (e.type === 'colonne') return [enTexte, { valeur: saisie, detail: t.colonneInconnue }];
    return [{ valeur: saisie, detail: estSimple(e) ? undefined : t.expression } as Choix];
  } catch {
    return [enTexte];
  }
}

export function choixDeTables(bloc: Block): Choix[] {
  const { tables, dialecte } = schemaActuel();
  const nom = (n: string) => ecrireNom(n, dialecte);
  // Le bloc WITH qui contient ce bloc ne se cite pas lui-même, sauf s'il est récursif
  const nommees = porteeDe(bloc).nommees.map((n) => ({ valeur: n, detail: 'WITH' }));
  const liste = tables.map((t) => ({
    valeur: t.schema ? `${t.schema}.${t.nom}` : t.nom,
    texte: t.schema ? `${nom(t.schema)}.${nom(t.nom)}` : t.nom,
    detail: t.genre === 'vue' ? textes().tables.vue : '',
  }));
  return [...nommees, ...liste];
}

/** Colonnes de la table visée par un INSERT ou un UPDATE. */
export function choixDeColonnesVisees(bloc: Block): Choix[] {
  return porteeDe(bloc).sources.flatMap((s) => (s.colonnes ?? []).map((c) => ({ valeur: c.nom, detail: c.type.toLowerCase() })));
}
