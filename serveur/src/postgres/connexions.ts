/** Connexions PostgreSQL d'un compte : réglages, mots de passe et exécution. */

import { randomUUID } from 'node:crypto';
import { preparer } from '../bases/script.ts';
import type { BilanExecution, Plafonds } from '../bases/sqlite.ts';
import { Refus } from '../commun/refus.ts';
import { ErreurMoteur } from '../commun/resultat.ts';
import type { Connexion, Magasin, Utilisateur } from '../comptes/magasin.ts';
import type { Coffre } from '../comptes/secrets.ts';
import { PROFILS } from '../reglages.ts';
import type { Source } from '../sources.ts';
import type { LienPostgres } from './lien.ts';
import type { Acces } from './protocole.ts';

export type ReglagesConnexion = Pick<Connexion, 'nom' | 'hote' | 'port' | 'base' | 'identifiant' | 'liaison'>;

/** Ce que l'interface sait d'une connexion : jamais son mot de passe. */
export interface ConnexionPubliee extends ReglagesConnexion {
  id: string;
  ecriture: boolean;
  /** Mot de passe gardé dans le compte, chiffré. */
  enregistre: boolean;
}

const CONNEXIONS_MAX = 20;
const PATIENCE_ESSAI = 10_000;
const PATIENCE_VALIDATION = 5_000;
/** Un mot de passe non enregistré est oublié après ce temps sans servir. */
const OUBLI = 24 * 3_600_000;

const publier = ({ secret, ...c }: Connexion): ConnexionPubliee => ({ ...c, enregistre: secret !== null });
const contexte = (id: string) => `connexion:${id}`;

export class Connexions {
  private readonly magasin: Magasin;
  private readonly coffre: Coffre;
  private readonly lien: LienPostgres;
  /** Mots de passe tapés pendant une session, gardés en mémoire seulement. */
  private readonly retenus = new Map<string, { motDePasse: string; quand: number }>();

  constructor(magasin: Magasin, coffre: Coffre, lien: LienPostgres) {
    this.magasin = magasin;
    this.coffre = coffre;
    this.lien = lien;
  }

  lister(u: Utilisateur): ConnexionPubliee[] {
    return this.magasin.connexionsDe(u.id).map(publier);
  }

  private trouver(u: Utilisateur, id: string): Connexion {
    const c = this.magasin.connexionsDe(u.id).find((x) => x.id === id);
    if (!c) throw new Refus(404, 'source_inconnue');
    return c;
  }

  private motDePasse(c: Connexion, session: string): string {
    const retenu = this.retenus.get(`${session}:${c.id}`);
    if (retenu) {
      retenu.quand = Date.now();
      return retenu.motDePasse;
    }
    const enregistre = c.secret && this.coffre.ouvrir(c.secret, contexte(c.id));
    if (!enregistre) throw new Refus(409, 'mot_de_passe_requis', { connexion: c.id });
    return enregistre;
  }

  private acces(u: Utilisateur, r: ReglagesConnexion, id: string, session: string, motDePasse: string): Acces {
    const { hote, port, base, identifiant, liaison } = r;
    return { cle: `${session}:${id}`, compte: u.id, hote, port, base, identifiant, motDePasse, liaison };
  }

  /** Se connecte pour de vrai avant de retenir quoi que ce soit. */
  private async essayer(u: Utilisateur, r: ReglagesConnexion, id: string, session: string, motDePasse: string): Promise<void> {
    await this.lien.demander({ action: 'essayer', acces: this.acces(u, r, id, session, motDePasse), delai: PATIENCE_ESSAI });
    this.retenus.set(`${session}:${id}`, { motDePasse, quand: Date.now() });
  }

  private fermer(motDePasse: string, id: string, enregistrer: boolean): string | null {
    return enregistrer ? this.coffre.fermer(motDePasse, contexte(id)) : null;
  }

  async creer(u: Utilisateur, session: string, r: ReglagesConnexion, motDePasse: string, enregistrer: boolean): Promise<ConnexionPubliee> {
    if (this.magasin.connexionsDe(u.id).length >= CONNEXIONS_MAX) throw new Refus(409, 'trop_de_connexions', { max: CONNEXIONS_MAX });
    const id = randomUUID();
    await this.essayer(u, r, id, session, motDePasse);
    const c: Connexion = { ...r, id, secret: this.fermer(motDePasse, id, enregistrer), ecriture: false };
    this.magasin.noterConnexion(u.id, c);
    return publier(c);
  }

