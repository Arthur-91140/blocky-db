/** Base de l'application : comptes, sessions, bases importées, connexions, requêtes gardées. */

import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Liaison } from '../postgres/protocole.ts';
import type { NomProfil } from '../reglages.ts';

/** Chaque entrée fait passer la base d'une version à la suivante. On n'en modifie jamais une déjà publiée. */
const MIGRATIONS = [
  `CREATE TABLE utilisateurs (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     empreinte TEXT,
     langue TEXT NOT NULL DEFAULT 'fr',
     profil TEXT NOT NULL DEFAULT 'courant',
     cree_le INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE identites (
     fournisseur TEXT NOT NULL,
     sujet TEXT NOT NULL,
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     PRIMARY KEY (fournisseur, sujet)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE sessions (
     empreinte TEXT PRIMARY KEY,
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     cree_le INTEGER NOT NULL,
     expire_le INTEGER NOT NULL
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX sessions_utilisateur ON sessions (utilisateur);
   CREATE TABLE jetons (
     empreinte TEXT PRIMARY KEY,
     genre TEXT NOT NULL CHECK (genre IN ('verification', 'connexion', 'mot_de_passe')),
     email TEXT NOT NULL,
     charge TEXT,
     cree_le INTEGER NOT NULL,
     expire_le INTEGER NOT NULL,
     utilise INTEGER NOT NULL DEFAULT 0
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX jetons_email ON jetons (email, cree_le);
   CREATE TABLE bases (
     id TEXT PRIMARY KEY,
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     nom TEXT NOT NULL,
     octets INTEGER NOT NULL,
     cree_le INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX bases_utilisateur ON bases (utilisateur);
   CREATE TABLE connexions (
     id TEXT PRIMARY KEY,
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     nom TEXT NOT NULL,
     hote TEXT NOT NULL,
     port INTEGER NOT NULL,
     base TEXT NOT NULL,
     identifiant TEXT NOT NULL,
     secret TEXT,
     liaison TEXT NOT NULL CHECK (liaison IN ('verifiee', 'chiffree', 'claire')),
     ecriture INTEGER NOT NULL DEFAULT 0,
     cree_le INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX connexions_utilisateur ON connexions (utilisateur);
   CREATE TABLE classeurs (
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     source TEXT NOT NULL,
     contenu TEXT NOT NULL,
     modifie_le INTEGER NOT NULL,
     PRIMARY KEY (utilisateur, source)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE partages (
     cle TEXT PRIMARY KEY,
     utilisateur TEXT REFERENCES utilisateurs (id) ON DELETE CASCADE,
     contenu TEXT NOT NULL,
     cree_le INTEGER NOT NULL
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX partages_utilisateur ON partages (utilisateur);`,
  `CREATE TABLE cles_ia (
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     fournisseur TEXT NOT NULL,
     adresse TEXT,
     secret TEXT NOT NULL,
     cree_le INTEGER NOT NULL,
     PRIMARY KEY (utilisateur, fournisseur)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE discussions (
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     source TEXT NOT NULL,
     requete TEXT NOT NULL,
     contenu TEXT NOT NULL,
     modifie_le INTEGER NOT NULL,
     PRIMARY KEY (utilisateur, source, requete)
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX discussions_age ON discussions (utilisateur, modifie_le);`,
  `CREATE TABLE dashboards (
     utilisateur TEXT NOT NULL REFERENCES utilisateurs (id) ON DELETE CASCADE,
     id TEXT NOT NULL,
     nom TEXT NOT NULL,
     contenu TEXT NOT NULL,
     modifie_le INTEGER NOT NULL,
     PRIMARY KEY (utilisateur, id)
   ) STRICT, WITHOUT ROWID;`,
];

/** Un compte n'existe qu'une fois l'adresse prouvée. */
export interface Utilisateur {
  id: string;
  email: string;
  empreinte: string | null;
  langue: 'fr' | 'en';
  profil: NomProfil;
  creeLe: number;
}

export interface BaseImportee {
  id: string;
  nom: string;
  octets: number;
  creeLe: number;
}

/** Lien partagé, tel que la liste du compte le montre. */
export interface LienPartage {
  cle: string;
  titre: string;
  dashboard: boolean;
  /** Vrai si des données partent avec lui. */
  photo: boolean;
  creeLe: number;
}

/** Connexion à un serveur PostgreSQL. */
export interface Connexion {
  id: string;
  nom: string;
  hote: string;
  port: number;
  base: string;
  identifiant: string;
  /** Mot de passe chiffré, quand le compte a demandé à le garder. */
  secret: string | null;
  liaison: Liaison;
  ecriture: boolean;
}

