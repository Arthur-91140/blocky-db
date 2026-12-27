/** Fabrique la base d'exemple. Le tirage est toujours le même : deux machines obtiennent la même base. */

import { DatabaseSync } from 'node:sqlite';
import {
  ADJECTIFS, ADJECTIVES, ANIMALS, ANIMAUX, GENRES, PAYS, STUDIOS, SUCCES,
} from './donnees.ts';
import type { Genre, Pays } from './donnees.ts';

export type Langue = 'fr' | 'en';

/** À augmenter quand le contenu change, pour que les serveurs la refassent. */
export const VERSION_EXEMPLE = 1;

/** Tirage pseudo-aléatoire reproductible (mulberry32). */
function hasard(graine: number): () => number {
  let a = graine;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOMS = {
  fr: {
    studios: 'studios (id INTEGER PRIMARY KEY, nom TEXT NOT NULL, pays TEXT NOT NULL, fondation INTEGER)',
    genres: 'genres (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE)',
    jeux: 'jeux (id INTEGER PRIMARY KEY, titre TEXT NOT NULL, studio_id INTEGER NOT NULL REFERENCES studios (id), genre_id INTEGER NOT NULL REFERENCES genres (id), annee INTEGER NOT NULL, prix REAL NOT NULL)',
    joueurs: 'joueurs (id INTEGER PRIMARY KEY, pseudo TEXT NOT NULL UNIQUE, pays TEXT NOT NULL, inscrit_le TEXT NOT NULL)',
    amis: 'amis (joueur_id INTEGER NOT NULL REFERENCES joueurs (id), ami_id INTEGER NOT NULL REFERENCES joueurs (id), depuis TEXT NOT NULL, PRIMARY KEY (joueur_id, ami_id))',
    parties: 'parties (id INTEGER PRIMARY KEY, joueur_id INTEGER NOT NULL REFERENCES joueurs (id), jeu_id INTEGER NOT NULL REFERENCES jeux (id), debut TEXT NOT NULL, duree_min INTEGER NOT NULL, score INTEGER)',
    succes: 'succes (id INTEGER PRIMARY KEY, jeu_id INTEGER NOT NULL REFERENCES jeux (id), nom TEXT NOT NULL, points INTEGER NOT NULL)',
    obtenus: 'succes_obtenus (joueur_id INTEGER NOT NULL REFERENCES joueurs (id), succes_id INTEGER NOT NULL REFERENCES succes (id), obtenu_le TEXT NOT NULL, PRIMARY KEY (joueur_id, succes_id))',
    index: ['parties (joueur_id)', 'parties (jeu_id)', 'jeux (studio_id)', 'succes (jeu_id)'],
  },
  en: {
    studios: 'studios (id INTEGER PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL, founded INTEGER)',
    genres: 'genres (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)',
    jeux: 'games (id INTEGER PRIMARY KEY, title TEXT NOT NULL, studio_id INTEGER NOT NULL REFERENCES studios (id), genre_id INTEGER NOT NULL REFERENCES genres (id), year INTEGER NOT NULL, price REAL NOT NULL)',
    joueurs: 'players (id INTEGER PRIMARY KEY, nickname TEXT NOT NULL UNIQUE, country TEXT NOT NULL, joined_on TEXT NOT NULL)',
    amis: 'friends (player_id INTEGER NOT NULL REFERENCES players (id), friend_id INTEGER NOT NULL REFERENCES players (id), since TEXT NOT NULL, PRIMARY KEY (player_id, friend_id))',
    parties: 'sessions (id INTEGER PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players (id), game_id INTEGER NOT NULL REFERENCES games (id), started_at TEXT NOT NULL, minutes INTEGER NOT NULL, score INTEGER)',
    succes: 'achievements (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games (id), name TEXT NOT NULL, points INTEGER NOT NULL)',
    obtenus: 'unlocked (player_id INTEGER NOT NULL REFERENCES players (id), achievement_id INTEGER NOT NULL REFERENCES achievements (id), unlocked_on TEXT NOT NULL, PRIMARY KEY (player_id, achievement_id))',
    index: ['sessions (player_id)', 'sessions (game_id)', 'games (studio_id)', 'achievements (game_id)'],
  },
} as const;

const JOUEURS = 260;
const PARTIES = 5200;

export function genererExemple(fichier: string, langue: Langue): void {
  const r = hasard(20261227);
  const l = langue === 'fr' ? 0 : 1;
  const noms = NOMS[langue];
  const entre = (min: number, max: number) => min + Math.floor(r() * (max - min + 1));
  const parmi = <T>(liste: readonly T[]): T => liste[Math.floor(r() * liste.length)]!;
  /** Tire un rang en favorisant les premiers : quelques jeux et joueurs concentrent l'activité. */
  const favori = (n: number, force: number) => Math.min(n - 1, Math.floor(n * r() ** force));
  const jour = (depuis: string, jusqua: string) => {
    const [a, b] = [Date.parse(depuis), Date.parse(jusqua)];
    return new Date(a + r() * (b - a));
  };
  const enDate = (d: Date) => d.toISOString().slice(0, 10);
  const enHeure = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');

  const db = new DatabaseSync(fichier);
  const table = (d: string) => d.slice(0, d.indexOf(' '));
  const inserer = (definition: string, champs: number) => {
    const s = db.prepare(`INSERT INTO ${table(definition)} VALUES (${Array(champs).fill('?').join(', ')})`);
    return (...valeurs: (string | number | null)[]) => s.run(...valeurs);
  };

  db.exec('PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; BEGIN;');
  for (const cle of ['studios', 'genres', 'jeux', 'joueurs', 'amis', 'parties', 'succes', 'obtenus'] as const) db.exec(`CREATE TABLE ${noms[cle]}`);

  const genres = Object.keys(GENRES) as Genre[];
  const ajouterGenre = inserer(noms.genres, 2);
  genres.forEach((g, k) => ajouterGenre(k + 1, GENRES[g][l]));

  /** `rythme` : certains jeux se jouent par petites parties, d'autres pendant des heures. */
  const jeux: { id: number; score: boolean; annee: number; rythme: number }[] = [];
  const ajouterStudio = inserer(noms.studios, 4);
  const ajouterJeu = inserer(noms.jeux, 6);
  STUDIOS.forEach(([nom, pays, fondation, titres], k) => {
    ajouterStudio(k + 1, nom, PAYS[pays][l], fondation);
    for (const [titre, annee, genre, prix, score] of titres) {
      const id = jeux.length + 1;
      jeux.push({ id, score, annee, rythme: 0.45 + r() * 1.3 });
      ajouterJeu(id, titre, k + 1, genres.indexOf(genre) + 1, annee, prix);
    }
  });

  const paysJoueurs: Pays[] = ['fr', 'fr', 'fr', 'fr', 'be', 'be', 'ch', 'ca', 'ca', 'us', 'uk', 'de', 'es', 'jp'];
  const pseudos = new Set<string>();
  const joueurs: { id: number; inscrit: Date }[] = [];
  const ajouterJoueur = inserer(noms.joueurs, 4);
  while (joueurs.length < JOUEURS) {
    const base = langue === 'fr' ? `${parmi(ANIMAUX)}_${parmi(ADJECTIFS)}` : `${parmi(ADJECTIVES)}_${parmi(ANIMALS)}`;
    const nombre = r() < 0.5 ? String(entre(1, 99)) : '';
    const pays = parmi(paysJoueurs);
    const inscrit = jour('2023-01-10', '2026-11-30');
    if (pseudos.has(base + nombre)) continue;
    pseudos.add(base + nombre);
    joueurs.push({ id: joueurs.length + 1, inscrit });
    ajouterJoueur(joueurs.length, base + nombre, PAYS[pays][l], enDate(inscrit));
  }

  // Les jeux les plus joués ne sont pas les premiers de la liste
  const popularite = jeux.map((j) => ({ j, rang: r() })).sort((a, b) => a.rang - b.rang).map((x) => x.j);
  const tempsJoue = new Map<string, { minutes: number; derniere: Date }>();
  const parties: { joueur: number; jeu: (typeof jeux)[number]; debut: Date; duree: number; score: number | null }[] = [];
  while (parties.length < PARTIES) {
    // Un joueur sur huit s'est inscrit sans jamais lancer de partie
    const joueur = joueurs[favori(JOUEURS, 1.5)]!;
    if (joueur.id % 8 === 0) continue;
    const jeu = popularite[favori(popularite.length, 1.55)]!;
    const debut = jour(new Date(Math.max(joueur.inscrit.getTime(), Date.parse('2025-01-01'))).toISOString(), '2026-12-20');
    if (debut.getUTCFullYear() < jeu.annee) continue;
    debut.setUTCHours((debut.getUTCHours() % 10) + 13);
    const duree = Math.round((12 + r() ** 2 * 200) * jeu.rythme);
    parties.push({ joueur: joueur.id, jeu, debut, duree, score: jeu.score ? Math.round(duree * (20 + r() * 80)) : null });
  }
  parties.sort((a, b) => a.debut.getTime() - b.debut.getTime());
  const ajouterPartie = inserer(noms.parties, 6);
  parties.forEach((p, k) => {
    ajouterPartie(k + 1, p.joueur, p.jeu.id, enHeure(p.debut), p.duree, p.score);
    const cle = `${p.joueur}:${p.jeu.id}`;
    tempsJoue.set(cle, { minutes: (tempsJoue.get(cle)?.minutes ?? 0) + p.duree, derniere: p.debut });
  });

  const ajouterSucces = inserer(noms.succes, 4);
  const succesDe = new Map<number, { id: number; rarete: number }[]>();
  let numero = 0;
  for (const j of jeux) {
    const liste = SUCCES.filter((_, k) => k < 3 || r() < 0.72).map(([fr, en, points, rarete]) => {
      ajouterSucces(++numero, j.id, langue === 'fr' ? fr : en, points);
      return { id: numero, rarete };
    });
    succesDe.set(j.id, liste);
  }
  const ajouterObtenu = inserer(noms.obtenus, 3);
  for (const [cle, { minutes, derniere }] of tempsJoue) {
    const [joueur, jeu] = cle.split(':').map(Number) as [number, number];
    for (const s of succesDe.get(jeu)!) {
      if (r() * Math.min(1, minutes / 240 + 0.35) > s.rarete) ajouterObtenu(joueur, s.id, enDate(derniere));
    }
  }

  const ajouterAmi = inserer(noms.amis, 3);
  const paires = new Set<string>();
  while (paires.size < 206) {
    const [a, b] = [joueurs[favori(JOUEURS, 1.3)]!, joueurs[entre(0, JOUEURS - 1)]!];
    if (a.id === b.id || paires.has(`${a.id}:${b.id}`) || paires.has(`${b.id}:${a.id}`)) continue;
    paires.add(`${a.id}:${b.id}`);
    const depuis = enDate(jour(new Date(Math.max(a.inscrit.getTime(), b.inscrit.getTime())).toISOString(), '2026-12-15'));
    // L'amitié est notée dans les deux sens
    ajouterAmi(a.id, b.id, depuis);
    ajouterAmi(b.id, a.id, depuis);
  }

  for (const i of noms.index) db.exec(`CREATE INDEX idx_${i.replace(/[ (),]+/g, '_').replace(/_$/, '')} ON ${i}`);
  db.exec('COMMIT; PRAGMA optimize; VACUUM; PRAGMA journal_mode = DELETE;');
  db.close();
}
