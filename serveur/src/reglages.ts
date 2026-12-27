/** Réglages lus dans l'environnement. Voir .env.example pour le rôle de chacun. */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { ReglagesCourriels } from './comptes/courriels.ts';
import type { Fournisseur, Identifiants } from './comptes/externes.ts';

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
  /** Place que toutes les bases importées, réunies, peuvent prendre sur le disque. */
  placeMax: number;
  /** Chiffre les mots de passe PostgreSQL et les clés d'IA enregistrés. La perdre les rend illisibles. */
  secret: string;
  /** Permet de joindre des serveurs PostgreSQL du réseau local. Jamais sur un site ouvert à tous. */
  postgresLocal: boolean;
  courriels: ReglagesCourriels | null;
  fournisseurs: Partial<Record<Fournisseur, Identifiants>>;
}

const nombre = (nom: string, defaut: number): number => {
  const v = process.env[nom];
  if (v === undefined || v === '') return defaut;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${nom} doit être un nombre, pas « ${v} »`);
  return n;
};

/** Sans clé fournie, on en crée une dans le dossier de données, lisible par le serveur seulement. */
function lireSecret(donnees: string): string {
  if (process.env.CLE_SECRETE) return process.env.CLE_SECRETE;
  const fichier = path.join(donnees, 'cle-secrete');
  if (!existsSync(fichier)) {
    mkdirSync(donnees, { recursive: true });
    writeFileSync(fichier, randomBytes(32).toString('base64url'), { mode: 0o600 });
  }
  return readFileSync(fichier, 'utf8').trim();
}

function lireCourriels(): ReglagesCourriels | null {
  const { SMTP_HOTE, SMTP_IDENTIFIANT, SMTP_MOT_DE_PASSE, SMTP_EXPEDITEUR } = process.env;
  if (!SMTP_HOTE || !SMTP_IDENTIFIANT || !SMTP_MOT_DE_PASSE) return null;
  return {
    hote: SMTP_HOTE, port: nombre('SMTP_PORT', 465), identifiant: SMTP_IDENTIFIANT, motDePasse: SMTP_MOT_DE_PASSE,
    expediteur: SMTP_EXPEDITEUR || SMTP_IDENTIFIANT,
  };
}

function lireFournisseurs(): Reglages['fournisseurs'] {
  const lus: Reglages['fournisseurs'] = {};
  for (const f of ['github', 'google'] as const) {
    const [id, secret] = [process.env[`${f.toUpperCase()}_ID`], process.env[`${f.toUpperCase()}_SECRET`]];
    if (id && secret) lus[f] = { id, secret };
  }
  return lus;
}

export function lireReglages(): Reglages {
  const donnees = path.resolve(process.env.DONNEES ?? 'data');
  return {
    port: nombre('PORT', 3010),
    hote: process.env.HOTE ?? '127.0.0.1',
    donnees,
    interface: process.env.INTERFACE ? path.resolve(process.env.INTERFACE) : null,
    // Les navigateurs annoncent toujours la forme technique d'un nom accentué
    adresse: new URL(process.env.ADRESSE || 'http://localhost:5173').origin,
    mandataires: nombre('MANDATAIRES', 0),
    ateliers: nombre('ATELIERS', 2),
    memoireAtelier: nombre('MEMOIRE_ATELIER', 256) * Mo,
    journal: process.env.JOURNAL ?? 'info',
    placeMax: nombre('PLACE_MAX', 20_000) * Mo,
    secret: lireSecret(donnees),
    postgresLocal: process.env.POSTGRES_LOCAL === 'oui',
    courriels: lireCourriels(),
    fournisseurs: lireFournisseurs(),
  };
}
