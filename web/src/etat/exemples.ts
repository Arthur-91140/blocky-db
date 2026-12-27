/** Requêtes ouvertes à la première visite, sur la base d'exemple. */

import type { Langue } from './preferences.ts';

export const REQUETES_EXEMPLE: Record<Langue, { nom: string; sql: string }[]> = {
  fr: [
    {
      nom: 'Parties par jeu',
      sql: `SELECT j.titre,
       COUNT(*) AS parties,
       ROUND(AVG(p.duree_min)) AS duree_moy
FROM parties AS p
JOIN jeux AS j ON j.id = p.jeu_id
WHERE p.debut >= '2026-01-01'
GROUP BY j.titre
HAVING COUNT(*) > 40
ORDER BY parties DESC
LIMIT 10;`,
    },
    {
      nom: 'Joueurs sans partie',
      sql: `SELECT pseudo, pays, inscrit_le
FROM joueurs
WHERE id NOT IN (
  SELECT joueur_id
  FROM parties
)
ORDER BY inscrit_le;`,
    },
  ],
  en: [
    {
      nom: 'Sessions per game',
      sql: `SELECT g.title,
       COUNT(*) AS sessions,
       ROUND(AVG(s.minutes)) AS avg_minutes
FROM sessions AS s
JOIN games AS g ON g.id = s.game_id
WHERE s.started_at >= '2026-01-01'
GROUP BY g.title
HAVING COUNT(*) > 40
ORDER BY sessions DESC
LIMIT 10;`,
    },
    {
      nom: 'Players without a session',
      sql: `SELECT nickname, country, joined_on
FROM players
WHERE id NOT IN (
  SELECT player_id
  FROM sessions
)
ORDER BY joined_on;`,
    },
  ],
};
