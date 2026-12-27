import { describe, expect, it } from 'vitest';
import { EMPLACEMENTS, lireColonnes, manqueDe, nourrir, proposer } from '../src/index.ts';
import type { Cellule, ResultatLu } from '../src/index.ts';
import { base, depart, executerSqlite } from './outils.ts';

const resultat = (noms: string[], lignes: Cellule[][], types: string[] = []): ResultatLu => ({ colonnes: noms.map((nom, k) => ({ nom, type: types[k] ?? '' })), lignes, tronque: false });
const proposees = (r: ResultatLu) => proposer(r, lireColonnes(r));
const types = (r: ResultatLu) => proposees(r).map((g) => g.type);

describe('genre des colonnes', () => {
  const lues = lireColonnes(resultat(['id', 'jour', 'mois', 'quand', 'nom', 'ok', 'note', 'grand', 'vide', 'mele', 'blob', 'nom'], [
    [1, '2026-01-02', '2026-01', '2026-01-02 10:00+02', 'a', true, 1.5, { entier: '12345678901234567890' }, null, 3, { octets: 3, debut: '00' }, 'b'],
    [2, '2026-01-03', '2026-02', null, 'b', false, 2, { entier: '1' }, null, 'trois', { octets: 3, debut: '00' }, 'c'],
  ], ['', '', '', '', '', '', '', '', 'timestamp']));
  const par = Object.fromEntries(lues.map((c) => [c.nom, c]));

  it('les devine d’après les valeurs, et d’après le type quand tout est vide', () => {
    expect(lues.map((c) => c.genre)).toEqual(['nombre', 'date', 'date', 'date', 'texte', 'booleen', 'nombre', 'nombre', 'date', 'texte', 'autre', 'texte']);
    expect([par.jour!.forme, par.mois!.forme, par.quand!.forme, par.quand!.decalage]).toEqual(['jour', 'mois', 'instant', true]);
    expect([par.note!.entiers, par.id!.entiers, par.note!.min, par.vide!.vides]).toEqual([false, true, 1.5, 2]);
  });

  it('distingue deux colonnes de même nom', () => expect([lues[11]!.nom, lues[11]!.origine]).toEqual(['nom_2', 'nom']));
});

describe('propositions', () => {
  const mois = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

  it('montre un seul nombre en grand', () => expect(types(resultat(['total'], [[42]]))).toEqual(['chiffre']));

  it('montre une évolution en ligne, avec les mesures comparables ensemble', () => {
    const [ligne] = proposees(resultat(['mois', 'ventes', 'couts', 'visites'], mois.map((m, k) => [m, 100 + k, 80 + k, 50_000 + k])));
    expect(ligne).toEqual({ type: 'lignes', champs: { x: [{ colonne: 'mois' }], y: [{ colonne: 'ventes' }, { colonne: 'couts' }] } });
  });

  it('regroupe quand les dates se répètent, et ne somme pas une moyenne', () => {
    const lignes = Array.from({ length: 300 }, (_, k): Cellule[] => [`2026-0${1 + (k % 6)}-1${k % 9}`, k % 7, k / 3]);
    const [ligne] = proposees(resultat(['jour', 'quantite', 'prix'], lignes));
    expect(ligne!.champs).toEqual({ x: [{ colonne: 'jour', pas: 'semaine' }], y: [{ colonne: 'quantite', calcul: 'somme' }] });
  });

  it('compte des lignes à réunir quand leur mesure ne s’additionne pas', () => {
    const r = resultat(['jour', 'genre', 'prix'], Array.from({ length: 400 }, (_, k): Cellule[] => [`2026-0${1 + (k % 9)}-15`, `g${k % 11}`, 10 + (k % 30)]));
    const [ligne] = proposees(r);
    expect(ligne!.champs).toMatchObject({ y: [{ colonne: '*', calcul: 'compte' }], infobulle: [{ colonne: 'prix', calcul: 'moyenne' }] });
    for (const g of proposees(r).filter((x) => x.type === 'treemap' || x.type === 'secteurs')) expect(g.champs.y).toEqual([{ colonne: '*', calcul: 'compte' }]);
  });

  it('compare des noms en barres, avec le reste dans l’infobulle', () => {
    const r = resultat(['titre', 'parties', 'duree_moy'], Array.from({ length: 10 }, (_, k): Cellule[] => [`Un titre de jeu assez long ${k}`, 90 - k, 40 + k]));
    expect(proposees(r)[0]).toEqual({ type: 'barres', champs: { x: [{ colonne: 'titre' }], y: [{ colonne: 'parties' }], infobulle: [{ colonne: 'duree_moy' }] } });
  });

  it('compte les lignes quand il n’y a rien à mesurer', () => {
    const r = resultat(['pseudo', 'pays'], Array.from({ length: 40 }, (_, k): Cellule[] => [`j${k}`, k % 2 ? 'France' : 'Japon']));
    expect(proposees(r).find((g) => g.type === 'pays')?.champs.y ?? proposees(r)[0]!.champs.y).toEqual([{ colonne: '*', calcul: 'compte' }]);
  });

  it('reconnaît des coordonnées', () => {
    expect(types(resultat(['ville', 'lat', 'lon'], [['Lyon', 45.76, 4.83], ['Nantes', 47.2, -1.55]]))[0]).toBe('points');
  });

  it('n’additionne ni un identifiant ni une année', () => {
    const r = resultat(['studio_id', 'annee', 'jeux'], Array.from({ length: 12 }, (_, k): Cellule[] => [k, 2010 + k, k * 3]));
    expect(proposees(r)[0]).toEqual({ type: 'lignes', champs: { x: [{ colonne: 'annee' }], y: [{ colonne: 'jeux' }] } });
  });

  it('ne propose rien sur un tableau vide', () => expect(types(resultat(['a'], []))).toEqual([]));

  it('ne propose que des graphiques complets, que la base sait nourrir', async () => {
    const db = base(`CREATE TABLE t (jour TEXT, ville TEXT, genre TEXT, a INTEGER, b REAL, c REAL);
      WITH RECURSIVE n (k) AS (SELECT 1 UNION ALL SELECT k + 1 FROM n WHERE k < 400)
      INSERT INTO t SELECT datetime('2025-01-01', '+' || (k * 31) || ' hours'), 'v' || (k % 9), 'g' || (k % 3), k % 23, k * 1.5, abs(k - 200) FROM n;`);
    const executer = executerSqlite(db);
    const vus = new Set<string>();
    for (const sql of ['SELECT * FROM t', 'SELECT ville, genre, a, b, c FROM t', 'SELECT ville, SUM(a) AS total FROM t GROUP BY 1', 'SELECT genre FROM t', 'SELECT a, b FROM t', 'SELECT b FROM t']) {
      const r = executer(sql);
      const d = depart(sql, r);
      for (const g of proposer(r, d.colonnes)) {
        vus.add(g.type);
        expect(manqueDe(g), `${sql} : ${g.type}`).toBeUndefined();
        for (const role of Object.keys(g.champs)) expect(EMPLACEMENTS[g.type].map((e) => e.role), `${g.type}.${role}`).toContain(role);
        expect((await nourrir({ depart: d, executer: async (s) => executer(s) }, g)).lignes.length, `${sql} : ${g.type}`).toBeGreaterThan(0);
      }
    }
    expect([...vus].sort()).toEqual(['barres', 'boites', 'bulles', 'calendrier', 'chaleur', 'histogramme', 'lignes', 'nuage', 'secteurs', 'treemap']);
  });
});
