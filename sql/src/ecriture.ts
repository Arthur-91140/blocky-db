/**
 * Écrit un arbre en SQL mis en forme.
 *
 * Chaque nœud reçoit au passage son emplacement dans le texte produit
 * (`pos`, `posDe`) : c'est ce qui relie un bloc à sa ligne de code.
 */

import type {
  ColonneSortie, Cte, ElementTri, Expression, Instruction, Jointure, NomClause, Position, Requete, Selection, Table,
  TableNommee,
} from './arbre.ts';
import { PRIORITE, ecrireNom, ecrireTexte, prioriteOperateur } from './dialecte.ts';
import type { Dialecte } from './dialecte.ts';

/** Au-delà de cette longueur, une liste passe à une colonne par ligne. */
const LARGEUR = 72;

type PorteurDeClauses = Requete | Selection | Extract<Instruction, { type: 'mise_a_jour' | 'suppression' }>;

class Ecrivain {
  private texte = '';
  private retrait = 0;
  private readonly dialecte: Dialecte;

  constructor(dialecte: Dialecte) {
    this.dialecte = dialecte;
  }

  get resultat(): string {
    return this.texte;
  }

  private mettre(...morceaux: string[]): void {
    for (const m of morceaux) this.texte += m;
  }

  private ligne(): void {
    this.texte += `\n${' '.repeat(this.retrait)}`;
  }

  private get colonneCourante(): number {
    return this.texte.length - (this.texte.lastIndexOf('\n') + 1);
  }

  private noeud<T extends { pos?: Position }>(n: T, ecrire: () => void): void {
    const debut = this.texte.length;
    ecrire();
    n.pos = { debut, fin: this.texte.length };
  }

  private clause(n: PorteurDeClauses, nom: NomClause, ecrire: () => void): void {
    this.commentaires(n.notesDe?.[nom]);
    const debut = this.texte.length;
    ecrire();
    (n.posDe ??= {})[nom] = { debut, fin: this.texte.length };
  }

  private commentaires(notes: string[] | undefined): void {
    for (const note of notes ?? []) {
      for (const l of note.split('\n')) {
        this.mettre(`-- ${l}`.trimEnd());
        this.ligne();
      }
    }
  }

  /** Mesure ce que donnerait une écriture, sans la garder. */
  private essai(ecrire: () => void): string {
    const avant = this.texte;
    ecrire();
    const produit = this.texte.slice(avant.length);
    this.texte = avant;
    return produit;
  }

  private nom(n: string): string {
    return ecrireNom(n, this.dialecte);
  }

  private liste<T>(elements: readonly T[], ecrire: (e: T) => void, separateur = ', '): void {
    elements.forEach((e, k) => {
      if (k > 0) this.mettre(separateur);
      ecrire(e);
    });
  }

  /** Une ligne si tout tient, sinon un élément par ligne, alignés sous le premier. */
  private listeAlignee<T>(elements: readonly T[], ecrire: (e: T) => void): void {
    const enLigne = this.essai(() => this.liste(elements, ecrire));
    if (elements.length < 2 || (!enLigne.includes('\n') && this.colonneCourante + enLigne.length <= LARGEUR)) {
      this.liste(elements, ecrire);
      return;
    }
    const avant = this.retrait;
    this.retrait = this.colonneCourante;
    elements.forEach((e, k) => {
      if (k > 0) {
        this.mettre(',');
        this.ligne();
      }
      ecrire(e);
    });
    this.retrait = avant;
  }

  private parentheses(ecrire: () => void): void {
    this.mettre('(');
    this.retrait += 2;
    this.ligne();
    ecrire();
    this.retrait -= 2;
    this.ligne();
    this.mettre(')');
  }

  // ---------------------------------------------------------------- instructions

  instruction(n: Instruction): void {
    this.commentaires(n.notes);
    this.noeud(n, () => {
      switch (n.type) {
        case 'lecture':
          return this.requete(n.requete);
        case 'instruction_libre':
          return this.mettre(n.texte);
        case 'insertion': {
          this.mettre('INSERT ', n.conflit ? `${n.conflit} ` : '', 'INTO ');
          this.tableVisee(n.table);
          if (n.colonnes.length) this.mettre(' (', n.colonnes.map((c) => this.nom(c)).join(', '), ')');
          this.ligne();
          if (n.requete) this.requete(n.requete);
          else {
            this.mettre('VALUES ');
            const avant = this.retrait;
            this.retrait = 7;
            n.lignes.forEach((l, k) => {
              if (k > 0) {
                this.mettre(',');
                this.ligne();
              }
              this.mettre('(');
              this.liste(l, (e) => this.expression(e));
              this.mettre(')');
            });
            this.retrait = avant;
          }
          break;
        }
        case 'mise_a_jour':
          this.mettre('UPDATE ');
          this.tableVisee(n.table);
          this.ligne();
          this.clause(n, 'affectations', () => {
            this.mettre('SET ');
            this.listeAlignee(n.affectations, (a) =>
              this.noeud(a, () => {
                this.mettre(this.nom(a.colonne), ' = ');
                this.expression(a.valeur);
              }),
            );
          });
          this.filtre(n);
          break;
        case 'suppression':
          this.mettre('DELETE FROM ');
          this.tableVisee(n.table);
          this.filtre(n);
          break;
      }
      if (n.fin) {
        this.ligne();
        this.mettre(n.fin);
      }
    });
  }

