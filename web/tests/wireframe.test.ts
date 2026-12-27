import { ecrireRequete, lire, planDe } from '@blocky-db/sql';
import type { Etape, InstructionRequete, TableSchema } from '@blocky-db/sql';
import { getViewportForBounds } from '@xyflow/react';
import { describe, expect, it } from 'vitest';
import { disposerSchema, hauteurDe } from '../src/schema/disposition.ts';
import { descend, disposer, planEntier } from '../src/wireframe/disposition.ts';
import { cheminDeLEtape, filles, niveauDuChemin, racineDe, requeteAu, requeteAutonome } from '../src/wireframe/niveaux.ts';
import { positionDuChemin } from '../src/etat/liens.ts';

const lireTout = (sql: string) => lire(sql, { dialecte: 'sqlite' });
const plan = (sql: string) => planDe((lireTout(sql)[0] as InstructionRequete).requete);
const taille = () => ({ largeur: 190, hauteur: 84 });

const COMPLETE = `SELECT j.titre, COUNT(*) FROM parties p JOIN jeux j ON j.id = p.jeu_id JOIN studios s ON s.id = j.studio_id
  WHERE p.score > 1 GROUP BY j.titre HAVING COUNT(*) > 2 ORDER BY 2 LIMIT 3`;
const UNION = 'SELECT id FROM jeux WHERE id > 1 UNION SELECT id FROM studios ORDER BY id';

/** Deux étapes qui se chevauchent rendraient l'une d'elles illisible. */
function chevauchements(etapes: Etape[], places: Record<string, { x: number; y: number }>): string[] {
  const fautes: string[] = [];
  etapes.forEach((a, i) =>
    etapes.slice(i + 1).forEach((b) => {
      const [p, q] = [places[a.id]!, places[b.id]!];
      if (p.x < q.x + 190 && q.x < p.x + 190 && p.y < q.y + 84 && q.y < p.y + 84) fautes.push(`${a.id} sur ${b.id}`);
    }),
  );
  return fautes;
}

describe('rangement', () => {
  it.each([['large', 2400], ['étroit', 700]])('ne superpose aucune étape dans un panneau %s', (_nom, largeur) => {
    for (const sql of [COMPLETE, UNION, 'SELECT 1', 'SELECT * FROM a, b, c, d WHERE a.x = 1 LIMIT 1']) {
      const p = plan(sql);
      const { places } = disposer(p, taille, { largeur, hauteur: 420 });
      expect(Object.keys(places)).toHaveLength(p.etapes.length);
      expect(chevauchements(p.etapes, places), sql).toEqual([]);
    }
  });

  it('passe en colonnes quand la place manque', () => {
    const p = plan(COMPLETE);
    expect(disposer(p, taille, { largeur: 2400, hauteur: 420 }).enColonnes).toBe(false);
    const { places, enColonnes } = disposer(p, taille, { largeur: 700, hauteur: 420 });
    expect(enColonnes).toBe(true);
    expect(descend(places['0:jointure:j']!, places['0:jointure:s']!)).toBe(true);
  });
});

describe('cadrage', () => {
  // Panneau relevé dans une fenêtre de 1440 × 900, à chaque zoom de l'affichage
  it.each([[0.8, 755, 483], [1, 727, 466], [1.5, 695, 418]])('au zoom %d, garde une marge autour du plan entier', (zoom, largeur, hauteur) => {
    for (const sql of [COMPLETE, UNION, 'SELECT * FROM jeux LIMIT 1']) {
      const places = Object.values(disposer(plan(sql), taille, { largeur: largeur / zoom, hauteur: hauteur / zoom }).places);
      const [x, y] = [Math.min(...places.map((p) => p.x)), Math.min(...places.map((p) => p.y))];
      const [width, height] = [Math.max(...places.map((p) => p.x)) + 190 - x, Math.max(...places.map((p) => p.y)) + 84 - y];
      const { padding, maxZoom } = planEntier(zoom);
      const vue = getViewportForBounds({ x, y, width, height }, largeur, hauteur, 0.3 * zoom, maxZoom, padding);
      const [gauche, haut] = [vue.x + x * vue.zoom, vue.y + y * vue.zoom];
      const marges = [gauche, haut, largeur - gauche - width * vue.zoom, hauteur - haut - height * vue.zoom];
      // À deux pixels près : React Flow arrondit
      expect(Math.min(...marges), sql).toBeGreaterThan(20 * zoom - 2);
      expect(vue.zoom, sql).toBeLessThanOrEqual(zoom);
    }
  });
});

