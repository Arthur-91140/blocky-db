import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TYPES, ecrireDetail, lireColonnes, nourrir } from '@blocky-db/graphiques';
import type { Cellule, Champ, Graphique, ResultatLu, Vue } from '@blocky-db/graphiques';
import type { SeriesOption } from 'echarts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { genererExemple } from '../../serveur/src/exemple/generer.ts';
import type { Contexte, Trace, Vise } from '../src/graphiques/contexte.ts';
import { teintesDe } from '../src/graphiques/couleurs.ts';
import { tableauDesValeurs } from '../src/graphiques/valeurs.ts';
import { boucle, disperser } from '../src/graphiques/liens.ts';
import { init, registerMap } from '../src/graphiques/moteur.ts';
import { lireCouleurs } from '../src/graphiques/palette.ts';
import { chargerLesContours, mondeEn, trouverPays } from '../src/graphiques/pays.ts';
import { instructionRelancable } from '../src/graphiques/terrain.ts';
import { tracer } from '../src/graphiques/tracer.ts';
import { fr } from '../src/langue/fr.ts';

const dossier = mkdtempSync(path.join(tmpdir(), 'blocky-traces-'));
let db: DatabaseSync;
beforeAll(async () => {
  genererExemple(path.join(dossier, 'jeux.sqlite'), 'fr');
  db = new DatabaseSync(path.join(dossier, 'jeux.sqlite'), { readOnly: true });
  registerMap('monde', (await chargerLesContours()) as never);
});
afterAll(() => {
  db.close();
  rmSync(dossier, { recursive: true, force: true });
});

const lire = (sql: string, max = 200_000): ResultatLu => {
  const s = db.prepare(sql);
  const colonnes = s.columns().map((c) => ({ nom: c.name, type: c.type ?? '' }));
  s.setReturnArrays(true);
  const lignes = s.all() as unknown as Cellule[][];
  return { colonnes, lignes: lignes.slice(0, max), tronque: lignes.length > max };
};

const PARTIES = `SELECT p.debut, p.duree_min, p.score, j.titre, j.prix, j.annee, g.nom AS genre, u.pays, u.pseudo
  FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN genres g ON g.id = j.genre_id JOIN joueurs u ON u.id = p.joueur_id`;
const compte: Champ = { colonne: '*', calcul: 'compte' };

async function dessiner(sql: string, g: Graphique, { vue = {}, max, ...reste }: Partial<Contexte> & { vue?: Vue; max?: number } = {}) {
  const depart = { sql, dialecte: 'sqlite' as const, colonnes: lireColonnes(lire(sql, 1000)) };
  const d = await nourrir({ depart, executer: async (s) => lire(s, max) }, g, vue);
  const c: Contexte = { g, d, l: 800, h: 420, zoom: 1, couleurs: lireCouleurs(), langue: 'fr', textes: fr, teinteDe: teintesDe(sql), monde: mondeEn('fr'), fige: true, ...reste };
  const trace = tracer(c);
  const dessin = init(null, null, { renderer: 'svg', ssr: true, width: c.l, height: Math.max(c.h, trace.hauteur ?? 0) });
  dessin.setOption({ ...trace.option, animation: false });
  const svg = dessin.renderToSVGString();
  dessin.dispose();
  return { c, d, depart, trace, svg };
}

const COURS = "SELECT date('2026-01-01', '+' || k || ' days') AS jour, 10 + k % 7 AS o, 10 + k % 5 AS f, 8.0 AS bas, 18.0 AS haut FROM (SELECT id AS k FROM joueurs LIMIT 40)";
const VILLES = "SELECT 'Lyon' AS ville, 45.76 AS lat, 4.84 AS lon, 522 AS n UNION ALL SELECT 'Lille', 50.63, 3.06, 236 UNION ALL SELECT 'Nulle part', 200, 4, 1";
const AMIS = 'SELECT a.pays AS de, b.pays AS vers FROM amis JOIN joueurs a ON a.id = joueur_id JOIN joueurs b ON b.id = ami_id';

