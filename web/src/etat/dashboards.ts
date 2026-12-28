/** Les dashboards : leur liste, celui qu'on regarde, ses changements, et où il se garde. */

import { champsUtiles, garderLesColonnes, lireDashboard, placeLibre } from '@blocky-db/graphiques';
import type { ColonneLue, Dashboard, Filtre, Place, Tuile, Valeur, Variable } from '@blocky-db/graphiques';
import type { DashboardGarde } from '@blocky-db/serveur/api';
import { create } from 'zustand';
import { ErreurApi, demander } from '../api.ts';
import { EXEMPLE, dashboardExemple } from '../dashboards/exemples.ts';
import { avantDeSortir, useCompte } from './compte.ts';
import { ecrireLocal, lireLocal, textes, usePreferences } from './preferences.ts';
import { aller, useRoute } from './route.ts';

export interface Resume {
  id: string;
  nom: string;
}

/** Points choisis sur une tuile. Ils filtrent les autres. */
export interface Choix {
  tuile: string;
  filtres: Filtre[];
}

interface EtatDashboards {
  liste: Resume[] | null;
  ouvert: Dashboard | null;
  etat: 'chargement' | 'pret' | 'absent' | 'erreur';
  /** Venu d'un lien : rien ne s'y modifie. */
  lecture: boolean;
  /** Version du compte dont il vient. 0 s'il n'y est pas encore. */
  vu: number;
  passe: Dashboard[];
  futur: Dashboard[];
  edition: boolean;
  /** Tuile dont les réglages sont ouverts. */
  reglee: string | null;
  /** Panneau de l'IA ouvert. Les réglages d'une tuile prennent sa place. */
  ia: boolean;
  /** Base dont parle ce panneau. null : celle que le dashboard emploie le plus. */
  baseIa: string | null;
  /** Valeurs données aux variables, par leur nom. */
  valeurs: Record<string, Valeur[]>;
  choix: Choix[];
  /** Augmente quand il faut relire les bases. */
  fraicheur: number;
  luLe: number;
  /** Tout l'écran pour le dashboard, sans les menus. */
  presente: boolean;
  /** Fichier importé dont les bases ne sont pas les nôtres. */
  aRelier: Dashboard | null;
}

export const useDashboards = create<EtatDashboards>(() => ({
  liste: null, ouvert: null, etat: 'chargement', lecture: false, vu: 0, passe: [], futur: [], edition: false, reglee: null, ia: false, baseIa: null, valeurs: {}, choix: [], fraicheur: 1, luLe: Date.now(), presente: false,
  aRelier: null,
}));

const { getState: lire, setState: poser } = useDashboards;
const connecte = () => useCompte.getState().compte !== null;
export const nouvelId = (): string => crypto.randomUUID().slice(0, 13);

// ------------------------------------------------------------------ dans le navigateur, sans compte

const CLE = 'dashboards';
const PASSE_MAX = 60;

function gardesIci(): Record<string, Dashboard> {
  try {
    const lus = Object.values(JSON.parse(lireLocal(CLE) ?? '{}') as Record<string, unknown>).map(lireDashboard).filter((d) => d !== null);
    return Object.fromEntries(lus.map((d) => [d.id, d]));
  } catch {
    return {};
  }
}

function garderIci(tous: Record<string, Dashboard>): void {
  ecrireLocal(CLE, Object.keys(tous).length ? JSON.stringify(tous) : null);
}

/** Changements que le compte n'a pas encore reçus : une coupure ne doit pas les perdre. */
const CLE_ATTENTE = 'dashboards:attente';
interface Attente {
  dashboard: Dashboard;
  vu: number;
}

function enAttente(): Record<string, Attente> {
  try {
    const lus = Object.values(JSON.parse(lireLocal(CLE_ATTENTE) ?? '{}') as Record<string, { dashboard: unknown; vu: unknown }>)
      .flatMap(({ dashboard, vu }) => {
        const d = lireDashboard(dashboard);
        return d ? [[d.id, { dashboard: d, vu: Number(vu) || 0 }] as const] : [];
      });
    return Object.fromEntries(lus);
  } catch {
    return {};
  }
}

