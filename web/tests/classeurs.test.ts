import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finirDEnvoyer, reunir, synchroniserLesRequetes } from '../src/etat/classeurs.ts';
import { useCompte } from '../src/etat/compte.ts';
import { useDocuments } from '../src/etat/documents.ts';
import type { Onglet } from '../src/etat/documents.ts';

const o = (id: string, quand: number, sql = `${id}${quand}`): Onglet => ({ id, nom: '', sql, places: {}, quand });
const noms = (l: Onglet[]) => l.map((x) => x.sql);

describe('réunir deux versions', () => {
  it('garde la plus récente de chaque requête, dans l’ordre d’ici', () => {
    expect(noms(reunir([o('a', 5), o('b', 1)], [o('b', 9), o('a', 2)]))).toEqual(['a5', 'b9']);
  });

  it('n’en perd aucune', () => {
    expect(noms(reunir([o('a', 1), o('neuve', 3)], [o('a', 1), o('ailleurs', 2)]))).toEqual(['a1', 'neuve3', 'ailleurs2']);
  });

  it('écarte les exemples jamais touchés, sauf s’ils sont déjà dans le compte', () => {
    expect(noms(reunir([o('exemple', 0), o('gardee', 0)], [o('gardee', 4), o('x', 1)]))).toEqual(['gardee4', 'x1']);
  });

  it('retient le dernier geste entre fermer et modifier', () => {
    const fermee = { ...o('a', 5), ferme: 5 };
    expect(reunir([fermee], [o('a', 3)])).toEqual([fermee]);
    expect(reunir([fermee], [o('a', 8)])).toEqual([o('a', 8)]);
  });
});

describe('avec le compte', () => {
  let compte: { onglets: Onglet[] | null; vu: number };
  let envois: Onglet[][] = [];
  let place = Infinity;
  let arreter: () => void;
  let numero = 0;
  const d = () => useDocuments.getState();

  beforeEach(async () => {
    compte = { onglets: null, vu: 0 };
    envois = [];
    place = Infinity;
    vi.stubGlobal('fetch', async (_: string, r: RequestInit = {}) => {
      const rendre = (corps: object, status = 200) => new Response(JSON.stringify(corps), { status });
      if (r.method !== 'PUT') return rendre(compte);
      const { onglets, vu } = JSON.parse(String(r.body)) as { onglets: Onglet[]; vu: number };
      envois.push(onglets);
      if (onglets.length > place) return rendre({ erreur: { code: 'trop_volumineux', detail: {} } }, 413);
      if (vu !== compte.vu) return rendre({ erreur: { code: 'classeur_change', detail: compte } }, 409);
      compte = { onglets, vu: vu + 1 };
      return rendre({ vu: compte.vu });
    });
    useCompte.setState({ compte: { email: 'a@exemple.fr', langue: 'fr', profil: 'courant', motDePasse: true } });
    arreter = synchroniserLesRequetes();
    d().ouvrir(`exemple:${++numero}`, 'sqlite', [{ nom: 'Une', sql: 'SELECT 1' }, { nom: 'Deux', sql: 'SELECT 2' }]);
    await finirDEnvoyer();
  });
  afterEach(() => {
    arreter();
    useCompte.setState({ compte: null });
    vi.unstubAllGlobals();
  });

  it('retrouve sur un autre ordinateur une requête fermée ici', async () => {
    const { id } = d().onglets[0]!;
    d().fermer(id);
    await finirDEnvoyer();
    expect(compte.onglets!.map((x) => [x.sql, x.ferme !== undefined])).toEqual([['SELECT 2', false], ['SELECT 1', true]]);
    expect(d().change).toBe(false);
    // L'autre ordinateur ne connaît rien de cette base
    d().recevoir(compte.onglets!, compte.vu, false);
    expect([noms(d().onglets), noms(d().fermes)]).toEqual([['SELECT 2'], ['SELECT 1']]);
    d().rouvrir(id);
    await finirDEnvoyer();
    expect(compte.onglets!.some((x) => x.ferme)).toBe(false);
  });

  it('ne rouvre pas une requête fermée ici quand une autre page a écrit entre-temps', async () => {
    d().renommer(d().onglets[0]!.id, 'A');
    await finirDEnvoyer();
    compte = { onglets: [...compte.onglets!, o('autre', 4)], vu: compte.vu + 5 };
    await new Promise((fin) => setTimeout(fin, 5));
    d().fermer(d().onglets[0]!.id);
    await finirDEnvoyer();
    expect([noms(d().onglets), noms(d().fermes)]).toEqual([['SELECT 2', 'autre4'], ['SELECT 1']]);
  });

  it('fait passer les requêtes ouvertes d’abord s’il n’y a pas la place pour toutes', async () => {
    place = 1;
    d().fermer(d().onglets[0]!.id);
    await finirDEnvoyer();
    expect(envois.map((e) => e.length)).toEqual([2, 1]);
    expect(noms(compte.onglets!)).toEqual(['SELECT 2']);
    expect(noms(d().fermes)).toEqual(['SELECT 1']);
  });
});
