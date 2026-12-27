/** Assemble le serveur : protections communes, routes et interface construite. */

import { randomBytes } from 'node:crypto';
import path from 'node:path';
import cookie from '@fastify/cookie';
import limite from '@fastify/rate-limit';
import statique from '@fastify/static';
import Fastify, { LogController } from 'fastify';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Fichiers } from './bases/fichiers.ts';
import { Importees } from './bases/importees.ts';
import { MoteurSqlite } from './bases/sqlite.ts';
import { Refus } from './commun/refus.ts';
import { preparerEnvoi } from './comptes/courriels.ts';
import type { Envoyer } from './comptes/courriels.ts';
import { Magasin } from './comptes/magasin.ts';
import type { Utilisateur } from './comptes/magasin.ts';
import { Coffre, empreinteJeton } from './comptes/secrets.ts';
import { Comptes, DUREE_SESSION } from './comptes/service.ts';
import { ErreurMoteur } from './commun/resultat.ts';
import { VERSION_EXEMPLE, genererExemple } from './exemple/generer.ts';
import type { Langue } from './exemple/generer.ts';
import { Assistant } from './ia/assistant.ts';
import { ClesIa } from './ia/cles.ts';
import type { Appeler } from './ia/types.ts';
import { Connexions } from './postgres/connexions.ts';
import { LienPostgres } from './postgres/lien.ts';
import type { Reglages } from './reglages.ts';
import { routesBases } from './routes/bases.ts';
import { routesClasseurs } from './routes/classeurs.ts';
import { routesComptes } from './routes/comptes.ts';
import { routesConnexions } from './routes/connexions.ts';
import { routesDashboards } from './routes/dashboards.ts';
import { routesIa } from './routes/ia.ts';
import { DUREE_SANS_COMPTE, routesPartages } from './routes/partages.ts';
import { routesSources } from './routes/sources.ts';
import { Sources } from './sources.ts';
import type { Visiteur } from './sources.ts';
import { Ateliers } from './sqlite/ateliers.ts';

const JOUR = 86_400_000;
/** Une copie d'essai sans activité disparaît au bout d'un jour. */
const DUREE_ESSAI = JOUR;