function mettreEnAttente(id: string, a: Attente | null): void {
  const { [id]: avant, ...autres } = enAttente();
  if (!a && !avant) return;
  const tous = a ? { ...autres, [id]: a } : autres;
  ecrireLocal(CLE_ATTENTE, Object.keys(tous).length ? JSON.stringify(tous) : null);
}

// ------------------------------------------------------------------ liste

const ranger = (l: Resume[]) => l.sort((a, b) => a.nom.localeCompare(b.nom, undefined, { sensitivity: 'base', numeric: true }));

export async function chargerLaListe(): Promise<void> {
  if (!connecte()) return poser({ liste: ranger(Object.values(gardesIci()).map(({ id, nom }) => ({ id, nom }))) });
  try {
    const { dashboards } = await demander<{ dashboards: Resume[] }>('GET', '/api/dashboards');
    poser({ liste: ranger(dashboards) });
  } catch {
    poser({ liste: lire().liste ?? [] });
  }
}

const nommer = (id: string, nom: string) => poser({ liste: ranger([...(lire().liste ?? []).filter((d) => d.id !== id), { id, nom }]) });

async function chercher(id: string): Promise<DashboardGarde | null> {
  const exemple = () => (id === EXEMPLE ? { dashboard: dashboardExemple(usePreferences.getState().langue), vu: 0 } : null);
  if (!connecte()) {
    const d = gardesIci()[id];
    return d ? { dashboard: d, vu: 0 } : exemple();
  }
  // Ce qui a été fait ici rejoint d'abord le compte : il pourrait s'agir de ce dashboard
  await arrivee;
  if (id === EXEMPLE) {
    if (!lire().liste) await chargerLaListe();
    // Jamais modifié, il n'est pas dans le compte
    if (!lire().liste?.some((d) => d.id === EXEMPLE)) return exemple();
  }
  try {
    const lu = await demander<DashboardGarde>('GET', `/api/dashboards/${id}`);
    const dashboard = lireDashboard(lu.dashboard);
    return dashboard && { dashboard, vu: lu.vu };
  } catch (e) {
    if (e instanceof ErreurApi && e.code === 'dashboard_absent') return exemple();
    throw e;
  }
}

const departDes = (variables: readonly Variable[]) => Object.fromEntries(variables.map((v) => [v.nom, v.defaut]));

/** Montre un dashboard, en repartant des valeurs que ses variables ont au départ. */
export function montrerLeDashboard(d: Dashboard, vu: number, lecture = false): void {
  poser({
    ouvert: d, vu, lecture, etat: 'pret', passe: [], futur: [], reglee: null, baseIa: null, valeurs: departDes(d.variables), choix: [], fraicheur: lire().fraicheur + 1, luLe: Date.now(),
    edition: !lecture && d.tuiles.length === 0,
  });
}

export async function ouvrirLeDashboard(id: string): Promise<void> {
  if (lire().ouvert?.id === id && !lire().lecture) return;
  await enregistrerMaintenant();
  poser({ ouvert: null, etat: 'chargement', edition: false, reglee: null });
  try {
    const trouve = await chercher(id);
    if (trouve) montrerLeDashboard(trouve.dashboard, trouve.vu);
    else poser({ etat: 'absent' });
  } catch {
    poser({ etat: 'erreur' });
  }
}

// ------------------------------------------------------------------ enregistrement

const PAUSE = 900;
/** Attente avant de réessayer, quand le serveur n'a pas répondu. */
const REPRISE = 15_000;
let minuterie: ReturnType<typeof setTimeout> | undefined;
/** Un enregistrement à la fois : le suivant part de la version que le précédent a rendue. */
let file: Promise<void> = Promise.resolve();

