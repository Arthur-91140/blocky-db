/** Découpe le texte SQL en jetons, sans perdre leur emplacement. */

import type { Dialecte } from './dialecte.ts';
import { ErreurSql } from './erreurs.ts';

export type GenreJeton =
  /** Mot nu : mot-clé ou nom sans guillemets. */
  | 'mot'
  /** Nom entre guillemets, crochets ou accents graves. */
  | 'nom'
  | 'texte'
  /** Littéral gardé tel quel : `X'0F'`, `E'\n'`, `$$…$$`. */
  | 'brut'
  | 'nombre'
  | 'parametre'
  | 'signe'
  | 'fin';

export interface Jeton {
  genre: GenreJeton;
  /** Texte exact de la source. */
  texte: string;
  /** Mot en majuscules, nom ou texte sans ses guillemets. */
  valeur: string;
  debut: number;
  fin: number;
}

export interface Commentaire {
  texte: string;
  debut: number;
  fin: number;
}

export interface Lexique {
  jetons: Jeton[];
  commentaires: Commentaire[];
}

const LETTRE = /[\p{L}_]/u;
const SUITE = /[\p{L}\p{N}_$]/u;
const SIGNES_SQLITE = ['->>', '->', '||', '<<', '>>', '<=', '>=', '<>', '!=', '=='];
const OPERATEUR_PG = '+-*/<>=~!@#%^&|`?';

