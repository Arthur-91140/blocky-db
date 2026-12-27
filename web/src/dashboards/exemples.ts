/** Dashboard montré à la première visite, sur la base d'exemple. */

import type { Champ, ColonneGardee, Dashboard, Graphique, Place, Tuile } from '@blocky-db/graphiques';
import type { Langue } from '../etat/preferences.ts';

export const EXEMPLE = 'exemple';

interface Mots {
  nom: string;
  sql: string;
  /** Début, durée, jeu, genre, pays, joueur. */
  colonnes: [string, string, string, string, string, string];
  choix: string;
  variable: [nom: string, libelle: string];
  titres: Record<'parties' | 'joueurs' | 'duree' | 'mois' | 'jeux' | 'genres' | 'quand' | 'carte' | 'dernieres', string>;
  minutes: string;
  texte: string;
}

const MOTS: Record<Langue, Mots> = {
  fr: {
    nom: 'Suivi des parties',
    sql: `SELECT p.debut, p.duree_min, j.titre, g.nom AS genre, u.pays, u.pseudo
FROM parties AS p
JOIN jeux AS j ON j.id = p.jeu_id
JOIN genres AS g ON g.id = j.genre_id
JOIN joueurs AS u ON u.id = p.joueur_id
WHERE (:pays IS NULL OR u.pays IN (:pays))`,
    colonnes: ['debut', 'duree_min', 'titre', 'genre', 'pays', 'pseudo'],
    choix: 'SELECT DISTINCT pays FROM joueurs ORDER BY pays',
    variable: ['pays', 'Pays'],
    titres: {
      parties: 'Parties par mois', joueurs: 'Joueurs actifs par mois', duree: 'Durée moyenne', mois: 'Parties jouées', jeux: 'Jeux les plus joués', genres: 'Genres et jeux', quand: 'Quand joue-t-on ?',
      carte: 'D’où viennent les parties', dernieres: 'Dernières parties',
    },
    minutes: ' min',
    texte: 'Cliquez sur une barre, un jeu ou un pays : **les autres tuiles suivent**. Le choix du pays, en haut, passe par une variable écrite dans le SQL.',
  },
  en: {
    nom: 'Game sessions',
    sql: `SELECT s.started_at, s.minutes, g.title, n.name AS genre, p.country, p.nickname
FROM sessions AS s
JOIN games AS g ON g.id = s.game_id
JOIN genres AS n ON n.id = g.genre_id
JOIN players AS p ON p.id = s.player_id
WHERE (:country IS NULL OR p.country IN (:country))`,
    colonnes: ['started_at', 'minutes', 'title', 'genre', 'country', 'nickname'],
    choix: 'SELECT DISTINCT country FROM players ORDER BY country',
    variable: ['country', 'Country'],
    titres: {
      parties: 'Sessions per month', joueurs: 'Active players per month', duree: 'Average length', mois: 'Sessions played', jeux: 'Most played games', genres: 'Genres and games', quand: 'When do people play?',
      carte: 'Where sessions come from', dernieres: 'Latest sessions',
    },
    minutes: ' min',
    texte: 'Click a bar, a game or a country: **the other tiles follow**. The country picker at the top is a variable written in the SQL.',
  },
};

const LIGNES: Champ = { colonne: '*', calcul: 'compte' };

export function dashboardExemple(langue: Langue): Dashboard {
  const m = MOTS[langue];
  const [debut, duree, titre, genre, pays, pseudo] = m.colonnes;
  const source = `exemple:${langue}`;
  const commun = { source, dialecte: 'sqlite' as const };
  const colonnes: ColonneGardee[] = [
    { nom: debut, origine: debut, type: 'TEXT', genre: 'date', forme: 'instant' }, { nom: duree, origine: duree, type: 'INTEGER', genre: 'nombre', entiers: true },
    ...[titre, genre, pays, pseudo].map((nom): ColonneGardee => ({ nom, origine: nom, type: 'TEXT', genre: 'texte' })),
  ];
  const graphique = (id: string, nom: string, place: Place, g: Graphique): Tuile => ({ id, genre: 'graphique', titre: nom, place, ...commun, sql: m.sql, colonnes, graphique: g });
  const mois: Champ = { colonne: debut, pas: 'mois' };
  return {
    id: EXEMPLE, nom: m.nom, rythme: 0, quand: 0,
    variables: [{ nom: m.variable[0], libelle: m.variable[1], genre: 'liste', plusieurs: true, defaut: [], choix: { ...commun, sql: m.choix } }],
    tuiles: [
      graphique('parties', m.titres.parties, { x: 0, y: 0, l: 3, h: 5 }, { type: 'chiffre', champs: { y: [{ ...LIGNES, nom: m.titres.parties }], x: [mois] } }),
      graphique('joueurs', m.titres.joueurs, { x: 3, y: 0, l: 3, h: 5 }, { type: 'chiffre', champs: { y: [{ colonne: pseudo, calcul: 'distincts', nom: m.titres.joueurs }], x: [mois] }, format: { teinte: 1 } }),
      graphique('duree', m.titres.duree, { x: 6, y: 0, l: 3, h: 5 }, { type: 'jauge', champs: { y: [{ colonne: duree, calcul: 'moyenne', nom: m.titres.duree }] }, format: { a: 180, teinte: 2, valeurs: { apres: m.minutes, decimales: 0 } } }),
      { id: 'texte', genre: 'texte', titre: '', place: { x: 9, y: 0, l: 3, h: 5 }, texte: m.texte },
      graphique('mois', m.titres.mois, { x: 0, y: 5, l: 7, h: 8 }, { type: 'barres', champs: { x: [mois], y: [LIGNES], infobulle: [{ colonne: duree, calcul: 'moyenne' }] }, reperes: [{ genre: 'moyenne' }] }),
      graphique('jeux', m.titres.jeux, { x: 7, y: 5, l: 5, h: 8 }, { type: 'barres', champs: { x: [{ colonne: titre }], y: [LIGNES] }, limite: { n: 10, garder: 'grandes', autres: false }, format: { couche: true, teinte: 1 } }),
      graphique('quand', m.titres.quand, { x: 0, y: 13, l: 5, h: 8 }, { type: 'chaleur', champs: { x: [{ colonne: debut, pas: 'heure_jour' }], serie: [{ colonne: debut, pas: 'jour_semaine' }], y: [LIGNES] }, format: { teinte: 1 } }),
      graphique('genres', m.titres.genres, { x: 5, y: 13, l: 7, h: 8 }, { type: 'treemap', champs: { x: [{ colonne: genre }, { colonne: titre }], y: [LIGNES] } }),
      graphique('carte', m.titres.carte, { x: 0, y: 21, l: 6, h: 8 }, { type: 'pays', champs: { x: [{ colonne: pays }], y: [LIGNES] } }),
      { id: 'dernieres', genre: 'tableau', titre: m.titres.dernieres, place: { x: 6, y: 21, l: 6, h: 8 }, ...commun, sql: `${m.sql}\nORDER BY ${debut} DESC\nLIMIT 100`, colonnes },
    ],
  };
}
