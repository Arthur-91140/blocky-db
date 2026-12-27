/** Lancement des requêtes et résultats, un par onglet. */

import type { ResultatLu } from '@blocky-db/graphiques';
import { danger, lire, remplacerVariables, variablesDe } from '@blocky-db/sql';
import type { Danger, Dialecte, ValeurSql } from '@blocky-db/sql';
import type { BilanExecution } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { demanderLeMotDePasse } from './bases.ts';
import { useDocuments } from './documents.ts';
import { adresse, useSources } from './sources.ts';

export type Execution =
  | { etat: 'encours'; avant: BilanExecution | null; arreter: () => void }
  /** `sql` est ce que la base a reçu ; `texte`, ce qu'on avait écrit, variables comprises. */
  | { etat: 'fait'; sql: string; texte: string; bilan: BilanExecution; rang: number }
  | { etat: 'erreur'; sql: string; erreur: ErreurApi };

export interface AConfirmer {
  sql: string;
  dangers: (Danger & { lignes: number | null })[];
}

interface Executions {
  parOnglet: Record<string, Execution>;
  aConfirmer: AConfirmer | null;
  message: string | null;
  /** Valeurs données aux variables de chaque requête, telles qu'on les a tapées. */
  variables: Record<string, Record<string, string>>;

  donner: (nom: string, valeur: string) => void;
  /** La requête, avec les valeurs de ses variables à leur place. */
  avecValeurs: (sql: string) => string;

  /** Lance le texte donné, ou toute la requête en cours. Demande confirmation si elle est risquée. */
  lancer: (sql?: string) => Promise<void>;
  /** Affiche un résultat reçu avec un lien, sans rien exécuter. */
  recevoir: (sql: string, r: ResultatLu) => void;
  confirmer: () => Promise<void>;
  renoncer: () => void;
  /** Arrête la requête d'un onglet, si elle tourne encore. */
  arreter: (id: string) => void;
  montrer: (rang: number) => void;
  revenirEnArriere: () => Promise<boolean>;
}

export const enErreurApi = (e: unknown): ErreurApi =>
  e instanceof ErreurApi ? e : new ErreurApi(0, { code: 'interne', message: String(e), detail: {} });

/** Exécute sans rien afficher : comptages, aperçus du wireframe. */
export async function interroger(sql: string, lignes?: number): Promise<BilanExecution['resultats'][number]> {
  const url = adresse(useSources.getState().cle, 'executer');
  return (await demander<BilanExecution>('POST', url, lignes ? { sql, lignes } : { sql })).resultats[0]!;
}

function dangersDe(sql: string): Danger[] {
  const { dialecte } = useDocuments.getState();
  try {
    return lire(sql, { dialecte, tolerant: true }).map((i) => danger(i, dialecte)).filter((d) => d !== null);
  } catch {
    return [];
  }
}

/**
 * Valeur d'une variable tapée à la main. SQLite compare un nombre et un texte sans les
 * convertir quand il ne s'agit pas d'une colonne ; PostgreSQL devine le type d'un texte.
 */
export function valeurSaisie(v: string, dialecte: Dialecte): ValeurSql {
  const brut = v.trim();
  if (brut === '') return null;
  return dialecte === 'sqlite' && String(Number(brut)) === brut ? Number(brut) : brut;
}

export const useExecutions = create<Executions>((set, get) => {
  const noter = (id: string, e: Execution) => set({ parOnglet: { ...get().parOnglet, [id]: e } });

  const partir = async (sql: string, texte = sql) => {
    const id = useDocuments.getState().actif;
    const avant = get().parOnglet[id];
    if (avant?.etat === 'encours') return;
    const { cle } = useSources.getState();
    const execution = crypto.randomUUID();
    const coupure = new AbortController();
    // On attend la réponse de la requête : elle a pu se terminer juste avant. Sans nouvelles du serveur, on raccroche
    const arreter = () => void demander('POST', adresse(cle, 'arreter'), { execution }).catch(() => coupure.abort());
    noter(id, { etat: 'encours', avant: avant?.etat === 'fait' ? avant.bilan : null, arreter });
    try {
      const bilan = await demander<BilanExecution>('POST', adresse(cle, 'executer'), { sql, execution }, coupure.signal);
      // On montre d'abord le dernier résultat qui a un tableau
      const rang = Math.max(bilan.resultats.findLastIndex((r) => r.colonnes.length > 0), 0);
      noter(id, { etat: 'fait', sql, texte, bilan, rang });
      if (bilan.ecrit) void useSources.getState().relire();
    } catch (e) {
      const erreur = enErreurApi(e);
      noter(id, { etat: 'erreur', sql, erreur });
      if (erreur.code === 'mot_de_passe_requis') demanderLeMotDePasse(erreur);
    }
  };

  return {
    parOnglet: {},
    aConfirmer: null,
    message: null,
    variables: {},

    donner: (nom, valeur) => {
      const { actif } = useDocuments.getState();
      set({ variables: { ...get().variables, [actif]: { ...get().variables[actif], [nom]: valeur } } });
    },

    avecValeurs: (sql) => {
      const { actif, dialecte } = useDocuments.getState();
      if (variablesDe(sql, dialecte).length === 0) return sql;
      return remplacerVariables(sql, dialecte, Object.fromEntries(Object.entries(get().variables[actif] ?? {}).map(([nom, v]) => [nom, valeurSaisie(v, dialecte)])));
    },

    lancer: async (texte) => {
      const { onglets, actif } = useDocuments.getState();
      const ecrit = texte ?? onglets.find((o) => o.id === actif)!.sql;
      if (!ecrit.trim()) return;
      const sql = get().avecValeurs(ecrit);
      const dangers = dangersDe(sql);
      if (dangers.length === 0) return partir(sql, ecrit);
      const lignes = await Promise.all(
        dangers.map(async (d) => {
          if (!d.comptage) return null;
          return interroger(d.comptage).then((r) => Number(r.lignes[0]?.[0] ?? 0), () => null);
        }),
      );
      set({ aConfirmer: { sql, dangers: dangers.map((d, k) => ({ ...d, lignes: lignes[k]! })) } });
    },

    recevoir: (sql, { colonnes, lignes, tronque }) => {
      const resultat = { colonnes: colonnes.map((c) => ({ ...c, table: null })), lignes: lignes as BilanExecution['resultats'][number]['lignes'], tronque, modifiees: null, duree: 0 };
      noter(useDocuments.getState().actif, { etat: 'fait', sql, texte: sql, bilan: { resultats: [resultat], ecrit: false, annulables: 0 }, rang: 0 });
    },

    confirmer: async () => {
      const { aConfirmer } = get();
      set({ aConfirmer: null });
      if (aConfirmer) await partir(aConfirmer.sql);
    },

    renoncer: () => set({ aConfirmer: null }),

    arreter: (id) => {
      const e = get().parOnglet[id];
      if (e?.etat === 'encours') e.arreter();
    },

    montrer: (rang) => {
      const id = useDocuments.getState().actif;
      const e = get().parOnglet[id];
      if (e?.etat === 'fait') noter(id, { ...e, rang });
    },

    revenirEnArriere: async () => {
      const { cle, relire } = useSources.getState();
      const { fait } = await demander<{ fait: boolean }>('POST', adresse(cle, 'annuler'));
      await relire();
      return fait;
    },
  };
});

export const useExecution = (): Execution | undefined => {
  const actif = useDocuments((d) => d.actif);
  return useExecutions((e) => e.parOnglet[actif]);
};
