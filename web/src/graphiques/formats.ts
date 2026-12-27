/** Écriture des nombres, des dates et des catégories, dans la langue de l'interface. */

import { AUTRES, bordDe, estCycle, instantDe } from '@blocky-db/graphiques';
import type { Cycle, Format, FormatNombre, Pas, Periode, Sortie, Valeur } from '@blocky-db/graphiques';
import type { Langue } from '../etat/preferences.ts';
import type { Textes } from '../langue/fr.ts';

const formateurs = new Map<string, Intl.NumberFormat>();

/** Créer un format coûte cher, et un axe en demande des dizaines. */
function nombreEn(langue: Langue, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cle = langue + JSON.stringify(options);
  let f = formateurs.get(cle);
  if (!f) formateurs.set(cle, (f = new Intl.NumberFormat(langue, options)));
  return f;
}

/** Assez de décimales pour distinguer deux valeurs, sans en inventer. */
function decimalesDe(n: number, exact: boolean): Intl.NumberFormatOptions {
  if (Number.isInteger(n)) return { maximumFractionDigits: 0 };
  if (exact) return Math.abs(n) >= 1 ? { maximumFractionDigits: 6 } : { maximumSignificantDigits: 6 };
  const taille = Math.abs(n);
  return taille >= 1000 ? { maximumFractionDigits: 0 } : taille >= 100 ? { maximumFractionDigits: 1 } : taille >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 };
}

