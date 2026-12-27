/** E-mails du site : trois modèles, en texte seul, dans la langue du compte. */

import { domainToUnicode } from 'node:url';
import { createTransport } from 'nodemailer';
import type { Langue } from '../exemple/generer.ts';
import type { GenreJeton } from './magasin.ts';

export interface ReglagesCourriels {
  hote: string;
  port: number;
  identifiant: string;
  motDePasse: string;
  expediteur: string;
}

export interface Courriel {
  a: string;
  sujet: string;
  texte: string;
}

export type Envoyer = (c: Courriel) => Promise<void>;

type Modele = Record<GenreJeton | 'deja_inscrit', { sujet: string; corps: (lien: string) => string }>;

const MODELES: Record<Langue, Modele> = {
  fr: {
    verification: {
      sujet: 'Confirmez votre inscription à blocky-db',
      corps: (lien) => `Bonjour,\n\nOuvrez ce lien pour activer votre compte blocky-db. Il est valable 24 heures.\n\n${lien}\n\nSi vous n'avez rien demandé, ignorez ce message : aucun compte ne sera activé.\n`,
    },
    connexion: {
      sujet: 'Votre lien de connexion à blocky-db',
      corps: (lien) => `Bonjour,\n\nOuvrez ce lien pour vous connecter à blocky-db. Il est valable 20 minutes et ne sert qu'une fois.\n\n${lien}\n\nSi vous n'avez rien demandé, ignorez ce message.\n`,
    },
    mot_de_passe: {
      sujet: 'Choisissez un nouveau mot de passe pour blocky-db',
      corps: (lien) => `Bonjour,\n\nOuvrez ce lien pour choisir un nouveau mot de passe blocky-db. Il est valable une heure.\n\n${lien}\n\nSi vous n'avez rien demandé, ignorez ce message : votre mot de passe reste le même.\n`,
    },
    deja_inscrit: {
      sujet: 'Vous avez déjà un compte blocky-db',
      corps: (lien) => `Bonjour,\n\nQuelqu'un, sans doute vous, a voulu créer un compte blocky-db avec cette adresse. Elle en a déjà un.\n\nSi vous avez oublié votre mot de passe, choisissez-en un nouveau ici :\n\n${lien}\n`,
    },
  },
  en: {
    verification: {
      sujet: 'Confirm your blocky-db account',
      corps: (lien) => `Hello,\n\nOpen this link to activate your blocky-db account. It is valid for 24 hours.\n\n${lien}\n\nIf you did not ask for this, ignore this message: no account will be activated.\n`,
    },
    connexion: {
      sujet: 'Your blocky-db sign-in link',
      corps: (lien) => `Hello,\n\nOpen this link to sign in to blocky-db. It is valid for 20 minutes and works once.\n\n${lien}\n\nIf you did not ask for this, ignore this message.\n`,
    },
    mot_de_passe: {
      sujet: 'Choose a new blocky-db password',
      corps: (lien) => `Hello,\n\nOpen this link to choose a new blocky-db password. It is valid for one hour.\n\n${lien}\n\nIf you did not ask for this, ignore this message: your password stays the same.\n`,
    },
    deja_inscrit: {
      sujet: 'You already have a blocky-db account',
      corps: (lien) => `Hello,\n\nSomeone, probably you, tried to create a blocky-db account with this address. It already has one.\n\nIf you forgot your password, choose a new one here:\n\n${lien}\n`,
    },
  },
};

/**
 * Dit d'où vient le message et pourquoi on le reçoit. Un lien seul, sans cela,
 * ressemble à un hameçonnage, pour les lecteurs comme pour les filtres.
 */
const SIGNATURES: Record<Langue, (site: string) => string> = {
  fr: (site) => `-- \nblocky-db, pour construire des requêtes SQL en blocs\nVous recevez ce message parce que votre adresse a été saisie sur ${site}.\nUne question ? Répondez simplement à cet e-mail.\n`,
  en: (site) => `-- \nblocky-db, to build SQL queries with blocks\nYou are receiving this message because your address was entered on ${site}.\nAny question? Just reply to this email.\n`,
};

export function rediger(genre: keyof Modele, langue: Langue, a: string, lien: string): Courriel {
  const m = MODELES[langue][genre];
  return { a, sujet: m.sujet, texte: `${m.corps(lien)}\n${SIGNATURES[langue](domainToUnicode(new URL(lien).hostname))}` };
}

/** Envoie par SMTP, ou écrit le message dans le journal quand rien n'est réglé. */
export function preparerEnvoi(r: ReglagesCourriels | null, journal: (texte: string) => void): Envoyer {
  if (!r) {
    return async ({ a, sujet, texte }) => journal(`E-mail non envoyé (SMTP non réglé)\nÀ : ${a}\nSujet : ${sujet}\n\n${texte}`);
  }
  const transport = createTransport({
    host: r.hote, port: r.port, secure: r.port === 465, requireTLS: r.port !== 465, auth: { user: r.identifiant, pass: r.motDePasse },
  });
  return async ({ a, sujet, texte }) => {
    await transport.sendMail({
      from: { name: 'blocky-db', address: r.expediteur }, to: a, subject: sujet, text: texte,
      // Annonce un envoi automatique : les répondeurs d'absence n'y réagissent pas (RFC 3834)
      headers: { 'Auto-Submitted': 'auto-generated' },
    });
  };
}
