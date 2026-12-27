import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STYLES } from '../src/blocs/rendu.ts';

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), 'utf8');
const jetons = lire('../src/styles/jetons.css');

/** Variables d'un thème. Le sombre complète le clair. */
function theme(sombre: boolean): Record<string, string> {
  const [clair, nuit] = jetons.split(":root[data-theme='sombre']") as [string, string];
  const variables = (css: string) => Object.fromEntries([...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, nom, valeur]) => [nom!, valeur!]));
  return { ...variables(clair), ...(sombre ? variables(nuit) : {}) };
}

const rvb = (hexa: string) => [1, 3, 5].map((k) => Number.parseInt(hexa.slice(k, k + 2), 16));
const eclat = (c: number[]) =>
  c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((somme, x, k) => somme + x * [0.2126, 0.7152, 0.0722][k]!, 0);
function contraste(a: number[], b: number[]): number {
  const [fort, faible] = [eclat(a), eclat(b)].sort((x, y) => y - x) as [number, number];
  return (fort + 0.05) / (faible + 0.05);
}
const melange = (dessus: string, dessous: string, part: number) => rvb(dessus).map((x, k) => x * part + rvb(dessous)[k]! * (1 - part));

const CLAUSES = STYLES.filter((s) => s !== 'suiveur' && s !== 'libre');
/** Seuil de lisibilité du texte courant (WCAG AA). */
const LISIBLE = 4.5;

describe('couleurs des clauses', () => {
  it('a une teinte et une règle pour chaque style de bloc', () => {
    const blocs = lire('../src/styles/blocs.css');
    for (const s of STYLES.filter((x) => x !== 'suiveur')) {
      expect(theme(false)[`bloc-${s}`], s).toBeDefined();
      expect(blocs, s).toContain(`.${s} { --teinte: var(--bloc-${s}); }`);
    }
  });

  it.each(STYLES.filter((s) => s !== 'suiveur'))('laisse lire le texte noir sur %s', (s) => {
    const c = theme(false);
    expect(contraste(rvb(c['bloc-encre']!), rvb(c[`bloc-${s}`]!))).toBeGreaterThan(LISIBLE);
  });

  it.each([['clair', false], ['sombre', true]] as const)('garde le SQL lisible en thème %s, même sur la ligne choisie', (_, sombre) => {
    const c = theme(sombre);
    const parts = [...lire('../src/styles/sql.css').matchAll(/--part: (\d+)%/g)].map(([, p]) => Number(p) / 100);
    const part = parts[sombre ? 1 : 0]!;
    for (const s of CLAUSES) {
      expect(contraste(rvb(c[`code-${s}`]!), rvb(c.fond!)), s).toBeGreaterThan(LISIBLE);
      // Une ligne mêle la couleur de sa clause, celles des fonctions et celle des valeurs
      for (const t of [s, 'groupe', 'calcul', 'filtre']) {
        expect(contraste(rvb(c[`code-${t}`]!), melange(c[`bloc-${s}`]!, c.fond!, part)), `${t} sur ${s}`).toBeGreaterThan(LISIBLE);
      }
    }
  });
});

describe('couleurs des graphiques', () => {
  const rangs = Array.from({ length: 12 }, (_, k) => k + 1);
  /** Seuil d'un tracé, qui se voit sans avoir à se lire (WCAG 1.4.11). */
  const VISIBLE = 3;

  it.each([['clair', false], ['sombre', true]] as const)('ressortent toutes sur le fond en thème %s', (_, sombre) => {
    const c = theme(sombre);
    for (const k of rangs) expect(contraste(rvb(c[`donnee-${k}`]!), rvb(c.fond!)), `donnee-${k}`).toBeGreaterThanOrEqual(VISIBLE);
    for (const sens of ['bien', 'mal']) expect(contraste(rvb(c[sens]!), rvb(c.fond!)), sens).toBeGreaterThan(LISIBLE);
  });

  it('ne reprennent aucune couleur de clause', () => {
    const c = theme(false);
    const clauses = CLAUSES.map((s) => c[`bloc-${s}`]);
    for (const k of rangs) expect(clauses).not.toContain(c[`donnee-${k}`]);
  });
});

/** Teinte sur le cercle des couleurs, en degrés, et écart entre le plus fort et le plus faible des trois tons. */
function teinte(hexa: string): { angle: number; vivacite: number } {
  const [r, v, b] = rvb(hexa) as [number, number, number];
  const [haut, vivacite] = [Math.max(r, v, b), Math.max(r, v, b) - Math.min(r, v, b)];
  const angle = haut === r ? (v - b) / vivacite : haut === v ? 2 + (b - r) / vivacite : 4 + (r - v) / vivacite;
  return { angle: (angle * 60 + 360) % 360, vivacite };
}

describe('logo', () => {
  it.each(['select', 'source', 'filtre'])('reprend la teinte de %s, en plus vif', (s) => {
    const c = theme(false);
    const [bloc, logo] = [teinte(c[`bloc-${s}`]!), teinte(c[`logo-${s}`]!)];
    expect(Math.abs(logo.angle - bloc.angle)).toBeLessThan(6);
    expect(logo.vivacite).toBeGreaterThan(bloc.vivacite);
  });

  it.each(['../public/logo.svg', '../public/icone.svg', '../../docs/images/logo-clair.svg', '../../docs/images/logo-sombre.svg'])(
    '%s suit l’ordre d’une requête : SELECT, FROM, WHERE', (chemin) => {
      const c = theme(false);
      const remplissages = [...lire(chemin).matchAll(/fill="(#[0-9a-f]{6})"/g)].map(([, f]) => f);
      expect(remplissages.slice(0, 3)).toEqual([c['logo-select'], c['logo-source'], c['logo-filtre']]);
    },
  );
});
