/**
 * Lit du SQL et en fait un arbre.
 *
 * Trois issues possibles pour un morceau de texte :
 * - il est compris, et devient un nœud détaillé ;
 * - il est reconnu mais trop particulier pour les vues : il reste en SQL libre ;
 * - il est incorrect ou inachevé, et la lecture lève une ErreurSql.
 *
 * En mode tolérant, le deuxième cas s'étend à tout ce qui n'est pas compris.
 * On s'en sert quand le moteur a confirmé que la requête est valable.
 */

import type {
  Affectation, ColonneSortie, Cte, ElementTri, Expression, ExpressionLibre, Fenetre, GenreJointure, Instruction,
  Jointure, Lien, NomClause, Position, Requete, Selection, Table, TableNommee,
} from './arbre.ts';
import { MOTS_RESERVES, PRIORITE, nomDeFonction, prioriteOperateur } from './dialecte.ts';
import type { Dialecte } from './dialecte.ts';
import { ErreurSql } from './erreurs.ts';
import { decouperEnJetons } from './lexique.ts';
import type { Commentaire, Jeton } from './lexique.ts';

export interface OptionsLecture {
  dialecte: Dialecte;
  tolerant?: boolean;
}

/** Forme reconnue, mais que les vues ne détaillent pas. */
class NonDetaille extends Error {}

