import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { genererExemple } from '../../serveur/src/exemple/generer.ts';
import { AUTRES, CALCULS, PAS, croiser, ecrireDetail, ecrireFiltree, ecrirePourLaRequete, faireEntrer, lireColonnes, nourrir } from '../src/index.ts';
import type { Champ, Graphique, Vue } from '../src/index.ts';
import { base, comparables, depart, desDeuxFacons, executerSqlite } from './outils.ts';

const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-graphiques-'));
let db: DatabaseSync;
beforeAll(() => {
  genererExemple(path.join(dossier, 'jeux.sqlite'), 'fr');
  db = new DatabaseSync(path.join(dossier, 'jeux.sqlite'), { readOnly: true });
});
afterAll(() => {
  db.close();
  rmSync(dossier, { recursive: true, force: true });
});

const PARTIES = `SELECT p.debut, p.duree_min, p.score, j.titre, g.nom AS genre, u.pays, u.inscrit_le, j.annee
FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN genres g ON g.id = j.genre_id JOIN joueurs u ON u.id = p.joueur_id -- toutes`;
const executer = (sql: string) => executerSqlite(db)(sql);
const x = (c: Champ) => ({ x: [c] });
const compte: Champ = { colonne: '*', calcul: 'compte' };

describe('la base et le navigateur trouvent la même chose', () => {
  const cas: [string, Graphique, Vue?][] = [
    ...CALCULS.map((calcul): [string, Graphique] => [`calcul ${calcul}`, { type: 'barres', champs: { ...x({ colonne: 'genre' }), y: [{ colonne: 'score', calcul }] } }]),
    ...PAS.map((pas): [string, Graphique] => [`date par ${pas}`, { type: 'lignes', champs: { ...x({ colonne: 'debut', pas }), y: [compte, { colonne: 'duree_min', calcul: 'moyenne' }] } }]),
    ['une série', { type: 'barres', champs: { ...x({ colonne: 'inscrit_le', pas: 'annee' }), y: [compte], serie: [{ colonne: 'pays' }] } }],
    ['des tranches', { type: 'barres', champs: { ...x({ colonne: 'duree_min', tranche: 25 }), y: [compte] } }],
    ['les plus grandes, et le reste ensemble', { type: 'barres', champs: { ...x({ colonne: 'titre' }), y: [{ colonne: 'duree_min', calcul: 'mediane' }] }, limite: { n: 5, garder: 'grandes', autres: true } }],
    ['les plus petites', { type: 'barres', champs: { ...x({ colonne: 'titre' }), y: [compte] }, limite: { n: 4, garder: 'petites', autres: false } }],
    ['les dernières années', { type: 'barres', champs: { ...x({ colonne: 'annee' }), y: [compte] }, limite: { n: 3, garder: 'dernieres', autres: true } }],
    ['un filtre', { type: 'barres', champs: { ...x({ colonne: 'titre' }), y: [compte] } }, { filtres: [{ colonne: 'debut', pas: 'mois', valeurs: ['2026-03-01'] }, { colonne: 'pays', valeurs: ['France', 'Japon'] }] }],
    ['un filtre à l’envers, cases vides comprises', { type: 'barres', champs: { ...x({ colonne: 'genre' }), y: [compte] } }, { filtres: [{ colonne: 'score', valeurs: [null], sauf: true }, { colonne: 'pays', valeurs: ['France'], sauf: true }] }],
    ['une tranche', { type: 'barres', champs: { ...x({ colonne: 'genre' }), y: [compte] } }, { filtres: [{ colonne: 'duree_min', tranche: 0.1, valeurs: [Math.floor(43 / 0.1) * 0.1] }] }],
    ['une zone', { type: 'nuage', champs: { ...x({ colonne: 'duree_min' }), y: [{ colonne: 'score' }] } }, { zones: [{ colonne: 'debut', de: Date.UTC(2026, 0, 1), a: Date.UTC(2026, 1, 1) }, { colonne: 'duree_min', de: 30, a: 60 }] }],
    ['un chiffre', { type: 'chiffre', champs: { y: [{ colonne: 'duree_min', calcul: 'somme' }] } }],
    ['des niveaux', { type: 'treemap', champs: { x: [{ colonne: 'genre' }, { colonne: 'titre' }], y: [compte] } }],
    ['un histogramme', { type: 'histogramme', champs: x({ colonne: 'duree_min' }) }],
    ['un histogramme par série', { type: 'histogramme', champs: { ...x({ colonne: 'score' }), serie: [{ colonne: 'genre' }] }, format: { classes: 12 } }],
  ];

  it.each(cas)('%s', async (_, g, vue) => {
    const { base: b, ici } = await desDeuxFacons(PARTIES, executer, g, vue);
    expect(b.requetes.length).toBeGreaterThan(0);
    expect(ici.requetes).toEqual([]);
    expect(b.lignes.length).toBeGreaterThan(0);
    expect(comparables(ici.lignes)).toEqual(comparables(b.lignes));
  });

  it('jusque dans les moustaches et les valeurs isolées', async () => {
    const { base: b, ici } = await desDeuxFacons(PARTIES, executer, { type: 'boites', champs: { ...x({ colonne: 'genre' }), y: [{ colonne: 'duree_min' }] } });
    expect(comparables(ici.lignes)).toEqual(comparables(b.lignes));
    expect(b.ecartes!.length).toBeGreaterThan(10);
    expect(comparables(ici.ecartes!)).toEqual(comparables(b.ecartes!));
  });

  it('dans l’ordre de la requête, si on le demande', async () => {
    const g: Graphique = { type: 'barres', champs: { ...x({ colonne: 'pays' }), y: [compte] }, tri: { par: 'requete', sens: 'asc' } };
    const { base: b, ici } = await desDeuxFacons('SELECT pays FROM joueurs ORDER BY pays DESC', executer, g);
    const pays = croiser(b, g).categories;
    expect(pays).toEqual([...pays].sort().reverse());
    expect(croiser(ici, g).categories).toEqual(pays);
  });
});

