/**
 * Gestes du wireframe : ajouter une table, tirer un fil, cocher une colonne…
 * Chaque fonction modifie l'arbre qu'on lui donne ; à l'appelant d'en passer une copie.
 */

import type { Expression, GenreJointure, Jointure, Requete, Selection, Table } from './arbre.ts';
import { binaire, colonne, etoile, sortie, table } from './arbre.ts';
import { ctesDe, parcourirExpressions, sourcesVisibles } from './analyse.ts';
import { nomDeTable } from './etapes.ts';
import { memeNom, trouverTable } from './schema.ts';
import type { Schema, TableSchema } from './schema.ts';

const memes = (schema: Schema) => (a: string, b: string) => memeNom(a, b, schema.dialecte);

export const tablesDe = (s: Selection): Table[] => (s.source ? [s.source, ...s.jointures.map((j) => j.table)] : []);

/** Nom encore libre dans la requête : `parties`, puis `parties_2`, `parties_3`… */
function nomLibre(s: Selection, nom: string, schema: Schema): string {
  const pris = tablesDe(s).map(nomDeTable);
  let essai = nom;
  for (let k = 2; pris.some((p) => memes(schema)(p, essai)); k++) essai = `${nom}_${k}`;
  return essai;
}

/** Condition tirée d'une clé étrangère entre deux tables, dans un sens ou dans l'autre. */
export function conditionNaturelle(a: { nom: string; table: TableSchema }, b: { nom: string; table: TableSchema }, schema: Schema): Expression | null {
  const meme = memes(schema);
  const essayer = (enfant: typeof a, parent: typeof a): Expression | null => {
    const cle = enfant.table.cles.find((c) => meme(c.table, parent.table.nom));
    if (!cle) return null;
    const egalites = cle.colonnes.map((c, k) => {
      const cible = cle.cibles[k] ?? parent.table.colonnes.filter((x) => x.cle)[k]?.nom ?? 'id';
      return binaire(colonne(c, enfant.nom), '=', colonne(cible, parent.nom));
    });
    return egalites.length === 1 ? egalites[0]! : { type: 'logique', operateur: 'AND', termes: egalites };
  };
  return essayer(b, a) ?? essayer(a, b);
}

/** Précise la table devant les colonnes nues, avant qu'une deuxième table ne les rende ambiguës. */
function qualifier(r: Requete, s: Selection, schema: Schema): void {
  const seule = sourcesVisibles(s, schema, ctesDe(r, schema))[0];
  if (!seule || !seule.nom) return;
  const alias = s.colonnes.map((c) => c.alias).filter((a) => a !== null);
  const traiter = (racine: unknown, saufAlias: boolean) =>
    parcourirExpressions(racine, (e) => {
      if (e.type !== 'colonne' || e.table !== null) return;
      if (saufAlias && alias.some((a) => memes(schema)(a, e.nom))) return;
      if (seule.colonnes?.some((c) => memes(schema)(c.nom, e.nom))) e.table = seule.nom;
    });
  traiter([s.colonnes, s.filtre, s.groupes, s.filtreGroupe], false);
  if (r.selections.length === 1) traiter(r.tri, true);
}

export function ajouterTable(r: Requete, rang: number, ajout: TableSchema, schema: Schema): void {
  const s = r.selections[rang]!;
  const nom = nomLibre(s, ajout.nom, schema);
  const t = table(ajout.nom, nom === ajout.nom ? null : nom, ajout.schema);
  if (!s.source) {
    s.source = t;
    if (s.colonnes.length === 0) s.colonnes = [sortie(etoile())];
    return;
  }
  if (s.jointures.length === 0) qualifier(r, s, schema);
  let condition: Expression | null = null;
  for (const voisine of tablesDe(s)) {
    const connue = voisine.type === 'table' ? trouverTable(schema, voisine.nom, voisine.schema) : undefined;
    condition ??= connue ? conditionNaturelle({ nom: nomDeTable(voisine), table: connue }, { nom, table: ajout }, schema) : null;
  }
  s.jointures.push({ type: 'jointure', genre: condition ? 'INNER' : 'CROSS', naturelle: false, table: t, condition, communes: [] });
}

/** Une expression parle-t-elle de cette table ? */
function mentionne(e: unknown, nom: string, schema: Schema): boolean {
  let oui = false;
  parcourirExpressions(e, (x) => {
    if ((x.type === 'colonne' || x.type === 'etoile') && x.table !== null && memes(schema)(x.table, nom)) oui = true;
  });
  return oui;
}

