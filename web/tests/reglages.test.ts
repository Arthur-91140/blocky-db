import { EMPLACEMENTS, TYPES, lireColonnes, manqueDe } from '@blocky-db/graphiques';
import type { Cellule, Graphique } from '@blocky-db/graphiques';
import { describe, expect, it } from 'vitest';
import { auNiveau, filtresDeLAxe, plusBas } from '../src/graphiques/descente.ts';
import { ecrireCategorie, ecrireDate, ecrireNombre, ecrirePeriodes } from '../src/graphiques/formats.ts';
import { echelle, encreSur, lireCouleurs, melanger } from '../src/graphiques/palette.ts';
import { avecFormat, avecType, convient, deplacerChamp, emplacementDe, modifierChamp, placeNaturelle, poserChamp, preparer } from '../src/graphiques/reglages.ts';
import { fr } from '../src/langue/fr.ts';

const colonnes = lireColonnes({
  colonnes: ['id', 'quand', 'ville', 'montant', 'quantite', 'note'].map((nom) => ({ nom, type: '' })), tronque: false,
  lignes: Array.from({ length: 200 }, (_, k): Cellule[] => [k, `2026-0${1 + (k % 9)}-1${k % 9} 10:${10 + (k % 50)}`, `v${k % 7}`, k * 1.5, k % 40, k % 5]),
});
const compte = { colonne: '*', calcul: 'compte' } as const;
const depart: Graphique = { type: 'barres', champs: { x: [{ colonne: 'ville', nom: 'Ville' }], y: [{ colonne: 'montant', calcul: 'somme' }], serie: [{ colonne: 'note' }] }, format: { titre: 'Ventes' } };
const espaces = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ');

describe('changer de type', () => {
  it.each(TYPES)('donne un graphique complet en %s, sans perdre le titre', (type) => {
    const g = avecType(depart, type, colonnes);
    expect([g.type, manqueDe(g), g.format?.titre]).toEqual([type, undefined, 'Ventes']);
    for (const e of EMPLACEMENTS[type]) for (const c of g.champs[e.role] ?? []) expect(convient(e, c, colonnes), `${e.role} : ${c.colonne}`).toBe(true);
  });

  it('garde les mêmes champs entre deux types proches', () => {
    expect(avecType(avecType(depart, 'lignes', colonnes), 'barres', colonnes)).toEqual(depart);
  });

  it('fait du nom des barres celui des points d’un nuage', () => {
    const g = avecType(depart, 'nuage', colonnes);
    expect(g.champs.detail).toEqual([{ colonne: 'ville', nom: 'Ville' }]);
    expect(g.champs.x![0]!.colonne).not.toBe('ville');
  });
});

describe('poser une colonne', () => {
  it('choisit la place et le calcul qui lui vont', () => {
    const vide: Graphique = { type: 'barres', champs: {} };
    const poser = (g: Graphique, nom: string) => {
      const c = colonnes.find((x) => x.nom === nom)!;
      const role = placeNaturelle(g, c)!;
      return poserChamp(g, role, preparer(g, emplacementDe(g.type, role)!, nom, colonnes));
    };
    const g = ['ville', 'montant', 'note'].reduce(poser, vide);
    expect(g.champs).toEqual({ x: [{ colonne: 'ville' }], y: [{ colonne: 'montant', calcul: 'somme' }, { colonne: 'note', calcul: 'moyenne' }] });
    expect(poser(vide, 'quand').champs.x![0]!.pas).toBeDefined();
    expect(poser({ type: 'barres', champs: { y: [compte] } }, 'montant').champs.y).toHaveLength(2);
  });

  it('coupe en tranches un nombre qui sert de catégorie, et ne somme pas un identifiant', () => {
    const [x, y] = [emplacementDe('barres', 'x')!, emplacementDe('barres', 'y')!];
    expect(preparer(depart, x, 'montant', colonnes)).toEqual({ colonne: 'montant', tranche: 20 });
    expect(preparer(depart, x, 'quantite', colonnes)).toEqual({ colonne: 'quantite' });
    expect(preparer(depart, y, 'id', colonnes)).toEqual({ colonne: 'id', calcul: 'distincts' });
  });

  it('déplace un champ en l’adaptant, et refuse ce qui n’a pas de sens', () => {
    expect(deplacerChamp(depart, { role: 'serie', rang: 0 }, 'y', colonnes).champs).toEqual({ x: depart.champs.x, y: [...depart.champs.y!, { colonne: 'note', calcul: 'moyenne' }] });
    const nuage: Graphique = { type: 'nuage', champs: { x: [{ colonne: 'montant' }], y: [{ colonne: 'note' }], detail: [{ colonne: 'ville' }] } };
    expect(deplacerChamp(nuage, { role: 'detail', rang: 0 }, 'x', colonnes)).toBe(nuage);
  });

  it('retire ce qu’on vide', () => {
    expect(modifierChamp(depart, 'x', 0, { nom: undefined }).champs.x).toEqual([{ colonne: 'ville' }]);
    expect(avecFormat(depart, { titre: '' })).not.toHaveProperty('format');
  });
});