  private tableVisee(t: TableNommee): void {
    this.noeud(t, () => {
      if (t.schema) this.mettre(this.nom(t.schema), '.');
      this.mettre(this.nom(t.nom));
      if (t.alias) this.mettre(' AS ', this.nom(t.alias));
    });
  }

  private filtre(n: Selection | Extract<Instruction, { type: 'mise_a_jour' | 'suppression' }>): void {
    if (!n.filtre) return;
    this.ligne();
    this.clause(n, 'filtre', () => this.conditions('WHERE', n.filtre!));
  }

  /** Un AND par ligne au premier niveau, aligné à droite sous le mot-clé. */
  private conditions(mot: string, e: Expression): void {
    this.mettre(mot, ' ');
    if (e.type !== 'logique' || e.operateur !== 'AND' || e.termes.length < 2) return this.expression(e);
    this.noeud(e, () => {
      const avant = this.retrait;
      e.termes.forEach((t, k) => {
        if (k > 0) {
          this.retrait = avant + Math.max(0, mot.length - 3);
          this.ligne();
          this.mettre('AND ');
        }
        this.retrait = avant + mot.length + 1;
        this.expression(t, PRIORITE.ET + 1);
      });
      this.retrait = avant;
    });
  }

  // ---------------------------------------------------------------- requêtes

  requete(r: Requete): void {
    this.noeud(r, () => {
      if (r.ctes.length) {
        this.mettre('WITH ', r.recursif ? 'RECURSIVE ' : '');
        r.ctes.forEach((c, k) => {
          if (k > 0) {
            this.mettre(',');
            this.ligne();
          }
          this.cte(c);
        });
        this.ligne();
      }
      r.selections.forEach((s, k) => {
        if (k > 0) {
          this.ligne();
          this.mettre(s.lien ?? 'UNION');
          this.ligne();
        }
        this.selection(s);
      });
      if (r.tri.length) {
        this.ligne();
        this.clause(r, 'tri', () => {
          this.mettre('ORDER BY ');
          this.listeAlignee(r.tri, (t) => this.tri(t));
        });
      }
      if (r.limite || r.decalage) {
        this.ligne();
        this.clause(r, 'limite', () => {
          if (r.limite) {
            this.mettre('LIMIT ');
            this.expression(r.limite);
          } else if (this.dialecte === 'sqlite') this.mettre('LIMIT -1');
          if (r.decalage) {
            if (r.limite || this.dialecte === 'sqlite') this.mettre(' ');
            this.mettre('OFFSET ');
            this.expression(r.decalage);
          }
        });
      }
      if (r.fin) {
        this.ligne();
        this.mettre(r.fin);
      }
    });
  }

  private cte(c: Cte): void {
    this.commentaires(c.notes);
    this.noeud(c, () => {
      this.mettre(this.nom(c.nom));
      if (c.colonnes.length) this.mettre(' (', c.colonnes.map((n) => this.nom(n)).join(', '), ')');
      this.mettre(' AS ', c.option ? `${c.option} ` : '');
      this.parentheses(() => this.requete(c.requete));
    });
  }

  private selection(s: Selection): void {
    this.noeud(s, () => {
      this.clause(s, 'colonnes', () => {
        this.mettre('SELECT ', s.distinct ? 'DISTINCT ' : '');
        this.listeAlignee(s.colonnes, (c) => this.sortie(c));
      });
      if (s.source) {
        this.ligne();
        this.clause(s, 'source', () => {
          this.mettre('FROM ');
          this.table(s.source!);
        });
      }
      for (const j of s.jointures) {
        this.ligne();
        this.jointure(j);
      }
      this.filtre(s);
      if (s.groupes.length) {
        this.ligne();
        this.clause(s, 'groupes', () => {
          this.mettre('GROUP BY ');
          this.listeAlignee(s.groupes, (g) => this.expression(g));
        });
      }
      if (s.filtreGroupe) {
        this.ligne();
        this.clause(s, 'filtreGroupe', () => this.conditions('HAVING', s.filtreGroupe!));
      }
      if (s.fenetres) {
        this.ligne();
        this.mettre('WINDOW ', s.fenetres);
      }
    });
  }

