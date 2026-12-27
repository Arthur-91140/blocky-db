/** Le langage des graphiques, tel qu'on l'explique au modèle et qu'on le relit. */

import { CALCULS, EMPLACEMENTS, METHODES, PAS, STYLES_NOMBRE, TYPES, ecrireLecture, estObjet, lireGraphique, manqueDe } from '@blocky-db/graphiques';
import type { Graphique } from '@blocky-db/graphiques';
import { remplacerVariables } from '@blocky-db/sql';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Langue } from '../exemple/generer.ts';
import type { Source } from '../sources.ts';

/** Emplacements de chaque type, réunis quand ils sont les mêmes. */
function decrireTypes(): string {
  const parForme = new Map<string, string[]>();
  for (const type of TYPES) {
    const forme = EMPLACEMENTS[type].map((e) => `${e.role}${e.min ? '*' : ''}${e.max > 1 ? '[]' : ''}`).join(', ');
    parForme.set(forme, [...(parForme.get(forme) ?? []), type]);
  }
  return [...parForme].map(([forme, types]) => `- ${types.join(', ')} : ${forme}`).join('\n');
}

/** Commun aux requêtes et aux dashboards. Il part à chaque demande : il doit rester court. */
export const GUIDE = `Un graphique s'écrit en JSON et dessine les colonnes que renvoie sa requête. Exemple :
{"type":"barres","champs":{"x":[{"colonne":"debut","pas":"mois"}],"y":[{"colonne":"*","calcul":"compte","nom":"Parties"}],"serie":[{"colonne":"pays"}]},"format":{"titre":"Parties par mois"}}
Emplacements de chaque type (* obligatoire, [] plusieurs champs possibles) :
${decrireTypes()}
- pays attend des noms ou des codes de pays, points une latitude et une longitude, chandeliers quatre valeurs dans y : ouverture, clôture, plus bas, plus haut.
Un champ : colonne, le nom exact d'une colonne renvoyée, ou "*" pour compter les lignes ; calcul (${CALCULS.join(', ')}) ; pas, pour regrouper une date (${PAS.join(', ')}) ; tranche, une largeur, pour regrouper des nombres ; nom, le texte affiché ; trace (barres, ligne, aire) et droite (true, second axe) pour mêler deux mesures.
Le site regroupe et calcule lui-même : la requête peut rendre des lignes brutes, et calcul ne sert que si elle n'a pas déjà fait le calcul.
Facultatif : tri {"par":"x|y|requete","sens":"asc|desc"} ; limite {"n":10,"garder":"grandes|petites|premieres|dernieres","autres":true} ;
format avec titre, sousTitre, couche (true, barres horizontales), empilement (cote, empile, pourcent), courbe (droite, lisse, escalier), anneau (true), etiquettes (auto, toutes, sans), couleurs {"nom":"#rrggbb"}, axeX et axeY {"titre":"","min":0,"max":100,"log":true}, valeurs {"style":"${STYLES_NOMBRE.join('|')}","devise":"EUR","decimales":1,"apres":" min"}, de et a (bornes d'une jauge), objectif, hausse (bonne, mauvaise, neutre) ;
reperes, une liste parmi {"genre":"moyenne|mediane|min|max"}, {"genre":"valeur","valeur":100,"nom":"Objectif"}, {"genre":"bande","de":0,"a":10}, {"genre":"tendance","methode":"${METHODES.join('|')}"}, {"genre":"mobile","fenetre":7}, {"genre":"prevision","pas":3}.
Choisis le type le plus simple qui répond à la question : barres pour comparer, lignes pour une évolution, chiffre pour une valeur seule, nuage pour un lien entre deux nombres, secteurs seulement pour les parts d'un tout en peu de morceaux.`;

/**
 * Lit du JSON écrit par un modèle : il laisse souvent de vrais retours à la ligne dans
 * les textes, une virgule de trop ou un commentaire.
 */
export function lireJson(brut: string): unknown {
  try {
    return JSON.parse(brut);
  } catch {
    let propre = '';
    let dansTexte = false;
    for (let k = 0; k < brut.length; k++) {
      const c = brut[k]!;
      if (dansTexte) {
        if (c === '\\') propre += c + (brut[++k] ?? '');
        else if (c === '\n') propre += '\\n';
        else if (c === '\t') propre += '\\t';
        else if (c !== '\r') propre += c;
        if (c === '"') dansTexte = false;
      } else if (c === '/' && brut[k + 1] === '/') {
        while (k + 1 < brut.length && brut[k + 1] !== '\n') k++;
      } else if (c === ',' && /^\s*[\]}]/.test(brut.slice(k + 1))) continue;
      else {
        propre += c;
        if (c === '"') dansTexte = true;
      }
    }
    try {
      return JSON.parse(propre);
    } catch {
      return undefined;
    }
  }
}

/** Graphique d'une réponse. Certains modèles oublient `champs` et posent les emplacements à côté du type. */
export function lireGraphiqueDe(x: unknown): Graphique | null {
  if (!estObjet(x)) return null;
  const { type, format, tri, limite, reperes, champs, ...reste } = x;
  return lireGraphique({ type, format, tri, limite, reperes, champs: champs ?? reste });
}

/** Ce qu'on reproche à une proposition. L'utilisateur le lit aussi, quand le modèle ne sait pas la corriger. */
export const REPROCHES = {
  fr: {
    manque: (role: string, type: string) => `Il manque « ${role} » au graphique « ${type} ».`,
    colonne: (message: string) => `Le graphique cite une colonne que la requête ne renvoie pas (${message}).`,
    lecture: 'Une tuile ne prend qu’un seul SELECT, qui ne modifie rien.',
  },
  en: {
    manque: (role: string, type: string) => `The “${type}” chart is missing “${role}”.`,
    colonne: (message: string) => `The chart uses a column the query does not return (${message}).`,
    lecture: 'A tile takes a single SELECT that changes nothing.',
  },
} satisfies Record<Langue, unknown>;

/** Ce qui empêche ce graphique de se dessiner sur cette requête. null s'il convient, ou si la base ne répond pas. */
export async function reprocher(source: Source, sql: string, g: Graphique, langue: Langue): Promise<string | null> {
  const manque = manqueDe(g);
  if (manque) return REPROCHES[langue].manque(manque.role, g.type);
  try {
    await source.valider(ecrireLecture({ sql: remplacerVariables(sql, source.dialecte, {}), dialecte: source.dialecte, colonnes: [] }, g).sql);
    return null;
  } catch (e) {
    if (e instanceof ErreurMoteur && e.code === 'sql') return REPROCHES[langue].colonne(e.message.replaceAll('source.', ''));
    if (e instanceof ErreurMoteur) return null;
    throw e;
  }
}