describe('requêtes difficiles à envelopper', () => {
  it.each([
    ['colonnes de même nom', 'SELECT j.nom, g.nom, 3 AS n FROM studios j, genres g', 'nom_2'],
    ['colonne sans nom', 'SELECT COUNT(*), pays FROM joueurs GROUP BY pays', 'COUNT(*)'],
    ['nom à guillemets', 'SELECT pays AS "le ""pays""" FROM joueurs', 'le "pays"'],
    ['WITH et tri', 'WITH a AS (SELECT * FROM joueurs) SELECT pays FROM a ORDER BY pays LIMIT 20', 'pays'],
    ['commentaire à la fin', 'SELECT pays FROM joueurs -- fin', 'pays'],
  ])('%s', async (_, sql, colonne) => {
    const { base: b, ici } = await desDeuxFacons(sql, executer, { type: 'barres', champs: { ...x({ colonne }), y: [compte] } });
    expect(b.lignes.length).toBeGreaterThan(1);
    expect(comparables(ici.lignes)).toEqual(comparables(b.lignes));
  });

  it('refuse une colonne disparue au lieu de la prendre pour un texte', async () => {
    const d = depart('SELECT pays FROM joueurs', executer('SELECT pays FROM joueurs'));
    const g: Graphique = { type: 'barres', champs: { ...x({ colonne: 'ville' }), y: [compte] } };
    await expect(nourrir({ depart: d, executer: async (s) => executer(s) }, g)).rejects.toThrow('no such column');
  });

  it('dessine les lignes affichées quand la requête ne peut pas être relancée', async () => {
    const lu = { ...executerSqlite(db, 100)('SELECT pays FROM joueurs') };
    const d = await nourrir({ depart: depart('INSERT …', lu), lu, executer: null }, { type: 'barres', champs: { ...x({ colonne: 'pays' }), y: [compte] } });
    expect(d.precision).toBe('partielle');
    expect(d.lignes.reduce((s, l) => s + Number(l[1]), 0)).toBe(100);
  });
});