const CAS: Record<Exclude<(typeof TYPES)[number], 'chiffre'>, [string, Graphique]> = {
  barres: [PARTIES, { type: 'barres', champs: { x: [{ colonne: 'genre' }], y: [compte], serie: [{ colonne: 'pays' }] }, format: { empilement: 'empile' } }],
  lignes: [PARTIES, { type: 'lignes', champs: { x: [{ colonne: 'debut', pas: 'mois' }], y: [compte], multiples: [{ colonne: 'pays' }] } }],
  aires: [PARTIES, { type: 'aires', champs: { x: [{ colonne: 'debut', pas: 'trimestre' }], y: [compte], serie: [{ colonne: 'genre' }] } }],
  secteurs: [PARTIES, { type: 'secteurs', champs: { x: [{ colonne: 'titre' }], y: [compte] }, limite: { n: 5, garder: 'grandes', autres: true }, format: { anneau: true } }],
  nuage: [PARTIES, { type: 'nuage', champs: { x: [{ colonne: 'prix', calcul: 'moyenne' }], y: [compte], detail: [{ colonne: 'titre' }] } }],
  bulles: [PARTIES, { type: 'bulles', champs: { x: [{ colonne: 'prix', calcul: 'moyenne' }], y: [compte], taille: [{ colonne: 'duree_min', calcul: 'somme' }], serie: [{ colonne: 'genre' }] } }],
  jauge: [PARTIES, { type: 'jauge', champs: { y: [compte] }, format: { objectif: 6000 } }],
  radar: [PARTIES, { type: 'radar', champs: { x: [{ colonne: 'genre' }], y: [compte], serie: [{ colonne: 'pays' }] } }],
  calendrier: [PARTIES, { type: 'calendrier', champs: { x: [{ colonne: 'debut', pas: 'jour' }], y: [compte] } }],
  chandeliers: [COURS, { type: 'chandeliers', champs: { x: [{ colonne: 'jour' }], y: ['o', 'f', 'bas', 'haut'].map((colonne) => ({ colonne })) } }],
  histogramme: [PARTIES, { type: 'histogramme', champs: { x: [{ colonne: 'duree_min' }], serie: [{ colonne: 'pays' }] } }],
  boites: [PARTIES, { type: 'boites', champs: { x: [{ colonne: 'genre' }], y: [{ colonne: 'duree_min' }] } }],
  chaleur: [PARTIES, { type: 'chaleur', champs: { x: [{ colonne: 'debut', pas: 'heure_jour' }], serie: [{ colonne: 'debut', pas: 'jour_semaine' }], y: [compte] } }],
  treemap: [PARTIES, { type: 'treemap', champs: { x: [{ colonne: 'genre' }, { colonne: 'titre' }], y: [compte] } }],
  sunburst: [PARTIES, { type: 'sunburst', champs: { x: [{ colonne: 'genre' }, { colonne: 'titre' }], y: [compte] } }],
  sankey: [PARTIES, { type: 'sankey', champs: { x: [{ colonne: 'pays' }], vers: [{ colonne: 'genre' }], y: [compte] } }],
  entonnoir: [PARTIES, { type: 'entonnoir', champs: { x: [{ colonne: 'genre' }], y: [compte] } }],
  reseau: [AMIS, { type: 'reseau', champs: { x: [{ colonne: 'de' }], vers: [{ colonne: 'vers' }] } }],
  pays: [PARTIES, { type: 'pays', champs: { x: [{ colonne: 'pays' }], y: [compte] } }],
  points: [VILLES, { type: 'points', champs: { latitude: [{ colonne: 'lat' }], longitude: [{ colonne: 'lon' }], taille: [{ colonne: 'n' }], detail: [{ colonne: 'ville' }] }, format: { fond: 'contours' } }],
};

describe('tracés', () => {
  it.each(Object.entries(CAS))('%s : se dessine sans erreur', async (_, [sql, g]) => {
    const { svg, trace, c } = await dessiner(sql, g);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    expect(svg.match(/<(?:path|circle|rect|polyline|text)\b/g)!.length).toBeGreaterThan(5);
    expect(trace.points).toBeGreaterThan(0);
    const { entetes, lignes } = tableauDesValeurs(c);
    expect(lignes.length).toBeGreaterThan(0);
    expect(lignes[0]).toHaveLength(entetes.length);
  });

  it.each(Object.entries(CAS))('%s : supporte un cadre minuscule et un résultat vide', async (_, [sql, g]) => {
    expect((await dessiner(sql, g, { l: 60, h: 40 })).svg).not.toMatch(/NaN/);
    const { d, c } = await dessiner(`SELECT * FROM (${sql}) WHERE 1 = 0`, g);
    expect(() => tracer({ ...c, d })).not.toThrow();
  });
});

