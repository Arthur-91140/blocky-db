/** Refus adressé à l'interface : un code qu'elle traduit, jamais une phrase. */
export class Refus extends Error {
  readonly statut: number;
  readonly code: string;
  readonly detail: Record<string, unknown>;

  constructor(statut: number, code: string, detail: Record<string, unknown> = {}) {
    super(code);
    this.name = 'Refus';
    this.statut = statut;
    this.code = code;
    this.detail = detail;
  }
}
