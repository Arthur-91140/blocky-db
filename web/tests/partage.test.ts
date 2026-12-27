import type { Dashboard, Donnees, Photo } from '@blocky-db/graphiques';
import type { TableSchema } from '@blocky-db/sql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compterDans } from '../src/dashboards/photo.ts';
import { dashboardExemple } from '../src/dashboards/exemples.ts';
import { sansReperes, tablesCitees } from '../src/etat/partage.ts';
import { PhotoTropLourde, peser } from '../src/partage/Fenetre.tsx';

const table = (nom: string, vers: string[] = []): TableSchema => ({
  schema: null, nom, genre: 'table', colonnes: [], lignes: 42, cles: vers.map((t) => ({ colonnes: ['x_id'], table: t, cibles: ['id'] })),
});

it('ne partage que les tables citées, sans leur nombre de lignes', () => {
  const tables = [table('jeux', ['studios', 'genres']), table('studios'), table('genres'), table('salaires')];
  const citees = tablesCitees('SELECT * FROM Jeux j JOIN "studios" s ON s.id = j.studio_id -- mes_genres', tables);
  expect(citees.map((t) => [t.nom, t.lignes, t.cles.map((c) => c.table)])).toEqual([['jeux', null, ['studios']], ['studios', null, []]]);
});

it('ne dit rien des bases privées d’un dashboard, pas même leur repère', () => {
  const exemple = dashboardExemple('fr');
  expect(sansReperes(exemple)).toEqual(exemple);
  const prive: Dashboard = { ...exemple, tuiles: exemple.tuiles.map((t, k) => (t.source ? { ...t, source: k % 2 ? 'base:aaa' : 'pg:bbb' } : t)), variables: exemple.variables.map((v) => ({ ...v, choix: { ...v.choix!, source: 'base:aaa' } })) };
  const montre = sansReperes(prive);
  expect(JSON.stringify(montre)).not.toMatch(/aaa|bbb/);
  // Deux tuiles d'une même base le restent, choix des variables compris
  const [a, b, c] = [montre.tuiles[1]!.source!, montre.tuiles[5]!.source!, montre.variables[0]!.choix!.source];
  expect([a === b, b === c, /^base:[0-9a-f-]{36}$/.test(a), /^pg:[0-9a-f-]{36}$/.test(montre.tuiles[0]!.source!)]).toEqual([true, true, true, true]);
});

describe('photo', () => {
  const tableau = (lignes: number, taille = 10): Photo => ({ resultat: { colonnes: [{ nom: 'a', type: '' }], lignes: Array.from({ length: lignes }, () => ['x'.repeat(taille)]), tronque: false } });

  it('annonce combien de valeurs partiront', () => {
    const vide = { dimensions: [], mesures: [], regroupe: true, precision: 'exacte', representees: 0, requetes: [], lignes: [['a', 1], ['b', 2]] } satisfies Donnees;
    expect(compterDans(tableau(12))).toBe(12);
    expect(compterDans({ donnees: vide })).toBe(2);
    expect(compterDans({ donnees: { ...vide, ecartes: [['a', 9]] } })).toBe(3);
    expect(compterDans({ donnees: { ...vide, lignes: [], resume: [{ separent: [], de: 0, a: 1, n: 50, valeurs: [] }] } })).toBe(1);
  });

  it('refuse d’en couper un bout : elle nomme ce qui pèse le plus', () => {
    const dire = (mo: string, max: string, nom: string) => `${mo}/${max} ${nom}`;
    expect(() => peser([{ nom: 'Petite', photo: tableau(10) }], dire)).not.toThrow();
    expect(() => peser([{ nom: 'Petite', photo: tableau(10) }, { nom: 'Grosse', photo: tableau(7000, 1000) }], dire)).toThrow(new PhotoTropLourde('7,1/5,8 Grosse'));
  });
});

describe('à l’arrivée d’un lien', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    history.replaceState(null, '', '/');
  });
  /** La clé du lien se lit une fois, au chargement de la page. */
  const arriver = async (partage: object) => {
    history.replaceState(null, '', '/p/AbCdEfGhIjKl');
    vi.resetModules();
    vi.stubGlobal('fetch', async (adresse: string) => new Response(JSON.stringify(adresse.startsWith('/api/partages/') ? partage : { tables: [], nom: '', dialecte: 'sqlite' })));
    const { ouvrirLesRequetes, usePartage } = await import('../src/etat/partage.ts');
    const { useRoute } = await import('../src/etat/route.ts');
    await usePartage.getState().arriver();
    return { usePartage, useRoute, ouvrirLesRequetes, useDocuments: (await import('../src/etat/documents.ts')).useDocuments, useExecutions: (await import('../src/etat/execution.ts')).useExecutions };
  };

  it('ouvre un dashboard sur sa propre page', async () => {
    const dashboard = dashboardExemple('fr');
    const { usePartage, useRoute } = await arriver({ genre: 'dashboard', titre: dashboard.nom, dashboard });
    expect([usePartage.getState().dashboard?.dashboard, usePartage.getState().ouvert, usePartage.getState().attendu]).toEqual([dashboard, null, false]);
    expect(useRoute.getState().route).toEqual({ page: 'partage', cle: 'AbCdEfGhIjKl' });
  });

  it('montre la photo d’une requête sans rien exécuter', async () => {
    const resultat = { colonnes: [{ nom: 'nom', type: 'text' }], lignes: [['Ana']], tronque: false };
    const { ouvrirLesRequetes, useDocuments, useExecutions } = await arriver({
      titre: 'Clients', sql: 'SELECT nom FROM clients', dialecte: 'postgres', places: {}, exemple: null, tables: [], photo: { quand: 1, contenu: { resultat } },
    });
    ouvrirLesRequetes();
    const { onglets, lecture } = useDocuments.getState();
    expect([onglets[0]!.nom, lecture]).toEqual(['Clients', true]);
    expect(useExecutions.getState().parOnglet[onglets[0]!.id]).toMatchObject({ etat: 'fait', sql: 'SELECT nom FROM clients', bilan: { resultats: [{ lignes: [['Ana']] }] } });
  });
});
