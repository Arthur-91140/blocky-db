/** Les données d'une tuile : sa requête, avec les valeurs des variables, sur sa propre base. */

import { lireColonnes, retrouverLesColonnes } from '@blocky-db/graphiques';
import type { ColonneLue, Filtre, Photo, ResultatLu, Tuile, Valeur } from '@blocky-db/graphiques';
import { remplacerVariables } from '@blocky-db/sql';
import { useEffect, useMemo, useState } from 'react';
import type { ErreurApi } from '../api.ts';
import { enErreurApi } from '../etat/execution.ts';
import { instructionRelancable, lireValeurs } from '../graphiques/terrain.ts';
import type { Terrain } from '../graphiques/terrain.ts';

/** Lignes suffisantes pour reconnaître le genre d'une colonne. */
const ECHANTILLON = 500;

/** Requête d'une tuile, prête à partir. null si elle ne peut pas se relire sans risque. */
export function requeteDe(t: Pick<Tuile, 'sql' | 'dialecte'>, valeurs: Readonly<Record<string, readonly Valeur[]>>): string | null {
  if (!t.sql || !t.dialecte) return null;
  const sql = remplacerVariables(t.sql, t.dialecte, valeurs);
  return instructionRelancable(sql, t.dialecte, 0);
}

/** Reconnaît les colonnes d'une requête, en n'en lisant que le début. */
export const reconnaitre = async (source: string, sql: string, fraicheur: string, arret?: AbortSignal): Promise<{ colonnes: ColonneLue[]; lu: ResultatLu }> => {
  const lu = await lireValeurs(source, sql, fraicheur, arret, ECHANTILLON);
  return { colonnes: lireColonnes(lu), lu };
};

export type EtatTerrain =
  | { etat: 'attente' }
  | { etat: 'pret'; terrain: Terrain }
  | { etat: 'erreur'; erreur: ErreurApi | null }
  /** Reçue par un lien, sans ses données : `privee` si elles n'ont pas été jointes, `vide` si la photo n'en avait pas. */
  | { etat: 'sans'; pourquoi: 'privee' | 'vide' };

export type PhotoDeTuile = Photo | 'privee' | 'vide';

export function useTerrain(t: Tuile, valeurs: Readonly<Record<string, readonly Valeur[]>>, fraicheur: number, photo?: PhotoDeTuile): EtatTerrain {
  const sql = useMemo(() => requeteDe(t, valeurs), [t.sql, t.dialecte, valeurs]);
  const [lues, setLues] = useState<{ pour: string; colonnes: ColonneLue[] } | { pour: string; erreur: ErreurApi } | null>(null);
  const cle = `${t.source}\u0000${t.sql}`;
  const gardees = t.colonnes?.length ? t.colonnes : null;
  const aReconnaitre = !gardees && !photo && sql !== null && (lues?.pour !== cle || 'erreur' in lues);

  useEffect(() => {
    if (!aReconnaitre || !t.source) return;
    const arret = new AbortController();
    reconnaitre(t.source, sql, String(fraicheur), arret.signal).then(
      ({ colonnes }) => arret.signal.aborted || setLues({ pour: cle, colonnes }),
      (e: unknown) => arret.signal.aborted || setLues({ pour: cle, erreur: enErreurApi(e) }),
    );
    return () => arret.abort();
  }, [cle, sql, fraicheur, gardees !== null]);

  return useMemo((): EtatTerrain => {
    const dialecte = t.dialecte ?? 'sqlite';
    if (typeof photo === 'string') return { etat: 'sans', pourquoi: photo };
    if (photo) {
      return 'donnees' in photo
        ? { etat: 'pret', terrain: { cle: 'photo', depart: { sql: t.sql ?? '', dialecte, colonnes: retrouverLesColonnes(t.colonnes ?? []) }, photo: photo.donnees, executer: null } }
        : { etat: 'pret', terrain: { cle: 'photo', depart: { sql: t.sql ?? '', dialecte, colonnes: lireColonnes(photo.resultat) }, lu: photo.resultat, executer: null } };
    }
    if (sql === null) return { etat: 'erreur', erreur: null };
    const colonnes = gardees ? retrouverLesColonnes(gardees) : lues?.pour === cle && 'colonnes' in lues ? lues.colonnes : null;
    if (!colonnes) return lues?.pour === cle && 'erreur' in lues ? { etat: 'erreur', erreur: lues.erreur } : { etat: 'attente' };
    return {
      etat: 'pret',
      terrain: { cle: `${fraicheur}:${t.source}:${sql}`, depart: { sql, dialecte, colonnes }, executer: (q, arret) => lireValeurs(t.source!, q, String(fraicheur), arret) },
    };
  }, [photo, sql, cle, gardees, lues, fraicheur]);
}

/** Filtres posés sur les autres tuiles qui ont un sens ici : il faut que la tuile ait la colonne. */
export const filtresPour = (t: Tuile, colonnes: readonly { nom: string }[], choix: readonly { tuile: string; filtres: Filtre[] }[]): Filtre[] =>
  t.fixe ? [] : choix.filter((c) => c.tuile !== t.id).flatMap((c) => c.filtres).filter((f) => colonnes.some((c) => c.nom === f.colonne));
