import { describe, expect, it } from 'vitest';
import { EMPLACEMENTS, FAMILLES, TYPES, champsUtiles, lireDashboard, lireGraphique, manqueDe, placeLibre } from '../src/index.ts';
import type { Dashboard, Graphique } from '../src/index.ts';

const complet: Graphique = {
  type: 'barres',
  champs: { x: [{ colonne: 'mois', pas: 'mois', nom: 'Mois' }], y: [{ colonne: '*', calcul: 'compte' }, { colonne: 'prix', calcul: 'moyenne', trace: 'ligne', droite: true }], serie: [{ colonne: 'genre' }] },
  tri: { par: 'y', sens: 'desc' }, limite: { n: 10, garder: 'grandes', autres: true },
  format: { titre: 'Ventes', empilement: 'empile', couleurs: { Lyon: '#d946ef' }, axeY: { min: 0, log: false }, valeurs: { style: 'monnaie', devise: 'EUR', decimales: 2 } },
  reperes: [{ genre: 'valeur', valeur: 40, nom: 'Objectif' }, { genre: 'tendance', methode: 'lineaire' }, { genre: 'mobile', fenetre: 3, serie: 'Lyon' }],
};

describe('lecture d’un graphique', () => {
  it('rend un graphique complet tel quel', () => expect(lireGraphique(JSON.parse(JSON.stringify(complet)))).toEqual(complet));

  it('écarte ce qui ne convient pas et garde le reste', () => {
    const lu = lireGraphique({
      type: 'barres', intrus: '<script>', champs: { x: { colonne: 'a', pas: 'siècle' }, y: [{ colonne: 'b', calcul: 'somme' }, { calcul: 'somme' }, 3], autre: [] },
      format: { titre: 12, couleurs: { a: 'red', b: '#ABCDEF', c: 'url(x)' }, classes: 9999, axeX: 'non' }, reperes: [{ genre: 'valeur' }, { genre: 'inconnu' }, { genre: 'mobile', fenetre: 1 }], limite: { n: 5 },
    });
    expect(lu).toEqual({
      type: 'barres', champs: { x: [{ colonne: 'a' }], y: [{ colonne: 'b', calcul: 'somme' }] }, format: { couleurs: { b: '#abcdef' }, classes: 200 }, reperes: [{ genre: 'mobile', fenetre: 2 }],
    });
  });

  it.each([null, 3, 'barres', [], {}, { type: 'barres' }, { type: 'camembert', champs: {} }])('refuse %j', (x) => expect(lireGraphique(x)).toBeNull());

  it('ne se laisse pas piéger par un nom d’objet', () => {
    const lu = lireGraphique(JSON.parse('{"type":"barres","champs":{"x":[{"colonne":"a"}]},"format":{"couleurs":{"__proto__":"#ffffff"}},"__proto__":{"tri":{"par":"x","sens":"asc"}}}'))!;
    expect(lu.tri).toBeUndefined();
    expect(({} as Record<string, unknown>).tri).toBeUndefined();
  });
});

describe('types', () => {
  it('range chaque type dans une famille, et une seule', () => expect(Object.values(FAMILLES).flat().sort()).toEqual([...TYPES].sort()));

  it('dit ce qui manque et oublie ce qui ne sert pas', () => {
    expect(manqueDe({ type: 'sankey', champs: { x: [{ colonne: 'a' }] } })?.role).toBe('vers');
    expect(manqueDe(complet)).toBeUndefined();
    expect(Object.keys(champsUtiles({ ...complet, type: 'entonnoir' }).champs)).toEqual(['x', 'y']);
    expect(champsUtiles({ ...complet, type: 'entonnoir' }).champs.y).toHaveLength(1);
  });

  it('demande au moins un champ à chaque type', () => {
    for (const t of TYPES) expect(EMPLACEMENTS[t].some((e) => e.min > 0), t).toBe(true);
  });
});

describe('lecture d’un dashboard', () => {
  const place = { x: 0, y: 0, l: 6, h: 4 };
  const d: Dashboard = {
    id: 'a1', nom: 'Suivi', rythme: 5, quand: 12,
    tuiles: [
      { id: 't1', genre: 'graphique', titre: 'Un', place, source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT 1', graphique: complet },
      { id: 't2', genre: 'texte', titre: '', place: { ...place, y: 4 }, texte: 'Bonjour' },
    ],
    variables: [{ nom: 'pays', libelle: 'Pays', genre: 'liste', plusieurs: true, defaut: ['France', null], choix: { source: 'exemple:fr', dialecte: 'sqlite', sql: 'SELECT pays FROM joueurs' } }],
  };

  it('rend un dashboard complet tel quel', () => expect(lireDashboard(JSON.parse(JSON.stringify(d)))).toEqual(d));

  it('retire les tuiles illisibles et ramène les autres dans la grille', () => {
    const lu = lireDashboard({
      ...d, rythme: 2, variables: [{ nom: 'a b', genre: 'texte' }, { nom: 'annee', genre: 'nombre' }],
      tuiles: [d.tuiles[0], { ...d.tuiles[0], id: 't3', source: 'ailleurs' }, { ...d.tuiles[1], id: 't4', place: { x: 11, y: -3, l: 40, h: 2 } }, { ...d.tuiles[1], id: 't1' }],
    })!;
    expect(lu.tuiles.map((t) => [t.id, t.genre])).toEqual([['t1', 'texte'], ['t4', 'texte']]);
    expect(lu.tuiles[1]!.place).toEqual({ x: 0, y: 0, l: 12, h: 2 });
    expect([lu.rythme, lu.variables]).toEqual([0, [{ nom: 'annee', libelle: 'annee', genre: 'nombre', defaut: [] }]]);
  });

  it('place une nouvelle tuile dans le premier trou assez grand', () => {
    const tuiles = [{ place: { x: 0, y: 0, l: 6, h: 4 } }, { place: { x: 6, y: 0, l: 6, h: 2 } }];
    expect(placeLibre(tuiles, { l: 6, h: 2 })).toEqual({ x: 6, y: 2, l: 6, h: 2 });
    expect(placeLibre(tuiles, { l: 12, h: 3 })).toEqual({ x: 0, y: 4, l: 12, h: 3 });
    expect(placeLibre([], { l: 4, h: 4 })).toEqual({ x: 0, y: 0, l: 4, h: 4 });
  });
});