/** Points qu'on peut viser sur un tracé, avec la valeur que chacun montre. */
function points(trace: Trace): { vise: Vise; valeur: number }[] {
  return ([trace.option.series].flat() as (SeriesOption & { id?: string; data?: unknown[]; links?: unknown[]; type: string })[]).filter((s) => s.id !== undefined).flatMap((s) => {
    const feuilles = (l: unknown[]): unknown[] => l.flatMap((d) => [d, ...feuilles((d as { children?: unknown[] }).children ?? [])]);
    const donnees = s.type === 'sankey' ? s.links! : feuilles(s.data ?? []);
    return donnees.map((donnee, rang) => {
      const v = (donnee as { value?: unknown } | null)?.value ?? donnee;
      return { vise: { serie: s.id!, rang, donnee }, valeur: Number(Array.isArray(v) ? v.at(-1) : v) };
    });
  }).filter((p) => Number.isFinite(p.valeur) && p.valeur > 0);
}

describe('clic sur un point', () => {
  const comptes = (['barres', 'lignes', 'aires', 'secteurs', 'calendrier', 'chaleur', 'treemap', 'sunburst', 'sankey', 'entonnoir', 'histogramme', 'nuage', 'pays'] as const).map((t) => [t, ...CAS[t]] as const);

  it.each(comptes)('%s : retrouve exactement les lignes comptées', async (_, sql, g) => {
    const { trace, depart } = await dessiner(sql, g);
    const tous = points(trace);
    expect(tous.length).toBeGreaterThan(4);
    // Quelques-uns, répartis du premier au dernier
    for (const { vise, valeur } of [0, 0.2, 0.45, 0.7, 1].map((p) => tous[Math.round(p * (tous.length - 1))]!)) {
      const filtres = trace.viser!(vise)!;
      expect(lire(ecrireDetail(depart, { filtres })).lignes.length, JSON.stringify(filtres)).toBe(valeur);
    }
  });

  it('efface ce qui n’est pas choisi, sans toucher au reste', async () => {
    const [sql, g] = CAS.barres;
    const { trace } = await dessiner(sql, g, { retenus: [{ colonne: 'pays', valeurs: ['France'] }] });
    const opacites = (trace.option.series as { name: string; itemStyle: { opacity: number } }[]).map((s) => [s.name, s.itemStyle.opacity]);
    expect(opacites.filter(([, o]) => o === 1)).toEqual([['France', 1]]);
  });
});

describe('courbes', () => {
  const mois: Graphique = { type: 'lignes', champs: { x: [{ colonne: 'debut', pas: 'mois' }], y: [compte] } };
  const series = (t: Trace) => t.option.series as (SeriesOption & { name: string; data: unknown[] })[];

  it('garde sa couleur à chaque pays quand un filtre retire les autres', async () => {
    const g: Graphique = { ...mois, champs: { ...mois.champs, serie: [{ colonne: 'pays' }] } };
    const couleurs = async (vue: Vue) => Object.fromEntries((await dessiner(PARTIES, g, { vue })).trace.teintes!.map((t) => [t.nom, t.couleur]));
    const [tous, deux] = [await couleurs({}), await couleurs({ filtres: [{ colonne: 'pays', valeurs: ['Japon', 'Suisse'] }] })];
    expect(deux).toEqual({ Japon: tous.Japon, Suisse: tous.Suisse });
  });

  it('prolonge l’axe pour une prévision et dit ce qu’elle vaut', async () => {
    const { trace } = await dessiner(PARTIES, { ...mois, reperes: [{ genre: 'prevision', pas: 6 }, { genre: 'tendance', methode: 'lineaire' }] });
    expect((trace.option.xAxis as { data: string[] }[])[0]!.data).toHaveLength(24 + 6);
    expect(trace.notes!.join(' ')).toMatch(/95 fois sur 100.*R² = 0,\d\d/);
  });

  it('montre des parts de 100 % sans perdre les valeurs', async () => {
    const { trace } = await dessiner(PARTIES, { ...mois, type: 'barres', champs: { ...mois.champs, serie: [{ colonne: 'pays' }] }, format: { empilement: 'pourcent' } });
    const sommes = Array.from({ length: 24 }, (_, k) => series(trace).reduce((t, s) => t + (s.data[k] as { value: number }).value, 0));
    for (const s of sommes) expect(s).toBeCloseTo(100, 6);
  });

  it('résume ce qui ne tient pas, avec sa bande du minimum au maximum', async () => {
    const { trace, d, svg } = await dessiner('SELECT debut, duree_min FROM parties', { type: 'lignes', champs: { x: [{ colonne: 'debut' }], y: [{ colonne: 'duree_min' }] } }, { max: 2500 });
    expect([d.precision, d.representees]).toEqual(['resumee', 5200]);
    expect(series(trace)).toHaveLength(3);
    expect(svg).not.toMatch(/NaN/);
  });
});