/** Clé d'un fournisseur d'IA, gardée chiffrée. */
export interface CleIa {
  fournisseur: string;
  /** Adresse choisie par l'utilisateur, null pour un fournisseur connu. */
  adresse: string | null;
  secret: string;
}

export type GenreJeton = 'verification' | 'connexion' | 'mot_de_passe';

/** Inscription en attente : elle voyage avec le lien de confirmation, et n'existe nulle part ailleurs. */
export interface Inscription {
  empreinte: string;
  profil: NomProfil;
  langue: 'fr' | 'en';
}

interface LigneUtilisateur {
  id: string;
  email: string;
  empreinte: string | null;
  langue: 'fr' | 'en';
  profil: NomProfil;
  cree_le: number;
}

const enUtilisateur = (l: LigneUtilisateur | undefined): Utilisateur | null =>
  l ? { id: l.id, email: l.email, empreinte: l.empreinte, langue: l.langue, profil: l.profil, creeLe: l.cree_le } : null;

export class Magasin {
  readonly db: DatabaseSync;

  constructor(fichier: string) {
    this.db = new DatabaseSync(fichier, { timeout: 5000 });
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    const version = Number(Object.values(this.db.prepare('PRAGMA user_version').get()!)[0]);
    MIGRATIONS.slice(version).forEach((m, k) => {
      this.ensemble(() => {
        this.db.exec(m);
        this.db.exec(`PRAGMA user_version = ${version + k + 1}`);
      });
    });
  }

  fermer(): void {
    this.db.close();
  }

  /** Tout ou rien. */
  ensemble<T>(faire: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = faire();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // ---------------------------------------------------------------- utilisateurs

  parEmail(email: string): Utilisateur | null {
    return enUtilisateur(this.db.prepare('SELECT * FROM utilisateurs WHERE email = ?').get(email) as LigneUtilisateur | undefined);
  }

  creerUtilisateur(u: { email: string; empreinte: string | null; langue: 'fr' | 'en'; profil: NomProfil }): Utilisateur {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO utilisateurs (id, email, empreinte, langue, profil, cree_le) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, u.email, u.empreinte, u.langue, u.profil, Date.now());
    return this.parEmail(u.email)!;
  }

  modifierUtilisateur(id: string, champs: Partial<Pick<Utilisateur, 'empreinte' | 'langue' | 'profil'>>): void {
    for (const [nom, valeur] of Object.entries(champs)) {
      // Les noms viennent du type ci-dessus, jamais d'une demande
      this.db.prepare(`UPDATE utilisateurs SET ${nom} = ? WHERE id = ?`).run(valeur, id);
    }
  }

  supprimerUtilisateur(id: string): void {
    this.db.prepare('DELETE FROM utilisateurs WHERE id = ?').run(id);
  }

  parIdentite(fournisseur: string, sujet: string): Utilisateur | null {
    return enUtilisateur(
      this.db.prepare('SELECT u.* FROM utilisateurs u JOIN identites i ON i.utilisateur = u.id WHERE i.fournisseur = ? AND i.sujet = ?').get(fournisseur, sujet) as
        | LigneUtilisateur
        | undefined,
    );
  }

  lierIdentite(fournisseur: string, sujet: string, utilisateur: string): void {
    this.db.prepare('INSERT OR REPLACE INTO identites (fournisseur, sujet, utilisateur) VALUES (?, ?, ?)').run(fournisseur, sujet, utilisateur);
  }

  // ---------------------------------------------------------------- sessions

  ouvrirSession(empreinte: string, utilisateur: string, duree: number): void {
    this.db.prepare('INSERT INTO sessions (empreinte, utilisateur, cree_le, expire_le) VALUES (?, ?, ?, ?)').run(empreinte, utilisateur, Date.now(), Date.now() + duree);
  }

  parSession(empreinte: string): { utilisateur: Utilisateur; expireLe: number } | null {
    const l = this.db.prepare('SELECT u.*, s.expire_le FROM sessions s JOIN utilisateurs u ON u.id = s.utilisateur WHERE s.empreinte = ? AND s.expire_le > ?').get(
      empreinte,
      Date.now(),
    ) as (LigneUtilisateur & { expire_le: number }) | undefined;
    return l ? { utilisateur: enUtilisateur(l)!, expireLe: l.expire_le } : null;
  }

  prolongerSession(empreinte: string, duree: number): void {
    this.db.prepare('UPDATE sessions SET expire_le = ? WHERE empreinte = ?').run(Date.now() + duree, empreinte);
  }

