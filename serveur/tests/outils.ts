import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { creerApplication } from '../src/application.ts';
import type { Dependances } from '../src/application.ts';
import type { Courriel } from '../src/comptes/courriels.ts';
import type { Reglages } from '../src/reglages.ts';

export interface Serveur {
  app: FastifyInstance;
  /** Dossier temporaire où le serveur range ses fichiers. */
  donnees: string;
  /** E-mails qui seraient partis, du plus ancien au plus récent. */
  courriels: Courriel[];
  fermer: () => Promise<void>;
}

export async function demarrer(reglages: Partial<Reglages> = {}, dependances: Dependances = {}): Promise<Serveur> {
  const donnees = mkdtempSync(path.join(tmpdir(), 'blocky-api-'));
  const courriels: Courriel[] = [];
  const app = await creerApplication(
    {
      port: 0, hote: '127.0.0.1', donnees, interface: null, adresse: 'http://localhost:5173', mandataires: 0, ateliers: 1,
      memoireAtelier: 256 * 1024 * 1024, journal: 'silencieux', placeMax: 1e9, secret: 'secret de test', postgresLocal: false, courriels: null, fournisseurs: {}, ...reglages,
    },
    { envoyer: async (c) => void courriels.push(c), ...dependances },
  );
  return {
    app,
    donnees,
    courriels,
    fermer: async () => {
      await app.close();
      rmSync(donnees, { recursive: true, force: true });
    },
  };
}

/** Un visiteur garde ses cookies d'une demande à l'autre, comme un navigateur. */
export class Navigateur {
  private static numero = 0;
  readonly cookies: Record<string, string> = {};
  private readonly app: FastifyInstance;
  private readonly langue: string;
  /** Chacun a son adresse : les limites par visiteur ne se mélangent pas. */
  private readonly ip = `198.51.${Math.floor(++Navigateur.numero / 250)}.${(Navigateur.numero % 250) + 1}`;

  constructor(app: FastifyInstance, langue = 'fr') {
    this.app = app;
    this.langue = langue;
  }

  async demander(method: InjectOptions['method'], url: string, corps?: object, entetes: Record<string, string> = {}) {
    const r = await this.app.inject({
      method, url, cookies: this.cookies, remoteAddress: this.ip, headers: { 'accept-language': this.langue, ...entetes }, ...(corps ? { payload: corps } : {}),
    });
    for (const c of r.cookies) {
      if (c.value === '' || c.maxAge === 0) delete this.cookies[c.name];
      else this.cookies[c.name] = c.value;
    }
    return r;
  }

  lire(url: string) {
    return this.demander('GET', url);
  }

  envoyer(url: string, corps?: object, entetes?: Record<string, string>) {
    return this.demander('POST', url, corps, entetes);
  }

  /** Dépose un fichier comme le ferait un formulaire. */
  deposer(nom: string, contenu: string | Uint8Array) {
    const bord = 'limite-de-test';
    const corps = Buffer.concat([
      Buffer.from(`--${bord}\r\nContent-Disposition: form-data; name="fichier"; filename="${nom}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      Buffer.from(contenu as Uint8Array),
      Buffer.from(`\r\n--${bord}--\r\n`),
    ]);
    return this.demander('POST', '/api/bases', corps, { 'content-type': `multipart/form-data; boundary=${bord}` });
  }
}

export const MOT_DE_PASSE = 'une phrase assez longue';

/** Jeton contenu dans le lien d'un e-mail. */
export const jetonDe = (c: Courriel): string => /#([\w-]{43})/.exec(c.texte)![1]!;

/** Crée un compte confirmé et rend un navigateur connecté. */
export async function inscrire(s: Serveur, email: string, profil = 'courant'): Promise<Navigateur> {
  const n = new Navigateur(s.app);
  await n.envoyer('/api/comptes', { email, motDePasse: MOT_DE_PASSE, profil, langue: 'fr' });
  await n.envoyer('/api/session/suivre', { jeton: jetonDe(s.courriels.at(-1)!), genre: 'verification' });
  return n;
}
