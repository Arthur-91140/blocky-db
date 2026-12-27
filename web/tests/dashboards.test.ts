import type { Dashboard, Filtre, Tuile } from '@blocky-db/graphiques';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXEMPLE, dashboardExemple } from '../src/dashboards/exemples.ts';
import { modifierLaRequete } from '../src/dashboards/editeur.ts';
import { lireLeFichier, relier, sourcesDe } from '../src/dashboards/fichier.ts';
import { couperEnPages } from '../src/dashboards/image.ts';
import { filtresPour, requeteDe } from '../src/dashboards/terrain.ts';
import { useCompte } from '../src/etat/compte.ts';
import {
  ajouterAilleurs, ajouterUneTuile, chargerLaListe, choisir, creerUnDashboard, deplacer, enregistrerMaintenant, mettreAJourLaTuile, modifier, ouvrirLeDashboard, poserLaVariable, retablir, retirerLaTuile,
  revenir, supprimer, useDashboards,
} from '../src/etat/dashboards.ts';
import type { TuileNeuve } from '../src/etat/dashboards.ts';
import { toutOublier, useDocuments } from '../src/etat/documents.ts';
import { useExecutions, valeurSaisie } from '../src/etat/execution.ts';
import { adresseDe, aller, useRoute } from '../src/etat/route.ts';
import { useSources } from '../src/etat/sources.ts';

const e = () => useDashboards.getState();
const titres = () => e().ouvert!.tuiles.map((t) => t.titre);
const texte = (titre: string): TuileNeuve => ({ genre: 'texte', titre, texte: titre });
const gardes = () => JSON.parse(localStorage.getItem('dashboards') ?? '{}') as Record<string, Dashboard>;
const rouvrir = async (id: string) => {
  await enregistrerMaintenant();
  useDashboards.setState({ ouvert: null });
  await ouvrirLeDashboard(id);
};

beforeEach(() => {
  localStorage.removeItem('dashboards');
  localStorage.removeItem('dashboards:attente');
  useDashboards.setState({ liste: null, ouvert: null, vu: 0, passe: [], futur: [], valeurs: {}, choix: [], lecture: false });
});

