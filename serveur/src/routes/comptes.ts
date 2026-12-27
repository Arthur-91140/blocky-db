/** Inscription, connexion, session et réglages. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Refus } from '../commun/refus.ts';
import { adresseAutorisation, identifier } from '../comptes/externes.ts';
import type { Fournisseur, Identifiants } from '../comptes/externes.ts';
import type { Utilisateur } from '../comptes/magasin.ts';
import { nouveauJeton } from '../comptes/secrets.ts';
import { DUREE_SESSION, lisible, normaliser } from '../comptes/service.ts';
import type { Comptes } from '../comptes/service.ts';
import { PROFILS } from '../reglages.ts';
import type { NomProfil } from '../reglages.ts';

export interface OptionsComptes {
  comptes: Comptes;
  adresse: string;
  securise: boolean;
  fournisseurs: Partial<Record<Fournisseur, Identifiants>>;
  /** Efface les fichiers et les données d'un compte. */
  effacer: (u: Utilisateur) => Promise<void>;
  /** Oublie ce que la session retenait en mémoire. */
  auDepart: (session: string) => void;
}

const email = { type: 'string', maxLength: 254, pattern: '^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+$' } as const;
const motDePasse = { type: 'string', minLength: 10, maxLength: 200 } as const;
const jeton = { type: 'string', minLength: 43, maxLength: 43 } as const;
const langue = { enum: ['fr', 'en'] } as const;
const profil = { enum: Object.keys(PROFILS) } as const;
const corps = <P extends Record<string, object>>(properties: P, required: (keyof P & string)[] = Object.keys(properties)) => ({
  body: { type: 'object', properties, required, additionalProperties: false },
});

/** Peu de tentatives par minute et par adresse IP. */
const PRUDENT = { rateLimit: { max: 10, timeWindow: '1 minute' } };

export const publier = (u: Utilisateur) => ({ email: lisible(u.email), langue: u.langue, profil: u.profil, motDePasse: u.empreinte !== null });