const POLITIQUE = [
  "default-src 'none'",
  "script-src 'self'",
  // Blockly et l'éditeur de code posent leurs styles eux-mêmes
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  // Fond de rues des cartes, demandé seulement par ceux qui en affichent une
  "connect-src 'self' https://tiles.openfreemap.org",
  "media-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

declare module 'fastify' {
  interface FastifyRequest {
    visiteur: Visiteur;
  }
}

async function preparerExemples(fichiers: Fichiers): Promise<void> {
  const marque = fichiers.exemple(`version-${VERSION_EXEMPLE}`);
  for (const langue of ['fr', 'en'] as const) {
    const f = fichiers.exemple(langue);
    if ((await fichiers.existe(f)) && (await fichiers.existe(marque))) continue;
    await fichiers.supprimer(f);
    genererExemple(f, langue);
  }
  if (!(await fichiers.existe(marque))) await fichiers.copier(fichiers.exemple('fr'), marque);
}

const langueDe = (r: FastifyRequest): Langue => {
  const choisie = r.cookies.langue;
  if (choisie === 'fr' || choisie === 'en') return choisie;
  return /^\s*fr\b/i.test(r.headers['accept-language'] ?? '') ? 'fr' : 'en';
};

export interface Dependances {
  /** Remplace l'envoi des e-mails, pour les tests. */
  envoyer?: Envoyer;
  /** Remplace les appels aux fournisseurs d'IA, pour les tests. */
  appelerIa?: Appeler;
}

export async function creerApplication(reglages: Reglages, dependances: Dependances = {}): Promise<FastifyInstance> {
  const securise = reglages.adresse.startsWith('https://');
  const app = Fastify({
    logger: reglages.journal === 'silencieux' ? false : { level: reglages.journal, redact: ['req.headers.cookie', 'req.headers.authorization'] },
    // Aucune trace des visites : on ne note que les erreurs
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: (_adresse: string, saut: number) => saut < reglages.mandataires,
    bodyLimit: 1_000_000,
  });

  const fichiers = new Fichiers(reglages.donnees);
  await fichiers.preparer();
  await preparerExemples(fichiers);
  const ateliers = new Ateliers({ nombre: reglages.ateliers, ...fichiers.acces, memoireMax: reglages.memoireAtelier });
  const sqlite = new MoteurSqlite(ateliers, fichiers);
  for (const f of await fichiers.interrompues()) await sqlite.reparer(f).catch((e) => app.log.error(e, 'base non réparée'));
  const magasin = new Magasin(path.join(reglages.donnees, 'application.sqlite'));
  const importees = new Importees(magasin, fichiers, ateliers, sqlite, reglages.placeMax);
  const lien = new LienPostgres(reglages.postgresLocal);
  const coffre = new Coffre(reglages.secret);
  const connexions = new Connexions(magasin, coffre, lien);
  const clesIa = new ClesIa(magasin, coffre, dependances.appelerIa);
  const sources = new Sources(fichiers, sqlite, magasin, importees, connexions);
  const envoyer = dependances.envoyer ?? preparerEnvoi(reglages.courriels, (t) => app.log.info(t));
  const comptes = new Comptes(magasin, envoyer, reglages.adresse);

  const menage = setInterval(() => {
    magasin.nettoyer(DUREE_SANS_COMPTE);
    void importees.nettoyer();
    connexions.nettoyer();
    clesIa.nettoyer();
    void fichiers.nettoyer(DUREE_ESSAI).catch((e) => app.log.error(e));
  }, JOUR / 24);
  menage.unref();
  app.addHook('onClose', async () => {
    clearInterval(menage);
    ateliers.arreter();
    lien.arreter();
    magasin.fermer();
  });

  await app.register(cookie);
  await app.register(limite, { max: 600, timeWindow: '1 minute', errorResponseBuilder: () => new Refus(429, 'trop_de_demandes') });

  app.addHook('onRequest', async (r) => {
    // Une page d'un autre site ne doit pas pouvoir agir à la place du visiteur
    if (r.method !== 'GET' && r.method !== 'HEAD') {
      const origine = r.headers.origin;
      if (origine && origine !== reglages.adresse) throw new Refus(403, 'origine_refusee');
    }
  });

  app.addHook('preHandler', async (r, reponse) => {
    if (!r.url.startsWith('/api/')) return;
    let essai = r.cookies.essai;
    if (!essai || !/^[\w-]{22}$/.test(essai)) {
      essai = randomBytes(16).toString('base64url');
      reponse.setCookie('essai', essai, { path: '/', httpOnly: true, sameSite: 'lax', secure: securise, maxAge: 30 * 86400 });
    }
    const jeton = r.cookies.session;
    const connu = jeton ? comptes.reconnaitre(jeton) : null;
    if (connu?.prolongee) {
      reponse.setCookie('session', jeton!, { path: '/', httpOnly: true, sameSite: 'lax', secure: securise, maxAge: DUREE_SESSION / 1000 });
    }
    const utilisateur = connu?.utilisateur ?? null;
    r.visiteur = { essai, langue: langueDe(r), utilisateur, session: connu ? empreinteJeton(jeton!) : null, qui: utilisateur?.id ?? r.ip };
  });

  app.addHook('onSend', async (r, reponse) => {
    reponse.header('x-content-type-options', 'nosniff');
    reponse.header('referrer-policy', 'strict-origin-when-cross-origin');
    if (String(reponse.getHeader('content-type') ?? '').startsWith('text/html')) {
      reponse.header('content-security-policy', POLITIQUE);
      reponse.header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    }
    if (r.url.startsWith('/api/')) reponse.header('cache-control', 'no-store');
    // Un lien partagé ne vaut que pour ceux à qui on le donne
    if (r.url.startsWith('/p/')) reponse.header('x-robots-tag', 'noindex');
  });

  app.setErrorHandler((e: Error & { statusCode?: number; validation?: unknown }, r, reponse) => {
    if (e instanceof Refus) return reponse.code(e.statut).send({ erreur: { code: e.code, detail: e.detail } });
    if (e instanceof ErreurMoteur) {
      if (e.code === 'interne') r.log.error(e);
      const statut = e.code === 'surcharge' ? 503 : e.code === 'interne' ? 500 : 422;
      return reponse.code(statut).send({ erreur: { code: `moteur_${e.code}`, message: e.message, detail: e.detail } });
    }
    if (e.validation) return reponse.code(400).send({ erreur: { code: 'demande_invalide', detail: {} } });
    const statut = e.statusCode ?? 500;
    if (statut >= 500) r.log.error(e);
    return reponse.code(statut).send({ erreur: { code: statut === 413 ? 'trop_volumineux' : 'interne', detail: {} } });
  });

  app.get('/api/sante', async () => ({ etat: 'ok' }));
  const auDepart = (session: string) => {
    connexions.oublierSession(session);
    clesIa.oublierSession(session);
  };
  const effacer = async (u: Utilisateur) => {
    await importees.toutSupprimer(u);
    clesIa.oublierCompte(u);
    magasin.supprimerUtilisateur(u.id);
  };
  routesComptes(app, { comptes, adresse: reglages.adresse, securise, fournisseurs: reglages.fournisseurs, effacer, auDepart });
  await routesBases(app, importees, magasin);
  routesConnexions(app, connexions);
  routesIa(app, clesIa, new Assistant(magasin, clesIa), sources);
  routesClasseurs(app, magasin);
  routesDashboards(app, magasin);
  routesPartages(app, magasin);
  routesSources(app, sources, (r) => r.visiteur);

  if (reglages.interface) {
    await app.register(statique, {
      root: reglages.interface,
      preCompressed: true,
      setHeaders: (reponse, chemin) => {
        // Les fichiers construits portent une empreinte dans leur nom : ils ne changent jamais
        reponse.header('cache-control', chemin.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
    app.setNotFoundHandler((r, reponse) => {
      if (r.url.startsWith('/api/') || !['GET', 'HEAD'].includes(r.method) || /\.\w+$/.test(r.url.split('?')[0]!)) {
        return reponse.code(404).send({ erreur: { code: 'introuvable', detail: {} } });
      }
      return reponse.header('cache-control', 'no-cache').sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_r, reponse) => reponse.code(404).send({ erreur: { code: 'introuvable', detail: {} } }));
  }
  return app;
}
