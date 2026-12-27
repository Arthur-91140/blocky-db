/**
 * Un tableau écrit en JSON au fil de sa lecture.
 *
 * Des centaines de milliers de lignes prendraient dix fois leur poids en objets, et deux
 * fois : dans le processus qui les lit, puis dans celui qui les reçoit. Écrites tout de
 * suite, elles passent de l'un à l'autre comme un simple paquet d'octets.
 */

import type { Cellule, Resultat } from './resultat.ts';

const MORCEAU = 65_536;

export class TableauEcrit {
  private readonly morceaux: Buffer[] = [];
  private texte = '{"lignes":[';
  /** Lignes écrites. */
  nombre = 0;

  ajouter(ligne: Cellule[]): void {
    this.texte += (this.nombre++ ? ',' : '') + JSON.stringify(ligne);
    if (this.texte.length > MORCEAU) this.poser();
  }

  private poser(): void {
    this.morceaux.push(Buffer.from(this.texte));
    this.texte = '';
  }

  /** Referme le tableau : colonnes, durée et le reste suivent les lignes. */
  finir(reste: Omit<Resultat, 'lignes' | 'json'>): Buffer {
    this.texte += `],${JSON.stringify(reste).slice(1)}`;
    this.poser();
    return Buffer.concat(this.morceaux);
  }
}
