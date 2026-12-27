/** Traduit les erreurs de PostgreSQL et du réseau dans la forme commune. */

import { ErreurMoteur } from '../commun/resultat.ts';
import type { DetailMoteur } from '../commun/resultat.ts';

interface ErreurPg extends Error {
  code?: string;
  severity?: string;
  position?: string;
  detail?: string;
  hint?: string;
}

const RESEAU: Record<string, string> = {
  ECONNREFUSED: 'refusee', ETIMEDOUT: 'muet', EHOSTUNREACH: 'muet', ENETUNREACH: 'muet', ECONNRESET: 'coupee', EPIPE: 'coupee',
};
/** SQLSTATE qui empêchent d'entrer : https://www.postgresql.org/docs/current/errcodes-appendix.html */
const ENTREE: Record<string, string> = { '28P01': 'identifiants', '28000': 'identifiants', '3D000': 'base_absente', '53300': 'complet', '57P03': 'demarrage' };

/** Raison courte d'une connexion manquée, que l'interface explique. */
function raisonDe({ code = '', message }: ErreurPg): string {
  if (ENTREE[code]) return ENTREE[code];
  if (RESEAU[code]) return RESEAU[code];
  if (/does not support SSL/.test(message)) return 'sans_chiffrement';
  if (/CERT|SELF_SIGNED|ISSUER|LEAF_SIGNATURE|HOSTNAME_MISMATCH/.test(code)) return 'certificat';
  if (/timeout expired/.test(message)) return 'muet';
  if (/terminated|ended/.test(message)) return 'coupee';
  return 'autre';
}

export function erreurDeConnexion(e: unknown): ErreurMoteur {
  if (e instanceof ErreurMoteur) return e;
  const { message, code } = e as ErreurPg;
  return new ErreurMoteur('connexion', message || code || 'connection failed', { complement: raisonDe(e as ErreurPg), ...(code ? { origine: code } : {}) });
}

export function traduireErreurPg(e: unknown, detail: DetailMoteur = {}, delai = 0): ErreurMoteur {
  if (e instanceof ErreurMoteur) return e;
  const { message, code, severity, position, detail: precision, hint } = e as ErreurPg;
  // Sans gravité, l'erreur ne vient pas du serveur : la liaison est perdue
  if (!severity) return erreurDeConnexion(e);
  if (code === '57014') return new ErreurMoteur('delai', message, { ...detail, delai });
  if (code === '53200') return new ErreurMoteur('memoire', message, detail);
  const complement = [precision, hint].filter((x) => x).join('\n');
  return new ErreurMoteur('sql', message, {
    ...detail, origine: code ?? '', ...(position ? { position: Number(position) - 1 } : {}), ...(complement ? { complement } : {}),
  });
}