export function routesComptes(app: FastifyInstance, o: OptionsComptes): void {
  const { comptes, securise } = o;
  const poser = (reponse: FastifyReply, nom: string, valeur: string, duree: number) =>
    reponse.setCookie(nom, valeur, { path: '/', httpOnly: true, sameSite: 'lax', secure: securise, maxAge: Math.floor(duree / 1000) });

  const ouvrir = (reponse: FastifyReply, u: Utilisateur) => {
    poser(reponse, 'session', comptes.ouvrirSession(u), DUREE_SESSION);
    return { utilisateur: publier(u) };
  };
  const connecte = (r: FastifyRequest): Utilisateur => {
    if (!r.visiteur.utilisateur) throw new Refus(401, 'connexion_requise');
    return r.visiteur.utilisateur;
  };

  app.get('/api/session', async (r) => ({
    utilisateur: r.visiteur.utilisateur && publier(r.visiteur.utilisateur),
    fournisseurs: Object.keys(o.fournisseurs),
    profils: PROFILS,
  }));

  app.post<{ Body: { email: string; motDePasse: string; profil: NomProfil; langue: 'fr' | 'en' } }>(
    '/api/comptes',
    { schema: corps({ email, motDePasse, profil, langue }), config: PRUDENT },
    async (r, reponse) => {
      await comptes.inscrire(r.body);
      return reponse.code(202).send({ envoye: lisible(normaliser(r.body.email)) });
    },
  );

  app.post<{ Body: { email: string; motDePasse: string } }>(
    '/api/session',
    { schema: corps({ email, motDePasse: { ...motDePasse, minLength: 1 } }), config: PRUDENT },
    async (r, reponse) => ouvrir(reponse, await comptes.entrer(r.body.email, r.body.motDePasse)),
  );

  app.post<{ Body: { email: string; langue: 'fr' | 'en' } }>('/api/session/lien', { schema: corps({ email, langue }), config: PRUDENT }, async (r, reponse) => {
    await comptes.demanderLien(r.body.email, r.body.langue);
    return reponse.code(202).send({ envoye: lisible(normaliser(r.body.email)) });
  });

  app.post<{ Body: { jeton: string; genre: 'verification' | 'connexion' } }>(
    '/api/session/suivre',
    { schema: corps({ jeton, genre: { enum: ['verification', 'connexion'] } }), config: PRUDENT },
    async (r, reponse) => ouvrir(reponse, comptes.suivreLien(r.body.jeton, r.body.genre, r.visiteur.langue)),
  );

  app.delete('/api/session', async (r, reponse) => {
    if (r.cookies.session) comptes.fermerSession(r.cookies.session);
    if (r.visiteur.session) o.auDepart(r.visiteur.session);
    reponse.clearCookie('session', { path: '/' });
    return { fait: true };
  });

  app.post<{ Body: { email: string } }>('/api/comptes/oubli', { schema: corps({ email }), config: PRUDENT }, async (r, reponse) => {
    await comptes.oublier(r.body.email);
    return reponse.code(202).send({ envoye: lisible(normaliser(r.body.email)) });
  });

  app.post<{ Body: { jeton: string; motDePasse: string } }>('/api/comptes/mot-de-passe', { schema: corps({ jeton, motDePasse }), config: PRUDENT }, async (r, reponse) =>
    ouvrir(reponse, await comptes.changerParLien(r.body.jeton, r.body.motDePasse)),
  );

  app.patch<{ Body: { langue?: 'fr' | 'en'; profil?: NomProfil } }>('/api/compte', { schema: corps({ langue, profil }, []) }, async (r) => {
    comptes.regler(connecte(r), r.body);
    return { fait: true };
  });

  app.put<{ Body: { ancien?: string; nouveau: string } }>(
    '/api/compte/mot-de-passe',
    { schema: corps({ ancien: { type: 'string', maxLength: 200 }, nouveau: motDePasse }, ['nouveau']), config: PRUDENT },
    async (r) => {
      await comptes.changerMotDePasse(connecte(r), r.body.ancien, r.body.nouveau, r.cookies.session!);
      return { fait: true };
    },
  );

  app.delete<{ Body: { email: string } }>('/api/compte', { schema: corps({ email }), config: PRUDENT }, async (r, reponse) => {
    const u = connecte(r);
    // Retaper son adresse évite une suppression par mégarde
    if (normaliser(r.body.email) !== u.email) throw new Refus(422, 'email_different');
    if (r.visiteur.session) o.auDepart(r.visiteur.session);
    await o.effacer(u);
    reponse.clearCookie('session', { path: '/' });
    return { fait: true };
  });

  // ---------------------------------------------------------------- GitHub et Google

  const parametres = { params: { type: 'object', properties: { fournisseur: { enum: ['github', 'google'] } } } };
  const retourDe = (f: Fournisseur) => `${o.adresse}/api/oauth/${f}/retour`;

  app.get<{ Params: { fournisseur: Fournisseur } }>('/api/oauth/:fournisseur', { schema: parametres, config: PRUDENT }, async (r, reponse) => {
    const f = r.params.fournisseur;
    const identifiants = o.fournisseurs[f];
    if (!identifiants) throw new Refus(404, 'fournisseur_absent');
    const [etat, verificateur] = [nouveauJeton(), nouveauJeton()];
    poser(reponse, 'oauth', `${etat}.${verificateur}`, 10 * 60_000);
    return reponse.redirect(adresseAutorisation(f, identifiants, retourDe(f), etat, verificateur));
  });

  app.get<{ Params: { fournisseur: Fournisseur }; Querystring: { code?: string; state?: string } }>(
    '/api/oauth/:fournisseur/retour',
    { schema: parametres, config: PRUDENT },
    async (r, reponse) => {
      const f = r.params.fournisseur;
      const identifiants = o.fournisseurs[f];
      const [etat, verificateur] = (r.cookies.oauth ?? '').split('.');
      reponse.clearCookie('oauth', { path: '/' });
      const rate = () => reponse.redirect(`${o.adresse}/compte/connexion?echec=${f}`);
      if (!identifiants || !etat || !verificateur || r.query.state !== etat || !r.query.code) return rate();
      try {
        const p = await identifier(f, identifiants, r.query.code, retourDe(f), verificateur);
        if (!p) return rate();
        poser(reponse, 'session', comptes.ouvrirSession(comptes.entrerParFournisseur(f, p, r.visiteur.langue)), DUREE_SESSION);
        return reponse.redirect(`${o.adresse}/`);
      } catch (e) {
        r.log.error(e, `connexion ${f}`);
        return rate();
      }
    },
  );
}