  fermerSession(empreinte: string): void {
    this.db.prepare('DELETE FROM sessions WHERE empreinte = ?').run(empreinte);
  }

  /** Ferme les autres sessions, par exemple après un changement de mot de passe. */
  fermerSessions(utilisateur: string, sauf = ''): void {
    this.db.prepare('DELETE FROM sessions WHERE utilisateur = ? AND empreinte <> ?').run(utilisateur, sauf);
  }

  // ---------------------------------------------------------------- jetons envoyés par e-mail

  noterJeton(empreinte: string, genre: GenreJeton, email: string, duree: number, charge: Inscription | null = null): void {
    this.db
      .prepare('INSERT INTO jetons (empreinte, genre, email, charge, cree_le, expire_le) VALUES (?, ?, ?, ?, ?, ?)')
      .run(empreinte, genre, email, charge && JSON.stringify(charge), Date.now(), Date.now() + duree);
  }

  /** Consomme un jeton : il ne sert qu'une fois. */
  utiliserJeton(empreinte: string, genre: GenreJeton): { email: string; inscription: Inscription | null } | null {
    const l = this.db
      .prepare('UPDATE jetons SET utilise = 1 WHERE empreinte = ? AND genre = ? AND utilise = 0 AND expire_le > ? RETURNING email, charge')
      .get(empreinte, genre, Date.now()) as { email: string; charge: string | null } | undefined;
    return l ? { email: l.email, inscription: l.charge ? (JSON.parse(l.charge) as Inscription) : null } : null;
  }

  /** Dernière inscription en attente pour une adresse. */
  inscriptionEnAttente(email: string): Inscription | null {
    const l = this.db
      .prepare("SELECT charge FROM jetons WHERE email = ? AND genre = 'verification' AND utilise = 0 AND expire_le > ? ORDER BY cree_le DESC LIMIT 1")
      .get(email, Date.now()) as { charge: string | null } | undefined;
    return l?.charge ? (JSON.parse(l.charge) as Inscription) : null;
  }

  /** Messages envoyés à une adresse depuis une heure. */
  envoisRecents(email: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM jetons WHERE email = ? AND cree_le > ?').get(email, Date.now() - 3_600_000) as { n: number }).n;
  }

  // ---------------------------------------------------------------- bases importées

  basesDe(utilisateur: string): BaseImportee[] {
    return (this.db.prepare('SELECT id, nom, octets, cree_le FROM bases WHERE utilisateur = ? ORDER BY nom COLLATE NOCASE').all(utilisateur) as {
      id: string; nom: string; octets: number; cree_le: number;
    }[]).map((l) => ({ id: l.id, nom: l.nom, octets: l.octets, creeLe: l.cree_le }));
  }

  base(id: string, utilisateur: string): BaseImportee | null {
    return this.basesDe(utilisateur).find((b) => b.id === id) ?? null;
  }

  noterBase(id: string, utilisateur: string, nom: string, octets: number): void {
    this.db.prepare('INSERT INTO bases (id, utilisateur, nom, octets, cree_le) VALUES (?, ?, ?, ?, ?)').run(id, utilisateur, nom, octets, Date.now());
  }

  renommerBase(id: string, nom: string): void {
    this.db.prepare('UPDATE bases SET nom = ? WHERE id = ?').run(nom, id);
  }

  peserBase(id: string, octets: number): void {
    this.db.prepare('UPDATE bases SET octets = ? WHERE id = ?').run(octets, id);
  }

  oublierBase(id: string): void {
    this.db.prepare('DELETE FROM bases WHERE id = ?').run(id);
  }

  // ---------------------------------------------------------------- connexions PostgreSQL

  connexionsDe(utilisateur: string): Connexion[] {
    const lignes = this.db
      .prepare('SELECT id, nom, hote, port, base, identifiant, secret, liaison, ecriture FROM connexions WHERE utilisateur = ? ORDER BY nom COLLATE NOCASE')
      .all(utilisateur) as unknown as (Omit<Connexion, 'ecriture'> & { ecriture: number })[];
    return lignes.map((l) => ({ ...l, ecriture: l.ecriture === 1 }));
  }

