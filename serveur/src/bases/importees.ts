/** Bases importées par les comptes : dépôt, vérification, création et suppression. */

import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Refus } from '../commun/refus.ts';
import type { BaseImportee, Magasin, Utilisateur } from '../comptes/magasin.ts';
import type { Feuille, FichierTableau, FormatTableau, TableACreer } from '../import/tableaux.ts';
import { PROFILS } from '../reglages.ts';
import type { Ateliers } from '../sqlite/ateliers.ts';
import type { Fichiers } from './fichiers.ts';
import type { MoteurSqlite } from './sqlite.ts';

/** Créer une base prend plus de temps qu'une requête : la durée choisie dans le profil ne s'y applique pas. */
const PATIENCE = 60_000;
/** Durée pendant laquelle un tableau déposé attend qu'on confirme ses colonnes. */
const ATTENTE = 3_600_000;

const GENRES: Record<string, 'sqlite' | 'sql' | FormatTableau> = {
  '.sqlite': 'sqlite', '.sqlite3': 'sqlite', '.db': 'sqlite', '.db3': 'sqlite', '.sql': 'sql', '.csv': 'csv', '.tsv': 'csv', '.txt': 'csv', '.xlsx': 'xlsx',
};

export type Depot =
  | { genre: 'base'; base: BaseImportee }
  /** Un tableau attend qu'on confirme ses colonnes avant d'être versé. */
  | { genre: 'tableau'; depot: string; feuilles: Feuille[] };

export class Importees {
  private readonly magasin: Magasin;
  private readonly fichiers: Fichiers;
  private readonly ateliers: Ateliers;
  private readonly sqlite: MoteurSqlite;
  private readonly placeMax: number;
  /** Tableau en attente de confirmation, un seul par compte. */
  private readonly attentes = new Map<string, { id: string; tableau: FichierTableau; quand: number }>();

  constructor(magasin: Magasin, fichiers: Fichiers, ateliers: Ateliers, sqlite: MoteurSqlite, placeMax: number) {
    this.magasin = magasin;
    this.fichiers = fichiers;
    this.ateliers = ateliers;
    this.sqlite = sqlite;
    this.placeMax = placeMax;
  }

  private async verifierPlace(u: Utilisateur): Promise<void> {
    const { bases, octets } = PROFILS[u.profil];
    if (this.magasin.basesDe(u.id).length >= bases) throw new Refus(409, 'trop_de_bases', { max: bases });
    if (this.magasin.poidsTotal() + octets > this.placeMax) throw new Refus(507, 'serveur_plein');
  }

  /** Reçoit un fichier. Une base ou un script devient une base ; un tableau est d'abord décrit. */
  async deposer(u: Utilisateur, nomFichier: string, flux: Readable & { truncated?: boolean }, langue: 'fr' | 'en'): Promise<Depot> {
    const id = randomUUID();
    const depot = this.fichiers.depot(id);
    const { octets } = PROFILS[u.profil];
    let garder = false;
    try {
      const genre = GENRES[path.extname(nomFichier).toLowerCase()];
      if (!genre) throw new Refus(415, 'format_inconnu');
      if (genre === 'sqlite' || genre === 'sql') await this.verifierPlace(u);
      await this.fichiers.verifierLaPlace(2 * octets);
      await this.oublierLAttente(u.id);
      await pipeline(flux, createWriteStream(depot));
      if (flux.truncated) throw new Refus(413, 'trop_volumineux', { max: octets });

      if (genre === 'csv' || genre === 'xlsx') {
        const tableau: FichierTableau = { depot, format: genre, nom: nomFichier };
        const { feuilles } = await this.ateliers.lancer({ action: 'decrire', tableau, langue }, PATIENCE, u.id);
        this.attentes.set(u.id, { id, tableau, quand: Date.now() });
        garder = true;
        return { genre: 'tableau', depot: id, feuilles };
      }
      const base = await this.creer(u, path.basename(nomFichier, path.extname(nomFichier)), async (fichier) => {
        if (genre === 'sql') await this.ateliers.lancer({ action: 'script', fichier, script: depot, tailleMax: octets }, PATIENCE, u.id);
        else {
          await this.fichiers.copier(depot, fichier);
          await this.ateliers.lancer({ action: 'verifier', fichier }, PATIENCE, u.id);
        }
      });
      return { genre: 'base', base };
    } finally {
      // Un envoi refusé en route doit quand même être lu jusqu'au bout, sinon la réponse se perd
      flux.resume();
      if (!garder) await this.fichiers.supprimerDepot(id);
    }
  }