  /** Sans mot de passe, garde celui qu'on connaît, sauf si la connexion vise désormais un autre serveur. */
  async modifier(u: Utilisateur, session: string, id: string, r: ReglagesConnexion, motDePasse: string | undefined, enregistrer: boolean): Promise<ConnexionPubliee> {
    const avant = this.trouver(u, id);
    const memeServeur = r.hote === avant.hote && r.port === avant.port && r.identifiant === avant.identifiant;
    if (motDePasse === undefined && !memeServeur) throw new Refus(422, 'mot_de_passe_requis', { connexion: id });
    const mot = motDePasse ?? this.motDePasse(avant, session);
    await this.essayer(u, r, id, session, mot);
    const c: Connexion = { ...avant, ...r, secret: this.fermer(mot, id, enregistrer) };
    this.magasin.modifierConnexion(c);
    return publier(c);
  }

  /** Redonne le mot de passe d'une connexion dont on ne l'avait pas gardé. */
  async ouvrir(u: Utilisateur, session: string, id: string, motDePasse: string, enregistrer: boolean): Promise<void> {
    const c = this.trouver(u, id);
    await this.essayer(u, c, id, session, motDePasse);
    if (enregistrer) this.magasin.modifierConnexion({ ...c, secret: this.fermer(motDePasse, id, true) });
  }

  permettreLEcriture(u: Utilisateur, id: string, ecriture: boolean): void {
    this.magasin.modifierConnexion({ ...this.trouver(u, id), ecriture });
  }

  supprimer(u: Utilisateur, id: string): void {
    this.trouver(u, id);
    this.magasin.oublierConnexion(id);
    this.magasin.oublierClasseur(u.id, `pg:${id}`);
    for (const cle of this.retenus.keys()) if (cle.endsWith(`:${id}`)) this.oublier(cle);
  }

  private oublier(cle: string): void {
    this.retenus.delete(cle);
    void this.lien.demander({ action: 'oublier', cle }).catch(() => undefined);
  }

  /** À la déconnexion, les mots de passe tapés pendant la session disparaissent. */
  oublierSession(session: string): void {
    for (const cle of this.retenus.keys()) if (cle.startsWith(`${session}:`)) this.oublier(cle);
  }

  nettoyer(): void {
    for (const [cle, { quand }] of this.retenus) if (Date.now() - quand > OUBLI) this.oublier(cle);
  }

  source(u: Utilisateur, session: string, id: string): Source {
    const c = this.trouver(u, id);
    const { delai } = PROFILS[u.profil];
    const acces = () => this.acces(u, c, id, session, this.motDePasse(c, session));
    return {
      dialecte: 'postgres',
      nom: c.nom,
      schema: async () => (await this.lien.demander({ action: 'schema', acces: acces(), delai })).tables,
      valider: async (sql) => {
        const instructions = preparer(sql, 'postgres').instructions.map((i) => i.texte);
        if (instructions.length) await this.lien.demander({ action: 'valider', acces: acces(), delai: PATIENCE_VALIDATION, instructions });
      },
      executer: (sql, plafonds, arret) => this.executer(c, acces(), sql, delai, plafonds, arret),
      annulables: async () => 0,
    };
  }

  private async executer(c: Connexion, acces: Acces, sql: string, delai: number, plafonds: Plafonds, arret?: AbortSignal): Promise<BilanExecution> {
    const { instructions, ecrit, gereSesTransactions } = preparer(sql, 'postgres');
    if (instructions.length === 0) return { resultats: [], ecrit: false, annulables: 0 };
    const ecriture = c.ecriture && !plafonds.lecture;
    for (const [instruction, { texte }] of instructions.entries()) {
      const nu = texte.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
      if (/^\s*copy\b/i.test(nu) && /\b(?:stdin|stdout)\b/i.test(nu)) throw new ErreurMoteur('interdit', 'COPY needs a client stream', { instruction, complement: 'COPY … STDIN' });
    }
    // En lecture seule, un COMMIT sortirait de la transaction qui empêche d'écrire
    if (!ecriture && gereSesTransactions) throw new ErreurMoteur('interdit', 'read-only connection', { complement: 'BEGIN, COMMIT', lecture: true });
    const { resultats } = await this.lien.demander({
      action: 'executer', acces, delai, instructions: instructions.map((i) => i.texte), ecriture, atomique: !gereSesTransactions,
      lignesMax: plafonds.lignes, poidsMax: plafonds.poids, complet: plafonds.complet ?? false, enJson: plafonds.enJson ?? false,
    }, arret);
    return { resultats, ecrit: ecrit && ecriture, annulables: 0 };
  }
}