describe('requêtes imbriquées', () => {
  const sql = `WITH a AS (SELECT 1 AS x), b AS (SELECT x FROM a WHERE x IN (SELECT y FROM c)) SELECT * FROM b JOIN (SELECT 2 AS z) AS d ON d.z = b.x`;
  const instructions = lireTout(sql);

  it('retrouve chaque sous-requête et son nom', () => {
    const r = requeteAu(instructions, '0.requete')!;
    expect(filles(r.selections, '0.requete.selections')).toEqual([{ niveau: '0.requete.selections.0.jointures.0.table.requete', nom: 'd' }]);
    const interne = filles(r.ctes[1]!.requete, '0.requete.ctes.1.requete');
    expect(interne.at(-1)).toMatchObject({ nom: null });
    expect(niveauDuChemin('0.requete.ctes.1.requete.selections.0#filtre')).toBe('0.requete.ctes.1.requete');
  });

  it('joint les CTE précédentes pour pouvoir lancer une sous-requête seule', () => {
    const b = requeteAutonome(instructions, '0.requete.ctes.1.requete')!;
    expect(ecrireRequete(b, 'sqlite').startsWith('WITH a AS (')).toBe(true);
    expect(b.ctes.map((c) => c.nom)).toEqual(['a']);
    const d = requeteAutonome(instructions, '0.requete.selections.0.jointures.0.table.requete')!;
    expect(d.ctes.map((c) => c.nom)).toEqual(['a', 'b']);
  });

  it('commence par la requête d’une lecture ou d’un INSERT … SELECT', () => {
    const script = lireTout('DELETE FROM a; INSERT INTO b SELECT 1; SELECT 2');
    expect([0, 1, 2].map((k) => racineDe(script, k))).toEqual([null, '1.requete', '2.requete']);
  });
});

describe('lien avec le SQL', () => {
  it('désigne la même clause que l’éditeur', () => {
    const instructions = lireTout(COMPLETE);
    const textes = plan(COMPLETE).etapes.map((e) => {
      const { pos } = positionDuChemin(instructions, cheminDeLEtape('0.requete', e))!;
      return COMPLETE.slice(pos.debut, pos.fin).split(/\s+/)[0];
    });
    expect(textes).toEqual(['FROM', 'JOIN', 'JOIN', 'JOIN', 'JOIN', 'WHERE', 'GROUP', 'HAVING', 'SELECT', 'ORDER', 'LIMIT']);
  });
});

describe('plan de la base', () => {
  const t = (nom: string, vers: string[] = []): TableSchema => ({
    schema: null, nom, genre: 'table', lignes: 0, colonnes: ['id', ...vers.map((v) => `${v}_id`)].map((c) => ({ nom: c, type: '', cle: c === 'id', obligatoire: false })),
    cles: vers.map((v) => ({ colonnes: [`${v}_id`], table: v, cibles: ['id'] })),
  });

  it('range les tables à droite de celles qu’elles désignent', () => {
    const p = disposerSchema([t('parties', ['jeux', 'joueurs']), t('jeux', ['studios']), t('studios'), t('joueurs'), t('notes')]);
    expect(p.studios!.x).toBeLessThan(p.jeux!.x);
    expect(p.jeux!.x).toBeLessThan(p.parties!.x);
    expect(p.notes!.x).toBeGreaterThan(p.parties!.x);
  });

  it('accepte les cycles et les tables qui se désignent elles-mêmes', () => {
    const tables = [t('a', ['b']), t('b', ['a']), t('c', ['c'])];
    const p = disposerSchema(tables);
    const rects = tables.map((x) => ({ ...p[x.nom]!, h: hauteurDe(x) }));
    expect(new Set(rects.map((r) => `${r.x},${r.y}`)).size).toBe(3);
  });
});