async function enregistrer(d: Dashboard, neuf: boolean): Promise<void> {
  if (!connecte()) return garderIci({ ...gardesIci(), [d.id]: d });
  const vu = neuf ? 0 : lire().ouvert?.id === d.id ? lire().vu : ((await chercher(d.id).catch(() => null))?.vu ?? 0);
  try {
    const r = await envoyer(d, vu);
    mettreEnAttente(d.id, null);
    if (r.copie) {
      // Modifié ailleurs entre-temps : aucune des deux versions ne se perd
      nommer(r.copie.id, r.copie.nom);
      if (lire().ouvert?.id === d.id) {
        poser({ ouvert: r.copie });
        if (useRoute.getState().route.page === 'dashboards') aller({ page: 'dashboards', id: r.copie.id });
      }
      useCompte.getState().annoncer(textes().dashboards.changeAilleurs);
    }
    if (lire().ouvert?.id === (r.copie ?? d).id) poser({ vu: r.vu });
  } catch (e) {
    if (!(e instanceof ErreurApi)) throw e;
    const t = textes().dashboards;
    const refus = e.code === 'trop_volumineux' ? t.tropLourd : e.code === 'trop_de_dashboards' ? t.tropDeDashboards : null;
    mettreEnAttente(d.id, { dashboard: d, vu });
    useCompte.getState().annoncer(refus ?? t.pasEnregistre);
    // Une panne passe d'elle-même ; un refus attend qu'on allège le dashboard
    if (!refus) minuterie ??= setTimeout(() => void enregistrerMaintenant(), REPRISE);
  }
}

const memeContenu = (a: unknown, b: Dashboard) => JSON.stringify(lireDashboard(a)) === JSON.stringify(lireDashboard(b));

/** Envoie un dashboard au compte. S'il y a changé entre-temps, il y entre comme une copie. */
async function envoyer(d: Dashboard, vu: number): Promise<{ vu: number; copie?: Dashboard }> {
  const partir = (x: Dashboard, v: number) => demander<{ vu: number }>('PUT', `/api/dashboards/${x.id}`, { dashboard: x, vu: v });
  try {
    return await partir(d, vu);
  } catch (e) {
    if (!(e instanceof ErreurApi && e.code === 'dashboard_change')) throw e;
    // Le compte l'a déjà : la page s'était fermée avant d'en avoir la réponse
    const la = e.detail as Partial<DashboardGarde>;
    if (la.vu !== undefined && memeContenu(la.dashboard, d)) return { vu: la.vu };
    const copie: Dashboard = { ...d, id: nouvelId(), nom: textes().dashboards.copieDe(d.nom) };
    return { ...(await partir(copie, 0)), copie };
  }
}

const ensuite = (d: Dashboard, neuf = false) => (file = file.then(() => enregistrer(d, neuf)).catch(() => useCompte.getState().annoncer(textes().dashboards.pasEnregistre)));

/** Enregistre sans attendre la fin de la pause, par exemple en quittant la page. */
export function enregistrerMaintenant(): Promise<void> {
  if (minuterie === undefined) return file;
  clearTimeout(minuterie);
  minuterie = undefined;
  const d = lire().ouvert;
  return d ? ensuite(d) : file;
}

function programmer(): void {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => void enregistrerMaintenant(), PAUSE);
}

/** Change le dashboard ouvert. On peut revenir en arrière. */
export function modifier(changer: (d: Dashboard) => Dashboard): void {
  const { ouvert, lecture, passe } = lire();
  if (!ouvert || lecture) return;
  const suite = changer(ouvert);
  if (suite === ouvert) return;
  poser({ ouvert: { ...suite, quand: Date.now() }, passe: [...passe, ouvert].slice(-PASSE_MAX), futur: [] });
  if (suite.nom !== ouvert.nom || !lire().liste?.some((d) => d.id === suite.id)) nommer(suite.id, suite.nom);
  programmer();
}

function remonter(sens: 'passe' | 'futur'): void {
  const etat = lire();
  const suite = etat[sens].at(-1);
  if (!etat.ouvert || !suite) return;
  const autre = sens === 'passe' ? 'futur' : 'passe';
  poser({ ouvert: { ...suite, quand: Date.now() }, [sens]: etat[sens].slice(0, -1), [autre]: [...etat[autre], etat.ouvert] } as Partial<EtatDashboards>);
  if (suite.nom !== etat.ouvert.nom) nommer(suite.id, suite.nom);
  programmer();
}
export const revenir = (): void => remonter('passe');
export const retablir = (): void => remonter('futur');