const UNITES = { fr: ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'], en: ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] };

function enOctets(n: number, langue: Langue, options: Intl.NumberFormatOptions): string {
  const rang = Math.min(5, Math.max(0, Math.floor(Math.log2(Math.abs(n) || 1) / 10)));
  return `${nombreEn(langue, options).format(n / 1024 ** rang)}\u00a0${UNITES[langue][rang]}`;
}

/** Durée donnée en secondes. */
function enDuree(n: number, langue: Langue): string {
  const s = Math.abs(n);
  const signe = n < 0 ? '−' : '';
  if (s < 60) return `${signe}${nombreEn(langue, { maximumFractionDigits: s < 10 ? 2 : 0 }).format(s)}\u00a0s`;
  const [j, h, m] = [Math.floor(s / 86_400), Math.floor(s / 3600), Math.floor(s / 60)];
  if (j >= 2) return `${signe}${j}\u00a0${langue === 'fr' ? 'j' : 'd'} ${h % 24}\u00a0h`;
  return h ? `${signe}${h}\u00a0h ${String(m % 60).padStart(2, '0')}` : `${signe}${m}\u00a0min ${String(Math.round(s % 60)).padStart(2, '0')}`;
}

interface OptionsNombre {
  /** Sur un axe, un grand nombre s'abrège : 12 k. */
  court?: boolean;
  /** Dans une infobulle, aucune décimale utile ne se perd. */
  exact?: boolean;
}

export function ecrireNombre(n: number, f: FormatNombre | undefined, langue: Langue, { court = false, exact = false }: OptionsNombre = {}): string {
  const { style = 'auto', decimales, devise = 'EUR', avant = '', apres = '' } = f ?? {};
  const fixe = decimales === undefined ? null : { minimumFractionDigits: decimales, maximumFractionDigits: decimales };
  const abrege: Intl.NumberFormatOptions = court && Math.abs(n) >= 10_000 ? { notation: 'compact', maximumFractionDigits: 1 } : {};
  const ecrire = (o: Intl.NumberFormatOptions) => nombreEn(langue, o).format(n);
  let texte: string;
  switch (style) {
    case 'entier': texte = ecrire({ ...abrege, maximumFractionDigits: abrege.notation ? 1 : 0 }); break;
    case 'compact': texte = ecrire({ notation: 'compact', ...(fixe ?? { maximumFractionDigits: 1 }) }); break;
    case 'pourcent': texte = ecrire({ style: 'percent', ...(fixe ?? { maximumFractionDigits: exact ? 2 : 1 }) }); break;
    case 'monnaie': texte = ecrire({ style: 'currency', currency: devise, currencyDisplay: 'narrowSymbol', ...abrege, ...(abrege.notation ? {} : (fixe ?? (Number.isInteger(n) ? { maximumFractionDigits: 0 } : {}))) }); break;
    case 'octets': texte = enOctets(n, langue, fixe ?? { maximumFractionDigits: 1 }); break;
    case 'duree': texte = enDuree(n, langue); break;
    default: texte = ecrire({ ...abrege, ...(abrege.notation ? {} : (fixe ?? decimalesDe(n, exact))) });
  }
  return avant + texte + apres;
}

// ------------------------------------------------------------------ dates

const dates = new Map<string, Intl.DateTimeFormat>();
function dateEn(langue: Langue, options: Intl.DateTimeFormatOptions, t: number): string {
  const cle = langue + JSON.stringify(options);
  let f = dates.get(cle);
  // Les heures sont celles de la base : le fuseau du visiteur n'a rien à y changer
  if (!f) dates.set(cle, (f = new Intl.DateTimeFormat(langue, { ...options, timeZone: 'UTC' })));
  return f.format(t);
}

const HEURE: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

/** Date complète, pour une infobulle ou une liste. */
export function ecrireDate(t: number, pas: Pas | undefined, forme: Sortie['forme'], langue: Langue, style: Format['dates'] = 'auto'): string {
  const iso = new Date(t).toISOString();
  if (pas === 'annee') return iso.slice(0, 4);
  if (style === 'iso') return pas === 'mois' || forme === 'mois' ? iso.slice(0, 7) : forme === 'instant' ? iso.slice(0, 16).replace('T', ' ') : iso.slice(0, 10);
  const mois = style === 'longues' ? 'long' : 'short';
  if (pas === 'trimestre') return `${langue === 'fr' ? 'T' : 'Q'}${Math.floor(new Date(t).getUTCMonth() / 3) + 1} ${iso.slice(0, 4)}`;
  if (pas === 'mois' || (!pas && forme === 'mois')) return dateEn(langue, { month: mois, year: 'numeric' }, t);
  if (forme === 'instant') return dateEn(langue, style === 'courtes' ? { day: '2-digit', month: '2-digit', year: '2-digit', ...HEURE } : { day: 'numeric', month: mois, year: 'numeric', ...HEURE }, t);
  return dateEn(langue, style === 'courtes' ? { day: '2-digit', month: '2-digit', year: '2-digit' } : { day: 'numeric', month: mois, year: 'numeric' }, t);
}

/** Repère d'un axe de temps : l'unité qui vient de changer, et l'année quand elle commence. */
export function ecrireRepere(t: number, langue: Langue): string {
  const d = new Date(t);
  if (d.getUTCHours() || d.getUTCMinutes()) return dateEn(langue, HEURE, t);
  if (d.getUTCDate() !== 1) return dateEn(langue, { day: 'numeric', month: 'short' }, t);
  return d.getUTCMonth() ? dateEn(langue, { month: 'short' }, t) : String(d.getUTCFullYear());
}

/** Rythmes possibles des repères d'un axe, du plus serré au plus large. Ils tombent toujours juste : janvier, minuit, une année ronde. */
const RYTHMES: Record<Periode, ((d: Date) => boolean)[]> = {
  annee: [1, 2, 5, 10, 20, 50, 100].map((n) => (d) => d.getUTCFullYear() % n === 0),
  trimestre: [(d) => d.getUTCMonth() >= 0, (d) => d.getUTCMonth() % 6 === 0, ...[1, 2, 5, 10].map((n) => (d: Date) => d.getUTCMonth() === 0 && d.getUTCFullYear() % n === 0)],
  mois: [...[1, 2, 3, 4, 6].map((n) => (d: Date) => d.getUTCMonth() % n === 0), ...[1, 2, 5, 10].map((n) => (d: Date) => d.getUTCMonth() === 0 && d.getUTCFullYear() % n === 0)],
  semaine: [() => true, (d) => Math.floor(d.getTime() / 604_800_000) % 2 === 0, ...[1, 2, 3, 6, 12].map((n) => (d: Date) => d.getUTCDate() <= 7 && d.getUTCMonth() % n === 0)],
  jour: [() => true, (d) => d.getUTCDate() % 2 === 1 && d.getUTCDate() < 31, (d) => [1, 6, 11, 16, 21, 26].includes(d.getUTCDate()), (d) => [1, 11, 21].includes(d.getUTCDate()), (d) => [1, 16].includes(d.getUTCDate()), ...[1, 2, 3, 6, 12].map((n) => (d: Date) => d.getUTCDate() === 1 && d.getUTCMonth() % n === 0)],
  heure: [...[1, 2, 3, 6, 12, 24].map((n) => (d: Date) => d.getUTCHours() % n === 0), ...[2, 5, 10].map((n) => (d: Date) => d.getUTCHours() === 0 && Math.floor(d.getTime() / 86_400_000) % n === 0)],
  minute: [...[1, 2, 5, 10, 15, 30].map((n) => (d: Date) => d.getUTCMinutes() % n === 0), ...[1, 2, 3, 6, 12].map((n) => (d: Date) => d.getUTCMinutes() === 0 && d.getUTCHours() % n === 0)],
};

/**
 * Étiquettes d'une suite de périodes, au plus `max`. L'année, ou le jour quand on
 * compte en heures, ne s'écrit dessous qu'à son premier repère.
 */
export function ecrirePeriodes(instants: readonly (number | null)[], pas: Periode, max: number, langue: Langue): Map<number, string> {
  const dates2 = instants.map((t, k) => ({ d: t === null ? null : new Date(t), k })).filter((x): x is { d: Date; k: number } => x.d !== null);
  const rythme = RYTHMES[pas].find((r) => dates2.filter(({ d }) => r(d)).length <= Math.max(1, max)) ?? RYTHMES[pas].at(-1)!;
  let gardes = dates2.filter(({ d }) => rythme(d));
  if (gardes.length === 0) gardes = dates2.slice(0, 1);
  let dessous = '';
  return new Map(gardes.map(({ d, k }) => {
    const t = d.getTime();
    const court = pas === 'heure' || pas === 'minute';
    const haut = pas === 'annee' ? '' : pas === 'trimestre' ? `${langue === 'fr' ? 'T' : 'Q'}${Math.floor(d.getUTCMonth() / 3) + 1}`
      : pas === 'mois' ? dateEn(langue, { month: 'short' }, t) : court ? dateEn(langue, HEURE, t) : dateEn(langue, { day: 'numeric', month: 'short' }, t);
    const bas = court ? dateEn(langue, { day: 'numeric', month: 'short' }, t) : String(d.getUTCFullYear());
    if (pas === 'annee') return [k, bas];
    const change = bas !== dessous;
    dessous = bas;
    return [k, change ? `${haut}\n${bas}` : haut];
  }));
}

/** Nom d'un mois ou d'un jour qui revient. Le 1er janvier 2024 était un lundi. */
export function ecrireCycle(position: number, cycle: Cycle, langue: Langue, court = false): string {
  const taille = court ? 'short' : 'long';
  if (cycle === 'mois_annee') return dateEn(langue, { month: taille }, Date.UTC(2024, position - 1, 1));
  if (cycle === 'jour_semaine') return dateEn(langue, { weekday: taille }, Date.UTC(2024, 0, position));
  return langue === 'fr' ? `${position}\u00a0h` : `${String(position).padStart(2, '0')}:00`;
}

// ------------------------------------------------------------------ catégories

export interface Ecriture {
  langue: Langue;
  textes: Textes;
  dates?: Format['dates'];
}

/** Une catégorie telle qu'on la lit : une période, un nom, ou l'absence de valeur. */
export function ecrireCategorie(v: Valeur | undefined, s: Sortie | undefined, { langue, textes, dates: style }: Ecriture): string {
  const t = textes.graphiques;
  if (v === null || v === undefined || v === '') return t.vide;
  if (v === AUTRES) return t.autres;
  const { pas, tranche } = s?.champ ?? {};
  if (typeof v === 'number') {
    if (estCycle(pas)) return ecrireCycle(v, pas, langue);
    const ecrire = (n: number) => nombreEn(langue, { maximumFractionDigits: 6, useGrouping: Math.abs(n) >= 10_000 }).format(n);
    return tranche ? t.tranche(ecrire(bordDe(Math.round(v / tranche), tranche)), ecrire(bordDe(Math.round(v / tranche) + 1, tranche))) : ecrire(v);
  }
  if (typeof v === 'boolean') return v ? t.oui : t.non;
  if (s?.genre === 'date') {
    const instant = instantDe(v);
    if (instant !== null) return ecrireDate(instant, pas, s.forme, langue, style);
  }
  return v;
}

/** Nom d'une dimension ou d'une mesure, tel qu'une légende le montre. */
export function nomDeSortie({ champ, calcul }: Pick<Sortie, 'champ' | 'calcul'>, textes: Textes): string {
  if (champ.nom) return champ.nom;
  if (champ.colonne === '*') return textes.graphiques.lignes;
  return calcul ? textes.graphiques.calculDe[calcul]!(champ.colonne) : champ.colonne;
}
