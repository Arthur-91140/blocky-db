/**
 * Erreurs de lecture. Elles portent un code et des paramètres, pas une phrase :
 * c'est l'interface qui les traduit.
 */

export type CodeErreur =
  | 'texte_ouvert'
  | 'nom_ouvert'
  | 'commentaire_ouvert'
  | 'parenthese_ouverte'
  | 'caractere'
  | 'expression'
  | 'attendu'
  | 'inattendu'
  | 'fin';

export class ErreurSql extends Error {
  readonly code: CodeErreur;
  readonly parametres: Record<string, string>;
  readonly debut: number;
  readonly fin: number;

  constructor(code: CodeErreur, debut: number, fin: number, parametres: Record<string, string> = {}) {
    super(`${code} (${debut}-${fin}) ${JSON.stringify(parametres)}`);
    this.name = 'ErreurSql';
    this.code = code;
    this.parametres = parametres;
    this.debut = debut;
    this.fin = fin;
  }
}
