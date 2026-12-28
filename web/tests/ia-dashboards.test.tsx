import type { Echange, TuileProposee, TuilesProposees } from '@blocky-db/serveur/api';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adopter, basePrincipale, commenterLaTuile, corrigerLaTuile, enPlace, sujetDuDashboard } from '../src/dashboards/assistant.ts';
import { dashboardExemple } from '../src/dashboards/exemples.ts';
import { PanneauIa } from '../src/dashboards/PanneauIa.tsx';
import { dessinees } from '../src/dashboards/Tuile.tsx';
import { useCompte } from '../src/etat/compte.ts';
import { montrerLeDashboard, revenir, useDashboards } from '../src/etat/dashboards.ts';
import { useDocuments } from '../src/etat/documents.ts';
import { useGraphiques } from '../src/etat/graphiques.ts';
import { niveauDe, useIa } from '../src/etat/ia.ts';
import { memeGraphique } from '../src/ia/GraphiquePropose.tsx';
import { VueIa } from '../src/ia/Panneau.tsx';

interface Appel {
  methode: string;
  url: string;
  corps: Record<string, any>;
}
let appels: Appel[] = [];
let reponse: Partial<Echange> = {};
let racine: Root;
let page: HTMLElement;
const initial = { ia: useIa.getState(), compte: useCompte.getState() };

const e = () => useDashboards.getState();
const texte = () => page.textContent!.replace(/\s+/g, ' ');
const attendre = () => act(async () => { for (let k = 0; k < 8; k++) await new Promise((r) => setTimeout(r)); });
const boutons = (nom: string) => [...page.querySelectorAll('button')].filter((b) => b.textContent!.trim().startsWith(nom));
const cliquer = async (nom: string) => {
  expect(boutons(nom), nom).not.toEqual([]);
  await act(async () => boutons(nom)[0]!.click());
  await attendre();
};
const envois = () => appels.filter((a) => a.methode === 'POST' && a.url.startsWith('/api/ia/'));

const parMois = { type: 'barres', champs: { x: [{ colonne: 'debut', pas: 'mois' }], y: [{ colonne: '*', calcul: 'compte' }] } } as const;
const tuile = (titre: string, autres: Partial<TuileProposee> = {}): TuileProposee =>
  ({ remplace: null, genre: 'graphique', titre, sql: 'SELECT debut FROM parties', graphique: { ...parMois, champs: { x: [...parMois.champs.x], y: [...parMois.champs.y] } }, taille: { l: 6, h: 8 }, etat: 'verifiee', erreur: null, ...autres });
const vide = { id: 'neuf', nom: 'Dashboard sans nom', tuiles: [], variables: [], rythme: 0, quand: 1 } as const;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('langue', 'fr');
  appels = [];
  reponse = {};
  useIa.setState({ ...initial.ia, choix: { fournisseur: 'anthropic', modele: 'claude-opus-5-6' }, discussions: {} }, true);
  vi.stubGlobal('fetch', async (url: string, o: RequestInit = {}) => {
    const appel = { methode: o.method ?? 'GET', url, corps: o.body ? JSON.parse(String(o.body)) : {} };
    appels.push(appel);
    const rendre = (corps: object, statut = 200) => new Response(JSON.stringify(corps), { status: statut });
    if (url === '/api/ia/cles') return rendre({ cles: [{ fournisseur: 'anthropic', adresse: null, enregistree: true }] });
    if (url.startsWith('/api/ia/modeles/')) return rendre({ modeles: [{ id: 'claude-opus-5-6', nom: 'Claude Opus 5.6' }] });
    if (url.endsWith('/valeurs')) return rendre({ colonnes: [{ nom: 'debut', type: 'TEXT' }], lignes: [['2026-01-02 10:00'], ['2026-02-03 11:00']], tronque: false });
    if (url.startsWith('/api/ia/') && appel.methode === 'POST') {
      return rendre({ echange: { id: String(appels.length), quand: 1, demande: appel.corps.demande, texte: '', questions: [], proposition: null, modele: 'm', niveau: 'structure', lus: 0, ecrits: 0, ...reponse } });
    }
    if (url.startsWith('/api/ia/discussions/')) return rendre({ echanges: [] });
    if (url.startsWith('/api/dashboards')) return rendre(appel.methode === 'PUT' ? { vu: 1 } : { dashboards: [] });
    return rendre({ bases: [], connexions: [] });
  });
  useCompte.setState({ ...initial.compte, compte: { email: 'a@exemple.fr', langue: 'fr', profil: 'courant', motDePasse: true }, pret: true }, true);
  await attendre();
  page = document.body.appendChild(document.createElement('div'));
  racine = createRoot(page);
});
afterEach(() => {
  act(() => racine.unmount());
  page.remove();
  dessinees.clear();
  useCompte.setState({ compte: null, annonce: null });
  vi.unstubAllGlobals();
});

