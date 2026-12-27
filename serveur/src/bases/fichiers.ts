/** Fichiers des bases SQLite : où ils sont, comment on les copie, comment on revient en arrière. */

import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Écritures annulables par base. */
const INSTANTANES_MAX = 5;

export class Fichiers {
  readonly racine: string;
  private readonly verrous = new Map<string, Promise<unknown>>();

  constructor(racine: string) {
    this.racine = racine;
  }

  async preparer(): Promise<void> {
    for (const d of ['exemple', 'bases', 'essais', 'instantanes', 'depots']) await fs.mkdir(path.join(this.racine, d), { recursive: true });
  }

  /** Les noms viennent toujours du serveur, jamais du visiteur ; on le vérifie quand même. */
  private nom(cle: string): string {
    if (!/^[\w-]{1,80}$/.test(cle)) throw new Error(`nom de fichier refusé : ${cle}`);
    return cle;
  }

  exemple(langue: string): string {
    return path.join(this.racine, 'exemple', `${this.nom(langue)}.sqlite`);
  }

  /** Copie personnelle de la base d'exemple, faite à la première écriture. */
  essai(cle: string): string {
    return path.join(this.racine, 'essais', `${this.nom(cle)}.sqlite`);
  }

  base(id: string): string {
    return path.join(this.racine, 'bases', `${this.nom(id)}.sqlite`);
  }

  depot(id: string): string {
    return path.join(this.racine, 'depots', this.nom(id));
  }

  /** Journal d'annulation de SQLite. S'il existe hors écriture, la dernière a été coupée. */
  journal(fichier: string): string {
    return `${fichier}-journal`;
  }

  /** Bases dont la dernière écriture a été coupée, par exemple par un arrêt du serveur. */
  async interrompues(): Promise<string[]> {
    const trouvees: string[] = [];
    for (const d of ['bases', 'essais']) {
      const dossier = path.join(this.racine, d);
      for (const nom of await fs.readdir(dossier).catch(() => [])) {
        if (nom.endsWith('.sqlite-journal')) trouvees.push(path.join(dossier, nom.slice(0, -'-journal'.length)));
      }
    }
    return trouvees;
  }

  private dossierInstantanes(fichier: string): string {
    return path.join(this.racine, 'instantanes', this.nom(path.basename(fichier, '.sqlite')));
  }

  async existe(fichier: string): Promise<boolean> {
    return fs.access(fichier).then(() => true, () => false);
  }

  async taille(fichier: string): Promise<number> {
    return (await fs.stat(fichier)).size;
  }

  copier(de: string, vers: string): Promise<void> {
    // Copie instantanée quand le système de fichiers sait la faire
    return fs.copyFile(de, vers, constants.COPYFILE_FICLONE);
  }

  /** Une seule écriture à la fois par base, dans l'ordre d'arrivée. */
  async exclusif<T>(fichier: string, faire: () => Promise<T>): Promise<T> {
    const avant = this.verrous.get(fichier) ?? Promise.resolve();
    const tour = avant.then(faire, faire);
    this.verrous.set(fichier, tour);
    try {
      return await tour;
    } finally {
      if (this.verrous.get(fichier) === tour) this.verrous.delete(fichier);
    }
  }

  private async instantanes(fichier: string): Promise<string[]> {
    const dossier = this.dossierInstantanes(fichier);
    const noms = await fs.readdir(dossier).catch(() => []);
    return noms.sort().map((n) => path.join(dossier, n));
  }

  async combienDInstantanes(fichier: string): Promise<number> {
    return (await this.instantanes(fichier)).length;
  }

  /** Garde l'état actuel avant une écriture. Renvoie de quoi l'oublier si rien n'a changé. */
  async photographier(fichier: string): Promise<{ oublier: () => Promise<void> }> {
    const dossier = this.dossierInstantanes(fichier);
    await fs.mkdir(dossier, { recursive: true });
    const photo = path.join(dossier, `${Date.now().toString().padStart(15, '0')}.sqlite`);
    await this.copier(fichier, photo);
    const toutes = await this.instantanes(fichier);
    for (const vieille of toutes.slice(0, -INSTANTANES_MAX)) await fs.rm(vieille, { force: true });
    return { oublier: () => fs.rm(photo, { force: true }) };
  }

  /** Revient à l'état d'avant la dernière écriture. */
  async revenir(fichier: string): Promise<boolean> {
    const derniere = (await this.instantanes(fichier)).at(-1);
    if (!derniere) return false;
    // Un journal resté là s'appliquerait à tort au fichier qu'on remet
    await fs.rm(this.journal(fichier), { force: true });
    await fs.rename(derniere, fichier);
    return true;
  }

  async supprimer(fichier: string): Promise<void> {
    await fs.rm(fichier, { force: true });
    await fs.rm(this.journal(fichier), { force: true });
    await fs.rm(this.dossierInstantanes(fichier), { recursive: true, force: true });
  }

  /** Efface les copies d'essai et les dépôts plus vieux que la durée donnée. */
  async nettoyer(age: number): Promise<number> {
    let effaces = 0;
    for (const d of ['essais', 'depots']) {
      const dossier = path.join(this.racine, d);
      for (const nom of await fs.readdir(dossier).catch(() => [])) {
        const f = path.join(dossier, nom);
        const infos = await fs.stat(f).catch(() => null);
        if (!infos || Date.now() - infos.mtimeMs < age) continue;
        if (nom.endsWith('.sqlite')) await this.supprimer(f);
        else await fs.rm(f, { force: true });
        effaces++;
      }
    }
    return effaces;
  }
}