  /** Verse un tableau déposé : dans une nouvelle base, ou dans celle qu'on indique. */
  async verser(u: Utilisateur, depot: string, tables: TableACreer[], vers: { base: string } | { nom: string }): Promise<BaseImportee> {
    const attente = this.attentes.get(u.id);
    if (attente?.id !== depot) throw new Refus(410, 'depot_perime');
    const dans = (fichier: string) =>
      this.ateliers.lancer({ action: 'verser', fichier, tableau: attente.tableau, tables, tailleMax: PROFILS[u.profil].octets }, PATIENCE, u.id);
    let base: BaseImportee;
    if ('base' in vers) {
      const connue = this.magasin.base(vers.base, u.id);
      if (!connue) throw new Refus(404, 'source_inconnue');
      const fichier = this.fichiers.base(connue.id);
      await this.sqlite.ecrire(fichier, () => dans(fichier));
      base = await this.peser(connue);
    } else {
      await this.verifierPlace(u);
      base = await this.creer(u, vers.nom, dans);
    }
    await this.oublierLAttente(u.id);
    return base;
  }

  private async creer(u: Utilisateur, nom: string, remplir: (fichier: string) => Promise<unknown>): Promise<BaseImportee> {
    const id = randomUUID();
    const fichier = this.fichiers.base(id);
    const { octets: max } = PROFILS[u.profil];
    try {
      await remplir(fichier);
      const octets = await this.fichiers.taille(fichier);
      if (octets > max) throw new Refus(413, 'trop_volumineux', { max });
      this.magasin.noterBase(id, u.id, this.nomLibre(u, nom.trim().slice(0, 80) || 'base'), octets);
    } catch (e) {
      await this.fichiers.supprimer(fichier);
      throw e;
    }
    return this.magasin.base(id, u.id)!;
  }

  /** Deux bases d'un même compte n'ont pas le même nom au départ. */
  private nomLibre(u: Utilisateur, nom: string): string {
    const pris = new Set(this.magasin.basesDe(u.id).map((b) => b.nom.toLowerCase()));
    let essai = nom;
    for (let k = 2; pris.has(essai.toLowerCase()); k++) essai = `${nom} ${k}`;
    return essai;
  }

  /** Relève la taille d'une base après une écriture. */
  async peser(b: BaseImportee): Promise<BaseImportee> {
    const octets = await this.fichiers.taille(this.fichiers.base(b.id));
    if (octets !== b.octets) this.magasin.peserBase(b.id, octets);
    return { ...b, octets };
  }

  renommer(u: Utilisateur, id: string, nom: string): void {
    if (!this.magasin.base(id, u.id)) throw new Refus(404, 'source_inconnue');
    this.magasin.renommerBase(id, nom.trim());
  }

  async supprimer(u: Utilisateur, id: string): Promise<void> {
    if (!this.magasin.base(id, u.id)) throw new Refus(404, 'source_inconnue');
    this.magasin.oublierBase(id);
    this.magasin.oublierClasseur(u.id, `base:${id}`);
    await this.fichiers.supprimer(this.fichiers.base(id));
  }

  /** Efface tout ce qu'un compte a déposé, avant sa suppression. */
  async toutSupprimer(u: Utilisateur): Promise<void> {
    await this.oublierLAttente(u.id);
    for (const b of this.magasin.basesDe(u.id)) await this.supprimer(u, b.id);
  }

  private async oublierLAttente(utilisateur: string): Promise<void> {
    const attente = this.attentes.get(utilisateur);
    if (!attente) return;
    this.attentes.delete(utilisateur);
    await this.fichiers.supprimerDepot(attente.id);
  }

  async nettoyer(): Promise<void> {
    for (const [utilisateur, { quand }] of this.attentes) if (Date.now() - quand > ATTENTE) await this.oublierLAttente(utilisateur);
  }
}
