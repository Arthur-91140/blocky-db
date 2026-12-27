/** Clés des fournisseurs d'IA : à chacun la sienne, jamais montrée une fois donnée. */

import { Refus } from '../commun/refus.ts';
import type { Magasin, Utilisateur } from '../comptes/magasin.ts';
import type { Coffre } from '../comptes/secrets.ts';
import { appelerDehors, lireAdresse } from './adresse.ts';
import { listerLesModeles } from './fournisseurs.ts';
import type { AccesIa, Appeler, Modele, NomFournisseur } from './types.ts';

/** Ce que l'interface sait d'une clé : jamais la clé elle-même. */
export interface ClePubliee {
  fournisseur: NomFournisseur;
  adresse: string | null;
  /** Gardée dans le compte, chiffrée. */
  enregistree: boolean;
}

const PATIENCE = 20_000;
/** Une clé non enregistrée est oubliée après ce temps sans servir. */
const OUBLI = 24 * 3_600_000;

const contexte = (u: Utilisateur, f: string) => `ia:${u.id}:${f}`;

export class ClesIa {
  private readonly magasin: Magasin;
  private readonly coffre: Coffre;
  private readonly appeler: Appeler | undefined;
  /** Clés tapées pendant une session, gardées en mémoire seulement. */
  private readonly retenues = new Map<string, AccesIa & { utilisateur: string; session: string; quand: number }>();

  /** `appeler` remplace le réseau, pour les tests. */
  constructor(magasin: Magasin, coffre: Coffre, appeler?: Appeler) {
    this.magasin = magasin;
    this.coffre = coffre;
    this.appeler = appeler;
  }

  /** Une adresse choisie par l'utilisateur passe par un appel qui n'atteint qu'Internet. */
  appelPour({ fournisseur }: AccesIa): Appeler {
    return this.appeler ?? (fournisseur === 'autre' ? (appelerDehors as Appeler) : fetch);
  }

  lister(u: Utilisateur, session: string): ClePubliee[] {
    const gardees = this.magasin.clesIaDe(u.id).map((c) => ({ fournisseur: c.fournisseur as NomFournisseur, adresse: c.adresse, enregistree: true }));
    const tapees = [...this.retenues.values()].filter((r) => r.session === session).map(({ fournisseur, adresse }) => ({ fournisseur, adresse, enregistree: false }));
    return [...gardees, ...tapees];
  }

  acces(u: Utilisateur, session: string, fournisseur: NomFournisseur): AccesIa {
    const retenue = this.retenues.get(`${session}:${fournisseur}`);
    if (retenue) {
      retenue.quand = Date.now();
      return retenue;
    }
    const gardee = this.magasin.clesIaDe(u.id).find((c) => c.fournisseur === fournisseur);
    const cle = gardee && this.coffre.ouvrir(gardee.secret, contexte(u, fournisseur));
    if (!cle) throw new Refus(409, 'ia_cle_requise', { fournisseur });
    return { fournisseur, cle, adresse: gardee.adresse };
  }

  modeles(acces: AccesIa): Promise<Modele[]> {
    const arret = AbortSignal.timeout(PATIENCE);
    return listerLesModeles(acces, arret, this.appelPour(acces)).catch((e: unknown) => {
      if (arret.aborted) throw new Refus(503, 'ia_indisponible');
      throw e;
    });
  }

  /** Essaie la clé en demandant la liste des modèles, puis la retient à la place de la précédente. */
  async poser(u: Utilisateur, session: string, fournisseur: NomFournisseur, cle: string, adresse: string | undefined, enregistrer: boolean): Promise<Modele[]> {
    if (fournisseur === 'autre' && !adresse) throw new Refus(422, 'ia_adresse', { complement: 'illisible' });
    const acces: AccesIa = { fournisseur, cle, adresse: fournisseur === 'autre' ? lireAdresse(adresse!) : null };
    const modeles = await this.modeles(acces);
    this.retirer(u, fournisseur);
    if (enregistrer) this.magasin.garderCleIa(u.id, { fournisseur, adresse: acces.adresse, secret: this.coffre.fermer(cle, contexte(u, fournisseur)) });
    else this.retenues.set(`${session}:${fournisseur}`, { ...acces, utilisateur: u.id, session, quand: Date.now() });
    return modeles;
  }

  retirer(u: Utilisateur, fournisseur: NomFournisseur): void {
    this.magasin.oublierCleIa(u.id, fournisseur);
    this.oublier((r) => r.utilisateur === u.id && r.fournisseur === fournisseur);
  }

  /** À la déconnexion, les clés tapées pendant la session disparaissent. */
  oublierSession(session: string): void {
    this.oublier((r) => r.session === session);
  }

  oublierCompte(u: Utilisateur): void {
    this.oublier((r) => r.utilisateur === u.id);
  }

  nettoyer(): void {
    this.oublier((r) => Date.now() - r.quand > OUBLI);
  }

  private oublier(viser: (r: { utilisateur: string; session: string; fournisseur: string; quand: number }) => boolean): void {
    for (const [k, r] of this.retenues) if (viser(r)) this.retenues.delete(k);
  }
}
