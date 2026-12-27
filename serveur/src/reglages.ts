/** Réglages lus dans l'environnement. Voir .env.example pour le rôle de chacun. */

import path from 'node:path';

const Mo = 1024 * 1024;

/** Limites au choix de chacun, à l'inscription puis dans ses paramètres. */
export const PROFILS = {
  leger: { octets: 20 * Mo, delai: 5_000, bases: 3 },
  courant: { octets: 50 * Mo, delai: 10_000, bases: 5 },
  large: { octets: 200 * Mo, delai: 30_000, bases: 10 },
} as const;
export type NomProfil = keyof typeof PROFILS;

/** Limites sans compte, sur la base d'exemple. */
export const PROFIL_INVITE = { octets: 10 * Mo, delai: 5_000, bases: 0 };

export interface Reglages {
  port: number;
  hote: string;
  donnees: string;
  /** Interface construite, à servir. null en développement, où Vite s'en charge. */
  interface: string | null;
  /** Adresse publique, sans barre finale. Sert aux liens des e-mails et aux connexions GitHub et Google. */
  adresse: string;
  /** Mandataires de confiance devant le serveur, pour connaître l'adresse réelle des visiteurs. */
  mandataires: number;
  ateliers: number;
  memoireAtelier: number;
  journal: string;
}

const nombre = (nom: string, defaut: number): number => {
  const v = process.env[nom];
  if (v === undefined || v === '') return defaut;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${nom} doit être un nombre, pas « ${v} »`);
  return n;
};

export function lireReglages(): Reglages {
  return {
    port: nombre('PORT', 3010),
    hote: process.env.HOTE ?? '127.0.0.1',
    donnees: path.resolve(process.env.DONNEES ?? 'data'),
    interface: process.env.INTERFACE ? path.resolve(process.env.INTERFACE) : null,
    adresse: (process.env.ADRESSE ?? 'http://localhost:5173').replace(/\/+$/, ''),
    mandataires: nombre('MANDATAIRES', 0),
    ateliers: nombre('ATELIERS', 2),
    memoireAtelier: nombre('MEMOIRE_ATELIER', 256) * Mo,
    journal: process.env.JOURNAL ?? 'info',
  };
}