// ------------------------------------------------------------------ dashboards entiers

const vierge = (nom: string): Dashboard => ({ id: nouvelId(), nom, tuiles: [], variables: [], rythme: 0, quand: Date.now() });

/** Crée un dashboard, l'enregistre et rend son repère. */
export async function creerUnDashboard(nom: string, depart: Partial<Dashboard> = {}): Promise<string> {
  const d: Dashboard = { ...vierge(nom), ...depart, nom, id: nouvelId(), quand: Date.now() };
  await ensuite(d, true);
  nommer(d.id, d.nom);
  return d.id;
}

export async function dupliquer(): Promise<void> {
  const { ouvert } = lire();
  if (!ouvert) return;
  const id = await creerUnDashboard(textes().dashboards.copieDe(ouvert.nom), ouvert);
  aller({ page: 'dashboards', id });
}

export async function supprimer(id: string): Promise<void> {
  clearTimeout(minuterie);
  minuterie = undefined;
  await file;
  mettreEnAttente(id, null);
  if (connecte()) await demander('DELETE', `/api/dashboards/${id}`).catch((e) => {
    // Déjà effacé, ou jamais enregistré : le but est atteint
    if (!(e instanceof ErreurApi && e.code === 'dashboard_absent')) throw e;
  });
  else {
    const { [id]: _, ...autres } = gardesIci();
    garderIci(autres);
  }
  poser({ liste: (lire().liste ?? []).filter((d) => d.id !== id), ...(lire().ouvert?.id === id ? { ouvert: null } : {}) });
}

// ------------------------------------------------------------------ tuiles

export type TuileNeuve = Omit<Tuile, 'id' | 'place'> & { place?: Pick<Place, 'l' | 'h'> };

const TAILLES: Record<Tuile['genre'], Pick<Place, 'l' | 'h'>> = { graphique: { l: 6, h: 8 }, tableau: { l: 6, h: 8 }, texte: { l: 4, h: 3 } };

export const placerUneTuile = (d: Dashboard, { place, ...t }: TuileNeuve): Dashboard => {
  const chiffre = t.graphique?.type === 'chiffre' || t.graphique?.type === 'jauge';
  const taille = place ?? (chiffre ? { l: 3, h: 4 } : TAILLES[t.genre]);
  return { ...d, tuiles: [...d.tuiles, { ...t, id: nouvelId(), place: placeLibre(d.tuiles, taille) }] };
};

export const ajouterUneTuile = (t: TuileNeuve): void => modifier((d) => placerUneTuile(d, t));

/** Ajoute une tuile à un dashboard qu'on ne regarde pas, depuis l'éditeur. */
export async function ajouterAilleurs(id: string, t: TuileNeuve): Promise<string | null> {
  if (lire().ouvert?.id === id) {
    ajouterUneTuile(t);
    await enregistrerMaintenant();
    return lire().ouvert!.nom;
  }
  const trouve = await chercher(id);
  if (!trouve) return null;
  await ensuite({ ...placerUneTuile(trouve.dashboard, t), quand: Date.now() });
  nommer(id, trouve.dashboard.nom);
  return trouve.dashboard.nom;
}

export const changerLaTuile = (id: string, c: Partial<Tuile>): void =>
  modifier((d) => ({ ...d, tuiles: d.tuiles.map((t) => (t.id === id ? { ...t, ...c } : t)) }));

/** Remplace la requête d'une tuile, même si son dashboard n'est pas ouvert. */
export async function mettreAJourLaTuile(dashboard: string, id: string, c: Pick<Tuile, 'sql'> & { colonnes: readonly ColonneLue[]; graphique?: Tuile['graphique'] }): Promise<boolean> {
  const { colonnes, graphique, ...reste } = c;
  const suite = { ...reste, colonnes: garderLesColonnes(colonnes), ...(graphique ? { graphique: champsUtiles(graphique) } : {}) };
  if (lire().ouvert?.id === dashboard) {
    if (!lire().ouvert!.tuiles.some((t) => t.id === id)) return false;
    changerLaTuile(id, suite);
    await enregistrerMaintenant();
    return true;
  }
  const trouve = await chercher(dashboard);
  if (!trouve?.dashboard.tuiles.some((t) => t.id === id)) return false;
  await ensuite({ ...trouve.dashboard, quand: Date.now(), tuiles: trouve.dashboard.tuiles.map((t) => (t.id === id ? { ...t, ...suite } : t)) });
  return true;
}

