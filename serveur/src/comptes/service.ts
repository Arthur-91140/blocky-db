/** Inscription, connexion et réglages d'un compte. */

import { domainToASCII, domainToUnicode } from 'node:url';
import { Refus } from '../commun/refus.ts';
import type { Langue } from '../exemple/generer.ts';
import type { NomProfil } from '../reglages.ts';
import { rediger } from './courriels.ts';
import type { Envoyer } from './courriels.ts';
import type { Profil } from './externes.ts';
import type { GenreJeton, Inscription, Magasin, Utilisateur } from './magasin.ts';
import { calculFactice, empreinteJeton, empreinteMotDePasse, nouveauJeton, verifierMotDePasse } from './secrets.ts';

const MINUTE = 60_000;
export const DUREE_SESSION = 30 * 24 * 60 * MINUTE;
const DUREES: Record<GenreJeton, number> = { verification: 24 * 60 * MINUTE, connexion: 20 * MINUTE, mot_de_passe: 60 * MINUTE };
/** Page du site qui reçoit chaque genre de lien. */
const PAGES: Record<GenreJeton, string> = { verification: 'verifier', connexion: 'entrer', mot_de_passe: 'mot-de-passe' };
/** Au-delà, on n'écrit plus à cette adresse pendant une heure. */
const ENVOIS_MAX = 5;

/**
 * Forme unique d'une adresse. Selon le navigateur, un domaine accentué arrive tel
 * quel ou sous sa forme technique (`xn--…`) : sans cela, ce seraient deux comptes.
 */
export const normaliser = (email: string): string =>
  email.trim().normalize('NFC').toLowerCase().replace(/[^@]+$/, (domaine) => domainToASCII(domaine) || domaine);

/** La même adresse, telle qu'on l'écrit. */
export const lisible = (email: string): string => email.replace(/[^@]+$/, (domaine) => domainToUnicode(domaine) || domaine);

export class Comptes {
  private readonly magasin: Magasin;
  private readonly envoyer: Envoyer;
  private readonly adresse: string;

  constructor(magasin: Magasin, envoyer: Envoyer, adresse: string) {
    this.magasin = magasin;
    this.envoyer = envoyer;
    this.adresse = adresse;
  }

  // ---------------------------------------------------------------- liens par e-mail

  private async ecrireA(email: string, genre: GenreJeton, langue: Langue, options: { modele?: 'deja_inscrit'; inscription?: Inscription } = {}): Promise<void> {
    if (this.magasin.envoisRecents(email) >= ENVOIS_MAX) return;
    const jeton = nouveauJeton();
    this.magasin.noterJeton(empreinteJeton(jeton), genre, email, DUREES[genre], options.inscription ?? null);
    // Le jeton est après le dièse : il n'apparaît ni dans les journaux ni dans l'en-tête Referer
    await this.envoyer(rediger(options.modele ?? genre, langue, email, `${this.adresse}/compte/${PAGES[genre]}#${jeton}`));
  }

  /**
   * Répond la même chose que l'adresse soit connue ou non. Le mot de passe
   * choisi part avec le lien : si quelqu'un d'autre s'inscrit avec cette
   * adresse, chaque lien n'active que l'inscription dont il vient.
   */
  async inscrire(d: { email: string; motDePasse: string; profil: NomProfil; langue: Langue }): Promise<void> {
    const email = normaliser(d.email);
    const connu = this.magasin.parEmail(email);
    const empreinte = await empreinteMotDePasse(d.motDePasse);
    if (connu) return this.ecrireA(email, 'mot_de_passe', connu.langue, { modele: 'deja_inscrit' });
    await this.ecrireA(email, 'verification', d.langue, { inscription: { empreinte, profil: d.profil, langue: d.langue } });
  }

  async demanderLien(adresse: string, langue: Langue): Promise<void> {
    const email = normaliser(adresse);
    await this.ecrireA(email, 'connexion', this.magasin.parEmail(email)?.langue ?? langue);
  }

  async oublier(adresse: string): Promise<void> {
    const connu = this.magasin.parEmail(normaliser(adresse));
    if (connu) await this.ecrireA(connu.email, 'mot_de_passe', connu.langue);
  }

  // ---------------------------------------------------------------- entrée

