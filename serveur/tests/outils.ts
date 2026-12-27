import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { creerApplication } from '../src/application.ts';
import type { Reglages } from '../src/reglages.ts';

export interface Serveur {
  app: FastifyInstance;
  fermer: () => Promise<void>;
}

export async function demarrer(reglages: Partial<Reglages> = {}): Promise<Serveur> {
  const donnees = mkdtempSync(path.join(tmpdir(), 'blocky-api-'));
  const app = await creerApplication({
    port: 0, hote: '127.0.0.1', donnees, interface: null, adresse: 'http://localhost:5173', mandataires: 0, ateliers: 1,
    memoireAtelier: 256 * 1024 * 1024, journal: 'silencieux', ...reglages,
  });
  return {
    app,
    fermer: async () => {
      await app.close();
      rmSync(donnees, { recursive: true, force: true });
    },
  };
}

/** Un visiteur garde ses cookies d'une demande à l'autre, comme un navigateur. */
export class Navigateur {
  readonly cookies: Record<string, string> = {};
  private readonly app: FastifyInstance;
  private readonly langue: string;

  constructor(app: FastifyInstance, langue = 'fr') {
    this.app = app;
    this.langue = langue;
  }

  async demander(method: InjectOptions['method'], url: string, corps?: object, entetes: Record<string, string> = {}) {
    const r = await this.app.inject({
      method, url, cookies: this.cookies, headers: { 'accept-language': this.langue, ...entetes }, ...(corps ? { payload: corps } : {}),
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
}
