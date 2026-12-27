import type { Echange, Resultat } from '@blocky-db/serveur/api';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCompte } from '../src/etat/compte.ts';
import { toutOublier, useDocuments } from '../src/etat/documents.ts';
import { useExecutions } from '../src/etat/execution.ts';
import { corrigerAvecLIa, extraire, niveauDe, oublierLaDiscussion, useIa } from '../src/etat/ia.ts';
import { FenetresIa } from '../src/ia/Fenetres.tsx';
import { VueIa } from '../src/ia/Panneau.tsx';
import { en } from '../src/langue/en.ts';
import { fr } from '../src/langue/fr.ts';

// jsdom ne sait pas ouvrir une fenêtre modale
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };

interface Appel {
  methode: string;
  url: string;
  corps: Record<string, unknown> | null;
  signal: AbortSignal | null;
}
let appels: Appel[] = [];
/** Réponse du serveur, par « MÉTHODE /adresse ». */
let serveur: Record<string, (a: Appel) => unknown> = {};
class Refuse {
  constructor(readonly statut: number, readonly erreur: object) {}
}

const DEPART = 'SELECT titre\nFROM jeux;';
const CLES = [{ fournisseur: 'anthropic' as const, adresse: null, enregistree: true }];
const MODELES = [{ id: 'claude-opus-5-6', nom: 'Claude Opus 5.6' }, { id: 'claude-haiku-5-5', nom: 'Claude Haiku 5.5' }];
const echange = (autres: Partial<Echange> = {}): Echange => ({
  id: 'e1', quand: 1, demande: 'Trie', texte: 'Triée par titre.', questions: [], modele: 'claude-opus-5-6', niveau: 'structure', lus: 1200, ecrits: 30,
  proposition: { sql: 'SELECT titre\nFROM jeux\nORDER BY titre;', avant: DEPART, etat: 'verifiee', erreur: null }, ...autres,
});
const onglet = () => useDocuments.getState().actif;
const adresse = () => `/api/ia/discussions/exemple:fr/${onglet()}`;
const initial = { ia: useIa.getState(), compte: useCompte.getState(), executions: useExecutions.getState() };

