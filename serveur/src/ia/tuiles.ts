/** Les tuiles qu'une réponse propose pour un dashboard : lecture, contrôle et rappel. */

import { COLONNES, NOM_VARIABLE, TUILES_MAX, estObjet } from '@blocky-db/graphiques';
import type { Graphique, Tuile, Variable } from '@blocky-db/graphiques';
import { preparer } from '../bases/script.ts';
import type { Source } from '../sources.ts';
import type { Langue } from '../exemple/generer.ts';
import { GUIDE, REPROCHES, lireGraphiqueDe, reprocher } from './graphiques.ts';
import { verifier } from './verification.ts';
import type { EtatRequete } from './verification.ts';

export interface TuileProposee {
  /** Tuile qu'elle remplace, null pour une nouvelle. */
  remplace: string | null;
  genre: Tuile['genre'];
  titre: string;
  sql?: string;
  graphique?: Graphique;
  texte?: string;
  /** Largeur et hauteur, en cases. */
  taille?: { l: number; h: number };
  etat: EtatRequete;
  erreur: string | null;
}

/** Une variable proposée : sa base est celle de la demande. */
export type VariableProposee = Omit<Variable, 'choix'> & { choix?: string };

export interface TuilesProposees {
  /** Nom proposé pour le dashboard. */
  nom?: string;
  tuiles: TuileProposee[];
  variables: VariableProposee[];
}

/** Ce que le modèle sait du dashboard ouvert. */
export interface TuileConnue {
  id: string;
  genre: Tuile['genre'];
  titre: string;
  /** Absent quand la tuile lit une autre base. */
  sql?: string;
  graphique?: Graphique;
  texte?: string;
}

const PROPOSEES_MAX = 16;

export const GUIDE_TUILES = `Pour ajouter ou changer des tuiles, donne un seul bloc \`\`\`dashboard contenant ce JSON :
{"nom":"Suivi des parties","tuiles":[{"titre":"Parties par mois","sql":"SELECT …","graphique":{…},"l":6,"h":8}],"variables":[]}
- Une tuile a un sql et un graphique, ou un sql seul pour montrer un tableau, ou seulement un "texte" pour une explication (**gras**, *italique*, # titre, - liste).
- sql est un seul SELECT, qui ne modifie rien. Écris-le sur une ligne.
- "id" : le repère d'une tuile existante, pour la remplacer. Sans id, la tuile s'ajoute.
- l et h : la taille en cases. La grille a ${COLONNES} colonnes, une case fait 34 pixels de haut. Un chiffre tient en 3 sur 4, un graphique en 6 sur 8. Fais des rangées pleines.
- Une variable donne un choix en haut du dashboard, écrit :nom dans le SQL : {"nom":"pays","libelle":"Pays","genre":"texte|nombre|date|liste","plusieurs":true,"choix":"SELECT DISTINCT pays FROM …"}. Sans choix fait, elle vaut NULL : écris (:pays IS NULL OR pays IN (:pays)).
- Un clic sur un graphique filtre déjà les autres tuiles qui renvoient la même colonne : donne le même nom à une même colonne partout.
- N'en mets pas trop : cinq à huit tuiles, les chiffres importants en haut.

${GUIDE}`;

const court = (x: unknown, max: number): string => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const cases = (x: unknown, max: number): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(1, Math.round(x))) : null);

function lireTuile(x: unknown, connues: readonly TuileConnue[]): TuileProposee | null {
  if (!estObjet(x)) return null;
  const sql = court(x.sql, 50_000);
  const texte = court(x.texte, 10_000);
  const graphique = lireGraphiqueDe(x.graphique);
  if (!sql && !texte) return null;
  const [l, h] = [cases(x.l, COLONNES), cases(x.h, 24)];
  return {
    remplace: connues.find((t) => t.id === x.id)?.id ?? null, genre: !sql ? 'texte' : graphique ? 'graphique' : 'tableau', titre: court(x.titre, 200),
    ...(sql ? { sql, ...(graphique ? { graphique } : {}) } : { texte }), ...(l && h ? { taille: { l, h } } : {}), etat: 'verifiee', erreur: null,
  };
}