describe('sans compte', () => {
  it('garde un dashboard dans le navigateur, avec ses retours en arrière', async () => {
    const id = await creerUnDashboard('Ventes');
    await ouvrirLeDashboard(id);
    for (const t of ['Une', 'Deux', 'Trois']) ajouterUneTuile(texte(t));
    revenir();
    revenir();
    retablir();
    await rouvrir(id);
    expect(titres()).toEqual(['Une', 'Deux']);
    await chargerLaListe();
    expect(e().liste).toEqual([{ id, nom: 'Ventes' }]);
    await supprimer(id);
    expect([e().liste, e().ouvert, gardes()]).toEqual([[], null, {}]);
  });

  it('propose l’exemple, garde ce qu’on y change et sait le remettre à neuf', async () => {
    await ouvrirLeDashboard(EXEMPLE);
    expect(gardes()).toEqual({});
    retirerLaTuile('carte');
    await rouvrir(EXEMPLE);
    expect(e().ouvert!.tuiles.some((t) => t.id === 'carte')).toBe(false);
    await supprimer(EXEMPLE);
    await ouvrirLeDashboard(EXEMPLE);
    expect(e().ouvert).toEqual(dashboardExemple('fr'));
  });

  it('ajoute et change une tuile sans ouvrir son dashboard', async () => {
    const id = await creerUnDashboard('Loin');
    expect(await ajouterAilleurs(id, { genre: 'tableau', titre: 'T', source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT 1' })).toBe('Loin');
    const [t] = gardes()[id]!.tuiles;
    expect(await mettreAJourLaTuile(id, t!.id, { sql: 'SELECT 2', colonnes: [] })).toBe(true);
    expect(gardes()[id]!.tuiles[0]).toMatchObject({ titre: 'T', sql: 'SELECT 2' });
    expect(await mettreAJourLaTuile(id, 'partie', { sql: 'SELECT 3', colonnes: [] })).toBe(false);
    expect(await ajouterAilleurs('inconnu', texte('x'))).toBeNull();
  });

  it('n’enregistre pas un déplacement qui ne déplace rien', async () => {
    await ouvrirLeDashboard(await creerUnDashboard('Places'));
    ajouterUneTuile(texte('Une'));
    const { id, place } = e().ouvert!.tuiles[0]!;
    deplacer(new Map([[id, { ...place }]]));
    expect(e().passe).toHaveLength(1);
    deplacer(new Map([[id, { ...place, x: place.x + 1 }]]));
    expect([e().passe.length, e().ouvert!.tuiles[0]!.place.x]).toEqual([2, place.x + 1]);
  });

  it('efface aussi les dashboards en quittant le compte', async () => {
    await creerUnDashboard('Secret');
    localStorage.setItem('dashboards:attente', '{}');
    toutOublier();
    expect(Object.keys(localStorage).filter((c) => c.startsWith('dashboards'))).toEqual([]);
  });
});

describe('avec le compte', () => {
  let serveur: Map<string, { dashboard: Dashboard; vu: number }>;
  let panne = false;
  const compte = { email: 'a@exemple.fr', langue: 'fr', profil: 'courant', motDePasse: true } as const;

  beforeEach(() => {
    serveur = new Map();
    panne = false;
    vi.stubGlobal('fetch', async (adresse: string, r: RequestInit = {}) => {
      if (panne) throw new TypeError('fetch failed');
      const rendre = (corps: object, status = 200) => new Response(JSON.stringify(corps), { status });
      const id = /\/api\/dashboards\/(.+)$/.exec(adresse)?.[1];
      if (!id) return rendre({ dashboards: [...serveur.values()].map(({ dashboard: d, vu }) => ({ id: d.id, nom: d.nom, vu })) });
      const garde = serveur.get(id);
      if (r.method === 'PUT') {
        const { dashboard, vu } = JSON.parse(String(r.body)) as { dashboard: Dashboard; vu: number };
        if (vu !== (garde?.vu ?? 0)) return rendre({ erreur: { code: 'dashboard_change', detail: garde ?? {} } }, 409);
        serveur.set(id, { dashboard, vu: vu + 1 });
        return rendre({ vu: vu + 1 });
      }
      if (!garde) return rendre({ erreur: { code: 'dashboard_absent', detail: {} } }, 404);
      if (r.method === 'DELETE') return serveur.delete(id), rendre({});
      return rendre(garde);
    });
  });
  afterEach(() => {
    useCompte.setState({ compte: null, annonce: null });
    vi.unstubAllGlobals();
  });
  const connecter = async () => {
    useDashboards.setState({ liste: null });
    useCompte.setState({ compte });
    await vi.waitFor(() => expect(e().liste).not.toBeNull());
  };

  it('y emporte les dashboards faits sans compte, et vide le navigateur', async () => {
    const id = await creerUnDashboard('Avant');
    await connecter();
    expect(serveur.get(id)?.dashboard.nom).toBe('Avant');
    expect(gardes()).toEqual({});
    expect(e().liste).toEqual([{ id, nom: 'Avant', vu: 1 }]);
  });

  it('enregistre à la suite de sa propre version', async () => {
    await connecter();
    const id = await creerUnDashboard('Suivi');
    await ouvrirLeDashboard(id);
    modifier((d) => ({ ...d, nom: 'Suivi 2' }));
    await enregistrerMaintenant();
    ajouterUneTuile(texte('Une'));
    await enregistrerMaintenant();
    expect(serveur.get(id)).toMatchObject({ vu: 3, dashboard: { nom: 'Suivi 2', tuiles: [{ titre: 'Une' }] } });
  });

  it('ne perd aucune des deux versions quand le dashboard a changé ailleurs', async () => {
    await connecter();
    const id = await creerUnDashboard('Partagé');
    await ouvrirLeDashboard(id);
    aller({ page: 'dashboards', id });
    serveur.set(id, { dashboard: { ...serveur.get(id)!.dashboard, nom: 'Venu d’ailleurs' }, vu: 7 });
    ajouterUneTuile(texte('Mienne'));
    await enregistrerMaintenant();
    expect(serveur.get(id)!.dashboard.nom).toBe('Venu d’ailleurs');
    const copie = e().ouvert!;
    expect([copie.id === id, copie.nom, titres()]).toEqual([false, 'Partagé (copie)', ['Mienne']]);
    expect(serveur.get(copie.id)!.dashboard.tuiles).toHaveLength(1);
    expect(useRoute.getState().route).toEqual({ page: 'dashboards', id: copie.id });
  });

  it('ne ramène pas de l’éditeur pour montrer une copie', async () => {
    await connecter();
    const id = await creerUnDashboard('Loin des yeux');
    await ouvrirLeDashboard(id);
    aller({ page: 'editeur' });
    serveur.set(id, { ...serveur.get(id)!, vu: 7 });
    ajouterUneTuile(texte('Mienne'));
    await enregistrerMaintenant();
    expect([serveur.size, useRoute.getState().route.page]).toEqual([2, 'editeur']);
  });

  it('garde dans le navigateur ce que le compte n’a pas reçu, et le renvoie', async () => {
    await connecter();
    const id = await creerUnDashboard('Fragile');
    await ouvrirLeDashboard(id);
    panne = true;
    ajouterUneTuile(texte('Pendant la panne'));
    await enregistrerMaintenant();
    expect(useCompte.getState().annonce?.texte).toContain('Vos changements attendent dans ce navigateur');
    expect(serveur.get(id)!.dashboard.tuiles).toEqual([]);

    // La page se ferme, puis se rouvre plus tard : le dashboard demandé attend que tout soit arrivé
    panne = false;
    useCompte.setState({ compte: null });
    useCompte.setState({ compte });
    await ouvrirLeDashboard(id);
    expect([titres(), e().vu, serveur.size]).toEqual([['Pendant la panne'], 2, 1]);
    expect(localStorage.getItem('dashboards:attente')).toBeNull();
  });

  it('ne fait pas de copie d’une version que le compte a déjà reçue', async () => {
    await connecter();
    const id = await creerUnDashboard('Envoyé');
    localStorage.setItem('dashboards:attente', JSON.stringify({ [id]: { dashboard: serveur.get(id)!.dashboard, vu: 0 } }));
    useCompte.setState({ compte: null });
    useCompte.setState({ compte });
    await ouvrirLeDashboard(id);
    expect([serveur.size, e().ouvert!.nom, localStorage.getItem('dashboards:attente')]).toEqual([1, 'Envoyé', null]);
  });

  it('finit d’enregistrer avant de fermer la session', async () => {
    await connecter();
    const id = await creerUnDashboard('Dernier geste');
    await ouvrirLeDashboard(id);
    ajouterUneTuile(texte('Juste avant'));
    await useCompte.getState().sortir();
    expect(serveur.get(id)!.dashboard.tuiles).toHaveLength(1);
  });
});

describe('tuiles', () => {
  const tuile: Tuile = { id: 't', genre: 'tableau', titre: '', place: { x: 0, y: 0, l: 1, h: 1 }, source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT pays FROM joueurs WHERE pays IN (:pays) AND id > :min' };

  it('met les valeurs des variables à leur place', () => {
    expect(requeteDe(tuile, { pays: ['France', 'Côte d\'Ivoire'], min: [3] })).toBe("SELECT pays FROM joueurs WHERE pays IN ('France', 'Côte d''Ivoire') AND id > 3");
    expect(requeteDe(tuile, {})).toBe('SELECT pays FROM joueurs WHERE pays IN (NULL) AND id > NULL');
  });

  it.each(['DELETE FROM joueurs', 'SELECT 1; DELETE FROM joueurs', 'PRAGMA table_info(joueurs)'])('refuse de relancer « %s »', (sql) => {
    expect(requeteDe({ ...tuile, sql }, {})).toBeNull();
  });

  it('se filtre sur les choix des autres, quand elle a la colonne', () => {
    const f = (colonne: string): Filtre => ({ colonne, valeurs: ['x'] });
    const choix = [{ tuile: 'autre', filtres: [f('pays'), f('jeu')] }, { tuile: 't', filtres: [f('pays')] }];
    expect(filtresPour(tuile, [{ nom: 'pays' }], choix)).toEqual([f('pays')]);
    expect(filtresPour({ ...tuile, fixe: true }, [{ nom: 'pays' }], choix)).toEqual([]);
  });

  it('n’a qu’un choix à la fois, oublié avec elle', async () => {
    await ouvrirLeDashboard(EXEMPLE);
    choisir('jeux', [{ colonne: 'titre', valeurs: ['Portal 2'] }]);
    choisir('jeux', [{ colonne: 'titre', valeurs: ['Hades'] }]);
    choisir('carte', [{ colonne: 'pays', valeurs: ['France'] }]);
    expect(e().choix.map((c) => c.filtres[0]!.valeurs[0])).toEqual(['Hades', 'France']);
    retirerLaTuile('jeux');
    expect(e().choix.map((c) => c.tuile)).toEqual(['carte']);
  });

  it('part de la valeur de départ d’une variable qu’on ajoute', async () => {
    await ouvrirLeDashboard(EXEMPLE);
    poserLaVariable(null, { nom: 'annee', libelle: 'Année', genre: 'nombre', defaut: [2026] });
    expect(e().valeurs).toEqual({ pays: [], annee: [2026] });
  });
});

describe('fichier', () => {
  const d = dashboardExemple('fr');
  const fichier = (contenu: string) => new File([contenu], 'd.json');

  it('se relit tel qu’il a été écrit', async () => {
    expect(await lireLeFichier(fichier(JSON.stringify({ format: 'blocky-db/dashboard', version: 1, dashboard: d })))).toEqual(d);
    for (const faux of ['', '[]', '{"a":1}', 'pas du JSON']) expect(await lireLeFichier(fichier(faux))).toBeNull();
  });

  it('passe d’une base à une autre, choix des variables compris', () => {
    expect(sourcesDe(d)).toEqual([{ source: 'exemple:fr', dialecte: 'sqlite' }]);
    const sien = relier(d, { 'exemple:fr': 'base:42' });
    expect(sourcesDe(sien)).toEqual([{ source: 'base:42', dialecte: 'sqlite' }]);
    expect(sien.variables[0]!.choix!.source).toBe('base:42');
  });
});

describe('pages à imprimer', () => {
  const t = (haut: number, bas: number) => ({ haut, bas });

  it('coupe entre les tuiles', () => {
    expect(couperEnPages([t(0, 200), t(210, 550), t(210, 550), t(560, 900)], 640, 700)).toEqual([[0, 550], [550, 900]]);
  });

  it('ne coupe pas là où une voisine dépasse', () => {
    expect(couperEnPages([t(0, 300), t(0, 450), t(310, 600), t(460, 900)], 500, 1000)).toEqual([[0, 500], [500, 900]]);
  });

  it('coupe une tuile plus haute qu’une page, et ne tourne pas en rond', () => {
    expect(couperEnPages([t(0, 1500)], 600, 700)).toEqual([[0, 600], [600, 1300], [1300, 1500]]);
    expect(couperEnPages([], 600, 700)).toEqual([]);
  });
});

describe('adresses', () => {
  it('retrouve la page et revient en arrière', async () => {
    aller({ page: 'dashboards', id: 'abc' });
    expect(location.pathname).toBe('/d/abc');
    aller({ page: 'editeur' });
    expect(location.pathname).toBe('/');
    history.back();
    await vi.waitFor(() => expect(useRoute.getState().route).toEqual({ page: 'dashboards', id: 'abc' }));
    expect(adresseDe({ page: 'dashboards', id: null })).toBe('/d');
  });
});

describe('aller-retour avec l’éditeur', () => {
  afterEach(() => vi.unstubAllGlobals());
  const jeux = dashboardExemple('fr').tuiles.find((t) => t.id === 'jeux')!;
  const servir = (schema: () => Response) =>
    vi.stubGlobal('fetch', async (adresse: string) => (adresse.endsWith('/schema') ? schema() : new Response(JSON.stringify({ resultats: [], ecrit: false, annulables: 0 }))));

  it('attend que la base soit lue avant d’ouvrir la requête, et ne l’ouvre qu’une fois', async () => {
    servir(() => new Response(JSON.stringify({ nom: 'jeux', dialecte: 'sqlite', tables: [], annulables: 0 })));
    useSources.setState({ cle: 'exemple', etat: 'chargement', erreur: null });
    useDocuments.setState({ cle: '' });
    for (let k = 0; k < 2; k++) await modifierLaRequete(EXEMPLE, jeux);
    const { cle, onglets, actif } = useDocuments.getState();
    expect([cle, onglets.filter((o) => o.tuile?.id === 'jeux').length]).toEqual(['exemple:fr', 1]);
    expect(onglets.find((o) => o.id === actif)).toMatchObject({ nom: 'Jeux les plus joués', sql: jeux.sql, graphique: jeux.graphique, tuile: { dashboard: EXEMPLE, id: 'jeux' } });
    expect(useRoute.getState().route.page).toBe('editeur');
  });

  it('laisse demander le mot de passe sans parler de base absente', async () => {
    servir(() => new Response(JSON.stringify({ erreur: { code: 'mot_de_passe_requis', detail: { connexion: 'x' } } }), { status: 409 }));
    useCompte.setState({ annonce: null });
    aller({ page: 'dashboards', id: 'd' });
    await modifierLaRequete('d', { ...jeux, source: 'pg:x', dialecte: 'postgres' });
    expect([useCompte.getState().annonce, useRoute.getState().route.page]).toEqual([null, 'dashboards']);
    useSources.setState({ cle: 'exemple', erreur: null });
  });
});

describe('variables dans l’éditeur', () => {
  it('tape une valeur, la base reçoit la bonne', () => {
    expect([valeurSaisie(' 12 ', 'sqlite'), valeurSaisie('012', 'sqlite'), valeurSaisie('12', 'postgres'), valeurSaisie('  ', 'sqlite')]).toEqual([12, '012', '12', null]);
    useDocuments.getState().ouvrir('variables', 'sqlite', [{ nom: '', sql: 'SELECT 1' }]);
    useExecutions.getState().donner('pays', 'France');
    expect(useExecutions.getState().avecValeurs('SELECT :pays, :autre')).toBe("SELECT 'France', NULL");
  });
});