  private sortie(c: ColonneSortie): void {
    this.noeud(c, () => {
      this.expression(c.expression);
      if (c.alias) this.mettre(' AS ', this.nom(c.alias));
    });
  }

  private table(t: Table): void {
    this.noeud(t, () => {
      switch (t.type) {
        case 'table':
          if (t.schema) this.mettre(this.nom(t.schema), '.');
          this.mettre(this.nom(t.nom));
          break;
        case 'table_requete':
          this.parentheses(() => this.requete(t.requete));
          break;
        case 'table_libre':
          this.mettre(t.texte);
          break;
      }
      if (t.alias) this.mettre(' AS ', this.nom(t.alias));
    });
  }

  private jointure(j: Jointure): void {
    this.commentaires(j.notes);
    this.noeud(j, () => {
      if (j.naturelle) this.mettre('NATURAL ');
      if (j.genre !== 'INNER') this.mettre(j.genre, ' ');
      this.mettre('JOIN ');
      this.table(j.table);
      if (j.communes.length) this.mettre(' USING (', j.communes.map((c) => this.nom(c)).join(', '), ')');
      else if (j.condition) {
        this.mettre(' ON ');
        this.expression(j.condition);
      }
    });
  }

  private tri(t: ElementTri): void {
    this.noeud(t, () => {
      this.expression(t.expression);
      if (t.sens) this.mettre(' ', t.sens);
      if (t.nuls) this.mettre(' NULLS ', t.nuls);
    });
  }

  // ---------------------------------------------------------------- expressions