/** Retire d'un AND les termes qui parlent d'une table disparue. */
function sansMention(e: Expression | null, nom: string, schema: Schema): Expression | null {
  if (!e || !mentionne(e, nom, schema)) return e;
  if (e.type !== 'logique' || e.operateur !== 'AND') return null;
  const termes = e.termes.filter((t) => !mentionne(t, nom, schema));
  return termes.length > 1 ? { ...e, termes } : (termes[0] ?? null);
}

export function retirerTable(r: Requete, rang: number, nom: string, schema: Schema): void {
  const s = r.selections[rang]!;
  const meme = memes(schema);
  if (s.source && meme(nomDeTable(s.source), nom)) {
    s.source = s.jointures.shift()?.table ?? null;
  } else {
    s.jointures = s.jointures.filter((j) => !meme(nomDeTable(j.table), nom));
  }
  for (const j of s.jointures) {
    j.condition = sansMention(j.condition, nom, schema);
    if (!j.condition && !j.communes.length && !j.naturelle) j.genre = 'CROSS';
  }
  s.colonnes = s.colonnes.filter((c) => !mentionne(c, nom, schema));
  if (s.colonnes.length === 0) s.colonnes = [sortie(etoile())];
  s.filtre = sansMention(s.filtre, nom, schema);
  s.filtreGroupe = sansMention(s.filtreGroupe, nom, schema);
  s.groupes = s.groupes.filter((g) => !mentionne(g, nom, schema));
  r.tri = r.tri.filter((t) => !mentionne(t, nom, schema));
}

export interface Bout {
  table: string;
  colonne: string;
}

/** Relie deux colonnes : complète la jointure qui amène la plus récente des deux tables. */
export function relier(r: Requete, rang: number, a: Bout, b: Bout, schema: Schema): Jointure | null {
  const s = r.selections[rang]!;
  const meme = memes(schema);
  const place = (nom: string) => s.jointures.findIndex((j) => meme(nomDeTable(j.table), nom));
  const k = Math.max(place(a.table), place(b.table));
  const j = s.jointures[k];
  if (!j || meme(a.table, b.table)) return null;
  const [gauche, droite] = place(a.table) === k ? [a, b] : [b, a];
  const egalite = binaire(colonne(gauche.colonne, gauche.table), '=', colonne(droite.colonne, droite.table));
  if (!j.condition) j.condition = egalite;
  else if (j.condition.type === 'logique' && j.condition.operateur === 'AND') j.condition.termes.push(egalite);
  else j.condition = { type: 'logique', operateur: 'AND', termes: [j.condition, egalite] };
  if (j.genre === 'CROSS') j.genre = 'INNER';
  j.communes = [];
  j.naturelle = false;
  return j;
}

export function changerGenre(j: Jointure, genre: GenreJointure): void {
  j.genre = genre;
  if (genre === 'CROSS') {
    j.condition = null;
    j.communes = [];
    j.naturelle = false;
  }
}

/** La colonne sort-elle de la requête, directement ou par une étoile ? */
export function estCochee(s: Selection, bout: Bout, schema: Schema): boolean {
  const meme = memes(schema);
  return s.colonnes.some(({ expression: e }) => {
    if (e.type === 'etoile') return e.table === null || meme(e.table, bout.table);
    return e.type === 'colonne' && meme(e.nom, bout.colonne) && (e.table === null ? tablesDe(s).length === 1 : meme(e.table, bout.table));
  });
}

export function basculerColonne(r: Requete, rang: number, bout: Bout, schema: Schema): void {
  const s = r.selections[rang]!;
  const meme = memes(schema);
  const sources = sourcesVisibles(s, schema, ctesDe(r, schema));
  const prefixe = (nom: string) => (sources.length > 1 ? nom : null);

  if (!estCochee(s, bout, schema)) {
    s.colonnes.push(sortie(colonne(bout.colonne, prefixe(bout.table))));
    return;
  }
  const colonnes: Selection['colonnes'] = [];
  for (const c of s.colonnes) {
    const e = c.expression;
    if (e.type === 'etoile') {
      // Décocher une colonne d'une étoile revient à nommer toutes les autres
      for (const src of sources) {
        if (e.table !== null && !meme(e.table, src.nom)) continue;
        if (!src.colonnes) {
          colonnes.push(sortie(etoile(src.nom)));
          continue;
        }
        for (const k of src.colonnes) {
          if (!(meme(src.nom, bout.table) && meme(k.nom, bout.colonne))) colonnes.push(sortie(colonne(k.nom, prefixe(src.nom))));
        }
      }
    } else if (!(e.type === 'colonne' && meme(e.nom, bout.colonne) && (e.table === null || meme(e.table, bout.table)))) {
      colonnes.push(c);
    }
  }
  s.colonnes = colonnes.length ? colonnes : [sortie(etoile())];
}
