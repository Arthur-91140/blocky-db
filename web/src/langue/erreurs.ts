/** Traduit les refus du lecteur SQL et des moteurs en phrases utiles, et retrouve l'endroit fautif. */

import { ErreurSql, FONCTIONS, AGREGATS, decouperEnInstructions, lire } from '@blocky-db/sql';
import type { Dialecte, Position, Schema } from '@blocky-db/sql';
import type { ErreurApi } from '../api.ts';
import { duree, textes } from '../etat/preferences.ts';

export interface Explication {
  titre: string;
  aide: string | null;
  /** Texte exact du moteur, à déplier. */
  origine: string | null;
  /** Endroit fautif dans la requête. */
  pos: Position | null;
}

export function expliquerLecture(e: ErreurSql): string {
  const t = textes().lecture;
  const attendu = e.parametres.attendu ?? '';
  const sorte = t.sortes[attendu] ?? attendu;
  switch (e.code) {
    case 'fin':
      return t.fin(sorte);
    case 'attendu':
    case 'expression':
      return t.attendu(sorte, e.parametres.trouve ?? '');
    case 'inattendu':
      return t.inattendu(e.parametres.trouve ?? '');
    case 'texte_ouvert':
      return t.texteOuvert;
    case 'nom_ouvert':
      return t.nomOuvert;
    case 'commentaire_ouvert':
      return t.commentaireOuvert;
    case 'parenthese_ouverte':
      return t.parentheseOuverte;
    case 'caractere':
      return t.caractere(e.parametres.caractere ?? '');
  }
}