describe('trop de points pour être tous envoyés', () => {
  const POINTS = 30_000;
  const grande = base('CREATE TABLE mesures (quand TEXT, v REAL, sonde TEXT)', {
    nom: 'mesures', colonnes: ['quand', 'v', 'sonde'],
    lignes: Array.from({ length: POINTS }, (_, k) => [new Date(Date.UTC(2026, 0, 1) + k * 60_000).toISOString().slice(0, 16).replace('T', ' '), k === 12_345 ? 999 : Math.sin(k / 500), k % 2 ? 'a' : 'b']),
  });
  const lire = executerSqlite(grande, 10_000);
  const sql = 'SELECT quand, v, sonde FROM mesures';
  const d = depart(sql, lire(sql));

  it('résume une courbe sans perdre un pic ni oublier une ligne', async () => {
    const g: Graphique = { type: 'lignes', champs: { ...x({ colonne: 'quand' }), y: [{ colonne: 'v' }], serie: [{ colonne: 'sonde' }] } };
    const r = await nourrir({ depart: d, executer: async (s) => lire(s) }, g);
    expect([r.precision, r.representees]).toEqual(['resumee', POINTS]);
    expect(Math.max(...r.resume!.map((t) => t.valeurs[0]![2]!))).toBe(999);
    expect(new Set(r.resume!.map((t) => t.separent[0]))).toEqual(new Set(['a', 'b']));
    expect(new Date(Math.min(...r.resume!.map((t) => t.de))).toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('relit les vraies valeurs quand on zoome', async () => {
    const g: Graphique = { type: 'lignes', champs: { ...x({ colonne: 'quand' }), y: [{ colonne: 'v' }] } };
    const r = await nourrir({ depart: d, executer: async (s) => lire(s) }, g, { zones: [{ colonne: 'quand', de: Date.UTC(2026, 0, 2), a: Date.UTC(2026, 0, 3) }] });
    expect([r.precision, r.lignes.length]).toEqual(['exacte', 1441]);
  });

  it('compte les points d’un nuage case par case', async () => {
    const r = await nourrir({ depart: d, executer: async (s) => lire(s) }, { type: 'nuage', champs: { ...x({ colonne: 'quand' }), y: [{ colonne: 'v' }] } });
    expect([r.precision, r.representees, r.densite!.y[1]]).toEqual(['resumee', POINTS, 999]);
  });
});

describe('catégories', () => {
  const g = (tri?: Graphique['tri']): Graphique => ({ type: 'barres', champs: { ...x({ colonne: 'jour', pas: 'mois' }), y: [compte] }, ...(tri ? { tri } : {}) });
  const jours = base("CREATE TABLE t (jour TEXT); INSERT INTO t VALUES ('2025-11-03'), ('2025-11-30'), ('2026-02-01'), (NULL);");

  it('garde une place aux mois sans aucune ligne', async () => {
    const { base: b } = await desDeuxFacons('SELECT jour FROM t', executerSqlite(jours), g());
    expect(croiser(b, g())).toEqual({
      categories: ['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01', null], series: [{ valeur: undefined, mesure: 0, valeurs: [2, null, null, 1, 1] }],
    });
  });

  it('range « Autres » en dernier, même s’il est le plus grand', async () => {
    const limite: Graphique = { type: 'barres', champs: { ...x({ colonne: 'titre' }), y: [compte] }, limite: { n: 2, garder: 'grandes', autres: true } };
    const { base: b } = await desDeuxFacons(PARTIES, executer, limite);
    const { categories, series } = croiser(b, limite);
    expect(categories).toHaveLength(3);
    expect(categories[2]).toBe(AUTRES);
    expect(series[0]!.valeurs[2]!).toBeGreaterThan(series[0]!.valeurs[0]!);
  });
});

describe('SQL montré à l’utilisateur', () => {
  it('écrit le regroupement comme on le ferait à la main', () => {
    const sql = 'SELECT debut, duree_min FROM parties';
    const g: Graphique = { type: 'lignes', champs: { ...x({ colonne: 'debut', pas: 'mois' }), y: [{ colonne: 'duree_min', calcul: 'somme' }] } };
    const ecrit = ecrirePourLaRequete(depart(sql, executer(sql)), g, {}, { autres: 'Autres', nommer: (s) => (s.role === 'x' ? 'mois' : 'minutes') });
    expect(ecrit).toBe(`SELECT strftime('%Y-%m-01', source.debut) AS mois,
       SUM(source.duree_min) AS minutes
FROM (
  SELECT debut, duree_min FROM parties
) AS source
GROUP BY 1
ORDER BY 1;`);
    expect(executer(ecrit.slice(0, -1)).lignes.length).toBe(24);
  });

  it('remonte avant le GROUP BY pour montrer les lignes comptées', () => {
    const sql = `SELECT j.titre, u.pays, COUNT(*) AS parties FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN joueurs u ON u.id = p.joueur_id
      WHERE p.duree_min > 20 OR p.score IS NULL GROUP BY 1, 2 HAVING COUNT(*) > 3 ORDER BY 3 DESC`;
    const lues = executer(sql);
    const [titre, pays, combien] = lues.lignes[4]!;
    const detail = ecrireDetail(depart(sql, lues), { filtres: [{ colonne: 'titre', valeurs: [titre as string] }, { colonne: 'pays', valeurs: [pays as string, null] }] });
    expect(detail).toContain('WHERE (p.duree_min > 20 OR p.score IS NULL)');
    expect(executer(detail).lignes).toHaveLength(combien as number);
  });

  it('fait entrer un filtre avant une limite, date et nom calculé compris', () => {
    const sql = `SELECT upper(j.titre) AS jeu, u.pays, p.debut, COUNT(*) OVER () AS n FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN joueurs u ON u.id = p.joueur_id
      WHERE p.duree_min > 5 OR p.score > 3 ORDER BY p.debut DESC LIMIT 20`;
    const d = depart(sql, executer(sql));
    const { sql: dedans, reste } = faireEntrer(d, [{ colonne: 'pays', valeurs: ['Japon'] }, { colonne: 'debut', pas: 'annee', valeurs: ['2025-01-01'] }, { colonne: 'n', valeurs: [1] }]);
    expect(reste).toEqual([{ colonne: 'n', valeurs: [1] }]);
    const { lignes } = executer(dedans);
    expect(lignes).toHaveLength(20);
    expect(new Set(lignes.map((l) => `${l[1]} ${String(l[2]).slice(0, 4)}`))).toEqual(new Set(['Japon 2025']));
  });

  it('laisse dehors ce qui ne peut pas entrer', () => {
    const filtres = [{ colonne: 'pays', valeurs: ['Japon'] }];
    for (const sql of ['SELECT pays FROM joueurs', 'SELECT * FROM joueurs LIMIT 5', 'SELECT pays FROM joueurs UNION SELECT pays FROM studios LIMIT 5', 'SELECT MAX(pays) AS pays FROM joueurs LIMIT 1']) {
      expect(faireEntrer(depart(sql, executer(sql)), filtres), sql).toEqual({ sql, reste: filtres });
    }
    const sql = 'SELECT pays FROM joueurs';
    expect(executer(ecrireFiltree(depart(sql, executer(sql)), { filtres })).lignes.every((l) => l[0] === 'Japon')).toBe(true);
    expect(ecrireFiltree(depart(sql, executer(sql)), {})).toBe(sql);
  });

  it('se contente de la requête quand le point vient d’un calcul', () => {
    const sql = 'SELECT pays, COUNT(*) AS n FROM joueurs GROUP BY pays';
    const lues = executer(sql);
    const n = lues.lignes[0]![1] as number;
    expect(executer(ecrireDetail(depart(sql, lues), { filtres: [{ colonne: 'n', valeurs: [n] }] })).lignes).toContainEqual(lues.lignes[0]);
  });

  it('retrouve les lignes derrière un point', () => {
    const d = depart(PARTIES, executer(PARTIES));
    const r = executer(ecrireDetail(d, { filtres: [{ colonne: 'genre', valeurs: ['Course'] }, { colonne: 'debut', pas: 'jour_semaine', valeurs: [1] }] }));
    expect(r.lignes.length).toBeGreaterThan(5);
    expect(new Set(r.lignes.map((l) => new Date(String(l[0])).getDay()))).toEqual(new Set([1]));
    expect(lireColonnes(r).map((c) => c.nom)).toEqual(d.colonnes.map((c) => c.nom));
  });
});
