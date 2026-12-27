/**
 * Les requêtes ouvertes, et l'arbre de celle qu'on regarde.
 *
 * Les blocs, le wireframe et l'éditeur de code modifient tous le même document.
 * Chacun signe ses changements (`origine`) : une vue ne se redessine que pour
 * les changements des autres.
 */

import { ErreurSql, ecrire, lire } from '@blocky-db/sql';
import type { Dialecte, Instruction } from '@blocky-db/sql';
import type { OngletGarde } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ecrireLocal, lireLocal, oublierLocal } from './preferences.ts';

export type Origine = 'sql' | 'blocs' | 'wireframe' | 'histoire' | 'ouverture';

/** `nom` reste vide tant que la requête n'en a pas. `places` suit le wireframe, par étape. */
export type Onglet = OngletGarde;

/** Dernière lecture réussie. Tant que le texte est incomplet, elle reste affichée. */
export interface Lu {
  instructions: Instruction[];
  erreur: ErreurSql | null;
}

/** Requête proposée à la première ouverture d'une base. */
export interface Depart {
  nom: string;
  sql: string;
  places?: Onglet['places'];
}

interface Documents {
  /** Base à laquelle ces requêtes appartiennent. */
  cle: string;
  dialecte: Dialecte;
  onglets: Onglet[];
  actif: string;
  /** Version du compte dont ces onglets viennent, et s'ils ont changé depuis. */
  vu: number;
  change: boolean;
  /** Requête venue d'un lien : rien ne s'y modifie, rien ne s'en garde. */
  lecture: boolean;
  lu: Lu;
  version: number;
  origine: Origine;
  /** Chemin du nœud choisi, commun aux trois vues. */
  choisi: { chemin: string; par: Origine } | null;

  ouvrir: (cle: string, dialecte: Dialecte, defaut: Depart[], lecture?: boolean) => void;
  taper: (sql: string) => void;
  poser: (instructions: Instruction[], origine: 'blocs' | 'wireframe') => void;
  formater: () => void;
  /** Remplace toute la requête en cours. On peut revenir en arrière. */
  remplacer: (sql: string) => void;
  revenir: () => void;
  retablir: () => void;
  choisir: (chemin: string | null, par: Origine) => void;
  accepter: (sql: string) => void;

  activer: (id: string) => void;
  ajouter: (nom?: string, sql?: string, places?: Onglet['places']) => void;
  fermer: (id: string) => void;
  renommer: (id: string, nom: string) => void;
  placer: (places: Onglet['places']) => void;
  /** Reprend les onglets gardés dans le compte. */
  recevoir: (onglets: Onglet[], vu: number, change: boolean) => void;
  /** Note que le compte a bien reçu ces onglets. */
  accuser: (envoyes: Onglet[], vu: number) => void;
}

const nouvelOnglet = (nom = '', sql = '', places: Onglet['places'] = {}): Onglet => ({ id: crypto.randomUUID(), nom, sql, places, quand: 0 });

function lireTexte(sql: string, dialecte: Dialecte, avant: Instruction[], tolerant = false): Lu {
  try {
    return { instructions: lire(sql, { dialecte, tolerant }), erreur: null };
  } catch (e) {
    if (!(e instanceof ErreurSql)) throw e;
    return { instructions: avant, erreur: e };
  }
}

// ------------------------------------------------------------------ historique

interface Histoire {
  passe: string[];
  futur: string[];
  quand: number;
  origine: Origine | null;
}

/** Des frappes rapprochées comptent pour une seule étape. */
const PAUSE = 900;
const ETAPES_MAX = 200;
const histoires = new Map<string, Histoire>();

function histoireDe(id: string): Histoire {
  let h = histoires.get(id);
  if (!h) histoires.set(id, (h = { passe: [], futur: [], quand: 0, origine: null }));
  return h;
}

function noter(id: string, sql: string, origine: Origine): void {
  const h = histoireDe(id);
  const suite = h.origine === origine && Date.now() - h.quand < PAUSE && h.passe.length > 0;
  if (!suite) h.passe.push(sql);
  if (h.passe.length > ETAPES_MAX) h.passe.shift();
  h.futur = [];
  h.quand = Date.now();
  h.origine = origine;
}