const ouvrir = async (d: Parameters<typeof montrerLeDashboard>[0]) => {
  montrerLeDashboard(d, 0);
  await act(async () => racine.render(<PanneauIa />));
  await attendre();
};

describe('composer', () => {
  const proposees: TuilesProposees = {
    nom: 'Suivi des parties',
    tuiles: [
      tuile('Par mois', { sql: 'SELECT debut FROM parties WHERE :pays IS NULL' }), { remplace: null, genre: 'texte', titre: '', texte: '# Suivi', etat: 'verifiee', erreur: null },
      tuile('Absente', { sql: 'SELECT x FROM y', etat: 'refusee', erreur: 'no such table: y' }),
    ],
    variables: [{ nom: 'pays', libelle: 'Pays', genre: 'liste', defaut: [], choix: 'SELECT pays FROM joueurs' }, { nom: 'inutile', libelle: 'Inutile', genre: 'texte', defaut: [] }],
  };

  it('ne pose rien sans un clic, puis pose tout ce qui tient debout, d’un seul geste', async () => {
    reponse = { texte: 'Voici.', dashboard: proposees };
    await ouvrir({ ...vide, tuiles: [], variables: [] });
    expect(texte()).toContain('Chaque demande part chez Anthropic avec les titres et les requêtes des tuiles et la structure de la base.');
    await act(() => useIa.getState().envoyer('Suivre les parties', sujetDuDashboard('exemple:fr', 'neuf')));
    await attendre();
    expect(envois()[0]).toMatchObject({ url: '/api/ia/dashboards/exemple:fr/neuf', corps: { demande: 'Suivre les parties', niveau: 'structure', nom: 'Dashboard sans nom', tuiles: [] } });
    expect(texte()).toContain('Par mois');
    expect(texte()).toContain('no such table: y');
    expect(e().ouvert!.tuiles).toEqual([]);

    await cliquer('Tout ajouter');
    expect(e().ouvert).toMatchObject({
      nom: 'Suivi des parties',
      tuiles: [
        { titre: 'Par mois', source: 'exemple:fr', dialecte: 'sqlite', place: { x: 0, y: 0, l: 6, h: 8 }, graphique: parMois, colonnes: [{ nom: 'debut', genre: 'date' }] },
        { genre: 'texte', texte: '# Suivi' },
      ],
      // Seule la variable dont une tuile se sert est créée
      variables: [{ nom: 'pays', choix: { source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT pays FROM joueurs' } }],
    });
    expect([texte().match(/En place/g)?.length, boutons('Tout ajouter')]).toEqual([2, []]);
    act(revenir);
    expect(e().ouvert).toMatchObject({ nom: 'Dashboard sans nom', tuiles: [], variables: [] });
  });

  it('remplace une tuile sans la déplacer', async () => {
    const d = dashboardExemple('fr');
    montrerLeDashboard({ ...d, tuiles: d.tuiles.map((t) => (t.id === 'jeux' ? { ...t, fixe: true } : t)) }, 0);
    const avant = d.tuiles.find((t) => t.id === 'jeux')!;
    const neuve = tuile('Jeux réparés', { remplace: 'jeux' });
    await adopter('exemple:fr', { tuiles: [neuve], variables: [] }, [neuve]);
    expect(e().ouvert!.tuiles).toHaveLength(d.tuiles.length);
    expect(e().ouvert!.tuiles.find((t) => t.id === 'jeux')).toMatchObject({ titre: 'Jeux réparés', place: avant.place, fixe: true, sql: neuve.sql });
    expect(enPlace(e().ouvert!, neuve)).toBe(true);
    // Un nom choisi par l'utilisateur ne change pas
    expect(e().ouvert!.nom).toBe(d.nom);
  });

  it('part de la base que le dashboard emploie le plus', () => {
    const d = dashboardExemple('en');
    expect(basePrincipale(d)).toBe('exemple:en');
    useDocuments.setState({ cle: '' });
    expect(basePrincipale({ ...d, tuiles: [] })).toBe('exemple:fr');
  });
});

describe('commenter et corriger', () => {
  const resultat = { colonnes: [{ nom: 'debut', type: 'TEXT' }], lignes: Array.from({ length: 80 }, (_, k) => [`ligne ${k}`]), tronque: false };
  const montrer = (id: string) => dessinees.set(id, { contexte: { current: null }, lignes: { current: resultat }, element: document.createElement('div') });

  it('attend l’accord avant d’envoyer ce que montre une tuile', async () => {
    const d = dashboardExemple('fr');
    await ouvrir(d);
    montrer('dernieres');
    const t = d.tuiles.find((x) => x.id === 'dernieres')!;
    commenterLaTuile(t);
    await attendre();
    expect(useIa.getState().saisie).toBe('Commente la tuile « Dernières parties »');
    expect(texte()).toContain('ses valeurs doivent partir chez Anthropic. L’accord vaudra ensuite pour toutes vos demandes sur');
    // Sans l'accord, ni le bouton ni la touche Entrée n'envoient une demande vide de chiffres
    expect(boutons('Envoyer')[0]!.disabled).toBe(true);
    await act(async () => void page.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await attendre();
    expect(envois()).toEqual([]);

    reponse = { texte: 'Beaucoup de parties en décembre.' };
    await cliquer('Permettre et envoyer');
    expect(boutons('Permettre et envoyer')).toEqual([]);
    expect(envois()).toHaveLength(1);
    const { corps } = envois()[0]!;
    expect(corps.niveau).toBe('resultats');
    expect(corps.visee).toEqual({ id: 'dernieres' });
    expect(corps.valeurs).toEqual([{ id: 'dernieres', resultat: { colonnes: ['debut'], lignes: resultat.lignes.slice(0, 50), tronque: true } }]);

    await cliquer('En faire une note');
    expect(e().ouvert!.tuiles.at(-1)).toMatchObject({ genre: 'texte', titre: 'Ce qu’il faut retenir', texte: 'Beaucoup de parties en décembre.' });
  });

  it('laisse partir une autre demande sans les résultats', async () => {
    const d = dashboardExemple('fr');
    await ouvrir(d);
    montrer('dernieres');
    commenterLaTuile(d.tuiles.find((x) => x.id === 'dernieres')!);
    await attendre();
    act(() => useIa.getState().ecrire('Ajoute les parties par pays'));
    expect(boutons('Permettre et envoyer')).toEqual([]);
    await cliquer('Envoyer');
    expect(envois()[0]!.corps).toMatchObject({ demande: 'Ajoute les parties par pays', niveau: 'structure' });
  });

  it('ne commente pas une tuile qui ne montre rien', async () => {
    const d = dashboardExemple('fr');
    await ouvrir(d);
    useIa.getState().permettre('exemple:fr', 'resultats');
    commenterLaTuile(d.tuiles.find((x) => x.id === 'dernieres')!);
    await attendre();
    expect(envois()).toEqual([]);
    expect([useIa.getState().saisie, useCompte.getState().annonce?.texte]).toEqual(['', 'Cette tuile ne montre aucune valeur pour l’instant']);
  });

  it('demande l’accord et répond pour la base de la tuile, pas pour celle du dashboard', async () => {
    const ailleurs = 'base:00000000-0000-4000-8000-000000000000';
    const d = dashboardExemple('fr');
    const t = { ...d.tuiles.find((x) => x.id === 'dernieres')!, source: ailleurs };
    await ouvrir({ ...d, tuiles: d.tuiles.map((x) => (x.id === t.id ? t : x)) });
    montrer(t.id);
    reponse = { texte: 'Rien de neuf ailleurs.' };
    commenterLaTuile(t);
    await attendre();
    await cliquer('Permettre et envoyer');
    expect(envois()[0]).toMatchObject({ url: `/api/ia/dashboards/${ailleurs}/${d.id}`, corps: { niveau: 'resultats', valeurs: [{ id: t.id }] } });
    expect(texte()).toContain('Rien de neuf ailleurs.');
    expect([niveauDe('exemple:fr'), niveauDe(ailleurs)]).toEqual(['structure', 'resultats']);
  });

  it('envoie la requête d’une tuile en panne avec son erreur, jamais celles d’une autre base', async () => {
    const d = dashboardExemple('fr');
    d.tuiles[1] = { ...d.tuiles[1]!, source: 'base:00000000-0000-4000-8000-000000000000', sql: 'SELECT secret FROM ailleurs' };
    await ouvrir(d);
    montrer('dernieres');
    corrigerLaTuile(d.tuiles[4]!, 'La colonne manque.', 'no such column: x');
    await attendre();
    const { corps } = envois()[0]!;
    expect(corps).toMatchObject({ demande: 'Corrige la tuile « Parties jouées » : La colonne manque.', visee: { id: 'mois', erreur: 'no such column: x' } });
    expect(JSON.stringify(corps)).not.toMatch(/secret|ailleurs|ligne 0|Cliquez sur une barre/);
    expect(corps.valeurs).toBeUndefined();
  });
});

describe('graphique proposé dans l’éditeur', () => {
  beforeEach(async () => {
    useDocuments.setState({ cle: '' });
    useDocuments.getState().ouvrir('exemple:fr', 'sqlite', [{ nom: 'Une', sql: 'SELECT debut FROM parties' }]);
    useGraphiques.setState({ montres: {}, histoires: {} });
    await act(async () => racine.render(<VueIa />));
    await attendre();
  });
  const onglet = () => useDocuments.getState().onglets[0]!;

  it('se pose et s’annule sans toucher à la requête', async () => {
    reponse = { texte: 'En barres.', graphique: { propose: tuile('').graphique!, erreur: null } };
    await cliquer('Proposer un graphique');
    expect(envois()[0]!.corps).toMatchObject({ demande: 'Propose un graphique pour cette requête', sql: 'SELECT debut FROM parties' });
    expect(texte()).toContain('Barres' + 'Axe horizontal' + 'debut (mois)' + 'Valeur' + 'Nombre de lignes');
    expect(onglet().graphique).toBeUndefined();
    await cliquer('Appliquer');
    expect(memeGraphique(onglet().graphique as never, tuile('').graphique!)).toBe(true);
    expect([useGraphiques.getState().montres[onglet().id], onglet().sql]).toEqual([true, 'SELECT debut FROM parties']);
    expect(texte()).toContain('Prêt : exécutez la requête pour le voir.');
    await cliquer('Annuler');
    expect(onglet().graphique).toBeUndefined();
  });

  it('s’applique avec sa requête quand les deux vont ensemble', async () => {
    reponse = { texte: 'Voilà.', proposition: { sql: 'SELECT debut, score FROM parties', avant: onglet().sql, etat: 'verifiee', erreur: null }, graphique: { propose: tuile('').graphique!, erreur: null } };
    await cliquer('Améliorer la requête');
    await cliquer('Appliquer');
    expect(onglet().sql).toBe('SELECT debut, score FROM parties');
    expect(onglet().graphique).toEqual(tuile('').graphique);
  });

  it('ne laisse pas poser un graphique qui ne convient pas', async () => {
    reponse = { texte: 'Hum.', graphique: { propose: tuile('').graphique!, erreur: 'il manque « y »' } };
    await cliquer('Proposer un graphique');
    expect(texte()).toContain('ne convient pas à la requête' + 'il manque « y »');
    expect(boutons('Appliquer')[0]!.disabled).toBe(true);
  });
});