function lireVariable(x: unknown): VariableProposee | null {
  if (!estObjet(x)) return null;
  const nom = court(x.nom, 40).replace(/^:/, '');
  if (!NOM_VARIABLE.test(nom)) return null;
  const choix = court(x.choix, 50_000);
  const genre = choix ? 'liste' : x.genre === 'nombre' || x.genre === 'date' ? x.genre : 'texte';
  return { nom, libelle: court(x.libelle, 80) || nom, genre, ...(x.plusieurs === true && choix ? { plusieurs: true } : {}), defaut: [], ...(choix ? { choix } : {}) };
}

/** Lit le bloc d'une réponse. null s'il n'y a rien à en tirer. */
export function lireTuiles(x: unknown, connues: readonly TuileConnue[]): TuilesProposees | null {
  const [brutes, variables] = Array.isArray(x) ? [x, []] : estObjet(x) ? [x.tuiles, x.variables] : [null, null];
  const tuiles = (Array.isArray(brutes) ? brutes : []).slice(0, PROPOSEES_MAX).map((t) => lireTuile(t, connues)).filter((t) => t !== null);
  const lues = (Array.isArray(variables) ? variables : []).slice(0, 10).map(lireVariable).filter((v) => v !== null);
  const nom = estObjet(x) ? court(x.nom, 120) : '';
  return tuiles.length || lues.length ? { ...(nom ? { nom } : {}), tuiles, variables: lues } : null;
}

/** Une tuile se relit à chaque ouverture : elle ne peut être qu'une lecture. */
async function controler(source: Source, sql: string, langue: Langue): Promise<{ etat: EtatRequete; erreur: string | null }> {
  const { instructions } = preparer(sql, source.dialecte);
  if (instructions.length !== 1 || instructions[0]!.nature !== 'lecture' || !/^(?:\s|\()*(?:select|with|values|table)\b/i.test(instructions[0]!.texte)) {
    return { etat: 'refusee', erreur: REPROCHES[langue].lecture };
  }
  return verifier(source, sql);
}

/** Contrôle chaque tuile sans l'exécuter, et rend la liste de ce qui ne va pas. */
export async function verifierLesTuiles(source: Source, p: TuilesProposees, langue: Langue): Promise<{ proposees: TuilesProposees; refus: string | null }> {
  const refus: string[] = [];
  const tuiles: TuileProposee[] = [];
  for (const t of p.tuiles) {
    if (t.sql === undefined) {
      tuiles.push(t);
      continue;
    }
    let { etat, erreur } = await controler(source, t.sql, langue);
    if (etat === 'verifiee' && t.graphique) {
      erreur = await reprocher(source, t.sql, t.graphique, langue);
      if (erreur) etat = 'refusee';
    }
    if (erreur) refus.push(`Tuile « ${t.titre} » : ${erreur}`);
    tuiles.push({ ...t, etat, erreur });
  }
  const variables: VariableProposee[] = [];
  for (const v of p.variables) {
    const { erreur } = v.choix ? await controler(source, v.choix, langue) : { erreur: null };
    if (erreur) refus.push(`Choix de la variable « ${v.nom} » : ${erreur}`);
    else variables.push(v);
  }
  return { proposees: { ...p, tuiles, variables }, refus: refus.length ? refus.join('\n') : null };
}

/** Tuiles du dashboard ouvert. Un texte peut citer des données : il suit le même réglage que les résultats. */
export function decrireLesTuiles(tuiles: readonly TuileConnue[], avecTextes: boolean): string {
  if (tuiles.length === 0) return 'Le dashboard est vide.';
  return tuiles.slice(0, TUILES_MAX).map(({ texte, ...t }) => {
    const autre = t.genre !== 'texte' && t.sql === undefined;
    return JSON.stringify({ ...t, ...(texte && avecTextes ? { texte } : {}), ...(autre ? { note: 'lit une autre base, qui n’est pas décrite ici' } : {}) });
  }).join('\n');
}

/** Ce qu'on rappelle au modèle de ses propres propositions. */
export const rappelerLesTuiles = ({ nom, tuiles, variables }: TuilesProposees): string =>
  `\`\`\`dashboard\n${JSON.stringify({ ...(nom ? { nom } : {}), tuiles: tuiles.map(({ etat: _, erreur: _e, remplace, taille, genre: _g, ...t }) => ({ ...(remplace ? { id: remplace } : {}), ...t, ...taille })), ...(variables.length ? { variables } : {}) })}\n\`\`\``;