let racine: Root;
let page: HTMLElement;
const attendre = () => act(async () => { for (let k = 0; k < 6; k++) await new Promise((r) => setTimeout(r)); });
const afficher = async () => {
  await act(async () => racine.render(<><VueIa /><FenetresIa /></>));
  await attendre();
};
const texte = () => page.textContent!.replace(/\s+/g, ' ');
const bouton = (nom: string) => [...page.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(nom))!;
const cliquer = async (nom: string) => {
  expect(bouton(nom), nom).toBeTruthy();
  await act(async () => bouton(nom).click());
  await attendre();
};
const connecter = () => useCompte.setState({ compte: { email: 'a@exemple.fr', langue: 'fr', profil: 'courant', motDePasse: true }, pret: true });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('langue', 'fr');
  appels = [];
  useIa.setState({ ...initial.ia, choix: null }, true);
  useCompte.setState(initial.compte, true);
  useExecutions.setState(initial.executions, true);
  useDocuments.setState({ cle: '' });
  useDocuments.getState().ouvrir('exemple:fr', 'sqlite', [{ nom: 'Une', sql: DEPART }]);
  serveur = {
    'GET /api/bases': () => ({ bases: [], max: 5 }),
    'GET /api/connexions': () => ({ connexions: [] }),
    'GET /api/ia/cles': () => ({ cles: CLES }),
    'GET /api/ia/modeles/anthropic': () => ({ modeles: MODELES }),
    [`GET ${adresse()}`]: () => ({ echanges: [] }),
  };
  vi.stubGlobal('fetch', async (url: string, o: RequestInit = {}) => {
    const appel: Appel = { methode: o.method ?? 'GET', url, corps: o.body ? JSON.parse(String(o.body)) : null, signal: o.signal ?? null };
    appels.push(appel);
    const repondre = serveur[`${appel.methode} ${url}`];
    if (!repondre) return new Response(JSON.stringify({ erreur: { code: 'introuvable', detail: {} } }), { status: 404 });
    const r = await repondre(appel);
    return r instanceof Refuse ? new Response(JSON.stringify({ erreur: r.erreur }), { status: r.statut }) : new Response(JSON.stringify(r));
  });
  page = document.body.appendChild(document.createElement('div'));
  racine = createRoot(page);
});
afterEach(() => {
  act(() => racine.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

const prete = async () => {
  connecter();
  useIa.getState().choisir({ fournisseur: 'anthropic', modele: 'claude-opus-5-6' });
  await afficher();
};
const envois = () => appels.filter((a) => a.methode === 'POST');

describe('avant de pouvoir demander', () => {
  it('propose de se connecter, sans rien demander au serveur', async () => {
    useCompte.setState({ pret: true });
    await afficher();
    expect(texte()).toContain('Connectez-vous pour demander de l’aide à l’IA.');
    expect(appels).toEqual([]);
  });

  it('demande une clé, puis choisit un modèle qu’on connaît', async () => {
    connecter();
    serveur['GET /api/ia/cles'] = () => ({ cles: [] });
    serveur['PUT /api/ia/cles/anthropic'] = () => ({ cles: CLES, modeles: MODELES });
    await afficher();
    expect(texte()).toContain('Il faut la clé d’un fournisseur');
    await act(() => useIa.getState().ajouterUneCle('anthropic', 'k', '', true));
    expect(appels.at(-1)!.corps).toEqual({ cle: 'k', enregistrer: true });
    expect(useIa.getState().choix).toEqual({ fournisseur: 'anthropic', modele: 'claude-opus-5-6' });
    expect(texte()).toContain('Claude Opus 5.6');
    expect(JSON.stringify({ ...localStorage })).not.toContain('"k"');
  });

  it('laisse choisir le modèle des autres fournisseurs avant d’envoyer', async () => {
    connecter();
    const cles = [{ fournisseur: 'openai' as const, adresse: null, enregistree: false }];
    serveur['GET /api/ia/cles'] = () => ({ cles });
    serveur['GET /api/ia/modeles/openai'] = () => ({ modeles: [{ id: 'a', nom: 'a' }, { id: 'b', nom: 'b' }] });
    await afficher();
    act(() => useIa.getState().ecrire('Bonjour'));
    expect(bouton('Envoyer').disabled).toBe(true);
    await cliquer('Choisir un modèle');
    await cliquer('b');
    expect(bouton('Envoyer').disabled).toBe(false);
    expect(JSON.parse(localStorage.getItem('ia:modele')!)).toEqual({ fournisseur: 'openai', modele: 'b' });
  });

  it('oublie un modèle dont la clé n’est plus là', async () => {
    connecter();
    useIa.getState().choisir({ fournisseur: 'mistral', modele: 'x' });
    await afficher();
    expect([useIa.getState().choix, localStorage.getItem('ia:modele')]).toEqual([null, null]);
  });

  it('ne sert pas sur une requête partagée', async () => {
    connecter();
    act(() => useDocuments.getState().ouvrir('partage:x', 'sqlite', [{ nom: '', sql: DEPART }], true));
    await afficher();
    expect(texte()).toContain('L’IA ne travaille pas sur une requête partagée.');
    expect(page.querySelector('textarea')).toBeNull();
  });
});

describe('ce qui part', () => {
  const resultat: Resultat = {
    colonnes: [{ nom: 'titre', table: 'jeux', type: 'TEXT' }, { nom: 'brut', table: null, type: '' }], tronque: false, modifiees: null, duree: 1,
    lignes: Array.from({ length: 60 }, (_, k) => [k ? 'x'.repeat(500) : { entier: '9007199254740993' }, { octets: 3, debut: '00' }]),
  };
  const executer = () => useExecutions.setState({ parOnglet: { [onglet()]: { etat: 'fait', sql: DEPART, rang: 0, bilan: { resultats: [resultat], ecrit: false, annulables: 0 } } } });

  it('se limite à la structure tant qu’on n’a rien permis, et le dit', async () => {
    serveur[`POST ${adresse()}`] = () => ({ echange: echange() });
    executer();
    await prete();
    expect(texte()).toContain('Chaque demande part chez Anthropic avec la requête ouverte et la structure de la base.');
    expect(bouton('Commenter le résultat').disabled).toBe(true);
    await cliquer('Expliquer la requête');
    expect(envois()[0]!.corps).toEqual({ demande: 'Explique la requête', sql: DEPART, fournisseur: 'anthropic', modele: 'claude-opus-5-6', niveau: 'structure' });
  });

  it('joint le début du résultat quand on le permet, pour cette base seulement', async () => {
    serveur[`POST ${adresse()}`] = () => ({ echange: echange() });
    executer();
    await prete();
    await cliquer('Structure seule');
    await cliquer('Avec les résultats');
    expect([niveauDe('exemple:fr'), niveauDe('base:autre'), localStorage.getItem('ia:niveau:exemple:fr')]).toEqual(['resultats', 'structure', 'resultats']);
    await cliquer('Commenter le résultat');
    const { resultat: envoye } = envois()[0]!.corps as { resultat: { colonnes: string[]; lignes: unknown[][]; tronque: boolean } };
    expect([envoye.colonnes, envoye.lignes.length, envoye.tronque]).toEqual([['titre', 'brut'], 50, true]);
    expect(envoye.lignes[0]).toEqual(['9007199254740993', '(3 octets)']);
    expect(envoye.lignes[1]![0]).toHaveLength(201);
  });

  it('ne trouve rien à extraire sans tableau', () => {
    expect(extraire(undefined)).toBeNull();
    expect(extraire({ etat: 'fait', sql: '', rang: 0, bilan: { resultats: [{ ...resultat, colonnes: [] }], ecrit: true, annulables: 1 } })).toBeNull();
  });

  it('demande la correction d’une erreur avec son message', async () => {
    serveur[`POST ${adresse()}`] = () => ({ echange: echange() });
    const { ErreurApi } = await import('../src/api.ts');
    useExecutions.setState({ parOnglet: { [onglet()]: { etat: 'erreur', sql: DEPART, erreur: new ErreurApi(422, { code: 'moteur_sql', message: 'no such table: jeux', detail: {} }) } } });
    await prete();
    corrigerAvecLIa('La table manque.');
    await attendre();
    expect(envois()[0]!.corps).toMatchObject({ demande: 'Corrige l’erreur : La table manque.', erreur: 'no such table: jeux' });
  });
});

describe('proposition', () => {
  beforeEach(() => {
    serveur[`GET ${adresse()}`] = () => ({ echanges: [echange()] });
  });
  const sql = () => useDocuments.getState().onglets.find((o) => o.id === onglet())!.sql;

  it('retrouve la discussion, sans toucher à la requête', async () => {
    await prete();
    expect(texte()).toContain('Trie' + 'Triée par titre.');
    expect(texte()).toContain('vérifiée, pas exécutée');
    expect(texte()).toMatch(/1.200 jetons lus, 30 écrits/);
    expect(sql()).toBe(DEPART);
  });

  it('s’applique, puis s’annule', async () => {
    await prete();
    await cliquer('Appliquer');
    expect(sql()).toBe('SELECT titre\nFROM jeux\nORDER BY titre;');
    expect(useDocuments.getState().lu.instructions).toHaveLength(1);
    expect(texte()).toContain('Appliquée à la requête.');
    await cliquer('Annuler');
    expect(sql()).toBe(DEPART);
    expect(bouton('Appliquer')).toBeTruthy();
  });

  it('s’ouvre dans un nouvel onglet', async () => {
    await prete();
    await cliquer('Nouvel onglet');
    expect(useDocuments.getState().onglets.map((o) => o.sql)).toEqual([DEPART, 'SELECT titre\nFROM jeux\nORDER BY titre;']);
  });

  it('montre pourquoi la base la refuse', async () => {
    serveur[`GET ${adresse()}`] = () => ({ echanges: [echange({ proposition: { sql: 'SELECT x', avant: '', etat: 'refusee', erreur: 'no such column: x' } })] });
    await prete();
    expect(texte()).toContain('refusée par la base' + 'no such column: x');
  });
});

describe('attente et échecs', () => {
  it('s’arrête à la demande et rend le texte', async () => {
    serveur[`POST ${adresse()}`] = (a) => new Promise((_, echouer) => a.signal!.addEventListener('abort', () => echouer(new DOMException('', 'AbortError'))));
    await prete();
    act(() => useIa.getState().ecrire('Trie par titre'));
    await cliquer('Envoyer');
    expect(texte()).toContain('Claude Opus 5.6 écrit…');
    expect(useIa.getState().saisie).toBe('');
    await cliquer('Arrêter');
    expect(useIa.getState().saisie).toBe('Trie par titre');
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('explique un échec et permet de recommencer', async () => {
    const reponses = [new Refuse(422, { code: 'ia_credit', detail: { origine: 'balance too low' } }), { echange: echange() }];
    serveur[`POST ${adresse()}`] = () => reponses.shift();
    await prete();
    await cliquer('Expliquer la requête');
    expect(texte()).toContain('n’a plus de crédit');
    expect(texte()).toContain('balance too low');
    await cliquer('Réessayer');
    expect(envois().map((a) => a.corps!.demande)).toEqual(['Explique la requête', 'Explique la requête']);
    expect(texte()).toContain('Triée par titre.');
  });

  it('reprend une question proposée dans le champ', async () => {
    serveur[`GET ${adresse()}`] = () => ({ echanges: [echange({ proposition: null, questions: ['Combien de jeux ?'] })] });
    await prete();
    await cliquer('Combien de jeux ?');
    expect(page.querySelector('textarea')!.value).toBe('Combien de jeux ?');
    expect(envois()).toEqual([]);
  });
});

describe('oubli', () => {
  it('efface la discussion avec sa requête', async () => {
    serveur[`GET ${adresse()}`] = () => ({ echanges: [echange()] });
    await prete();
    const url = adresse();
    act(() => oublierLaDiscussion(onglet()));
    await attendre();
    expect(appels.some((a) => a.methode === 'DELETE' && a.url === url)).toBe(true);
  });

  it('ne laisse aucun réglage dans le navigateur après la déconnexion', () => {
    useIa.getState().choisir({ fournisseur: 'openai', modele: 'x' });
    useIa.getState().permettre('base:secrete', 'resultats');
    vi.useFakeTimers();
    toutOublier();
    vi.useRealTimers();
    expect(Object.keys(localStorage).filter((c) => c.startsWith('ia:'))).toEqual([]);
  });
});

it('chaque refus de l’IA et chaque état ont un texte dans les deux langues', () => {
  const codes = (t: typeof fr) => Object.keys(t.refus).filter((c) => c.startsWith('ia_')).sort();
  expect(codes(en)).toEqual(codes(fr));
  for (const cle of ['departs', 'demandes', 'parts', 'etats', 'niveaux'] as const) expect(Object.keys(en.ia[cle])).toEqual(Object.keys(fr.ia[cle]));
});