describe('ce qu’on peut relancer', () => {
  it.each([
    ['SELECT 1; SELECT 2', 1, 'SELECT 2'], ['WITH a AS (SELECT 1) SELECT * FROM a', 0, 'WITH a AS (SELECT 1) SELECT * FROM a'], ['VALUES (1)', 0, 'VALUES (1)'],
    ['INSERT INTO t VALUES (1); SELECT * FROM t', 1, null], ['PRAGMA table_info(t)', 0, null], ['EXPLAIN SELECT 1', 0, null], ['DELETE FROM t RETURNING *', 0, null], ["SELECT 'ouvert", 0, null],
  ] as const)('%s', (sql, rang, attendu) => expect(instructionRelancable(sql, 'sqlite', rang)).toBe(attendu));
});

describe('pays et liens', () => {
  it.each([['France', '250'], ['états-unis', '840'], ['USA', '840'], ['The Netherlands', '528'], ['Côte d’Ivoire', '384'], ['DE', '276'], ['jpn', '392'], ['République tchèque', '203'], ['Kosovo', 'Kosovo'], ['Atlantide', null], [null, null]] as const)(
    'reconnaît %s', (nom, id) => expect(trouverPays(nom)).toBe(id),
  );

  it('dit quels pays il n’a pas reconnus, au lieu de les taire', async () => {
    const { trace } = await dessiner("SELECT 'France' AS pays, 3 AS n UNION ALL SELECT 'Atlantide', 5", { type: 'pays', champs: { x: [{ colonne: 'pays' }], y: [{ colonne: 'n' }] } });
    expect(trace.notes).toEqual(['Pays non reconnu : Atlantide.']);
  });

  it('repère un cycle, que Sankey ne sait pas dessiner', async () => {
    const l = (...p: string[]) => p.map((x) => ({ de: x[0]!, vers: x[1]! }));
    expect([boucle(l('ab', 'bc', 'ac')), boucle(l('ab', 'bc', 'ca')), boucle(l('aa'))]).toEqual([false, true, true]);
    const { svg, trace } = await dessiner(AMIS, { type: 'sankey', champs: { x: [{ colonne: 'de' }], vers: [{ colonne: 'vers' }] } });
    expect(trace.notes).toHaveLength(1);
    expect(svg).not.toMatch(/NaN/);
  });

  it('place un réseau toujours de la même façon, sans superposer ses points', () => {
    const noms = Array.from({ length: 30 }, (_, k) => `n${k}`);
    const liens = noms.slice(1).map((n, k) => [n, `n${Math.floor(k / 3)}`] as const);
    const [a, b] = [disperser(noms, liens), disperser(noms, liens)];
    expect([...a]).toEqual([...b]);
    const p = [...a.values()];
    const proche = Math.min(...p.flatMap((q, k) => p.slice(k + 1).map((r) => Math.hypot(q.x - r.x, q.y - r.y))));
    expect(proche).toBeGreaterThan(0.3);
  });
});