/** Nombre de lettres à changer pour passer d'un mot à l'autre. */
function ecart(a: string, b: string): number {
  let ligne = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const suivante = [i];
    for (let j = 1; j <= b.length; j++) {
      suivante[j] = Math.min(ligne[j]! + 1, suivante[j - 1]! + 1, ligne[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    ligne = suivante;
  }
  return ligne[b.length]!;
}

function proche(nom: string, candidats: Iterable<string>): string | null {
  const cherche = nom.toLowerCase();
  let meilleur: string | null = null;
  let distance = Math.max(1, Math.floor(nom.length / 3)) + 1;
  for (const c of new Set(candidats)) {
    const d = c.toLowerCase().startsWith(cherche) && cherche.length > 2 ? 1 : ecart(cherche, c.toLowerCase());
    if (d > 0 && d < distance) [meilleur, distance] = [c, d];
  }
  return meilleur;
}

interface Contexte {
  sql: string;
  dialecte: Dialecte;
  schema: Schema;
}

interface Trouvaille {
  titre: string;
  aide?: string | null;
  /** Mot à surligner dans l'instruction fautive. */
  mot?: string;
}

type Regle = [RegExp, (m: RegExpExecArray, c: Contexte) => Trouvaille];

const dernier = (nom: string) => nom.split('.').at(-1)!.replaceAll('"', '');

function suggerer(nom: string, candidats: Iterable<string>): string | null {
  const p = proche(nom, candidats);
  return p ? textes().erreurs.vouliezVous(p) : null;
}

const colonnesConnues = (s: Schema) => s.tables.flatMap((t) => t.colonnes.map((c) => c.nom));
const fonctionsConnues = (d: Dialecte) => [...Object.keys(FONCTIONS[d]), ...AGREGATS[d]];

const REGLES: Record<Dialecte, () => Regle[]> = {
  sqlite: () => {
    const t = textes().erreurs;
    return [
      [/^no such table: (.+)$/, ([, nom], c) => ({
        titre: t.tableAbsente(dernier(nom!)), aide: suggerer(dernier(nom!), c.schema.tables.map((x) => x.nom)), mot: dernier(nom!),
      })],
      [/^no such column: "?(.+?)"?( - should this be a string literal.*)?$/, ([, nom, texte], c) => ({
        titre: t.colonneAbsente(nom!), aide: texte ? t.pourUnTexte(nom!) : suggerer(dernier(nom!), colonnesConnues(c.schema)), mot: dernier(nom!),
      })],
      [/^table (.+) has no column named (.+)$/, ([, table, nom], c) => ({
        titre: t.colonneAbsenteDe(nom!, table!), aide: suggerer(nom!, c.schema.tables.find((x) => x.nom === table)?.colonnes.map((x) => x.nom) ?? []), mot: nom!,
      })],
      [/^ambiguous column name: (.+)$/, ([, nom]) => ({ titre: t.colonneAmbigue(nom!), mot: dernier(nom!) })],
      [/^near "(.*)": syntax error$/s, ([, pres]) => ({ titre: t.syntaxe(pres!), mot: pres! })],
      [/^incomplete input$/, () => ({ titre: t.inachevee })],
      [/^unrecognized token/, () => ({ titre: textes().lecture.texteOuvert })],
      [/^misuse of (?:aggregate|window function)(?: function)?:? ?(\w+)/, ([, f]) => ({ titre: t.agregat(f!.toUpperCase()), mot: f! })],
      [/^a GROUP BY clause is required before HAVING$|^HAVING clause on a non-aggregate query$/, () => ({ titre: t.agregat('HAVING'), mot: 'HAVING' })],
      [/^UNIQUE constraint failed: (.+)$/, ([, c]) => ({ titre: t.unique(c!) })],
      [/^NOT NULL constraint failed: (.+)$/, ([, c]) => ({ titre: t.obligatoire(c!) })],
      [/^FOREIGN KEY constraint failed$/, () => ({ titre: t.reference })],
      [/^CHECK constraint failed: (.+)$/s, ([, c]) => ({ titre: t.verification(c!) })],
      [/^(?:table|view|index|trigger) (.+) already exists$/, ([, nom]) => ({ titre: t.existeDeja(dernier(nom!)), mot: dernier(nom!) })],
      [/^no such function: (.+)$/, ([, f], c) => ({ titre: t.fonctionAbsente(f!), aide: suggerer(f!, fonctionsConnues(c.dialecte)), mot: f! })],
      [/^wrong number of arguments to function (.+)\(\)$/, ([, f]) => ({ titre: t.arguments(f!), mot: f! })],
      [/do not have the same number of result columns$/, () => ({ titre: t.colonnesUnion })],
      [/^sub-select returns \d+ columns/, () => ({ titre: t.uneSeuleColonne })],
      [/^\d+ values for \d+ columns$|^table .+ has \d+ columns but \d+ values were supplied$|^all VALUES must have/, () => ({ titre: t.valeurs })],
    ];
  },
  postgres: () => {
    const t = textes().erreurs;
    return [
      [/^42P01 relation "(.+?)" does not exist/, ([, nom], c) => ({
        titre: t.tableAbsente(dernier(nom!)), aide: suggerer(dernier(nom!), c.schema.tables.map((x) => x.nom)), mot: dernier(nom!),
      })],
      [/^42P01 .*?"(.+?)"/, ([, nom]) => ({ titre: t.tableAbsente(nom!), mot: nom! })],
      [/^42703 column "?(.+?)"? of relation "(.+?)" does not exist/, ([, nom, table]) => ({ titre: t.colonneAbsenteDe(nom!, table!), mot: nom! })],
      [/^42703 column "?(.+?)"? does not exist/, ([, nom], c) => ({
        titre: t.colonneAbsente(nom!), aide: suggerer(dernier(nom!), colonnesConnues(c.schema)), mot: dernier(nom!),
      })],
      [/^42702 column reference "(.+?)"/, ([, nom]) => ({ titre: t.colonneAmbigue(nom!), mot: nom! })],
      [/^42601 syntax error at end of input/, () => ({ titre: t.inachevee })],
      [/^42601 syntax error at or near "(.*?)"/s, ([, pres]) => ({ titre: t.syntaxe(pres!), mot: pres! })],
      [/^42803 column "(.+?)" must appear in the GROUP BY/, ([, c]) => ({ titre: t.groupe(c!), mot: dernier(c!) })],
      [/^42803 aggregate functions are not allowed/, () => ({ titre: t.agregat('COUNT, SUM, AVG…') })],
      [/^42883 function (.+?)\(.*does not exist/, ([, f], c) => ({ titre: t.fonctionAbsente(f!), aide: suggerer(f!, fonctionsConnues(c.dialecte)), mot: f! })],
      [/^42601 each \w+ query must have the same number of columns/, () => ({ titre: t.colonnesUnion })],
      [/^42601 subquery must return only one column/, () => ({ titre: t.uneSeuleColonne })],
      [/^42601 INSERT has more/, () => ({ titre: t.valeurs })],
      [/^42P07 relation "(.+?)" already exists/, ([, nom]) => ({ titre: t.existeDeja(nom!), mot: nom! })],
      [/^23505 .*constraint "(.+?)"/, ([, c]) => ({ titre: t.unique(c!) })],
      [/^23502 .*column "(.+?)"/, ([, c]) => ({ titre: t.obligatoire(c!) })],
      [/^23503 /, () => ({ titre: t.reference })],
      [/^23514 .*constraint "(.+?)"/, ([, c]) => ({ titre: t.verification(c!) })],
      [/^22012 /, () => ({ titre: t.divisionZero })],
      [/^42501 /, () => ({ titre: t.droits })],
      [/^25006 /, () => ({ titre: t.lectureSeule, aide: t.permettreLEcriture })],
    ];
  },
};

/** Retrouve l'endroit fautif : la position donnée par le moteur, notre propre lecture, ou le mot en cause. */
function situer(c: Contexte, rang: number, position: number | undefined, mot: string | undefined): Position | null {
  let instruction: { texte: string; debut: number; fin: number } | undefined;
  try {
    instruction = decouperEnInstructions(c.sql, c.dialecte)[rang];
  } catch (e) {
    if (e instanceof ErreurSql) return { debut: e.debut, fin: e.fin };
  }
  if (!instruction) return null;
  const { texte, debut } = instruction;
  if (position !== undefined) {
    const longueur = /^[\p{L}\p{N}_."]+|^\S/u.exec(texte.slice(position))?.[0].length ?? 1;
    return { debut: debut + position, fin: debut + position + longueur };
  }
  try {
    lire(texte, { dialecte: c.dialecte });
  } catch (e) {
    if (e instanceof ErreurSql) return { debut: debut + e.debut, fin: debut + Math.max(e.fin, e.debut + 1) };
  }
  if (mot) {
    const m = new RegExp(`(?<![\\p{L}\\p{N}_])${RegExp.escape(mot)}(?![\\p{L}\\p{N}_])`, 'iu').exec(texte);
    if (m) return { debut: debut + m.index, fin: debut + m.index + mot.length };
  }
  return null;
}

export function expliquer(e: ErreurApi, contexte: Contexte): Explication {
  const t = textes().erreurs;
  const simple = (titre: string, aide: string | null = null): Explication => ({ titre, aide, origine: null, pos: null });
  const detail = e.detail as { instruction?: number; position?: number; origine?: string; complement?: string; delai?: number; lecture?: boolean; raison?: string };

  switch (e.code) {
    case 'reseau':
      return simple(t.reseau);
    case 'trop_de_demandes':
      return simple(t.demandes);
    case 'source_inconnue':
      return simple(t.introuvable);
    case 'mot_de_passe_requis':
      return simple(textes().postgres.motDePasseManque);
    case 'moteur_connexion': {
      const { raisons } = textes().postgres;
      const connue = raisons[String(detail.complement)];
      return { titre: connue ?? raisons.autre!, aide: null, origine: connue ? null : e.message, pos: null };
    }
    case 'trop_volumineux':
      return simple(t.trop);
    case 'rien_a_exporter':
      return simple(t.rienAExporter);
    case 'moteur_delai':
      return simple(t.delai(duree(detail.delai ?? 0)));
    case 'moteur_arret':
      return simple(t.arret);
    case 'moteur_memoire':
      return simple(t.memoire);
    case 'moteur_taille':
      return simple(t.taille);
    case 'moteur_interdit':
      return simple(detail.lecture ? t.transactionLecture : t.interdit(detail.complement ?? 'SQL'));
    case 'moteur_definition':
      return { titre: t.definition(detail.complement ?? ''), aide: t.definitions[detail.raison ?? ''] ?? null, origine: e.message, pos: situer(contexte, detail.instruction ?? 0, undefined, undefined) };
    case 'moteur_lecture_seule':
      return simple(t.lectureSeule);
    case 'moteur_transaction_ouverte':
      return simple(t.transactionOuverte);
    case 'moteur_surcharge':
      return simple(t.surcharge);
    case 'moteur_fichier':
      return simple(t.fichier);
    case 'moteur_sql':
      break;
    default:
      return simple(t.interne);
  }

  const phrase = contexte.dialecte === 'postgres' ? `${detail.origine ?? ''} ${e.message}` : e.message;
  let trouvaille: Trouvaille = { titre: t.autre };
  for (const [motif, faire] of REGLES[contexte.dialecte]()) {
    const m = motif.exec(phrase);
    if (m) {
      trouvaille = faire(m, contexte);
      break;
    }
  }
  return {
    titre: trouvaille.titre,
    aide: trouvaille.aide ?? null,
    origine: detail.complement ? `${e.message}\n${detail.complement}` : e.message,
    pos: situer(contexte, detail.instruction ?? 0, detail.position, trouvaille.mot),
  };
}
