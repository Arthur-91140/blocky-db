/**
 * Dates des bases, sans fuseau : une heure s'affiche telle que la base l'écrit.
 * Les instants sont des millisecondes, comptées comme si tout était en temps universel.
 */

import type { Cycle, Pas, Periode } from './description.ts';
import { PERIODES, estCycle } from './description.ts';

const ISO = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?)?(?:\s?(?:Z|[+-]\d{2}(?::?\d{2})?))?$/;

/** Précision d'une date écrite : `2026-01`, `2026-01-31` ou `2026-01-31 18:05`. */
export type Forme = 'mois' | 'jour' | 'instant';

export function formeDe(texte: string): Forme | null {
  const m = ISO.exec(texte);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3] ?? 1) < 1 || Number(m[3] ?? 1) > 31 || Number(m[4] ?? 0) > 24) return null;
  return m[4] !== undefined ? 'instant' : m[3] !== undefined ? 'jour' : 'mois';
}

export function instantDe(texte: string): number | null {
  const m = ISO.exec(texte);
  if (!m || !formeDe(texte)) return null;
  const [, a, mo, j, h, mi, s, f] = m;
  const t = Date.UTC(2000, Number(mo) - 1, Number(j ?? 1), Number(h ?? 0), Number(mi ?? 0), Number(s ?? 0), f ? Number(`0.${f}`) * 1000 : 0);
  // Date.UTC prend les années 0 à 99 pour 1900 à 1999
  const d = new Date(t);
  d.setUTCFullYear(Number(a) + d.getUTCFullYear() - 2000);
  return d.getTime();
}

const deux = (n: number) => String(n).padStart(2, '0');

/** Écrit un instant comme le font les bases : le jour seul, ou le jour et l'heure. */
export function ecrireInstant(t: number, forme: Forme): string {
  const d = new Date(t);
  const mois = `${String(d.getUTCFullYear()).padStart(4, '0')}-${deux(d.getUTCMonth() + 1)}`;
  if (forme === 'mois') return mois;
  const jour = `${mois}-${deux(d.getUTCDate())}`;
  return forme === 'jour' ? jour : `${jour} ${deux(d.getUTCHours())}:${deux(d.getUTCMinutes())}`;
}

export const formeDuPas = (p: Periode): Forme => (p === 'heure' || p === 'minute' ? 'instant' : 'jour');

/** Début de la période qui contient cet instant. Une semaine commence le lundi. */
export function debutDe(t: number, p: Periode): number {
  const d = new Date(t);
  const [a, m, j] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  const jour = (annee: number, mois: number, quantieme: number) => {
    const x = new Date(Date.UTC(2000, mois, quantieme));
    x.setUTCFullYear(annee + x.getUTCFullYear() - 2000, x.getUTCMonth(), x.getUTCDate());
    return x.getTime();
  };
  switch (p) {
    case 'annee': return jour(a, 0, 1);
    case 'trimestre': return jour(a, m - (m % 3), 1);
    case 'mois': return jour(a, m, 1);
    case 'semaine': return Math.floor(t / 86_400_000) * 86_400_000 - ((d.getUTCDay() + 6) % 7) * 86_400_000;
    case 'jour': return jour(a, m, j);
    case 'heure': return Math.floor(t / 3_600_000) * 3_600_000;
    case 'minute': return Math.floor(t / 60_000) * 60_000;
  }
}

/** Début de la période suivante. */
export function suivante(t: number, p: Periode, combien = 1): number {
  const d = new Date(t);
  switch (p) {
    case 'annee': return d.setUTCFullYear(d.getUTCFullYear() + combien);
    case 'trimestre': return d.setUTCMonth(d.getUTCMonth() + 3 * combien);
    case 'mois': return d.setUTCMonth(d.getUTCMonth() + combien);
    case 'semaine': return t + 7 * 86_400_000 * combien;
    case 'jour': return t + 86_400_000 * combien;
    case 'heure': return t + 3_600_000 * combien;
    case 'minute': return t + 60_000 * combien;
  }
}

/** Position dans le cycle : le mois de 1 à 12, le jour de 1 (lundi) à 7, l'heure de 0 à 23. */
export function positionDans(t: number, c: Cycle): number {
  const d = new Date(t);
  return c === 'mois_annee' ? d.getUTCMonth() + 1 : c === 'jour_semaine' ? ((d.getUTCDay() + 6) % 7) + 1 : d.getUTCHours();
}

/** Toutes les positions d'un cycle, dans l'ordre. */
export const positionsDe = (c: Cycle): number[] =>
  c === 'mois_annee' ? Array.from({ length: 12 }, (_, k) => k + 1) : c === 'jour_semaine' ? [1, 2, 3, 4, 5, 6, 7] : Array.from({ length: 24 }, (_, k) => k);

/** Valeur d'une date regroupée, écrite comme le ferait la requête. */
export function regrouper(t: number, pas: Pas): string | number {
  return estCycle(pas) ? positionDans(t, pas) : ecrireInstant(debutDe(t, pas), formeDuPas(pas));
}

const JOURS: Record<Periode, number> = { minute: 1 / 1440, heure: 1 / 24, jour: 1, semaine: 7, mois: 30.44, trimestre: 91.3, annee: 365.25 };
/** Plus fines, une courbe devient du bruit. */
const POINTS_MAX = 100;

/**
 * Période qui donne une courbe lisible : la plus fine qui tienne en une centaine de
 * points, avec au moins deux lignes par point en moyenne.
 */
export function pasConseille(de: number, a: number, forme: Forme, lignes = Infinity): Periode {
  const jours = (a - de) / 86_400_000;
  const permis = PERIODES.toReversed().filter((p) => (forme === 'instant' || (p !== 'minute' && p !== 'heure')) && (forme !== 'mois' || JOURS[p] > 30));
  return permis.find((p) => jours / JOURS[p] <= Math.min(POINTS_MAX, Math.max(4, lignes / 2))) ?? 'annee';
}