const FIN_FILTRE = ['GROUP', 'HAVING', 'WINDOW', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH', 'FOR', 'UNION', 'INTERSECT', 'EXCEPT', 'RETURNING'];
const FIN_TABLE = ['WHERE', 'ON', 'USING', 'JOIN', 'NATURAL', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', ',', ...FIN_FILTRE];
const FIN_CONDITION = FIN_TABLE.filter((m) => m !== 'ON' && m !== 'USING');
const FIN_COLONNE = [',', 'FROM', 'WHERE', ...FIN_FILTRE];
const CONSTANTES = new Set(['NULL', 'TRUE', 'FALSE', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP']);
/** Fonctions dont les arguments se séparent par des mots, comme EXTRACT(YEAR FROM jour). */
const SYNTAXE_PROPRE = new Set(['EXTRACT', 'SUBSTRING', 'POSITION', 'TRIM', 'OVERLAY', 'NORMALIZE', 'XMLELEMENT', 'JSON_OBJECT']);
const MOTIFS = ['LIKE', 'ILIKE', 'GLOB', 'REGEXP', 'MATCH', 'SIMILAR'];

interface Ancre extends Position {
  /** Une instruction ou une CTE entoure d'autres clauses. */
  englobe: boolean;
  deposer: (commentaire: string) => void;
}

class Lecteur {
  private readonly jetons: Jeton[];
  private readonly commentaires: Commentaire[];
  private readonly ancres: Ancre[] = [];
  private i = 0;
  private readonly source: string;
  private readonly dialecte: Dialecte;
  private readonly tolerant: boolean;

  constructor(source: string, options: OptionsLecture) {
    this.source = source;
    this.dialecte = options.dialecte;
    this.tolerant = options.tolerant ?? false;
    const lexique = decouperEnJetons(source, options.dialecte);
    this.jetons = lexique.jetons;
    this.commentaires = lexique.commentaires;
  }

  // ---------------------------------------------------------------- jetons

  private get j(): Jeton {
    return this.jetons[this.i]!;
  }

  private voir(n = 1): Jeton {
    return this.jetons[Math.min(this.i + n, this.jetons.length - 1)]!;
  }

  private estMot(...mots: string[]): boolean {
    return this.j.genre === 'mot' && mots.includes(this.j.valeur);
  }

  private estSigne(signe: string): boolean {
    return this.j.genre === 'signe' && this.j.texte === signe;
  }

  private prendreMot(...mots: string[]): boolean {
    if (!this.estMot(...mots)) return false;
    this.i++;
    return true;
  }

  private prendreSigne(signe: string): boolean {
    if (!this.estSigne(signe)) return false;
    this.i++;
    return true;
  }

  private finInstruction(): boolean {
    return this.j.genre === 'fin' || this.estSigne(';');
  }

  private surplus(): never {
    throw new ErreurSql('inattendu', this.j.debut, this.j.fin, { trouve: this.j.texte });
  }

  private echec(attendu: string): never {
    const { j } = this;
    if (this.finInstruction()) {
      const fin = this.jetons[this.i - 1]?.fin ?? j.debut;
      throw new ErreurSql('fin', fin, fin, { attendu });
    }
    throw new ErreurSql('attendu', j.debut, j.fin, { attendu, trouve: j.texte });
  }

  private exigerMot(mot: string): void {
    if (!this.prendreMot(mot)) this.echec(mot);
  }

  private exigerSigne(signe: string): void {
    if (!this.prendreSigne(signe)) this.echec(signe);
  }

  /** Ferme la parenthèse ouverte au jeton d'indice `ouverture`. */
  private fermer(ouverture: number): void {
    if (this.prendreSigne(')')) return;
    if (this.j.genre === 'fin') {
      const o = this.jetons[ouverture]!;
      throw new ErreurSql('parenthese_ouverte', o.debut, o.fin);
    }
    this.echec(')');
  }

  private estNom(j = this.j): boolean {
    return j.genre === 'nom' || (j.genre === 'mot' && !MOTS_RESERVES.has(j.valeur));
  }

  /** Un nom sans guillemets est ramené en minuscules par PostgreSQL, pas par SQLite. */
  private texteDuNom(j: Jeton): string {
    if (j.genre === 'nom') return j.valeur;
    return this.dialecte === 'postgres' ? j.texte.toLowerCase() : j.texte;
  }

  private nom(attendu: 'table' | 'colonne' | 'alias' | 'nom'): string {
    if (!this.estNom()) this.echec(`<${attendu}>`);
    return this.texteDuNom(this.jetons[this.i++]!);
  }

  private depuis(debut: number): Position {
    return { debut: this.jetons[debut]!.debut, fin: this.jetons[Math.max(debut, this.i - 1)]!.fin };
  }

  private brut(debut: number): string {
    const p = this.depuis(debut);
    return this.source.slice(p.debut, p.fin);
  }

  // ---------------------------------------------------------------- SQL libre

  private estArret(arrets: readonly string[]): boolean {
    const { j } = this;
    if (j.genre === 'fin') return true;
    if (j.genre === 'signe') return j.texte === ';' || j.texte === ')' || arrets.includes(j.texte);
    return j.genre === 'mot' && arrets.includes(j.valeur);
  }

  /** Avance jusqu'à l'un des arrêts, sans regarder à l'intérieur des parenthèses. */
  private avancerJusqua(arrets: readonly string[]): void {
    const ouvertes: number[] = [];
    while (this.j.genre !== 'fin') {
      if (ouvertes.length === 0 && this.estArret(arrets)) return;
      if (this.estSigne('(') || this.estSigne('[')) ouvertes.push(this.i);
      else if (this.estSigne(')') || this.estSigne(']')) ouvertes.pop();
      else if (this.estSigne(';')) break;
      this.i++;
    }
    if (ouvertes.length > 0) {
      const o = this.jetons[ouvertes[0]!]!;
      throw new ErreurSql('parenthese_ouverte', o.debut, o.fin);
    }
  }

  /**
   * Lit avec `lire`. Si la forme n'est pas détaillée, garde le texte jusqu'à
   * l'arrêt. En mode tolérant, une lecture qui échoue ou s'arrête trop tôt
   * subit le même sort.
   */
  private ouLibre<T>(lire: () => T, arrets: readonly string[], garder: (texte: string, pos: Position) => T): T {
    const depart = this.i;
    try {
      const r = lire();
      if (!this.tolerant || this.estArret(arrets)) return r;
    } catch (e) {
      if (!(e instanceof NonDetaille) && !this.tolerant) throw e;
      if (e instanceof ErreurSql && (e.code === 'fin' || e.code === 'parenthese_ouverte')) throw e;
    }
    this.i = depart;
    this.avancerJusqua(arrets);
    if (this.i === depart) this.echec('<expression>');
    return garder(this.brut(depart), this.depuis(depart));
  }

  private expressionOuLibre(arrets: readonly string[]): Expression {
    return this.ouLibre<Expression>(() => this.expression(), arrets, (texte, pos) => ({ type: 'libre', texte, pos }));
  }

  private libreDepuis(debut: number): ExpressionLibre {
    return { type: 'libre', texte: this.brut(debut), pos: this.depuis(debut) };
  }

  // ---------------------------------------------------------------- commentaires

  private ancrer(debut: number, deposer: (c: string) => void, englobe = false): void {
    this.ancres.push({ ...this.depuis(debut), englobe, deposer });
  }

  /**
   * Attache chaque commentaire à une clause : celle qui l'entoure, celle qui se
   * termine sur la même ligne, ou celle qui suit.
   */
  private placerCommentaires(): void {
    const contient = (a: Ancre, c: Commentaire) => a.debut <= c.debut && c.debut < a.fin;
    const clauses = this.ancres.filter((a) => !a.englobe);
    for (const c of this.commentaires) {
      const cadre = this.ancres.filter((a) => a.englobe && contient(a, c)).sort((a, b) => b.debut - a.debut)[0];
      const voisines = cadre ? clauses.filter((a) => a.debut >= cadre.debut && a.fin <= cadre.fin) : [];
      const autour = voisines.filter((a) => contient(a, c)).sort((a, b) => b.debut - a.debut)[0];
      const memeLigne = voisines
        .filter((a) => a.fin <= c.debut && !this.source.slice(a.fin, c.debut).includes('\n'))
        .sort((a, b) => b.fin - a.fin || b.debut - a.debut)[0];
      const suivante = voisines.filter((a) => a.debut > c.debut).sort((a, b) => a.debut - b.debut)[0];
      const dehors = this.ancres.filter((a) => a.debut > c.debut).sort((a, b) => a.debut - b.debut || b.fin - a.fin)[0];
      const derniere = this.ancres.toSorted((a, b) => b.fin - a.fin || a.debut - b.debut)[0];
      (autour ?? memeLigne ?? suivante ?? cadre ?? dehors ?? derniere)?.deposer(c.texte);
    }
  }

  // ---------------------------------------------------------------- instructions

  lire(): Instruction[] {
    const instructions: Instruction[] = [];
    while (this.j.genre !== 'fin') {
      if (this.prendreSigne(';')) continue;
      instructions.push(this.instruction());
      if (!this.finInstruction()) this.surplus();
    }
    this.placerCommentaires();
    return instructions;
  }

  private instruction(): Instruction {
    const debut = this.i;
    const ancres = this.ancres.length;
    const inst = this.ouLibre<Instruction>(
      () => {
        if (this.estMot('SELECT', 'WITH')) return { type: 'lecture', requete: this.requete() };
        if (this.estMot('INSERT', 'REPLACE')) return this.insertion();
        if (this.estMot('UPDATE')) return this.miseAJour();
        if (this.estMot('DELETE')) return this.suppression();
        throw new NonDetaille();
      },
      [],
      (texte) => {
        this.ancres.length = ancres;
        return { type: 'instruction_libre', texte };
      },
    );
    inst.pos = this.depuis(debut);
    this.ancrer(debut, (c) => (inst.notes ??= []).push(c), true);
    return inst;
  }

  private clause(noeud: Requete | Selection | (Instruction & { type: 'mise_a_jour' | 'suppression' }), nom: NomClause, debut: number): void {
    (noeud.posDe ??= {})[nom] = this.depuis(debut);
    this.ancrer(debut, (c) => {
      const notes = (noeud.notesDe ??= {});
      (notes[nom] ??= []).push(c);
    });
  }

  private tableVisee(): TableNommee {
    const debut = this.i;
    let nom = this.nom('table');
    let schema: string | null = null;
    if (this.prendreSigne('.')) {
      schema = nom;
      nom = this.nom('table');
    }
    const alias = this.prendreMot('AS') ? this.nom('alias') : null;
    return { type: 'table', schema, nom, alias, pos: this.depuis(debut) };
  }

  /** Garde le reste de l'instruction tel quel, s'il commence par l'un des mots donnés. */
  private finLibre(...mots: string[]): string | null {
    if (!this.estMot(...mots)) return null;
    const debut = this.i;
    this.avancerJusqua([]);
    return this.brut(debut);
  }

  private insertion(): Instruction {
    let conflit: string | null = null;
    if (this.prendreMot('REPLACE')) conflit = 'OR REPLACE';
    else {
      this.exigerMot('INSERT');
      if (this.prendreMot('OR')) {
        if (!this.estMot('REPLACE', 'IGNORE', 'ABORT', 'FAIL', 'ROLLBACK')) this.echec('REPLACE');
        conflit = `OR ${this.j.valeur}`;
        this.i++;
      }
    }
    this.exigerMot('INTO');
    const table = this.tableVisee();
    const colonnes: string[] = [];
    if (this.estSigne('(')) {
      const o = this.i++;
      do colonnes.push(this.nom('colonne'));
      while (this.prendreSigne(','));
      this.fermer(o);
    }
    const lignes: Expression[][] = [];
    let requete: Requete | null = null;
    if (this.prendreMot('VALUES')) {
      do {
        const o = this.i;
        this.exigerSigne('(');
        const ligne: Expression[] = [];
        do ligne.push(this.valeurInseree());
        while (this.prendreSigne(','));
        this.fermer(o);
        lignes.push(ligne);
      } while (this.prendreSigne(','));
    } else if (this.estMot('SELECT', 'WITH')) {
      requete = this.requete();
    } else if (this.estMot('DEFAULT', 'OVERRIDING')) {
      throw new NonDetaille();
    } else {
      this.echec('VALUES');
    }
    return { type: 'insertion', conflit, table, colonnes, lignes, requete, fin: this.finLibre('ON', 'RETURNING') };
  }

  private valeurInseree(): Expression {
    if (this.estMot('DEFAULT')) {
      const debut = this.i++;
      return this.libreDepuis(debut);
    }
    return this.expressionOuLibre([',']);
  }

  private miseAJour(): Instruction {
    this.exigerMot('UPDATE');
    if (this.estMot('OR', 'ONLY')) throw new NonDetaille();
    const table = this.tableVisee();
    const inst: Instruction & { type: 'mise_a_jour' } = { type: 'mise_a_jour', table, affectations: [], filtre: null, fin: null };
    const debut = this.i;
    this.exigerMot('SET');
    do {
      const d = this.i;
      if (this.estSigne('(')) throw new NonDetaille();
      const colonne = this.nom('colonne');
      if (this.estSigne('.') || this.estSigne('[')) throw new NonDetaille();
      this.exigerSigne('=');
      const valeur = this.expressionOuLibre([',', 'FROM', 'WHERE', 'RETURNING']);
      const a: Affectation = { type: 'affectation', colonne, valeur, pos: this.depuis(d) };
      inst.affectations.push(a);
    } while (this.prendreSigne(','));
    this.clause(inst, 'affectations', debut);
    if (this.estMot('FROM')) throw new NonDetaille();
    this.filtreDe(inst);
    inst.fin = this.finLibre('RETURNING', 'ORDER', 'LIMIT');
    return inst;
  }

  private suppression(): Instruction {
    this.exigerMot('DELETE');
    this.exigerMot('FROM');
    if (this.estMot('ONLY')) throw new NonDetaille();
    const table = this.tableVisee();
    if (this.estMot('USING')) throw new NonDetaille();
    const inst: Instruction & { type: 'suppression' } = { type: 'suppression', table, filtre: null, fin: null };
    this.filtreDe(inst);
    inst.fin = this.finLibre('RETURNING', 'ORDER', 'LIMIT');
    return inst;
  }

  private filtreDe(noeud: Selection | (Instruction & { type: 'mise_a_jour' | 'suppression' })): void {
    const debut = this.i;
    if (!this.prendreMot('WHERE')) return;
    noeud.filtre = this.expressionOuLibre(FIN_FILTRE);
    this.clause(noeud, 'filtre', debut);
  }

  // ---------------------------------------------------------------- requêtes

  private requete(): Requete {
    const debut = this.i;
    const r: Requete = {
      type: 'requete', recursif: false, ctes: [], selections: [], tri: [], limite: null, decalage: null, fin: null,
    };
    if (this.prendreMot('WITH')) {
      r.recursif = this.prendreMot('RECURSIVE');
      do r.ctes.push(this.cte());
      while (this.prendreSigne(','));
      if (!this.estMot('SELECT')) {
        if (this.j.genre === 'fin') this.echec('SELECT');
        throw new NonDetaille();
      }
    }
    let lien: Lien | null = null;
    do r.selections.push(this.selection(lien));
    while ((lien = this.lien()));

    if (this.estMot('ORDER')) {
      const d = this.i++;
      this.exigerMot('BY');
      r.tri = this.tris(['LIMIT', 'OFFSET', 'FETCH', 'FOR', 'RETURNING']);
      this.clause(r, 'tri', d);
    }
    const d = this.i;
    for (;;) {
      if (r.limite === null && this.prendreMot('LIMIT')) {
        if (this.prendreMot('ALL')) continue;
        r.limite = this.expressionOuLibre([',', 'OFFSET', 'FETCH', 'FOR']);
        // LIMIT 5, 10 : SQLite accepte le décalage en premier
        if (this.dialecte === 'sqlite' && this.prendreSigne(',')) {
          r.decalage = r.limite;
          r.limite = this.expressionOuLibre([]);
        }
      } else if (r.decalage === null && this.prendreMot('OFFSET')) {
        r.decalage = this.expressionOuLibre(['LIMIT', 'FETCH', 'FOR', 'ROWS', 'ROW']);
        this.prendreMot('ROWS', 'ROW');
      } else break;
    }
    if (this.i > d) this.clause(r, 'limite', d);
    r.fin = this.finLibre('FETCH', 'FOR');
    r.pos = this.depuis(debut);
    return r;
  }

  private lien(): Lien | null {
    if (!this.estMot('UNION', 'INTERSECT', 'EXCEPT')) return null;
    const mot = this.j.valeur as 'UNION' | 'INTERSECT' | 'EXCEPT';
    this.i++;
    const tout = this.prendreMot('ALL');
    this.prendreMot('DISTINCT');
    if (this.estSigne('(') || this.estMot('VALUES', 'TABLE')) throw new NonDetaille();
    if (!this.estMot('SELECT')) this.echec('SELECT');
    return tout ? `${mot} ALL` : mot;
  }

  private cte(): Cte {
    const debut = this.i;
    const nom = this.nom('nom');
    const colonnes: string[] = [];
    if (this.estSigne('(')) {
      const o = this.i++;
      do colonnes.push(this.nom('colonne'));
      while (this.prendreSigne(','));
      this.fermer(o);
    }
    this.exigerMot('AS');
    let option: Cte['option'] = null;
    if (this.prendreMot('MATERIALIZED')) option = 'MATERIALIZED';
    else if (this.prendreMot('NOT')) {
      this.exigerMot('MATERIALIZED');
      option = 'NOT MATERIALIZED';
    }
    const o = this.i;
    this.exigerSigne('(');
    if (!this.estMot('SELECT', 'WITH')) {
      if (this.j.genre === 'fin' || this.estSigne(')')) this.echec('SELECT');
      throw new NonDetaille();
    }
    const requete = this.requete();
    this.fermer(o);
    const c: Cte = { type: 'cte', nom, colonnes, option, requete, pos: this.depuis(debut) };
    this.ancrer(debut, (t) => (c.notes ??= []).push(t), true);
    return c;
  }

  private selection(lien: Lien | null): Selection {
    const debut = this.i;
    const s: Selection = {
      type: 'selection', lien, distinct: false, colonnes: [], source: null, jointures: [], filtre: null, groupes: [],
      filtreGroupe: null, fenetres: null,
    };
    this.exigerMot('SELECT');
    if (this.prendreMot('DISTINCT')) {
      if (this.estMot('ON')) throw new NonDetaille();
      s.distinct = true;
    } else this.prendreMot('ALL');
    do s.colonnes.push(this.sortie());
    while (this.prendreSigne(','));
    this.clause(s, 'colonnes', debut);
    if (this.estMot('INTO')) throw new NonDetaille();

    if (this.estMot('FROM')) {
      const d = this.i++;
      s.source = this.table();
      this.clause(s, 'source', d);
      for (let jt = this.jointure(); jt; jt = this.jointure()) s.jointures.push(jt);
    }
    this.filtreDe(s);
    if (this.estMot('GROUP')) {
      const d = this.i++;
      this.exigerMot('BY');
      do s.groupes.push(this.groupe());
      while (this.prendreSigne(','));
      this.clause(s, 'groupes', d);
    }
    if (this.estMot('HAVING')) {
      const d = this.i++;
      s.filtreGroupe = this.expressionOuLibre(FIN_FILTRE);
      this.clause(s, 'filtreGroupe', d);
    }
    if (this.prendreMot('WINDOW')) {
      const d = this.i;
      this.avancerJusqua(FIN_FILTRE);
      if (this.i === d) this.echec('<nom>');
      s.fenetres = this.brut(d);
    }
    s.pos = this.depuis(debut);
    return s;
  }

  private groupe(): Expression {
    if (this.estMot('GROUPING') && this.voir().valeur === 'SETS') {
      const debut = this.i;
      this.avancerJusqua([',', ...FIN_FILTRE]);
      return this.libreDepuis(debut);
    }
    return this.expressionOuLibre([',', ...FIN_FILTRE]);
  }

  private sortie(): ColonneSortie {
    const debut = this.i;
    if (this.estSigne('*')) {
      this.i++;
      const pos = this.depuis(debut);
      return { type: 'sortie', expression: { type: 'etoile', table: null, pos }, alias: null, pos };
    }
    return this.ouLibre<ColonneSortie>(
      () => {
        const expression = this.expression();
        const alias = this.alias();
        return { type: 'sortie', expression, alias, pos: this.depuis(debut) };
      },
      FIN_COLONNE,
      (texte, pos) => ({ type: 'sortie', expression: { type: 'libre', texte, pos }, alias: null, pos }),
    );
  }

  private alias(): string | null {
    if (this.prendreMot('AS')) {
      // SQLite accepte aussi un alias écrit comme un texte
      if (this.j.genre === 'texte' && this.dialecte === 'sqlite') return this.jetons[this.i++]!.valeur;
      // Après AS, même un mot réservé convient à PostgreSQL
      if (this.j.genre === 'mot' && this.dialecte === 'postgres') return this.texteDuNom(this.jetons[this.i++]!);
      return this.nom('alias');
    }
    return this.estNom() ? this.nom('alias') : null;
  }

  private table(): Table {
    const debut = this.i;
    return this.ouLibre<Table>(
      () => {
        if (this.estSigne('(')) {
          const o = this.i++;
          if (!this.estMot('SELECT', 'WITH')) {
            if (this.j.genre === 'fin') this.fermer(o);
            throw new NonDetaille();
          }
          const requete = this.requete();
          this.fermer(o);
          const alias = this.alias();
          if (this.estSigne('(')) throw new NonDetaille();
          return { type: 'table_requete', requete, alias, pos: this.depuis(debut) };
        }
        if (this.estMot('LATERAL', 'ONLY') && this.voir().genre !== 'fin' && !this.voirArretTable()) throw new NonDetaille();
        let nom = this.nom('table');
        let schema: string | null = null;
        if (this.prendreSigne('.')) {
          schema = nom;
          nom = this.nom('table');
        }
        if (this.estSigne('(')) throw new NonDetaille();
        if (this.estMot('INDEXED', 'TABLESAMPLE')) throw new NonDetaille();
        const alias = this.alias();
        if (this.estSigne('(') || this.estMot('INDEXED', 'TABLESAMPLE') || (this.estMot('NOT') && this.voir().valeur === 'INDEXED')) {
          throw new NonDetaille();
        }
        return { type: 'table', schema, nom, alias, pos: this.depuis(debut) };
      },
      FIN_TABLE,
      (texte, pos) => {
        // L'alias reste modifiable même quand la source est du SQL libre
        const m = /^(.*\S)\s+AS\s+([\p{L}_][\p{L}\p{N}_]*)$/isu.exec(texte);
        return m ? { type: 'table_libre', texte: m[1]!, alias: m[2]!, pos } : { type: 'table_libre', texte, alias: null, pos };
      },
    );
  }

  /** `LATERAL` et `ONLY` peuvent aussi être de simples noms de tables. */
  private voirArretTable(): boolean {
    const j = this.voir();
    return j.genre === 'signe' ? j.texte !== '(' : j.genre === 'mot' && (FIN_TABLE.includes(j.valeur) || j.valeur === 'AS');
  }

  private jointure(): Jointure | null {
    const debut = this.i;
    let genre: GenreJointure = 'INNER';
    let naturelle = false;
    if (this.prendreSigne(',')) genre = 'CROSS';
    else {
      if (!this.estMot('NATURAL', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'JOIN')) return null;
      naturelle = this.prendreMot('NATURAL');
      if (this.estMot('INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS')) {
        genre = this.j.valeur as GenreJointure;
        this.i++;
        if (genre !== 'INNER' && genre !== 'CROSS') this.prendreMot('OUTER');
      }
      this.exigerMot('JOIN');
    }
    const table = this.table();
    let condition: Expression | null = null;
    const communes: string[] = [];
    if (this.prendreMot('ON')) condition = this.expressionOuLibre(FIN_CONDITION);
    else if (this.prendreMot('USING')) {
      const o = this.i;
      this.exigerSigne('(');
      do communes.push(this.nom('colonne'));
      while (this.prendreSigne(','));
      this.fermer(o);
    } else if (this.dialecte === 'postgres' && genre !== 'CROSS' && !naturelle) this.echec('ON');
    const jt: Jointure = { type: 'jointure', genre, naturelle, table, condition, communes, pos: this.depuis(debut) };
    this.ancrer(debut, (c) => (jt.notes ??= []).push(c));
    return jt;
  }

  private tris(arrets: readonly string[]): ElementTri[] {
    const tri: ElementTri[] = [];
    do {
      const debut = this.i;
      const expression = this.expressionOuLibre([',', 'ASC', 'DESC', 'NULLS', ...arrets]);
      const e: ElementTri = { type: 'tri', expression, sens: null, nuls: null };
      if (this.prendreMot('ASC')) e.sens = 'ASC';
      else if (this.prendreMot('DESC')) e.sens = 'DESC';
      else if (this.estMot('USING')) throw new NonDetaille();
      if (this.prendreMot('NULLS')) {
        if (this.prendreMot('FIRST')) e.nuls = 'FIRST';
        else if (this.prendreMot('LAST')) e.nuls = 'LAST';
        else this.echec('FIRST');
      }
      e.pos = this.depuis(debut);
      tri.push(e);
    } while (this.prendreSigne(','));
    return tri;
  }

  // ---------------------------------------------------------------- expressions

  /** Lit une expression dont les opérateurs lient au moins aussi fort que `minimum`. */
  expression(minimum = 0): Expression {
    const debut = this.i;
    let gauche = this.prefixe();
    for (;;) {
      const suite = this.suite(gauche, minimum, debut);
      if (!suite) return gauche;
      suite.pos = this.depuis(debut);
      gauche = suite;
    }
  }

  private suite(gauche: Expression, minimum: number, debut: number): Expression | null {
    const { j } = this;
    if (j.genre === 'mot') return this.suiteMot(gauche, minimum, debut);
    if (j.genre !== 'signe') return null;

    if (j.texte === '::') {
      this.i++;
      return { type: 'conversion', expression: gauche, typeSql: this.typeSql() };
    }
    if (j.texte === '[') {
      const o = this.i++;
      this.avancerJusqua([']']);
      if (!this.prendreSigne(']')) throw new ErreurSql('parenthese_ouverte', this.jetons[o]!.debut, this.jetons[o]!.fin);
      return this.libreDepuis(debut);
    }
    if (['(', ')', ',', ';', '.', ']', ':', ':='].includes(j.texte)) return null;
    // Pour SQLite, le tilde ne s'emploie que devant une valeur
    if (j.texte === '~' && this.dialecte === 'sqlite') return null;

    const operateur = j.texte === '==' ? '=' : j.texte === '!=' ? '<>' : j.texte;
    const force = prioriteOperateur(operateur, this.dialecte);
    if (force < minimum) return null;
    this.i++;
    return { type: 'binaire', operateur, gauche, droite: this.expression(force + 1) };
  }

  private suiteMot(gauche: Expression, minimum: number, debut: number): Expression | null {
    const { valeur } = this.j;
    const suivant = this.voir();

    if (valeur === 'AND' || valeur === 'OR') {
      const force = valeur === 'AND' ? PRIORITE.ET : PRIORITE.OU;
      if (force < minimum) return null;
      this.i++;
      const terme = this.expression(force + 1);
      const termes = gauche.type === 'logique' && gauche.operateur === valeur ? [...gauche.termes] : [gauche];
      if (terme.type === 'logique' && terme.operateur === valeur) termes.push(...terme.termes);
      else termes.push(terme);
      return { type: 'logique', operateur: valeur, termes };
    }

    if (valeur === 'COLLATE') {
      this.i++;
      this.nom('nom');
      return this.libreDepuis(debut);
    }
    if (valeur === 'AT' && suivant.valeur === 'TIME') {
      this.i += 2;
      this.exigerMot('ZONE');
      this.expression(PRIORITE.UNAIRE);
      return this.libreDepuis(debut);
    }

    if (PRIORITE.EST < minimum) return null;
    if (valeur === 'ISNULL' || valeur === 'NOTNULL') {
      this.i++;
      return { type: 'est_nul', expression: gauche, negation: valeur === 'NOTNULL' };
    }
    if (valeur === 'IS') {
      this.i++;
      const negation = this.prendreMot('NOT');
      if (this.prendreMot('NULL')) return { type: 'est_nul', expression: gauche, negation };
      if (this.prendreMot('UNKNOWN')) return this.libreDepuis(debut);
      if (this.prendreMot('DISTINCT')) {
        this.exigerMot('FROM');
        const operateur = negation ? 'IS NOT DISTINCT FROM' : 'IS DISTINCT FROM';
        return { type: 'binaire', operateur, gauche, droite: this.expression(PRIORITE.EST + 1) };
      }
      return { type: 'binaire', operateur: negation ? 'IS NOT' : 'IS', gauche, droite: this.expression(PRIORITE.EST + 1) };
    }

    const negation = valeur === 'NOT';
    const mot = negation ? suivant.valeur : valeur;
    if (negation && suivant.genre !== 'mot') return null;
    if (negation && mot === 'NULL') {
      this.i += 2;
      return { type: 'est_nul', expression: gauche, negation: true };
    }
    if (mot === 'IN') {
      this.i += negation ? 2 : 1;
      return this.appartenance(gauche, negation, debut);
    }
    if (mot === 'BETWEEN') {
      this.i += negation ? 2 : 1;
      this.prendreMot('SYMMETRIC');
      const min = this.expression(PRIORITE.APPARTENANCE + 1);
      this.exigerMot('AND');
      return { type: 'entre', expression: gauche, negation, min, max: this.expression(PRIORITE.APPARTENANCE + 1) };
    }
    if (MOTIFS.includes(mot)) {
      this.i += negation ? 2 : 1;
      if (mot === 'SIMILAR') this.exigerMot('TO');
      const nom = mot === 'SIMILAR' ? 'SIMILAR TO' : mot;
      const droite = this.expression(PRIORITE.APPARTENANCE + 1);
      if (this.prendreMot('ESCAPE')) {
        this.expression(PRIORITE.APPARTENANCE + 1);
        return this.libreDepuis(debut);
      }
      return { type: 'binaire', operateur: negation ? `NOT ${nom}` : nom, gauche, droite };
    }
    return null;
  }

  private appartenance(expression: Expression, negation: boolean, debut: number): Expression {
    if (!this.estSigne('(')) {
      // SQLite : `x IN nom_de_table`
      if (this.dialecte !== 'sqlite') this.echec('(');
      this.nom('table');
      return this.libreDepuis(debut);
    }
    const o = this.i++;
    if (this.estMot('SELECT', 'WITH')) {
      const requete = this.requete();
      this.fermer(o);
      return { type: 'dans_requete', expression, negation, requete };
    }
    const liste: Expression[] = [];
    if (!this.estSigne(')')) {
      do liste.push(this.expressionOuLibre([',']));
      while (this.prendreSigne(','));
    }
    this.fermer(o);
    return { type: 'dans_liste', expression, negation, liste };
  }

  private prefixe(): Expression {
    const debut = this.i;
    const e = this.primaire(debut);
    e.pos ??= this.depuis(debut);
    return e;
  }

  private primaire(debut: number): Expression {
    const { j } = this;
    switch (j.genre) {
      case 'nombre':
        this.i++;
        return { type: 'nombre', texte: j.texte };
      case 'texte':
        this.i++;
        return { type: 'texte', valeur: j.valeur };
      case 'brut':
      case 'parametre':
        this.i++;
        return this.libreDepuis(debut);
      case 'signe':
        return this.primaireSigne(debut);
      case 'nom':
        return this.reference(debut);
      case 'mot':
        return this.primaireMot(debut);
      default:
        return this.echec('<expression>');
    }
  }

  private primaireSigne(debut: number): Expression {
    const { j } = this;
    if (j.texte === '(') {
      this.i++;
      if (this.estMot('SELECT', 'WITH')) {
        const requete = this.requete();
        this.fermer(debut);
        return { type: 'sous_requete', requete };
      }
      const e = this.expressionOuLibre([',']);
      if (this.estSigne(',')) {
        // Ligne de valeurs : (a, b)
        this.avancerJusqua([]);
        this.fermer(debut);
        return this.libreDepuis(debut);
      }
      this.fermer(debut);
      return e;
    }
    if (j.texte === '-' || j.texte === '+' || j.texte === '~') {
      this.i++;
      if (j.texte === '-' && this.j.genre === 'nombre') {
        return { type: 'nombre', texte: `-${this.jetons[this.i++]!.texte}` };
      }
      return { type: 'unaire', operateur: j.texte, expression: this.expression(PRIORITE.UNAIRE) };
    }
    return this.echec('<expression>');
  }

  private primaireMot(debut: number): Expression {
    const { j } = this;
    const suivant = this.voir();
    const appel = suivant.genre === 'signe' && suivant.texte === '(';

    if (j.valeur === 'NOT') {
      this.i++;
      return { type: 'unaire', operateur: 'NOT', expression: this.expression(PRIORITE.NON) };
    }
    if (j.valeur === 'CASE') return this.cas();
    if (j.valeur === 'EXISTS' && appel) {
      this.i += 2;
      if (!this.estMot('SELECT', 'WITH')) this.echec('SELECT');
      const requete = this.requete();
      this.fermer(debut + 1);
      return { type: 'existe', requete };
    }
    if (j.valeur === 'CAST' && appel) {
      this.i += 2;
      const expression = this.expressionOuLibre(['AS']);
      this.exigerMot('AS');
      const d = this.i;
      this.avancerJusqua([]);
      if (this.i === d) this.echec('<type>');
      const typeSql = this.brut(d);
      this.fermer(debut + 1);
      return { type: 'conversion', expression, typeSql };
    }
    if (CONSTANTES.has(j.valeur) && !appel) {
      this.i++;
      return { type: 'constante', valeur: j.valeur as 'NULL' };
    }
    if (this.dialecte === 'postgres') {
      if (j.valeur === 'ARRAY' && (suivant.texte === '[' || appel)) {
        const o = ++this.i;
        this.i++;
        this.avancerJusqua([']', ')']);
        if (!this.prendreSigne(']') && !this.prendreSigne(')')) throw new ErreurSql('parenthese_ouverte', this.jetons[o]!.debut, this.jetons[o]!.fin);
        return this.libreDepuis(debut);
      }
      // DATE '2026-01-01', INTERVAL '3' DAY
      if (suivant.genre === 'texte' && !MOTS_RESERVES.has(j.valeur)) {
        this.i += 2;
        if (j.valeur === 'INTERVAL' && this.prendreMot('YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND') && this.prendreMot('TO')) this.i++;
        return this.libreDepuis(debut);
      }
    }
    if (appel && (!MOTS_RESERVES.has(j.valeur) || ['LEFT', 'RIGHT', 'GLOB', 'LIKE', 'ANY', 'ALL', 'MATCH', 'SET'].includes(j.valeur))) {
      this.i++;
      return this.fonction(debut, nomDeFonction(j.texte));
    }
    return this.reference(debut);
  }

  /** `colonne`, `table.colonne`, `schema.table.colonne`, `table.*` ou `schema.fonction(…)`. */
  private reference(debut: number): Expression {
    if (!this.estNom()) this.echec('<expression>');
    const parties = [this.nom('colonne')];
    while (this.estSigne('.')) {
      this.i++;
      if (this.estSigne('*')) {
        this.i++;
        return { type: 'etoile', table: parties.join('.') };
      }
      // Après un point, un mot réservé ne peut être qu'un nom
      if (this.j.genre === 'mot') parties.push(this.texteDuNom(this.jetons[this.i++]!));
      else parties.push(this.nom('colonne'));
    }
    if (this.estSigne('(') && parties.length > 1) return this.fonction(debut, this.brut(debut));
    if (parties.length > 3) return this.libreDepuis(debut);
    const [nom, table, schema] = parties.toReversed();
    return { type: 'colonne', schema: schema ?? null, table: table ?? null, nom: nom! };
  }

  private fonction(debut: number, nom: string): Expression {
    const o = this.i;
    this.exigerSigne('(');
    const args: Expression[] = [];
    let distinct = false;
    try {
      if (this.estSigne('*')) {
        const d = this.i++;
        args.push({ type: 'etoile', table: null, pos: this.depuis(d) });
      } else if (!this.estSigne(')')) {
        if (this.estMot('SELECT', 'WITH')) throw new NonDetaille();
        distinct = this.prendreMot('DISTINCT');
        if (!distinct) this.prendreMot('ALL');
        do args.push(this.expressionOuLibre([',', 'ORDER']));
        while (this.prendreSigne(','));
      }
      if (this.estMot('ORDER') || (SYNTAXE_PROPRE.has(nom.toUpperCase()) && this.j.genre === 'mot')) throw new NonDetaille();
    } catch (e) {
      const propre = SYNTAXE_PROPRE.has(nom.toUpperCase()) && this.j.genre !== 'fin';
      if (!(e instanceof NonDetaille) && !propre) throw e;
      return this.fonctionLibre(debut, o);
    }
    this.fermer(o);

    const f: Expression = { type: 'fonction', nom, distinct, arguments: args, filtre: null, fenetre: null };
    if (this.estMot('WITHIN')) return this.fonctionLibre(debut, o);
    if (this.estMot('FILTER') && this.voir().texte === '(') {
      const of = ++this.i;
      this.i++;
      this.exigerMot('WHERE');
      f.filtre = this.expressionOuLibre([]);
      this.fermer(of);
    }
    if (this.estMot('OVER')) {
      // OVER nom_de_fenetre renvoie à une clause WINDOW
      if (this.voir().texte !== '(') return this.fonctionLibre(debut, o);
      this.i++;
      const oo = this.i++;
      const fenetre = this.fenetre();
      if (!fenetre) return this.fonctionLibre(debut, o);
      this.fermer(oo);
      f.fenetre = fenetre;
    }
    return f;
  }

  /** Reprend un appel depuis sa parenthèse ouvrante et le garde en entier, suites comprises. */
  private fonctionLibre(debut: number, ouverture: number): Expression {
    this.i = ouverture + 1;
    this.avancerJusqua([]);
    this.fermer(ouverture);
    while (this.estMot('WITHIN', 'FILTER', 'OVER')) {
      if (this.prendreMot('WITHIN')) this.exigerMot('GROUP');
      else this.i++;
      if (this.estSigne('(')) {
        const o = this.i++;
        this.avancerJusqua([]);
        this.fermer(o);
      } else this.nom('nom');
    }
    return this.libreDepuis(debut);
  }

  private fenetre(): Fenetre | null {
    const f: Fenetre = { partition: [], tri: [], cadre: null };
    if (this.estNom() && !this.estMot('PARTITION', 'ROWS', 'RANGE', 'GROUPS')) return null;
    if (this.prendreMot('PARTITION')) {
      this.exigerMot('BY');
      do f.partition.push(this.expressionOuLibre([',', 'ORDER', 'ROWS', 'RANGE', 'GROUPS']));
      while (this.prendreSigne(','));
    }
    if (this.prendreMot('ORDER')) {
      this.exigerMot('BY');
      f.tri = this.tris(['ROWS', 'RANGE', 'GROUPS']);
    }
    if (this.estMot('ROWS', 'RANGE', 'GROUPS')) {
      const d = this.i;
      this.avancerJusqua([]);
      f.cadre = this.brut(d);
    }
    return f;
  }

  private cas(): Expression {
    this.exigerMot('CASE');
    const base = this.estMot('WHEN') ? null : this.expression();
    const branches: { quand: Expression; alors: Expression }[] = [];
    if (!this.estMot('WHEN')) this.echec('WHEN');
    while (this.prendreMot('WHEN')) {
      const quand = this.expressionOuLibre(['THEN']);
      this.exigerMot('THEN');
      branches.push({ quand, alors: this.expressionOuLibre(['WHEN', 'ELSE', 'END']) });
    }
    const sinon = this.prendreMot('ELSE') ? this.expressionOuLibre(['END']) : null;
    this.exigerMot('END');
    return { type: 'cas', base, branches, sinon };
  }

  /** Type après `::`. Quelques types PostgreSQL s'écrivent en plusieurs mots. */
  private typeSql(): string {
    const debut = this.i;
    const premier = this.j.valeur;
    this.nom('nom');
    if (this.prendreSigne('.')) this.nom('nom');
    if (premier === 'DOUBLE') this.prendreMot('PRECISION');
    if (premier === 'CHARACTER' || premier === 'BIT') this.prendreMot('VARYING');
    if (this.estSigne('(')) {
      const o = this.i++;
      this.avancerJusqua([]);
      this.fermer(o);
    }
    if ((premier === 'TIMESTAMP' || premier === 'TIME') && this.estMot('WITH', 'WITHOUT') && this.voir().valeur === 'TIME') {
      this.i += 2;
      this.exigerMot('ZONE');
    }
    while (this.estSigne('[')) {
      this.i++;
      if (this.j.genre === 'nombre') this.i++;
      this.exigerSigne(']');
    }
    return this.brut(debut);
  }

  /** Vérifie qu'il ne reste rien après une expression seule. */
  terminer(): void {
    if (this.j.genre !== 'fin') this.surplus();
  }
}

/** Lit un script : une ou plusieurs instructions séparées par des points-virgules. */
export function lire(source: string, options: OptionsLecture): Instruction[] {
  return new Lecteur(source, options).lire();
}

/** Lit une expression seule, comme on en saisit dans une étape du wireframe. */
export function lireExpression(source: string, options: OptionsLecture): Expression {
  const l = new Lecteur(source, options);
  const e = l.expression();
  l.terminer();
  return e;
}