describe('descendre d’un niveau', () => {
  const g: Graphique = { type: 'barres', champs: { x: [{ colonne: 'quand', pas: 'annee' }], y: [compte] } };

  it('va de l’année au trimestre, puis au mois', () => {
    const un = plusBas(g, colonnes, [])!;
    const marches = [{ champ: un, filtres: [{ colonne: 'quand', pas: 'annee' as const, valeurs: ['2026-01-01'] }] }];
    expect([un.pas, plusBas(g, colonnes, marches)!.pas, auNiveau(g, marches).champs.x]).toEqual(['trimestre', 'mois', [{ colonne: 'quand', pas: 'trimestre' }]]);
  });

  it('suit les niveaux choisis à la main, et s’arrête au dernier', () => {
    const deux: Graphique = { ...g, champs: { ...g.champs, x: [{ colonne: 'ville' }, { colonne: 'note' }] } };
    expect([plusBas(deux, colonnes, [])!.colonne, auNiveau(deux, []).champs.x]).toEqual(['note', [{ colonne: 'ville' }]]);
    expect(plusBas(deux, colonnes, [{ champ: { colonne: 'note' }, filtres: [] }])).toBeNull();
  });

  it('ne garde que le filtre de l’axe', () => {
    const f = [{ colonne: 'ville', valeurs: ['v1'] }, { colonne: 'note', valeurs: [3] }];
    expect(filtresDeLAxe(depart, colonnes, f)).toEqual([f[0]]);
  });
});

describe('écriture des valeurs', () => {
  it.each([
    [1234.5, undefined, {}, '1 235'], [0.012345, undefined, {}, '0,0123'], [12_345, undefined, { court: true }, '12,3 k'], [0.256, { style: 'pourcent' as const }, {}, '25,6 %'], [1234.5, undefined, { exact: true }, '1 234,5'],
    [19.9, { style: 'monnaie' as const, devise: 'EUR', decimales: 2 }, {}, '19,90 €'], [1536, { style: 'octets' as const }, {}, '1,5 Ko'], [3725, { style: 'duree' as const }, {}, '1 h 02'], [5, { avant: '~', apres: ' min' }, {}, '~5 min'],
  ])('%s', (n, f, o, attendu) => expect(espaces(ecrireNombre(n, f, 'fr', o))).toBe(attendu));

  it('nomme les périodes et ce qui revient', () => {
    const date = (v: string, pas: 'mois' | 'trimestre' | 'annee' | undefined) => espaces(ecrireDate(Date.parse(`${v}Z`), pas, 'jour', 'fr'));
    expect([date('2026-02-01', 'mois'), date('2026-04-01', 'trimestre'), date('2026-01-01', 'annee'), date('2026-02-01', undefined)]).toEqual(['févr. 2026', 'T2 2026', '2026', '1 févr. 2026']);
    const e = { langue: 'fr' as const, textes: fr };
    const s = (champ: object, genre: 'nombre' | 'texte') => ({ role: 'x' as const, champ: { colonne: 'a', ...champ }, genre });
    expect([ecrireCategorie(1, s({ pas: 'jour_semaine' }, 'nombre'), e), ecrireCategorie(20, s({ tranche: 10 }, 'nombre'), e), ecrireCategorie(null, s({}, 'texte'), e), ecrireCategorie(2026, s({}, 'nombre'), e)]).toEqual(['lundi', '20 à 30', '(vide)', '2026']);
  });

  it('cale les repères sur le calendrier et n’écrit l’année qu’une fois', () => {
    const mois = Array.from({ length: 30 }, (_, k) => Date.UTC(2024, 7 + k, 1));
    expect([...ecrirePeriodes(mois, 'mois', 8, 'fr').values()]).toEqual(['sept.\n2024', 'janv.\n2025', 'mai', 'sept.', 'janv.\n2026', 'mai', 'sept.', 'janv.\n2027']);
    expect(ecrirePeriodes(mois, 'mois', 40, 'fr').get(0)).toBe('août\n2024');
  });
});

describe('couleurs', () => {
  it('fait une échelle qui s’éloigne du fond sans jamais revenir en arrière', () => {
    const clarte = (h: string) => [1, 3, 5].reduce((s, k, n) => s + Number.parseInt(h.slice(k, k + 2), 16) * [0.21, 0.72, 0.07][n]!, 0);
    const claire = echelle('#d946ef', { fond: '#ffffff', texte: '#15191a' }, 9).map(clarte);
    expect(claire).toEqual([...claire].sort((a, b) => b - a));
    const sombre = echelle('#d946ef', { fond: '#16191a', texte: '#e8ebeb' }, 9).map(clarte);
    expect(sombre).toEqual([...sombre].sort((a, b) => a - b));
  });

  it('mélange, et choisit une encre lisible', () => {
    expect([melanger('#ffffff', '#000000', 0), melanger('#ffffff', '#000000', 1)]).toEqual(['#ffffff', '#000000']);
    expect([encreSur('#fae8ff'), encreSur('#4a044e')]).toEqual(['#15191a', '#ffffff']);
  });

  it('lit les couleurs que la construction du site a abrégées', () => {
    const { style } = document.documentElement;
    for (const [nom, v] of [['--fond', '#fff'], ['--donnee-1', ' #0af '], ['--texte', 'red']] as const) style.setProperty(nom, v);
    const { fond, series, texte } = lireCouleurs();
    expect([fond, series[0], texte]).toEqual(['#ffffff', '#00aaff', '#15191a']);
    for (const nom of ['--fond', '--donnee-1', '--texte']) style.removeProperty(nom);
  });
});
