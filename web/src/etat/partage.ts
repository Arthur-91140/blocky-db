/** Requête ou dashboard ouverts depuis un lien partagé, et création de ces liens. */

import { champsUtiles } from '@blocky-db/graphiques';
import type { Dashboard, Graphique, PhotoDeDashboard, PhotoDeRequete } from '@blocky-db/graphiques';
import type { TableSchema } from '@blocky-db/sql';
import type { Partage, PartageDashboard, PartageRequete } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { instructionRelancable } from '../graphiques/terrain.ts';
import { useCompte } from './compte.ts';
import { useDocuments } from './documents.ts';
import { useExecutions } from './execution.ts';
import { REQUETES_EXEMPLE } from './exemples.ts';
import { textes, usePreferences } from './preferences.ts';
import type { Langue } from './preferences.ts';
import { estExemple, useSources } from './sources.ts';

const cleDuLien = /^\/p\/([\w-]{12})$/.exec(location.pathname)?.[1] ?? null;

interface EtatPartage {
  /** Vrai tant qu'on attend la requête dont l'adresse parle. */
  attendu: boolean;
  /** Requête partagée qu'on regarde, en lecture seule. */
  ouvert: (PartageRequete & { cle: string }) | null;
  /** Dashboard partagé qu'on regarde. */
  dashboard: (PartageDashboard & { cle: string }) | null;
  /** Ouvre la requête de l'adresse, s'il y en a une. */
  arriver: () => Promise<void>;
  /** Copie la requête chez soi, où l'on peut la modifier. */
  copier: () => Promise<void>;
}

/** Langue de la base d'exemple ouverte. */
export const langueDeLExemple = (cle: string): Langue => (cle.slice('exemple:'.length) as Langue) || usePreferences.getState().langue;

/** Montre tout de suite ce que le lien permet de montrer : sa photo, ou le graphique sur la base d'exemple. */
function montrerLeResultat({ sql, dialecte, exemple, graphique, photo }: PartageRequete): void {
  const contenu = photo?.contenu;
  if (contenu && 'resultat' in contenu) useExecutions.getState().recevoir(sql, contenu.resultat);
  else if (exemple && graphique && instructionRelancable(sql, dialecte, 0)) void useExecutions.getState().lancer();
}

/** Ouvre les requêtes qui vont avec la base choisie, ou celle du lien. */
export function ouvrirLesRequetes(): void {
  const { cle, dialecte, etat } = useSources.getState();
  const { ouvert, attendu } = usePartage.getState();
  if (etat !== 'pret' || attendu) return;
  const { ouvrir } = useDocuments.getState();
  if (ouvert) {
    if (useDocuments.getState().cle === `partage:${ouvert.cle}`) return;
    ouvrir(`partage:${ouvert.cle}`, ouvert.dialecte, [{ nom: ouvert.titre, sql: ouvert.sql, places: ouvert.places, ...(ouvert.graphique ? { graphique: ouvert.graphique } : {}) }], true);
    return montrerLeResultat(ouvert);
  }
  // Le lien vient d'être quitté : la base suivante arrive
  if (cle.startsWith('partage:')) return;
  if (!estExemple(cle)) return ouvrir(cle, dialecte, []);
  const langue = langueDeLExemple(cle);
  ouvrir(`exemple:${langue}`, dialecte, REQUETES_EXEMPLE[langue]);
}

export const usePartage = create<EtatPartage>((set, get) => ({
  attendu: cleDuLien !== null,
  ouvert: null,
  dashboard: null,

  arriver: async () => {
    if (!cleDuLien) return;
    try {
      const lu = await demander<Partage>('GET', `/api/partages/${cleDuLien}`);
      if (lu.genre === 'dashboard') return set({ dashboard: { ...lu, cle: cleDuLien }, attendu: false });
      const ouvert = { ...lu, cle: cleDuLien };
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
    const d = useDocuments.getState();
    d.ajouter(ouvert.titre, ouvert.sql, ouvert.places);
    if (ouvert.graphique) d.dessiner(useDocuments.getState().actif, ouvert.graphique);
  },
}));

/** Tables dont le nom apparaît dans la requête, sans leur nombre de lignes ni leurs liens vers d'autres. */
export function tablesCitees(sql: string, tables: readonly TableSchema[]): TableSchema[] {
  const citees = tables.filter((t) => new RegExp(`(?<![\\p{L}\\p{N}_])${RegExp.escape(t.nom)}(?![\\p{L}\\p{N}_])`, 'iu').test(sql));
  const noms = new Set(citees.map((t) => t.nom));
  return citees.map((t) => ({ ...t, lignes: null, cles: t.cles.filter((c) => noms.has(c.table)) }));
}

const lienVers = async (adresse: string, corps: object): Promise<string> => (await demander<{ cle: string }>('POST', adresse, corps)).cle;

export const adresseDuLien = (cle: string): string => `${location.origin}/p/${cle}`;

/** Crée un lien vers la requête affichée, dans son état actuel, et rend sa clé. */
export async function creerLeLien(graphique: Graphique | null, photo: PhotoDeRequete | null): Promise<string> {
  const { onglets, actif, dialecte } = useDocuments.getState();
  const { cle, tables } = useSources.getState();
  const o = onglets.find((x) => x.id === actif)!;
  const exemple = estExemple(cle);
  const partage: PartageRequete = {
    titre: o.nom, sql: o.sql, dialecte, places: o.places, exemple: exemple ? langueDeLExemple(cle) : null, tables: exemple ? [] : tablesCitees(o.sql, tables),
    ...(graphique ? { graphique: champsUtiles(graphique) } : {}), ...(photo ? { photo } : {}),
  };
  return lienVers('/api/partages', partage);
}

/** Le même dashboard, sans le repère de ses bases privées : il ne dirait rien à personne. */
export function sansReperes(d: Dashboard): Dashboard {
  const neufs = new Map<string, string>();
  const masquer = (source: string) => {
    if (source.startsWith('exemple')) return source;
    if (!neufs.has(source)) neufs.set(source, `${source.split(':')[0]}:${crypto.randomUUID()}`);
    return neufs.get(source)!;
  };
  return {
    ...d,
    tuiles: d.tuiles.map((t) => (t.source ? { ...t, source: masquer(t.source) } : t)),
    variables: d.variables.map((v) => (v.choix ? { ...v, choix: { ...v.choix, source: masquer(v.choix.source) } } : v)),
  };
}

export const creerLeLienDuDashboard = (d: Dashboard, photo: PhotoDeDashboard | null): Promise<string> =>
  lienVers('/api/partages/dashboards', { dashboard: sansReperes(d), ...(photo ? { photo } : {}) });
