/** L'IA : clés, modèle choisi, ce qu'on accepte d'envoyer, et une discussion par requête. */

import type { Cellule, ResultatLu } from '@blocky-db/graphiques';
import type { ClePubliee, Echange, ExtraitResultat, Modele, Niveau, NomFournisseur, ValeurSimple } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import type { Contexte } from '../graphiques/contexte.ts';
import { tableauDesValeurs } from '../graphiques/valeurs.ts';
import { demanderLeMotDePasse } from './bases.ts';
import { avecCompte, useCompte } from './compte.ts';
import { useDisposition } from './disposition.ts';
import { useDocuments } from './documents.ts';
import { enErreurApi, useExecutions } from './execution.ts';
import type { Execution } from './execution.ts';
import { dessine, useGraphiques } from './graphiques.ts';
import { ecrireLocal, lireLocal, textes } from './preferences.ts';

export const NIVEAUX: readonly Niveau[] = ['structure', 'valeurs', 'resultats'];

/** Ce dont on discute : la requête ouverte, ou un dashboard. */
export interface Sujet {
  source: string;
  /** Repère de la requête, ou du dashboard. */
  requete: string;
  /** Adresse où partent les demandes. */
  envoi: string;
  /** Ce qui accompagne la demande, selon ce qu'on permet d'envoyer. */
  corps: (niveau: Niveau, demande: string) => Record<string, unknown>;
  /** Vrai si la demande n'a pas de sens sans les résultats. */
  exigeLesResultats?: (demande: string) => boolean;
}

export interface Choix {
  fournisseur: NomFournisseur;
  modele: string;
}

interface EtatIa {
  /** null tant qu'on ne les a pas demandées. */
  cles: ClePubliee[] | null;
  modeles: Partial<Record<NomFournisseur, Modele[]>>;
  choix: Choix | null;
  /** Par base. Ce qui manque vaut `structure`. */
  niveaux: Record<string, Niveau>;
  /** Par requête, voir `cleDe`. */
  discussions: Record<string, Echange[]>;
  attentes: Record<string, { demande: string; arret: AbortController }>;
  fautes: Record<string, { demande: string; erreur: ErreurApi }>;
  saisie: string;

  chargerLesCles: () => Promise<void>;
  ajouterUneCle: (fournisseur: NomFournisseur, cle: string, adresse: string, enregistrer: boolean) => Promise<void>;
  retirerUneCle: (fournisseur: NomFournisseur) => Promise<void>;
  choisir: (c: Choix) => void;
  permettre: (source: string, n: Niveau) => void;
  ecrire: (saisie: string) => void;
  /** Sans sujet, il s'agit de la requête ouverte. */
  chargerLaDiscussion: (sujet?: Sujet) => Promise<void>;
  envoyer: (demande: string, sujet?: Sujet) => Promise<void>;
  arreter: (sujet?: Sujet) => void;
  effacer: (sujet?: Sujet) => Promise<void>;
}

/** Modèle proposé d'office quand on ajoute une clé. Les autres fournisseurs laissent le choix. */
const PREFERES = ['claude-opus-5-6'];

const cleDe = (source: string, requete: string) => `${source}/${requete}`;
const url = (source: string, requete: string) => `/api/ia/discussions/${source}/${requete}`;

/** Retire une entrée d'un dictionnaire, sans modifier l'original. */
function sans<T>(d: Record<string, T>, cle: string): Record<string, T> {
  const { [cle]: _, ...reste } = d;
  return reste;
}

function lireLeChoix(): Choix | null {
  try {
    const c = JSON.parse(lireLocal('ia:modele') ?? 'null') as Choix | null;
    return c?.fournisseur && c.modele ? c : null;
  } catch {
    return null;
  }
}

function niveauGarde(source: string): Niveau {
  const n = lireLocal(`ia:niveau:${source}`) as Niveau | null;
  return n && NIVEAUX.includes(n) ? n : 'structure';
}

// ------------------------------------------------------------------ résultat affiché

const LIGNES_MAX = 50;
/** Les valeurs d'un graphique sont déjà regroupées : on peut en envoyer plus que des lignes. */
const VALEURS_MAX = 200;
const COLONNES_MAX = 200;
const TEXTE_MAX = 200;

const couper = (t: string) => (t.length > TEXTE_MAX ? `${t.slice(0, TEXTE_MAX)}…` : t);
function simplifier(c: Cellule): ValeurSimple {
  if (typeof c === 'string') return couper(c);
  if (c === null || typeof c !== 'object') return c;
  if ('entier' in c) return c.entier;
  return 'texte' in c ? couper(c.texte) : `(${c.octets} octets)`;
}

/** Début d'un tableau. */
export const extraireDesLignes = ({ colonnes, lignes, tronque }: ResultatLu): ExtraitResultat => ({
  colonnes: colonnes.slice(0, COLONNES_MAX).map((c) => couper(c.nom)),
  lignes: lignes.slice(0, LIGNES_MAX).map((l) => l.slice(0, COLONNES_MAX).map(simplifier)),
  tronque: tronque || lignes.length > LIGNES_MAX,
});

