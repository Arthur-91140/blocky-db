import { expect, it } from 'vitest';
import { lirePhotoDeDashboard, lirePhotoDeRequete, nourrir } from '../src/index.ts';
import type { Donnees, Graphique, Photo, ResultatLu } from '../src/index.ts';
import { lireColonnes } from '../src/index.ts';

const lu: ResultatLu = {
  colonnes: [{ nom: 'mois', type: 'TEXT' }, { nom: 'pays', type: 'TEXT' }, { nom: 'n', type: 'INTEGER' }],
  lignes: [['2026-01', 'France', 3], ['2026-02', null, { entier: '9007199254740993' }], ['2026-02', 'Japon', 5]], tronque: false,
};
const dessiner = (g: Graphique) => nourrir({ depart: { sql: 'SELECT secret', dialecte: 'sqlite', colonnes: lireColonnes(lu) }, lu, executer: null }, g, {});
const aller = (photo: unknown) => lirePhotoDeRequete(JSON.parse(JSON.stringify(photo)));

it.each<Graphique>([
  { type: 'barres', champs: { x: [{ colonne: 'pays' }], y: [{ colonne: 'n', calcul: 'somme' }], serie: [{ colonne: 'mois' }] } },
  { type: 'histogramme', champs: { x: [{ colonne: 'n' }] } },
  { type: 'boites', champs: { x: [{ colonne: 'pays' }], y: [{ colonne: 'n' }] } },
  { type: 'nuage', champs: { x: [{ colonne: 'n' }], y: [{ colonne: 'n' }], detail: [{ colonne: 'pays' }] } },
])('garde tout ce qu’un graphique ($type) dessine, sauf ses requêtes', async (g) => {
  const donnees = await dessiner(g);
  expect(donnees.lignes.length).toBeGreaterThan(0);
  expect(aller({ quand: 5, contenu: { donnees: { ...donnees, requetes: ['SELECT secret'] } } })).toEqual({ quand: 5, contenu: { donnees: { ...donnees, requetes: [] } } });
});

it('garde une courbe résumée et un nuage compté case par case', () => {
  const commun = { dimensions: [], mesures: [], lignes: [], regroupe: false, precision: 'resumee', representees: 300_000, requetes: [] } as const;
  const resume: Donnees = { ...commun, dimensions: [], mesures: [], lignes: [], requetes: [], resume: [{ separent: ['a', null], de: 1, a: 2, n: 40, valeurs: [[1, 2, 3], [null, null, null]] }] };
  const densite: Donnees = { ...commun, dimensions: [], mesures: [], lignes: [], requetes: [], densite: { cases: [[0, 1, 12]], x: [0, 5], y: [-1, 1] } };
  for (const donnees of [resume, densite]) expect(aller({ quand: 1, contenu: { donnees } })!.contenu).toEqual({ donnees });
});

it('garde les lignes d’un tableau, grands entiers compris', () => {
  expect(aller({ quand: 1, contenu: { resultat: lu } })!.contenu).toEqual({ resultat: lu });
});

it('écarte ce qui n’est pas une donnée, sans décaler les colonnes', () => {
  const sale = { resultat: { colonnes: lu.colonnes, lignes: [[{ html: '<b>' }, 'France', 1], 'rien'], tronque: 'oui', intrus: 1 } };
  expect(aller({ quand: 1, contenu: sale })!.contenu).toEqual({ resultat: { colonnes: lu.colonnes, lignes: [[null, 'France', 1]], tronque: false } });
  for (const faux of [null, 'x', { quand: 1 }, { quand: 1, contenu: {} }, { contenu: { resultat: lu } }]) expect(lirePhotoDeRequete(faux)).toBeNull();
});

it('relit la photo d’un dashboard, choix compris', () => {
  const photo = {
    quand: 9, tuiles: { a: { resultat: lu } as Photo }, valeurs: { pays: ['France', 3] },
    choix: [{ tuile: 'a', filtres: [{ colonne: 'mois', pas: 'mois', valeurs: ['2026-01', null] }] }],
  };
  expect(lirePhotoDeDashboard(JSON.parse(JSON.stringify(photo)))).toEqual(photo);
  expect(lirePhotoDeDashboard({ quand: 9, tuiles: { a: 1, b: { resultat: lu } } })).toEqual({ quand: 9, tuiles: { b: { resultat: lu } }, valeurs: {}, choix: [] });
});