export function decouperEnJetons(source: string, dialecte: Dialecte): Lexique {
  const jetons: Jeton[] = [];
  const commentaires: Commentaire[] = [];
  const pg = dialecte === 'postgres';
  let i = 0;
  /** Crochets ouverts : dans `a[1:n]`, les deux points séparent deux bornes. */
  let crochets = 0;

  const ajouter = (genre: GenreJeton, debut: number, fin: number, valeur?: string) => {
    const t = source.slice(debut, fin);
    jetons.push({ genre, texte: t, valeur: valeur ?? t, debut, fin });
    i = fin;
  };

  /** Lit jusqu'au délimiteur fermant ; un délimiteur doublé compte pour un caractère. */
  const jusquA = (debut: number, ouvrant: number, fermant: string, code: 'texte_ouvert' | 'nom_ouvert') => {
    let valeur = '';
    let j = debut + ouvrant;
    for (;;) {
      const k = source.indexOf(fermant, j);
      if (k < 0) throw new ErreurSql(code, debut, source.length);
      valeur += source.slice(j, k);
      if (fermant !== ']' && source[k + 1] === fermant) {
        valeur += fermant;
        j = k + 2;
        continue;
      }
      return { fin: k + 1, valeur };
    }
  };

  while (i < source.length) {
    const c = source[i]!;
    const d = source[i + 1];

    if (/\s/.test(c)) {
      i++;
      continue;
    }

    if (c === '-' && d === '-') {
      let fin = source.indexOf('\n', i);
      if (fin < 0) fin = source.length;
      commentaires.push({ texte: source.slice(i + 2, fin).trim(), debut: i, fin });
      i = fin;
      continue;
    }

    if (c === '/' && d === '*') {
      const debut = i;
      let niveau = 1;
      let j = i + 2;
      while (niveau > 0) {
        if (j >= source.length) {
          // SQLite accepte un commentaire laissé ouvert à la fin du texte, PostgreSQL non
          if (pg) throw new ErreurSql('commentaire_ouvert', debut, source.length);
          break;
        }
        if (source.startsWith('*/', j)) {
          niveau--;
          j += 2;
        } else if (pg && source.startsWith('/*', j)) {
          niveau++;
          j += 2;
        } else {
          j++;
        }
      }
      const interieur = source.slice(debut + 2, niveau === 0 ? j - 2 : j);
      commentaires.push({ texte: interieur.split('\n').map((l) => l.replace(/^\s*\*?\s?/, '').trimEnd()).join('\n').trim(), debut, fin: j });
      i = j;
      continue;
    }

    if (c === "'") {
      const { fin, valeur } = jusquA(i, 1, "'", 'texte_ouvert');
      ajouter('texte', i, fin, valeur);
      continue;
    }

    if (c === '"') {
      const { fin, valeur } = jusquA(i, 1, '"', 'nom_ouvert');
      ajouter('nom', i, fin, valeur);
      continue;
    }

    if (!pg && (c === '`' || c === '[')) {
      const { fin, valeur } = jusquA(i, 1, c === '`' ? '`' : ']', 'nom_ouvert');
      ajouter('nom', i, fin, valeur);
      continue;
    }

    // Littéraux préfixés : X'0F', E'\n', B'01'
    if (d === "'" && (pg ? /[eExXbB]/ : /[xX]/).test(c)) {
      let j = i + 2;
      const echappe = c === 'e' || c === 'E';
      while (j < source.length && !(source[j] === "'" && source[j + 1] !== "'")) {
        j += source[j] === "'" || (echappe && source[j] === '\\') ? 2 : 1;
      }
      if (j >= source.length) throw new ErreurSql('texte_ouvert', i, source.length);
      ajouter('brut', i, j + 1);
      continue;
    }

    if (pg && c === '$') {
      const balise = /^\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/u.exec(source.slice(i, i + 80))?.[0];
      if (balise) {
        const k = source.indexOf(balise, i + balise.length);
        if (k < 0) throw new ErreurSql('texte_ouvert', i, source.length);
        ajouter('brut', i, k + balise.length);
        continue;
      }
    }

    const parametre = (pg ? (crochets > 0 ? /^\$\d+/ : /^(?:\$\d+|:[\p{L}_][\p{L}\p{N}_]*)/u) : /^(?:\?\d*|[:@$][\p{L}_][\p{L}\p{N}_]*)/u).exec(source.slice(i, i + 80))?.[0];
    if (parametre) {
      ajouter('parametre', i, i + parametre.length);
      continue;
    }

    if (/\d/.test(c) || (c === '.' && d !== undefined && /\d/.test(d))) {
      const n = /^(?:0[xX][\da-fA-F_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)/.exec(source.slice(i))![0];
      ajouter('nombre', i, i + n.length);
      continue;
    }

    if (LETTRE.test(c)) {
      let j = i + 1;
      while (j < source.length && SUITE.test(source[j]!)) j++;
      ajouter('mot', i, j, source.slice(i, j).toUpperCase());
      continue;
    }

    if (pg) {
      if (source.startsWith('::', i) || source.startsWith(':=', i)) {
        ajouter('signe', i, i + 2);
        continue;
      }
      if (OPERATEUR_PG.includes(c)) {
        let j = i;
        while (j < source.length && OPERATEUR_PG.includes(source[j]!) && !source.startsWith('--', j) && !source.startsWith('/*', j)) j++;
        // Règle de PostgreSQL : `a<-1` se lit `a < -1`, mais `@-` est un opérateur
        while (j - i > 1 && /[+-]/.test(source[j - 1]!) && !/[~!@#%^&|`?]/.test(source.slice(i, j - 1))) j--;
        ajouter('signe', i, j);
        continue;
      }
      if ('(),.;[]:'.includes(c)) {
        if (c === '[') crochets++;
        else if (c === ']') crochets = Math.max(0, crochets - 1);
        ajouter('signe', i, i + 1);
        continue;
      }
    } else {
      const long = SIGNES_SQLITE.find((s) => source.startsWith(s, i));
      if (long) {
        ajouter('signe', i, i + long.length);
        continue;
      }
      if ('+-*/%&|~<>=(),.;'.includes(c)) {
        ajouter('signe', i, i + 1);
        continue;
      }
    }

    throw new ErreurSql('caractere', i, i + 1, { caractere: c });
  }

  jetons.push({ genre: 'fin', texte: '', valeur: '', debut: source.length, fin: source.length });
  return { jetons, commentaires };
}

export interface Morceau {
  texte: string;
  debut: number;
  fin: number;
}

/**
 * Sépare un script en instructions. Un point-virgule dans un texte, un
 * commentaire ou le corps d'un déclencheur ne coupe pas.
 */
export function decouperEnInstructions(source: string, dialecte: Dialecte): Morceau[] {
  const { jetons } = decouperEnJetons(source, dialecte);
  const morceaux: Morceau[] = [];
  let premier: Jeton | null = null;
  let declencheur = false;
  let precedent: Jeton | null = null;
  let rang = 0;

  const fermer = (fin: number) => {
    if (premier) morceaux.push({ texte: source.slice(premier.debut, fin), debut: premier.debut, fin });
    premier = null;
    declencheur = false;
    rang = 0;
  };

  for (const j of jetons) {
    if (j.genre === 'fin') {
      if (precedent) fermer(precedent.fin);
      break;
    }
    if (j.genre === 'signe' && j.texte === ';') {
      const corpsOuvert = declencheur && !(precedent?.genre === 'mot' && precedent.valeur === 'END');
      if (!corpsOuvert) {
        fermer(precedent?.fin ?? j.debut);
        precedent = null;
        continue;
      }
    }
    premier ??= j;
    // CREATE [TEMP] TRIGGER … BEGIN … END
    if (j.genre === 'mot' && j.valeur === 'TRIGGER' && rang > 0 && rang <= 2) declencheur = premier.valeur === 'CREATE' && dialecte === 'sqlite';
    rang++;
    precedent = j;
  }
  return morceaux;
}
