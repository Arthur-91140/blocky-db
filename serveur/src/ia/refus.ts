/** Traduit le refus d'un fournisseur en l'un des nôtres. */

import { Refus } from '../commun/refus.ts';

const MESSAGE_MAX = 400;

/** Ce qu'on sait d'un refus. `statut` manque quand le fournisseur n'a pas répondu. */
export interface RefusFournisseur {
  statut?: number | undefined;
  /** Codes et types donnés par le fournisseur, réunis. */
  codes?: string;
  message?: string;
}

const DEPENSE = /billing|insufficient_quota|credit|spend_limit|usage_limit|payment/i;

function codeDe({ statut, codes = '', message = '' }: RefusFournisseur): string {
  if (statut === undefined || statut === 408 || statut >= 500) return 'ia_indisponible';
  if (statut === 402 || DEPENSE.test(codes) || /credit balance/i.test(message)) return 'ia_credit';
  // Google répond 400 quand la clé est fausse
  if (statut === 401 || statut === 403 || (statut === 400 && /api key/i.test(message))) return 'ia_cle_refusee';
  if (statut === 404) return 'ia_modele_absent';
  if (statut === 429) return 'ia_trop_de_demandes';
  return 'ia_refusee';
}

/** Le message d'origine aide à comprendre, mais il cite parfois la clé. */
export function refuser(r: RefusFournisseur, cle: string): Refus {
  const origine = (r.message ?? '').replaceAll(cle, '…').slice(0, MESSAGE_MAX);
  const code = codeDe(r);
  return new Refus(code === 'ia_indisponible' ? 503 : 422, code, origine ? { origine } : {});
}

/** Le modèle a refusé de répondre, ou sa réponse a été coupée. */
export const refusDuModele = (): Refus => new Refus(422, 'ia_sans_reponse');
export const reponseCoupee = (): Refus => new Refus(422, 'ia_trop_long');
