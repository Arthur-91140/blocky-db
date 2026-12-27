import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CALCULS, PAS, lireColonnes, nourrir } from '../src/index.ts';
import type { Cellule, Champ, Graphique, ResultatLu, Vue } from '../src/index.ts';
import { comparables, desDeuxFacons } from './outils.ts';

const TYPES: Record<number, string> = { 16: 'boolean', 20: 'bigint', 23: 'integer', 25: 'text', 701: 'double precision', 1082: 'date', 1114: 'timestamp', 1184: 'timestamptz', 1700: 'numeric' };
let pg: PGlite;
/** Lignes que la requête de départ peut rendre. Les résumés, eux, tiennent toujours. */
let plafond = 200_000;

/** Rend les valeurs comme le serveur : tout arrive en texte, et un nombre exact garde ses décimales. */
async function executer(sql: string): Promise<ResultatLu> {
  const enTexte = Object.fromEntries(Object.keys(TYPES).map((t) => [t, (v: string) => v]));
  const r = await pg.query<string[]>(sql, [], { rowMode: 'array', parsers: enTexte });
  const cellule = (v: string | null, type: number): Cellule => {
    if (v === null) return null;
    if (type === 16) return v === 't' || (v as unknown) === true;
    if (type === 1700) return { entier: v };
    return [20, 23, 701].includes(type) ? Number(v) : v;
  };
  const max = sql.includes('bornes') ? 200_000 : plafond;
  return {
    colonnes: r.fields.map((f) => ({ nom: f.name, type: TYPES[f.dataTypeID] ?? '' })),
    lignes: r.rows.slice(0, max).map((l) => l.map((v, k) => cellule(v, r.fields[k]!.dataTypeID))), tronque: r.rows.length > max,
  };
}

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`
    SET TIME ZONE 'Europe/Paris';
    CREATE TABLE ventes (id serial PRIMARY KEY, le timestamptz, jour date, texte text, montant numeric(10, 2), ville text, ok boolean, "Le Nom" text);
    INSERT INTO ventes (le, jour, texte, montant, ville, ok, "Le Nom")
    SELECT t, t::date, to_char(t, 'YYYY-MM-DD"T"HH24:MI:SS'), CASE WHEN n % 17 = 0 THEN NULL ELSE (n * 7919 % 1000) / 4.0 - 40 END,
           CASE WHEN n % 13 = 0 THEN NULL ELSE (ARRAY['Lyon', 'Nantes', 'L''Isle', 'Lille'])[1 + n % 4] END, n % 3 = 0, 'n' || n % 5
    FROM generate_series(1, 900) n, LATERAL (SELECT timestamptz '2025-09-28 10:00' + n * interval '13 hours 7 minutes') d (t);`);
});
afterAll(() => pg.close());

const VENTES = 'SELECT * FROM ventes ORDER BY id';
const compte: Champ = { colonne: '*', calcul: 'compte' };
const barres = (x: Champ, y: Champ = compte, reste: Partial<Graphique> = {}): Graphique => ({ type: 'barres', champs: { x: [x], y: [y] }, ...reste });

const cas: [string, Graphique, Vue?][] = [
  ...CALCULS.map((calcul): [string, Graphique] => [`calcul ${calcul}`, barres({ colonne: 'ville' }, { colonne: 'montant', calcul })]),
  ...PAS.map((pas): [string, Graphique] => [`instant par ${pas}`, barres({ colonne: 'le', pas })]),
  ['un jour par trimestre', barres({ colonne: 'jour', pas: 'trimestre' })],
  ['une date écrite en texte', barres({ colonne: 'texte', pas: 'semaine' })],
  ['des tranches négatives', barres({ colonne: 'montant', tranche: 15 })],
  ['un booléen et un nom à guillemets', { type: 'barres', champs: { x: [{ colonne: 'ok' }], serie: [{ colonne: 'Le Nom' }], y: [compte] } }],
  ['les plus grandes, et le reste ensemble', barres({ colonne: 'id' }, { colonne: 'montant', calcul: 'somme' }, { limite: { n: 7, garder: 'grandes', autres: true } })],
  ['les premières, sans le reste', barres({ colonne: 'Le Nom' }, compte, { limite: { n: 2, garder: 'premieres', autres: false } })],
  ['des filtres', barres({ colonne: 'le', pas: 'jour' }), { filtres: [{ colonne: 'ville', valeurs: ["L'Isle", null] }, { colonne: 'ok', valeurs: [true] }, { colonne: 'le', pas: 'heure_jour', valeurs: [3, 4, 5, 6, 7, 8, 9] }] }],
  ['une zone de dates', barres({ colonne: 'ville' }), { zones: [{ colonne: 'le', de: Date.UTC(2025, 9, 20), a: Date.UTC(2025, 10, 2, 12) }] }],
  ['un histogramme', { type: 'histogramme', champs: { x: [{ colonne: 'montant' }] } }],
];

it.each(cas)('PostgreSQL et le navigateur s’accordent : %s', async (_, g, vue) => {
  const { base, ici } = await desDeuxFacons(VENTES, executer, g, vue, 'postgres');
  expect(base.requetes.length).toBeGreaterThan(0);
  expect(base.lignes.length).toBeGreaterThan(0);
  expect(comparables(ici.lignes)).toEqual(comparables(base.lignes));
});

it('PostgreSQL et le navigateur s’accordent sur les boîtes', async () => {
  const { base, ici } = await desDeuxFacons(VENTES, executer, { type: 'boites', champs: { x: [{ colonne: 'ville' }], y: [{ colonne: 'montant' }] } }, {}, 'postgres');
  expect(comparables(ici.lignes)).toEqual(comparables(base.lignes));
  expect(base.lignes).toHaveLength(5);
});

it('résume une courbe et un nuage trop longs', async () => {
  const depart = { sql: VENTES, dialecte: 'postgres' as const, colonnes: lireColonnes(await executer(VENTES)) };
  plafond = 850;
  try {
    const courbe = await nourrir({ depart, executer }, { type: 'lignes', champs: { x: [{ colonne: 'le' }], y: [{ colonne: 'montant' }] } });
    expect([courbe.precision, courbe.representees]).toEqual(['resumee', 900]);
    const nuage = await nourrir({ depart, executer }, { type: 'nuage', champs: { x: [{ colonne: 'le' }], y: [{ colonne: 'montant' }] } });
    expect([nuage.precision, nuage.representees]).toEqual(['resumee', 900 - Math.floor(900 / 17)]);
  } finally {
    plafond = 200_000;
  }
});
