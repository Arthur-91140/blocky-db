/** D'où viennent les données d'un graphique, et comment on les demande sans noyer le serveur. */

import { decouperEnInstructions, lire, nature } from '@blocky-db/sql';
import type { Dialecte } from '@blocky-db/sql';
import { nourrir } from '@blocky-db/graphiques';
import type { Champ, Depart, Donnees, Graphique, ResultatLu, Vue } from '@blocky-db/graphiques';
import { useEffect, useRef, useState } from 'react';
import { demander } from '../api.ts';
import type { ErreurApi } from '../api.ts';
import { enErreurApi } from '../etat/execution.ts';
import { adresse } from '../etat/sources.ts';

export interface Terrain {
  /** Change dès que les données ont pu changer. */
  cle: string;
  depart: Depart;
  lu?: ResultatLu;
  /** Données déjà calculées, figées au moment d'un partage : il n'y a rien d'autre à montrer. */
  photo?: Donnees;
  /** null quand la requête ne peut pas être relancée sans risque. */
  executer: ((sql: string, arret?: AbortSignal) => Promise<ResultatLu>) | null;
}

// ------------------------------------------------------------------ demandes au serveur

/** Le serveur ne traite de toute façon qu'une requête à la fois par personne, et refuse les files trop longues. */
const ENSEMBLE = 3;
let enVol = 0;
const file: (() => void)[] = [];

async function chacunSonTour<T>(faire: () => Promise<T>): Promise<T> {
  if (enVol >= ENSEMBLE) await new Promise<void>((r) => file.push(r));
  enVol++;
  try {
    return await faire();
  } finally {
    enVol--;
    file.shift()?.();
  }
}

/** Lignes gardées en mémoire, tous graphiques confondus. */
const LIGNES_MAX = 600_000;
const gardes = new Map<string, { lignes: number; resultat: ResultatLu }>();

function garder(cle: string, resultat: ResultatLu): void {
  gardes.set(cle, { lignes: resultat.lignes.length, resultat });
  let total = [...gardes.values()].reduce((s, g) => s + g.lignes, 0);
  for (const [k, g] of gardes) {
    if (total <= LIGNES_MAX && gardes.size <= 200) break;
    if (k === cle) break;
    gardes.delete(k);
    total -= g.lignes;
  }
}

/** Fait lire une requête, ou ressort sa réponse. `fraicheur` change quand il faut relire. */
export async function lireValeurs(source: string, sql: string, fraicheur: string, arret?: AbortSignal, lignes?: number): Promise<ResultatLu> {
  const cle = `${fraicheur}\u0000${lignes ?? ''}\u0000${source}\u0000${sql}`;
  const deja = gardes.get(cle);
  if (deja) return deja.resultat;
  const resultat = await chacunSonTour(async () => {
    arret?.throwIfAborted();
    return demander<ResultatLu>('POST', adresse(source, 'valeurs'), lignes ? { sql, lignes } : { sql }, arret);
  });
  garder(cle, resultat);
  return resultat;
}

// ------------------------------------------------------------------ requête à envelopper

/**
 * Instruction qui a donné ce résultat, si l'on peut la relancer et l'envelopper :
 * un script qui écrit ne doit pas se rejouer à chaque réglage, et un PRAGMA ou un
 * EXPLAIN n'entre pas dans un FROM.
 */
export function instructionRelancable(sql: string, dialecte: Dialecte, rang: number): string | null {
  try {
    const instructions = decouperEnInstructions(sql, dialecte).map((i) => i.texte);
    const natures = instructions.map((texte) => {
      try {
        return nature(lire(texte, { dialecte, tolerant: true })[0]!, dialecte);
      } catch {
        return nature({ type: 'instruction_libre', texte }, dialecte);
      }
    });
    const texte = instructions[rang];
    return texte !== undefined && natures.every((n) => n === 'lecture') && /^(?:\s|\()*(?:select|with|values|table)\b/i.test(texte) ? texte : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ données d'un graphique

export interface EtatDonnees {
  donnees: Donnees | null;
  enCours: boolean;
  erreur: ErreurApi | null;
}

const lisible = ({ colonne, calcul, pas, tranche }: Champ) => [colonne, calcul, pas, tranche];

/** Ce qui, dans un graphique, change les données à lire. Le reste n'est que du dessin. */
const cleDeLecture = (g: Graphique): string =>
  JSON.stringify([g.type, Object.entries(g.champs).map(([role, champs]) => [role, champs.map(lisible)]), g.limite, g.tri?.par === 'requete', g.format?.classes]);

/** Une demande lancée depuis ce temps mérite d'être arrêtée quand elle ne sert plus. */
const DEMANDE_LONGUE = 400;

export function useDonnees(terrain: Terrain | null, g: Graphique, vue: Vue): EtatDonnees {
  const [etat, setEtat] = useState<EtatDonnees>({ donnees: null, enCours: true, erreur: null });
  const cle = `${terrain?.cle ?? ''}\u0000${cleDeLecture(g)}\u0000${JSON.stringify(vue)}`;
  const sources = useRef({ terrain, g, vue });
  sources.current = { terrain, g, vue };

  useEffect(() => {
    const { terrain: t, g: graphique, vue: v } = sources.current;
    if (!t) return;
    if (t.photo) return setEtat({ donnees: t.photo, enCours: false, erreur: null });
    const arret = new AbortController();
    const debut = performance.now();
    /** `fini` : la réponse est là. `perimee` : elle n'intéresse plus personne. */
    let [fini, perimee] = [false, false];
    setEtat((e) => ({ ...e, enCours: true }));
    const executer = t.executer;
    const noter = (e: EtatDonnees) => {
      fini = true;
      if (!perimee) setEtat(e);
    };
    nourrir({ depart: t.depart, ...(t.lu ? { lu: t.lu } : {}), executer: executer && ((sql) => executer(sql, arret.signal)) }, graphique, v).then(
      (donnees) => noter({ donnees, enCours: false, erreur: null }),
      (e: unknown) => noter({ donnees: null, enCours: false, erreur: enErreurApi(e) }),
    );
    return () => {
      perimee = true;
      // Arrêter une requête coûte un processus au serveur : une courte finit d'elle-même
      if (!fini) setTimeout(() => fini || arret.abort(), Math.max(0, DEMANDE_LONGUE - (performance.now() - debut)));
    };
  }, [cle]);

  return etat;
}