  /** Force de liaison d'une expression : les plus faibles demandent des parenthèses. */
  private force(e: Expression): number {
    switch (e.type) {
      case 'logique':
        return e.termes.length < 2 ? (e.termes[0] ? this.force(e.termes[0]) : 99) : e.operateur === 'AND' ? PRIORITE.ET : PRIORITE.OU;
      case 'unaire':
        return e.operateur === 'NOT' ? PRIORITE.NON : PRIORITE.UNAIRE;
      case 'binaire':
        return prioriteOperateur(e.operateur, this.dialecte);
      case 'est_nul':
        return PRIORITE.EST;
      case 'dans_liste':
      case 'dans_requete':
      case 'entre':
        return this.dialecte === 'sqlite' ? PRIORITE.EST : PRIORITE.APPARTENANCE;
      case 'libre':
        // On ne sait pas ce qu'il contient : des parenthèses dès qu'il est composé
        return /^[\p{L}\p{N}_$.:@?]+$|^'[^']*'$|^\([^()]*\)$|^[\p{L}_][\p{L}\p{N}_.]*\([^()]*\)$/u.test(e.texte) ? 99 : 0;
      default:
        return 99;
    }
  }

  expression(e: Expression, minimum = 0): void {
    const serrer = this.force(e) < minimum;
    if (serrer) this.mettre('(');
    this.noeud(e, () => this.contenu(e));
    if (serrer) this.mettre(')');
  }

  private contenu(e: Expression): void {
    switch (e.type) {
      case 'colonne':
        return this.mettre([e.schema, e.table, e.nom].filter((p) => p !== null).map((p) => this.nom(p)).join('.'));
      case 'etoile':
        return this.mettre(e.table ? `${e.table.split('.').map((p) => this.nom(p)).join('.')}.*` : '*');
      case 'nombre':
      case 'libre':
        return this.mettre(e.texte);
      case 'texte':
        return this.mettre(ecrireTexte(e.valeur));
      case 'constante':
        return this.mettre(e.valeur);
      case 'logique': {
        const force = e.operateur === 'AND' ? PRIORITE.ET : PRIORITE.OU;
        return this.liste(e.termes, (t) => this.expression(t, e.termes.length > 1 ? force + 1 : 0), ` ${e.operateur} `);
      }
      case 'unaire':
        this.mettre(e.operateur, e.operateur === 'NOT' ? ' ' : '');
        // Deux signes moins à la suite ouvriraient un commentaire
        if (e.operateur !== 'NOT' && /^[-+~]/.test(this.essai(() => this.expression(e.expression, PRIORITE.UNAIRE)))) {
          this.mettre('(');
          this.expression(e.expression);
          return this.mettre(')');
        }
        return this.expression(e.expression, e.operateur === 'NOT' ? PRIORITE.NON : PRIORITE.UNAIRE);
      case 'binaire': {
        const force = prioriteOperateur(e.operateur, this.dialecte);
        this.expression(e.gauche, this.forceGauche(e.gauche, force));
        this.mettre(` ${e.operateur} `);
        return this.expression(e.droite, force + 1);
      }
      case 'est_nul':
        this.expression(e.expression, PRIORITE.EST + 1);
        return this.mettre(e.negation ? ' IS NOT NULL' : ' IS NULL');
      case 'entre':
        this.expression(e.expression, PRIORITE.APPARTENANCE + 1);
        this.mettre(e.negation ? ' NOT BETWEEN ' : ' BETWEEN ');
        this.expression(e.min, PRIORITE.APPARTENANCE + 1);
        this.mettre(' AND ');
        return this.expression(e.max, PRIORITE.APPARTENANCE + 1);
      case 'dans_liste':
        this.expression(e.expression, PRIORITE.APPARTENANCE + 1);
        this.mettre(e.negation ? ' NOT IN (' : ' IN (');
        this.liste(e.liste, (v) => this.expression(v));
        return this.mettre(')');
      case 'dans_requete':
        this.expression(e.expression, PRIORITE.APPARTENANCE + 1);
        this.mettre(e.negation ? ' NOT IN ' : ' IN ');
        return this.parentheses(() => this.requete(e.requete));
      case 'existe':
        this.mettre('EXISTS ');
        return this.parentheses(() => this.requete(e.requete));
      case 'sous_requete':
        return this.parentheses(() => this.requete(e.requete));
      case 'conversion':
        this.mettre('CAST(');
        this.expression(e.expression);
        return this.mettre(' AS ', e.typeSql, ')');
      case 'cas':
        return this.cas(e);
      case 'fonction':
        return this.fonction(e);
    }
  }

  /**
   * À gauche d'un opérateur, une priorité égale suffit puisqu'on lit de gauche
   * à droite. Les comparaisons font exception : PostgreSQL refuse `a = b = c`.
   */
  private forceGauche(gauche: Expression, force: number): number {
    const enchainable = force >= 7 && gauche.type === 'binaire';
    return enchainable ? force : force + 1;
  }

  private cas(e: Extract<Expression, { type: 'cas' }>): void {
    const ecrire = (separer: () => void) => {
      this.mettre('CASE');
      if (e.base) {
        this.mettre(' ');
        this.expression(e.base);
      }
      for (const b of e.branches) {
        separer();
        this.mettre('WHEN ');
        this.expression(b.quand);
        this.mettre(' THEN ');
        this.expression(b.alors);
      }
      if (e.sinon) {
        separer();
        this.mettre('ELSE ');
        this.expression(e.sinon);
      }
    };
    const enLigne = this.essai(() => ecrire(() => this.mettre(' ')));
    if (!enLigne.includes('\n') && enLigne.length <= 60) {
      ecrire(() => this.mettre(' '));
      return this.mettre(' END');
    }
    const avant = this.retrait;
    const base = this.colonneCourante;
    this.retrait = base + 2;
    ecrire(() => this.ligne());
    this.retrait = base;
    this.ligne();
    this.mettre('END');
    this.retrait = avant;
  }

  private fonction(e: Extract<Expression, { type: 'fonction' }>): void {
    this.mettre(e.nom, '(', e.distinct ? 'DISTINCT ' : '');
    this.liste(e.arguments, (a) => this.expression(a));
    this.mettre(')');
    if (e.filtre) {
      this.mettre(' FILTER (WHERE ');
      this.expression(e.filtre);
      this.mettre(')');
    }
    if (e.fenetre) {
      const { partition, tri, cadre } = e.fenetre;
      this.mettre(' OVER (');
      let espace = '';
      if (partition.length) {
        this.mettre('PARTITION BY ');
        this.liste(partition, (p) => this.expression(p));
        espace = ' ';
      }
      if (tri.length) {
        this.mettre(espace, 'ORDER BY ');
        this.liste(tri, (t) => this.tri(t));
        espace = ' ';
      }
      if (cadre) this.mettre(espace, cadre);
      this.mettre(')');
    }
  }

  suite(instructions: readonly Instruction[]): void {
    instructions.forEach((n, k) => {
      if (k > 0) this.mettre('\n\n');
      this.instruction(n);
      this.mettre(';');
    });
  }
}

/** Écrit un script complet, une instruction par paragraphe. */
export function ecrire(instructions: readonly Instruction[], dialecte: Dialecte): string {
  const e = new Ecrivain(dialecte);
  e.suite(instructions);
  return e.resultat;
}

export function ecrireRequete(r: Requete, dialecte: Dialecte): string {
  const e = new Ecrivain(dialecte);
  e.requete(r);
  return e.resultat;
}

export function ecrireExpression(x: Expression, dialecte: Dialecte): string {
  const e = new Ecrivain(dialecte);
  e.expression(x);
  return e.resultat;
}