export function retirerLaTuile(id: string): void {
  modifier((d) => ({ ...d, tuiles: d.tuiles.filter((t) => t.id !== id) }));
  poser({ choix: lire().choix.filter((c) => c.tuile !== id), ...(lire().reglee === id ? { reglee: null } : {}) });
  const t = textes();
  useCompte.getState().annoncer(t.dashboards.tuileRetiree, { texte: t.commun.annuler, faire: revenir });
}

export const dupliquerLaTuile = (id: string): void =>
  modifier((d) => {
    const t = d.tuiles.find((x) => x.id === id);
    return t ? { ...d, tuiles: [...d.tuiles, { ...t, id: nouvelId(), place: placeLibre(d.tuiles, t.place) }] } : d;
  });

/** Note les nouvelles places après un déplacement. */
export const deplacer = (places: ReadonlyMap<string, Place>): void =>
  modifier((d) => {
    const change = d.tuiles.some((t) => {
      const p = places.get(t.id);
      return p && (p.x !== t.place.x || p.y !== t.place.y || p.l !== t.place.l || p.h !== t.place.h);
    });
    return change ? { ...d, tuiles: d.tuiles.map((t) => ({ ...t, place: places.get(t.id) ?? t.place })) } : d;
  });

// ------------------------------------------------------------------ variables, choix et relecture

export function poserLaVariable(ancien: string | null, v: Variable): void {
  modifier((d) => ({ ...d, variables: ancien === null ? [...d.variables, v] : d.variables.map((x) => (x.nom === ancien ? v : x)) }));
  poser({ valeurs: { ...lire().valeurs, [v.nom]: v.defaut } });
}

export const retirerLaVariable = (nom: string): void => modifier((d) => ({ ...d, variables: d.variables.filter((v) => v.nom !== nom) }));

export const donner = (nom: string, valeurs: Valeur[]): void => poser({ valeurs: { ...lire().valeurs, [nom]: valeurs } });

/** Choisit des points sur une tuile, ou les relâche. Une tuile n'a qu'un choix à la fois. */
export function choisir(tuile: string, filtres: Filtre[] | null): void {
  const autres = lire().choix.filter((c) => c.tuile !== tuile);
  poser({ choix: filtres ? [...autres, { tuile, filtres }] : autres });
}

export const relire = (): void => poser({ fraicheur: lire().fraicheur + 1, luLe: Date.now() });

// ------------------------------------------------------------------ compte

/** Fini quand tout ce que ce navigateur gardait a rejoint le compte. */
let arrivee: Promise<void> = Promise.resolve();

/** Ce qui a été fait sans compte, ou pendant une panne, rejoint le compte qu'on ouvre. */
async function rejoindreLeCompte(): Promise<void> {
  try {
    for (const d of Object.values(gardesIci())) {
      if (d.quand > 0) await envoyer(d, 0);
      const { [d.id]: _, ...autres } = gardesIci();
      garderIci(autres);
    }
    for (const [id, { dashboard, vu }] of Object.entries(enAttente())) {
      await envoyer(dashboard, vu);
      mettreEnAttente(id, null);
    }
  } catch {
    // Le reste attend ici la prochaine ouverture du site
  }
}

useCompte.subscribe((c, avant) => {
  if (c.compte?.email === avant.compte?.email) return;
  if (!c.compte) return void poser({ liste: null, ouvert: null, etat: 'chargement' });
  arrivee = rejoindreLeCompte();
  void arrivee.then(chargerLaListe);
  // Ouvert avant de se connecter, il vient maintenant du compte
  const id = lire().ouvert?.id;
  if (!id || lire().lecture) return;
  poser({ ouvert: null });
  void ouvrirLeDashboard(id);
});

avantDeSortir.push(enregistrerMaintenant);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void enregistrerMaintenant();
});