  noterConnexion(utilisateur: string, c: Connexion): void {
    this.db
      .prepare('INSERT INTO connexions (id, utilisateur, nom, hote, port, base, identifiant, secret, liaison, ecriture, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(c.id, utilisateur, c.nom, c.hote, c.port, c.base, c.identifiant, c.secret, c.liaison, Number(c.ecriture), Date.now());
  }

  modifierConnexion(c: Connexion): void {
    this.db
      .prepare('UPDATE connexions SET nom = ?, hote = ?, port = ?, base = ?, identifiant = ?, secret = ?, liaison = ?, ecriture = ? WHERE id = ?')
      .run(c.nom, c.hote, c.port, c.base, c.identifiant, c.secret, c.liaison, Number(c.ecriture), c.id);
  }

  oublierConnexion(id: string): void {
    this.db.prepare('DELETE FROM connexions WHERE id = ?').run(id);
  }

  // ---------------------------------------------------------------- requêtes gardées

  classeur(utilisateur: string, source: string): { contenu: string; vu: number } | null {
    const l = this.db.prepare('SELECT contenu, modifie_le FROM classeurs WHERE utilisateur = ? AND source = ?').get(utilisateur, source) as
      | { contenu: string; modifie_le: number }
      | undefined;
    return l ? { contenu: l.contenu, vu: l.modifie_le } : null;
  }

  /** Enregistre, sauf si une autre version est arrivée depuis celle que l'appelant a vue. Rend la nouvelle date, ou null. */
  garderClasseur(utilisateur: string, source: string, contenu: string, vu: number): number | null {
    return this.ensemble(() => {
      const actuel = this.classeur(utilisateur, source);
      if ((actuel?.vu ?? 0) !== vu) return null;
      const maintenant = Math.max(Date.now(), vu + 1);
      this.db
        .prepare(`INSERT INTO classeurs (utilisateur, source, contenu, modifie_le) VALUES (?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET contenu = excluded.contenu, modifie_le = excluded.modifie_le`)
        .run(utilisateur, source, contenu, maintenant);
      return maintenant;
    });
  }

  /** Oublie les requêtes d'une base, et les discussions qui vont avec. */
  oublierClasseur(utilisateur: string, source: string): void {
    this.db.prepare('DELETE FROM classeurs WHERE utilisateur = ? AND source = ?').run(utilisateur, source);
    this.db.prepare('DELETE FROM discussions WHERE utilisateur = ? AND source = ?').run(utilisateur, source);
  }

  // ---------------------------------------------------------------- dashboards

  dashboardsDe(utilisateur: string): { id: string; nom: string; vu: number }[] {
    return (this.db.prepare('SELECT id, nom, modifie_le FROM dashboards WHERE utilisateur = ? ORDER BY nom COLLATE NOCASE').all(utilisateur) as {
      id: string; nom: string; modifie_le: number;
    }[]).map((l) => ({ id: l.id, nom: l.nom, vu: l.modifie_le }));
  }

  dashboard(utilisateur: string, id: string): { contenu: string; vu: number } | null {
    const l = this.db.prepare('SELECT contenu, modifie_le FROM dashboards WHERE utilisateur = ? AND id = ?').get(utilisateur, id) as { contenu: string; modifie_le: number } | undefined;
    return l ? { contenu: l.contenu, vu: l.modifie_le } : null;
  }

  /** Enregistre, sauf si une autre page a écrit depuis la version que l'appelant a vue. Rend la nouvelle date, ou null. */
  garderDashboard(utilisateur: string, id: string, nom: string, contenu: string, vu: number): number | null {
    return this.ensemble(() => {
      if ((this.dashboard(utilisateur, id)?.vu ?? 0) !== vu) return null;
      const maintenant = Math.max(Date.now(), vu + 1);
      this.db
        .prepare(`INSERT INTO dashboards (utilisateur, id, nom, contenu, modifie_le) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT DO UPDATE SET nom = excluded.nom, contenu = excluded.contenu, modifie_le = excluded.modifie_le`)
        .run(utilisateur, id, nom, contenu, maintenant);
      return maintenant;
    });
  }

  oublierDashboard(utilisateur: string, id: string): boolean {
    return this.db.prepare('DELETE FROM dashboards WHERE utilisateur = ? AND id = ?').run(utilisateur, id).changes > 0;
  }

  // ---------------------------------------------------------------- IA : clés et discussions

  clesIaDe(utilisateur: string): CleIa[] {
    return this.db.prepare('SELECT fournisseur, adresse, secret FROM cles_ia WHERE utilisateur = ? ORDER BY cree_le').all(utilisateur) as unknown as CleIa[];
  }

  garderCleIa(utilisateur: string, c: CleIa): void {
    this.db
      .prepare('INSERT OR REPLACE INTO cles_ia (utilisateur, fournisseur, adresse, secret, cree_le) VALUES (?, ?, ?, ?, ?)')
      .run(utilisateur, c.fournisseur, c.adresse, c.secret, Date.now());
  }

  oublierCleIa(utilisateur: string, fournisseur: string): void {
    this.db.prepare('DELETE FROM cles_ia WHERE utilisateur = ? AND fournisseur = ?').run(utilisateur, fournisseur);
  }

  discussion(utilisateur: string, source: string, requete: string): string | null {
    const l = this.db.prepare('SELECT contenu FROM discussions WHERE utilisateur = ? AND source = ? AND requete = ?').get(utilisateur, source, requete);
    return (l as { contenu: string } | undefined)?.contenu ?? null;
  }

  /** Garde une discussion, et oublie les plus anciennes du compte au-delà de `max`. */
  garderDiscussion(utilisateur: string, source: string, requete: string, contenu: string, max: number): void {
    this.db
      .prepare('INSERT OR REPLACE INTO discussions (utilisateur, source, requete, contenu, modifie_le) VALUES (?, ?, ?, ?, ?)')
      .run(utilisateur, source, requete, contenu, Date.now());
    this.db
      .prepare(`DELETE FROM discussions WHERE utilisateur = ?1 AND (source, requete) IN (
          SELECT source, requete FROM discussions WHERE utilisateur = ?1 ORDER BY modifie_le DESC LIMIT -1 OFFSET ?2)`)
      .run(utilisateur, max);
  }

  /** Un dashboard peut avoir une discussion par base. */
  oublierLesDiscussions(utilisateur: string, requete: string): void {
    this.db.prepare('DELETE FROM discussions WHERE utilisateur = ? AND requete = ?').run(utilisateur, requete);
  }

  oublierDiscussion(utilisateur: string, source: string, requete: string): void {
    this.db.prepare('DELETE FROM discussions WHERE utilisateur = ? AND source = ? AND requete = ?').run(utilisateur, source, requete);
  }

  // ---------------------------------------------------------------- liens partagés

  partager(cle: string, utilisateur: string | null, contenu: string): void {
    this.db.prepare('INSERT INTO partages (cle, utilisateur, contenu, cree_le) VALUES (?, ?, ?, ?)').run(cle, utilisateur, contenu, Date.now());
  }

  partage(cle: string): string | null {
    return (this.db.prepare('SELECT contenu FROM partages WHERE cle = ?').get(cle) as { contenu: string } | undefined)?.contenu ?? null;
  }

  /** Liens d'un compte. Une photo peut peser lourd : elle reste dans la base. */
  partagesDe(utilisateur: string): LienPartage[] {
    return (this.db
      .prepare(`SELECT cle, contenu ->> '$.titre' AS titre, contenu ->> '$.genre' AS genre, json_type(contenu, '$.photo') IS NOT NULL AS photo, cree_le
        FROM partages WHERE utilisateur = ? ORDER BY cree_le DESC`)
      .all(utilisateur) as { cle: string; titre: string; genre: string | null; photo: number; cree_le: number }[])
      .map((l) => ({ cle: l.cle, titre: l.titre, dashboard: l.genre === 'dashboard', photo: l.photo === 1, creeLe: l.cree_le }));
  }

  /** Place prise par tous les liens d'un compte, en octets. */
  poidsDesPartages(utilisateur: string): number {
    return (this.db.prepare('SELECT COALESCE(SUM(octet_length(contenu)), 0) AS n FROM partages WHERE utilisateur = ?').get(utilisateur) as { n: number }).n;
  }

  oublierPartage(cle: string, utilisateur: string): boolean {
    return this.db.prepare('DELETE FROM partages WHERE cle = ? AND utilisateur = ?').run(cle, utilisateur).changes > 0;
  }

  /** Place prise par toutes les bases du site. */
  poidsTotal(): number {
    return (this.db.prepare('SELECT COALESCE(SUM(octets), 0) AS n FROM bases').get() as { n: number }).n;
  }

  // ---------------------------------------------------------------- ménage

  /** Oublie ce qui a expiré : sessions, liens et inscriptions jamais confirmées. */
  nettoyer(dureeSansCompte: number): void {
    const maintenant = Date.now();
    this.db.prepare('DELETE FROM sessions WHERE expire_le < ?').run(maintenant);
    this.db.prepare('DELETE FROM jetons WHERE expire_le < ? AND cree_le < ?').run(maintenant, maintenant - 3_600_000);
    this.db.prepare('DELETE FROM partages WHERE utilisateur IS NULL AND cree_le < ?').run(maintenant - dureeSansCompte);
  }
}