// ------------------------------------------------------------------ stockage

let minuterie: ReturnType<typeof setTimeout> | undefined;

interface Garde {
  onglets: Onglet[];
  actif: string;
  vu: number;
  change: boolean;
}

/** Vide le navigateur de toutes les requêtes, et n'y écrit plus rien jusqu'au prochain chargement. */
export function toutOublier(): void {
  clearTimeout(minuterie);
  ferme = true;
  oublierLocal('requetes:');
  oublierLocal('ia:');
}
let ferme = false;

function garder({ cle, onglets, actif, vu, change, lecture }: Documents): void {
  clearTimeout(minuterie);
  if (ferme || lecture) return;
  minuterie = setTimeout(() => ecrireLocal(`requetes:${cle}`, JSON.stringify({ onglets, actif, vu, change } satisfies Garde)), 250);
}

function gardes(cle: string): Garde | null {
  try {
    const lu = JSON.parse(lireLocal(`requetes:${cle}`) ?? 'null') as Partial<Garde> | null;
    if (!Array.isArray(lu?.onglets) || lu.onglets.length === 0) return null;
    const onglets = lu.onglets.map((o) => ({ ...nouvelOnglet(), ...o }));
    return { onglets, actif: onglets.some((o) => o.id === lu.actif) ? lu.actif! : onglets[0]!.id, vu: lu.vu ?? 0, change: lu.change ?? false };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ état

export const useDocuments = create<Documents>((set, get) => {
  const enCours = () => get().onglets.find((o) => o.id === get().actif)!;
  /** Les onglets, avec celui-ci modifié à l'instant. */
  const avec = (id: string, c: Partial<Onglet>) => ({ onglets: get().onglets.map((o) => (o.id === id ? { ...o, ...c, quand: Date.now() } : o)), change: true });

  /** Applique un nouveau texte à la requête en cours. */
  const appliquer = (sql: string, origine: Origine, lu: Lu, choisi: Documents['choisi'] = get().choisi) => {
    set({ ...avec(get().actif, { sql }), lu, origine, version: get().version + 1, choisi });
    garder(get());
  };

  const montrer = (id: string) => {
    const { onglets, dialecte, version } = get();
    const o = onglets.find((x) => x.id === id) ?? onglets[0]!;
    set({ actif: o.id, lu: lireTexte(o.sql, dialecte, []), version: version + 1, origine: 'ouverture', choisi: null });
    garder(get());
  };

  const remonter = (sens: 'passe' | 'futur') => {
    const o = enCours();
    const h = histoireDe(o.id);
    const sql = h[sens].pop();
    if (sql === undefined) return;
    h[sens === 'passe' ? 'futur' : 'passe'].push(o.sql);
    h.origine = null;
    appliquer(sql, 'histoire', lireTexte(sql, get().dialecte, get().lu.instructions), null);
  };

  const vide = nouvelOnglet();
  return {
    cle: '',
    dialecte: 'sqlite',
    onglets: [vide],
    actif: vide.id,
    vu: 0,
    change: false,
    lecture: false,
    lu: { instructions: [], erreur: null },
    version: 0,
    origine: 'ouverture',
    choisi: null,

    ouvrir: (cle, dialecte, defaut, lecture = false) => {
      if (get().cle === cle && get().dialecte === dialecte) return;
      const lus = lecture ? null : gardes(cle);
      const depart: Depart[] = defaut.length ? defaut : [{ nom: '', sql: '' }];
      const onglets = lus?.onglets ?? depart.map((d) => nouvelOnglet(d.nom, d.sql, d.places));
      set({ cle, dialecte, onglets, actif: lus?.actif ?? onglets[0]!.id, vu: lus?.vu ?? 0, change: lus?.change ?? false, lecture });
      montrer(get().actif);
    },

    taper: (sql) => {
      if (get().lecture) return;
      const o = enCours();
      if (sql === o.sql) return;
      noter(o.id, o.sql, 'sql');
      appliquer(sql, 'sql', lireTexte(sql, get().dialecte, get().lu.instructions));
    },

    poser: (instructions, origine) => {
      if (get().lecture) return;
      const o = enCours();
      const sql = ecrire(instructions, get().dialecte);
      const lu = { instructions, erreur: null };
      if (sql === o.sql) {
        set({ lu, origine, version: get().version + 1 });
        return;
      }
      noter(o.id, o.sql, origine);
      appliquer(sql, origine, lu);
    },

    formater: () => {
      const { lu, dialecte, lecture } = get();
      const o = enCours();
      if (lecture || lu.erreur || lu.instructions.length === 0) return;
      const instructions = lire(o.sql, { dialecte, tolerant: true });
      const sql = ecrire(instructions, dialecte);
      if (sql === o.sql) return;
      noter(o.id, o.sql, 'histoire');
      appliquer(sql, 'histoire', { instructions, erreur: null }, null);
    },

    remplacer: (sql) => {
      const { lu, dialecte, lecture } = get();
      const o = enCours();
      if (lecture || sql === o.sql) return;
      noter(o.id, o.sql, 'histoire');
      appliquer(sql, 'histoire', lireTexte(sql, dialecte, lu.instructions, true), null);
    },

    revenir: () => remonter('passe'),
    retablir: () => remonter('futur'),

    choisir: (chemin, par) => {
      const { choisi } = get();
      if ((choisi?.chemin ?? null) === chemin) return;
      set({ choisi: chemin === null ? null : { chemin, par } });
    },

    // Le moteur a confirmé que ce texte est valable : on isole ce qu'on n'a pas su lire
    accepter: (sql) => {
      if (enCours().sql !== sql) return;
      const lu = lireTexte(sql, get().dialecte, get().lu.instructions, true);
      if (!lu.erreur) set({ lu, origine: 'sql', version: get().version + 1 });
    },

    activer: (id) => {
      if (id !== get().actif) montrer(id);
    },

    ajouter: (nom = '', sql = '', places = {}) => {
      if (get().lecture) return;
      const o = { ...nouvelOnglet(nom, sql, places), quand: sql ? Date.now() : 0 };
      set({ onglets: [...get().onglets, o], change: true });
      montrer(o.id);
    },

    fermer: (id) => {
      const { onglets, actif } = get();
      const rang = onglets.findIndex((o) => o.id === id);
      const reste = onglets.filter((o) => o.id !== id);
      histoires.delete(id);
      if (reste.length === 0) reste.push(nouvelOnglet());
      set({ onglets: reste, change: true });
      if (id === actif) montrer(reste[Math.min(rang, reste.length - 1)]!.id);
      else garder(get());
    },

    renommer: (id, nom) => {
      if (nom.trim() === get().onglets.find((o) => o.id === id)?.nom) return;
      set(avec(id, { nom: nom.trim() }));
      garder(get());
    },

    placer: (places) => {
      if (get().lecture) return;
      set(avec(get().actif, { places }));
      garder(get());
    },

    recevoir: (recus, vu, change) => {
      const { actif } = get();
      const avant = enCours().sql;
      const onglets = recus.length ? recus : [nouvelOnglet()];
      set({ onglets, vu, change });
      const apres = onglets.find((o) => o.id === actif);
      // Rien ne bouge à l'écran si la requête affichée est la même
      if (apres?.sql === avant) garder(get());
      else montrer(apres ? actif : onglets[0]!.id);
    },

    accuser: (envoyes, vu) => {
      set({ vu, change: get().onglets !== envoyes });
      garder(get());
    },
  };
});

/** Nom de la requête en cours, sous une forme sûre pour un fichier. */
export function nomDeFichier(): string {
  const { onglets, actif } = useDocuments.getState();
  const nom = onglets.find((o) => o.id === actif)?.nom ?? '';
  return (nom || 'requete').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase();
}

export const useOnglet = (): Onglet => useDocuments((d) => d.onglets.find((o) => o.id === d.actif)!);
export const peutRevenir = (id: string): boolean => (histoires.get(id)?.passe.length ?? 0) > 0;
export const peutRetablir = (id: string): boolean => (histoires.get(id)?.futur.length ?? 0) > 0;