/** Début du tableau que l'on a sous les yeux, s'il y en a un. */
export function extraire(e: Execution | undefined): ExtraitResultat | null {
  const r = e?.etat === 'fait' ? e.bilan.resultats[e.rang] : undefined;
  return r?.colonnes.length ? extraireDesLignes(r) : null;
}

/** Valeurs qu'un graphique dessine, regroupements compris. */
export function extraireDuGraphique(c: Contexte, max = VALEURS_MAX): ExtraitResultat {
  const { entetes, lignes } = tableauDesValeurs(c);
  return {
    colonnes: entetes.slice(0, COLONNES_MAX).map(couper),
    lignes: lignes.slice(0, max).map((l) => l.slice(0, COLONNES_MAX).map(simplifier)),
    tronque: c.d.precision === 'partielle' || lignes.length > max,
  };
}

/** Graphique que l'on a sous les yeux, à la place du tableau ou à côté. */
function graphiqueAffiche(requete: string): Contexte | null {
  const { montres } = useGraphiques.getState();
  const regle = useDocuments.getState().onglets.find((o) => o.id === requete)?.graphique !== undefined;
  const visible = useDisposition.getState().visibles.includes('graphique') || (montres[requete] ?? regle);
  return visible && useExecutions.getState().parOnglet[requete]?.etat === 'fait' ? dessine.current : null;
}

/** La requête ouverte, avec son erreur, son graphique et son résultat. */
export function sujetOuvert(): Sujet {
  const { cle: source, actif: requete, onglets } = useDocuments.getState();
  return {
    source, requete, envoi: url(source, requete),
    corps: (niveau) => {
      const { sql } = onglets.find((o) => o.id === requete)!;
      const execution = useExecutions.getState().parOnglet[requete];
      const c = graphiqueAffiche(requete);
      const resultat = niveau !== 'resultats' ? null : c ? extraireDuGraphique(c) : extraire(execution);
      const erreur = execution?.etat === 'erreur' && execution.sql === sql && execution.erreur.code === 'moteur_sql' ? execution.erreur.message.slice(0, 2000) : null;
      return { sql, ...(erreur ? { erreur } : {}), ...(c ? { graphique: c.g } : {}), ...(resultat ? { resultat } : {}) };
    },
  };
}

// ------------------------------------------------------------------ état