  async entrer(adresse: string, motDePasse: string): Promise<Utilisateur> {
    const email = normaliser(adresse);
    const u = this.magasin.parEmail(email);
    const attente = u ? null : this.magasin.inscriptionEnAttente(email);
    const empreinte = u?.empreinte ?? attente?.empreinte;
    const juste = empreinte ? await verifierMotDePasse(motDePasse, empreinte) : await calculFactice(motDePasse);
    if (!juste) throw new Refus(401, 'identifiants_incorrects');
    if (u) return u;
    await this.ecrireA(email, 'verification', attente!.langue, { inscription: attente! });
    throw new Refus(403, 'email_non_verifie');
  }

  /** Suit un lien de confirmation ou de connexion. */
  suivreLien(jeton: string, genre: 'verification' | 'connexion', langue: Langue): Utilisateur {
    return this.magasin.ensemble(() => {
      const lien = this.magasin.utiliserJeton(empreinteJeton(jeton), genre);
      if (!lien) throw new Refus(410, 'lien_perime');
      // Le compte existe déjà, par un autre lien ou par GitHub : on entre sans rien y changer
      const connu = this.magasin.parEmail(lien.email);
      if (connu) return connu;
      const { empreinte = null, profil = 'courant' as const, langue: choisie = langue } = lien.inscription ?? {};
      return this.magasin.creerUtilisateur({ email: lien.email, empreinte, profil, langue: choisie });
    });
  }

  /** Le fournisseur a confirmé l'adresse : elle suffit à retrouver ou à créer le compte. */
  entrerParFournisseur(fournisseur: string, p: Profil, langue: Langue): Utilisateur {
    return this.magasin.ensemble(() => {
      const lie = this.magasin.parIdentite(fournisseur, p.sujet);
      if (lie) return lie;
      const email = normaliser(p.email);
      const u = this.magasin.parEmail(email) ?? this.magasin.creerUtilisateur({ email, empreinte: null, langue, profil: 'courant' });
      this.magasin.lierIdentite(fournisseur, p.sujet, u.id);
      return u;
    });
  }

  async changerParLien(jeton: string, motDePasse: string): Promise<Utilisateur> {
    const empreinte = await empreinteMotDePasse(motDePasse);
    const lien = this.magasin.utiliserJeton(empreinteJeton(jeton), 'mot_de_passe');
    const u = lien ? this.magasin.parEmail(lien.email) : null;
    if (!u) throw new Refus(410, 'lien_perime');
    this.magasin.modifierUtilisateur(u.id, { empreinte });
    this.magasin.fermerSessions(u.id);
    return this.magasin.parEmail(u.email)!;
  }

  // ---------------------------------------------------------------- sessions et réglages

  ouvrirSession(u: Utilisateur): string {
    const jeton = nouveauJeton();
    this.magasin.ouvrirSession(empreinteJeton(jeton), u.id, DUREE_SESSION);
    return jeton;
  }

  /** Retrouve le visiteur, et prolonge sa session à mi-parcours. */
  reconnaitre(jeton: string): { utilisateur: Utilisateur; prolongee: boolean } | null {
    const empreinte = empreinteJeton(jeton);
    const s = this.magasin.parSession(empreinte);
    if (!s) return null;
    const prolongee = s.expireLe - Date.now() < DUREE_SESSION / 2;
    if (prolongee) this.magasin.prolongerSession(empreinte, DUREE_SESSION);
    return { utilisateur: s.utilisateur, prolongee };
  }

  fermerSession(jeton: string): void {
    this.magasin.fermerSession(empreinteJeton(jeton));
  }

  async changerMotDePasse(u: Utilisateur, ancien: string | undefined, nouveau: string, session: string): Promise<void> {
    if (u.empreinte && !(await verifierMotDePasse(ancien ?? '', u.empreinte))) throw new Refus(403, 'mot_de_passe_incorrect');
    this.magasin.modifierUtilisateur(u.id, { empreinte: await empreinteMotDePasse(nouveau) });
    this.magasin.fermerSessions(u.id, empreinteJeton(session));
  }

  regler(u: Utilisateur, champs: { langue?: Langue; profil?: NomProfil }): void {
    this.magasin.modifierUtilisateur(u.id, champs);
  }
}
