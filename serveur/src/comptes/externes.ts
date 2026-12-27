/** Connexion par GitHub et par Google (OAuth 2, avec PKCE). */

import { createHash } from 'node:crypto';

export type Fournisseur = 'github' | 'google';

export interface Identifiants {
  id: string;
  secret: string;
}

export interface Profil {
  sujet: string;
  /** Adresse confirmée par le fournisseur. */
  email: string;
}

const ADRESSES: Record<Fournisseur, { autoriser: string; jeton: string; portee: string }> = {
  github: { autoriser: 'https://github.com/login/oauth/authorize', jeton: 'https://github.com/login/oauth/access_token', portee: 'user:email' },
  google: { autoriser: 'https://accounts.google.com/o/oauth2/v2/auth', jeton: 'https://oauth2.googleapis.com/token', portee: 'openid email' },
};

const PATIENCE = 10_000;

export function adresseAutorisation(f: Fournisseur, { id }: Identifiants, retour: string, etat: string, verificateur: string): string {
  const url = new URL(ADRESSES[f].autoriser);
  url.search = new URLSearchParams({
    client_id: id, redirect_uri: retour, response_type: 'code', scope: ADRESSES[f].portee, state: etat,
    code_challenge: createHash('sha256').update(verificateur).digest('base64url'), code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

async function lire<T>(url: string, options: RequestInit): Promise<T> {
  const r = await fetch(url, { ...options, signal: AbortSignal.timeout(PATIENCE), headers: { accept: 'application/json', 'user-agent': 'blocky-db', ...options.headers } });
  if (!r.ok) throw new Error(`${new URL(url).host} répond ${r.status}`);
  return (await r.json()) as T;
}

/** Échange le code reçu contre l'identité du visiteur. */
export async function identifier(f: Fournisseur, { id, secret }: Identifiants, code: string, retour: string, verificateur: string): Promise<Profil | null> {
  const { access_token: acces } = await lire<{ access_token?: string }>(ADRESSES[f].jeton, {
    method: 'POST',
    body: new URLSearchParams({ client_id: id, client_secret: secret, code, redirect_uri: retour, grant_type: 'authorization_code', code_verifier: verificateur }),
  });
  if (!acces) return null;
  const headers = { authorization: `Bearer ${acces}` };
  if (f === 'google') {
    const u = await lire<{ sub: string; email?: string; email_verified?: boolean }>('https://openidconnect.googleapis.com/v1/userinfo', { headers });
    return u.email && u.email_verified ? { sujet: u.sub, email: u.email } : null;
  }
  const [u, adresses] = await Promise.all([
    lire<{ id: number }>('https://api.github.com/user', { headers }),
    lire<{ email: string; primary: boolean; verified: boolean }[]>('https://api.github.com/user/emails', { headers }),
  ]);
  const principale = adresses.find((a) => a.primary && a.verified);
  return principale ? { sujet: String(u.id), email: principale.email } : null;
}