export const useIa = create<EtatIa>((set, get) => {
  /** Une seule lecture des clés à la fois, quel que soit le nombre de demandeurs. */
  let lecture: Promise<void> | null = null;

  const chargerLesModeles = async (fournisseur: NomFournisseur) => {
    const { modeles } = await demander<{ modeles: Modele[] }>('GET', `/api/ia/modeles/${fournisseur}`);
    set({ modeles: { ...get().modeles, [fournisseur]: modeles } });
  };

  /** Un modèle dont la clé est partie ne sert plus. */
  const verifierLeChoix = () => {
    const { choix, cles } = get();
    if (choix && !cles?.some((c) => c.fournisseur === choix.fournisseur)) {
      ecrireLocal('ia:modele', null);
      set({ choix: null });
    }
  };

  return {
    cles: null,
    modeles: {},
    choix: lireLeChoix(),
    niveaux: {},
    discussions: {},
    attentes: {},
    fautes: {},
    saisie: '',

    chargerLesCles: () =>
      (lecture ??= demander<{ cles: ClePubliee[] }>('GET', '/api/ia/cles')
        .then(({ cles }) => {
          set({ cles });
          verifierLeChoix();
          // La liste des modèles vient du fournisseur : elle peut tarder ou manquer sans gêner le reste
          for (const c of cles) if (!get().modeles[c.fournisseur]) void chargerLesModeles(c.fournisseur).catch(() => undefined);
        })
        .finally(() => (lecture = null))),

    ajouterUneCle: async (fournisseur, cle, adresse, enregistrer) => {
      const r = await demander<{ cles: ClePubliee[]; modeles: Modele[] }>('PUT', `/api/ia/cles/${fournisseur}`, { cle, enregistrer, ...(fournisseur === 'autre' ? { adresse } : {}) });
      set({ cles: r.cles, modeles: { ...get().modeles, [fournisseur]: r.modeles } });
      verifierLeChoix();
      const seul = r.modeles.length === 1 ? r.modeles[0] : r.modeles.find((m) => PREFERES.includes(m.id));
      if (!get().choix && seul) get().choisir({ fournisseur, modele: seul.id });
    },

    retirerUneCle: async (fournisseur) => {
      const { cles } = await demander<{ cles: ClePubliee[] }>('DELETE', `/api/ia/cles/${fournisseur}`);
      set({ cles, modeles: sans(get().modeles as Record<string, Modele[]>, fournisseur) });
      verifierLeChoix();
    },

    choisir: (choix) => {
      ecrireLocal('ia:modele', JSON.stringify(choix));
      set({ choix });
    },

    permettre: (source, n) => {
      ecrireLocal(`ia:niveau:${source}`, n === 'structure' ? null : n);
      set({ niveaux: { ...get().niveaux, [source]: n } });
    },

    ecrire: (saisie) => set({ saisie }),

    chargerLaDiscussion: async ({ source, requete } = sujetOuvert()) => {
      const cle = cleDe(source, requete);
      if (!source || !useCompte.getState().compte || get().discussions[cle]) return;
      const { echanges } = await demander<{ echanges: Echange[] }>('GET', url(source, requete)).catch(() => ({ echanges: [] }));
      // Une réponse a pu arriver pendant la lecture : elle est alors déjà dans la liste
      if (!get().discussions[cle]) set({ discussions: { ...get().discussions, [cle]: echanges } });
    },

    envoyer: async (demande, sujet = sujetOuvert()) => {
      const cle = cleDe(sujet.source, sujet.requete);
      const { choix, attentes } = get();
      const texte = demande.trim();
      if (!texte || !choix || attentes[cle]) return;
      const niveau = niveauDe(sujet.source);
      const corps = { demande: texte, ...choix, niveau, ...sujet.corps(niveau, texte) };
      const arret = new AbortController();
      set({ attentes: { ...attentes, [cle]: { demande: texte, arret } }, fautes: sans(get().fautes, cle), saisie: '' });
      try {
        const { echange } = await demander<{ echange: Echange }>('POST', sujet.envoi, corps, arret.signal);
        const deja = get().discussions[cle];
        if (deja) set({ discussions: { ...get().discussions, [cle]: [...deja, echange] } });
        // La discussion n'était pas encore lue : elle contient maintenant aussi cette réponse
        else await get().chargerLaDiscussion(sujet);
      } catch (e) {
        if (arret.signal.aborted) {
          // On rend le texte, sauf si une autre demande est déjà en train de s'écrire
          if (!get().saisie) set({ saisie: texte });
          return;
        }
        const faute = enErreurApi(e);
        set({ fautes: { ...get().fautes, [cle]: { demande: texte, erreur: faute } } });
        if (faute.code === 'mot_de_passe_requis') demanderLeMotDePasse(faute);
        // Clé oubliée par le serveur, ou retirée depuis un autre onglet
        if (faute.code === 'ia_cle_requise') void get().chargerLesCles();
      } finally {
        set({ attentes: sans(get().attentes, cle) });
      }
    },

    arreter: ({ source, requete } = sujetOuvert()) => get().attentes[cleDe(source, requete)]?.arret.abort(),

    effacer: async (sujet = sujetOuvert()) => {
      const { source, requete } = sujet;
      const cle = cleDe(source, requete);
      get().arreter(sujet);
      await demander('DELETE', url(source, requete));
      set({ discussions: { ...get().discussions, [cle]: [] }, fautes: sans(get().fautes, cle) });
    },
  };
});

/** Ce qu'on accepte d'envoyer sur cette base. */
export const niveauDe = (source: string): Niveau => useIa.getState().niveaux[source] ?? niveauGarde(source);

export const useDiscussion = (sujet?: Pick<Sujet, 'source' | 'requete'>) => {
  const { cle: source, actif } = useDocuments();
  const cle = sujet ? cleDe(sujet.source, sujet.requete) : cleDe(source, actif);
  const { discussions, attentes, fautes } = useIa();
  return { cle, echanges: discussions[cle] ?? null, attente: attentes[cle] ?? null, faute: fautes[cle] ?? null };
};

/** Interrompt la réponse attendue pour une requête, s'il y en a une. */
export const arreterLaDemande = (requete: string): void => useIa.getState().attentes[cleDe(useDocuments.getState().cle, requete)]?.arret.abort();

/** Efface la discussion d'une requête qu'on ne pourra plus retrouver. */
export function oublierLaDiscussion(requete: string): void {
  const source = useDocuments.getState().cle;
  const cle = cleDe(source, requete);
  arreterLaDemande(requete);
  useIa.setState({ discussions: sans(useIa.getState().discussions, cle) });
  if (useCompte.getState().compte) void demander('DELETE', url(source, requete)).catch(() => undefined);
}

export const viserLaSaisie = () => setTimeout(() => document.querySelector<HTMLElement>('.ia-champ')?.focus(), 60);

/** Montre le panneau, prêt à écrire. */
export function ouvrirLIa(): void {
  avecCompte(textes().compte.ia, () => {
    useDisposition.getState().montrer('ia');
    viserLaSaisie();
  });
}

/** Commence une demande que l'utilisateur complétera. */
export function amorcer(texte: string): void {
  useIa.getState().ecrire(texte);
  viserLaSaisie();
}

/** Demande la correction d'une erreur, ou la laisse prête à partir s'il manque encore une clé ou un modèle. */
export function corrigerAvecLIa(titre: string): void {
  avecCompte(textes().compte.ia, () => {
    useDisposition.getState().montrer('ia');
    const demande = textes().ia.corriger(titre);
    void useIa.getState().chargerLesCles().catch(() => undefined).then(() => {
      if (useIa.getState().choix) void useIa.getState().envoyer(demande);
      else amorcer(demande);
    });
  });
}
