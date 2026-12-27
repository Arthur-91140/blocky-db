import { copier } from '@blocky-db/sql';
import type { InstructionRequete } from '@blocky-db/sql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nomDeFichier, peutRevenir, useDocuments } from '../src/etat/documents.ts';
import { cheminAuCurseur, positionDuChemin } from '../src/etat/liens.ts';

const d = () => useDocuments.getState();
const texte = () => d().onglets.find((o) => o.id === d().actif)!.sql;
let numero = 0;

beforeEach(() => {
  vi.useFakeTimers();
  d().ouvrir(`essai:${++numero}`, 'sqlite', [{ nom: 'Une', sql: 'SELECT id FROM jeux' }, { nom: 'Deux', sql: 'SELECT 2' }]);
});

describe('document partagé', () => {
  it('garde le dernier arbre correct pendant qu’on tape', () => {
    d().taper('SELECT id FROM jeux WHERE');
    expect(d().lu.erreur?.code).toBe('fin');
    expect(d().lu.instructions).toHaveLength(1);
    d().taper('SELECT id FROM jeux WHERE id = 1');
    expect(d().lu.erreur).toBeNull();
    expect((d().lu.instructions[0] as InstructionRequete).requete.selections[0]!.filtre).not.toBeNull();
  });

  it('réécrit le SQL quand une autre vue change l’arbre, et dit qui l’a fait', () => {
    const instructions = copier(d().lu.instructions);
    (instructions[0] as InstructionRequete).requete.selections[0]!.distinct = true;
    d().poser(instructions, 'blocs');
    expect(texte()).toBe('SELECT DISTINCT id\nFROM jeux;');
    expect(d().origine).toBe('blocs');
  });

  it('isole le SQL inconnu une fois validé par le moteur', () => {
    const sql = 'SELECT id FROM jeux WHERE a BIZARRE b';
    d().taper(sql);
    expect(d().lu.erreur).not.toBeNull();
    d().accepter(sql);
    expect(d().lu.erreur).toBeNull();
    expect((d().lu.instructions[0] as InstructionRequete).requete.selections[0]!.filtre).toMatchObject({ type: 'libre' });
  });
});

describe('historique', () => {
  it('regroupe les frappes rapprochées et traverse les vues', () => {
    d().taper('SELECT id FROM jeux w');
    d().taper('SELECT id FROM jeux where');
    vi.advanceTimersByTime(2000);
    d().taper('SELECT 1');
    d().revenir();
    expect(texte()).toBe('SELECT id FROM jeux where');
    d().revenir();
    expect(texte()).toBe('SELECT id FROM jeux');
    expect(peutRevenir(d().actif)).toBe(false);
    d().retablir();
    d().retablir();
    expect(texte()).toBe('SELECT 1');
  });
});

describe('onglets', () => {
  it('retrouve ses requêtes en revenant sur une base', () => {
    const cle = d().cle;
    d().taper('SELECT 42');
    d().activer(d().onglets[1]!.id);
    vi.advanceTimersByTime(1000);
    d().ouvrir('ailleurs', 'sqlite', []);
    expect(d().onglets).toHaveLength(1);
    d().ouvrir(cle, 'sqlite', []);
    expect(d().onglets.map((o) => o.sql)).toEqual(['SELECT 42', 'SELECT 2']);
    expect(texte()).toBe('SELECT 2');
  });

  it.each([['Ventes d’été 2025', 'ventes-d-ete-2025'], ['../../etc', '-etc'], ['', 'requete']])('tire un nom de fichier sûr de « %s »', (nom, attendu) => {
    d().renommer(d().actif, nom);
    expect(nomDeFichier()).toBe(attendu);
  });

  it('garde toujours un onglet ouvert', () => {
    for (const o of d().onglets) d().fermer(o.id);
    expect(d().onglets).toHaveLength(1);
    expect(texte()).toBe('');
  });
});

describe('liens entre les vues', () => {
  it('retrouve la clause sous le curseur, puis son texte', () => {
    const sql = 'SELECT id FROM jeux WHERE id IN (SELECT jeu_id FROM parties WHERE score > 3) ORDER BY id';
    d().taper(sql);
    const { instructions } = d().lu;
    const chemin = cheminAuCurseur(instructions, sql.indexOf('score'))!;
    const lien = positionDuChemin(instructions, chemin)!;
    expect(sql.slice(lien.pos.debut, lien.pos.fin)).toBe('WHERE score > 3');
    expect(positionDuChemin(instructions, cheminAuCurseur(instructions, sql.length)!)).toMatchObject({ teinte: 'tri' });
  });
});
