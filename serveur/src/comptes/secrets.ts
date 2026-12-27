/** Mots de passe, jetons et chiffrement. */

import { argon2, createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const hacher = promisify(argon2);

/** Réglages recommandés par l'OWASP pour Argon2id : 19 Mo, 2 passes. */
const REGLAGES = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 };

export async function empreinteMotDePasse(motDePasse: string): Promise<string> {
  const sel = randomBytes(16);
  const h = await hacher('argon2id', { message: motDePasse.normalize('NFKC'), nonce: sel, ...REGLAGES });
  return `argon2id$${REGLAGES.memory}$${REGLAGES.passes}$${sel.toString('base64url')}$${h.toString('base64url')}`;
}

export async function verifierMotDePasse(motDePasse: string, empreinte: string): Promise<boolean> {
  const [algo, memoire, passes, sel, attendu] = empreinte.split('$');
  if (algo !== 'argon2id' || !sel || !attendu) return false;
  const h = await hacher('argon2id', {
    message: motDePasse.normalize('NFKC'), nonce: Buffer.from(sel, 'base64url'), ...REGLAGES, memory: Number(memoire), passes: Number(passes),
  });
  return timingSafeEqual(h, Buffer.from(attendu, 'base64url'));
}

/** Calcul pour rien, de même durée : le temps de réponse ne dit pas si un compte existe. */
export async function calculFactice(motDePasse: string): Promise<false> {
  await empreinteMotDePasse(motDePasse);
  return false;
}

/** Jeton aléatoire remis au visiteur. Seule son empreinte est gardée ici. */
export const nouveauJeton = (): string => randomBytes(32).toString('base64url');
export const empreinteJeton = (jeton: string): string => createHash('sha256').update(jeton).digest('base64url');

/** Chiffre les mots de passe PostgreSQL et les clés d'IA enregistrés. La clé vient de l'environnement, jamais de la base. */
export class Coffre {
  private readonly cle: Buffer;

  constructor(secret: string) {
    this.cle = Buffer.from(hkdfSync('sha256', secret, 'blocky-db', 'connexions', 32));
  }

  /** `contexte` lie le secret à son propriétaire : déplacé sur une autre ligne, il ne s'ouvre plus. */
  fermer(clair: string, contexte: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.cle, iv).setAAD(Buffer.from(contexte));
    const corps = Buffer.concat([c.update(clair, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), corps]).toString('base64url');
  }

  ouvrir(ferme: string, contexte: string): string | null {
    try {
      const b = Buffer.from(ferme, 'base64url');
      const d = createDecipheriv('aes-256-gcm', this.cle, b.subarray(0, 12)).setAAD(Buffer.from(contexte)).setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    } catch {
      return null;
    }
  }
}
