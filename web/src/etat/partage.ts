/** Requête ouverte depuis un lien partagé, et création de ces liens. */

import type { TableSchema } from '@blocky-db/sql';
import type { Partage } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { useCompte } from './compte.ts';
import { useDocuments } from './documents.ts';
import { REQUETES_EXEMPLE } from './exemples.ts';
import { textes, usePreferences } from './preferences.ts';
import type { Langue } from './preferences.ts';
import { estExemple, useSources } from './sources.ts';

const cleDuLien = /^\/p\/([\w-]{12})$/.exec(location.pathname)?.[1] ?? null;

interface EtatPartage {
  /** Vrai tant qu'on attend la requête dont l'adresse parle. */
  attendu: boolean;
  /** Requête partagée qu'on regarde, en lecture seule. */
  ouvert: (Partage & { cle: string }) | null;
  /** Ouvre la requête de l'adresse, s'il y en a une. */
  arriver: () => Promise<void>;
  /** Copie la requête chez soi, où l'on peut la modifier. */
  copier: () => Promise<void>;
}

/** Langue de la base d'exemple ouverte. */
export const langueDeLExemple = (cle: string): Langue => (cle.slice('exemple:'.length) as Langue) || usePreferences.getState().langue;

/** Ouvre les requêtes qui vont avec la base choisie, ou celle du lien. */
export function ouvrirLesRequetes(): void {
  const { cle, dialecte, etat } = useSources.getState();
  const { ouvert, attendu } = usePartage.getState();
  if (etat !== 'pret' || attendu) return;
  const { ouvrir } = useDocuments.getState();
  if (ouvert) return ouvrir(`partage:${ouvert.cle}`, ouvert.dialecte, [{ nom: ouvert.titre, sql: ouvert.sql, places: ouvert.places }], true);
  // Le lien vient d'être quitté : la base suivante arrive
  if (cle.startsWith('partage:')) return;
  if (!estExemple(cle)) return ouvrir(cle, dialecte, []);
  const langue = langueDeLExemple(cle);
  ouvrir(`exemple:${langue}`, dialecte, REQUETES_EXEMPLE[langue]);
}

export const usePartage = create<EtatPartage>((set, get) => ({
  attendu: cleDuLien !== null,
  ouvert: null,

  arriver: async () => {
    if (!cleDuLien) return;
    try {
      const ouvert = { ...(await demander<Partage>('GET', `/api/partages/${cleDuLien}`)), cle: cleDuLien };
      set({ ouvert, attendu: false });
      if (ouvert.exemple) {
        useSources.setState({ cle: `exemple:${ouvert.exemple}` });
        await useSources.getState().relire();
      } else {
        useSources.setState({ cle: `partage:${cleDuLien}`, nom: '', dialecte: ouvert.dialecte, tables: ouvert.tables, etat: 'pret', erreur: null, donnees: false });
      }
    } catch (e) {
      history.replaceState(null, '', '/');
      set({ attendu: false });
      useCompte.getState().annoncer(e instanceof ErreurApi && e.code === 'partage_absent' ? textes().partage.absent : textes().erreurs.interne);
      await useSources.getState().relire();
    }
  },

  copier: async () => {
    const { ouvert } = get();
    if (!ouvert) return;
    set({ ouvert: null });
    history.replaceState(null, '', '/');
    const { choisir, precedente } = useSources.getState();
    if (ouvert.exemple) await choisir(ouvert.exemple === usePreferences.getState().langue ? 'exemple' : `exemple:${ouvert.exemple}`);
    else await choisir(precedente());
    ouvrirLesRequetes();
    useDocuments.getState().ajouter(ouvert.titre, ouvert.sql, ouvert.places);
  },
}));

/** Tables dont le nom apparaît dans la requête, sans leur nombre de lignes ni leurs liens vers d'autres. */
export function tablesCitees(sql: string, tables: readonly TableSchema[]): TableSchema[] {
  const citees = tables.filter((t) => new RegExp(`(?<![\\p{L}\\p{N}_])${RegExp.escape(t.nom)}(?![\\p{L}\\p{N}_])`, 'iu').test(sql));
  const noms = new Set(citees.map((t) => t.nom));
  return citees.map((t) => ({ ...t, lignes: null, cles: t.cles.filter((c) => noms.has(c.table)) }));
}

/** Crée un lien vers la requête affichée, dans son état actuel. */
export async function creerLeLien(): Promise<string> {
  const { onglets, actif, dialecte } = useDocuments.getState();
  const { cle, tables } = useSources.getState();
  const o = onglets.find((x) => x.id === actif)!;
  const exemple = estExemple(cle);
  const partage: Partage = {
    titre: o.nom, sql: o.sql, dialecte, places: o.places, exemple: exemple ? langueDeLExemple(cle) : null, tables: exemple ? [] : tablesCitees(o.sql, tables),
  };
  return `${location.origin}/p/${(await demander<{ cle: string }>('POST', '/api/partages', partage)).cle}`;
}
