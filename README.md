<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-sombre.svg">
    <img src="docs/images/logo-clair.svg" alt="blocky-db" width="520">
  </picture>
</p>

<p align="center">Construire une requête SQL en blocs, en wireframe ou en code, et l'exécuter dans le navigateur.</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-15191A?style=flat-square&logo=react&logoColor=61DAFB">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-15191A?style=flat-square&logo=vite&logoColor=white">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-15191A?style=flat-square&logo=fastify&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white">
  <a href="LICENSE.md"><img alt="Licence PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licence-PolyForm%20Noncommercial-15191A?style=flat-square"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/blocs-sombre.webp">
  <img src="docs/images/blocs-clair.webp" alt="Une requête en blocs, le SQL correspondant à droite et le résultat en dessous">
</picture>

Les blocs, le wireframe et le code montrent la même requête. Ce que l'on change dans l'un se retrouve aussitôt dans les deux autres.

Le site : [blocky-db.pruvost-rivière.fr](https://blocky-db.xn--pruvost-rivire-6jb.fr)

## Ce qu'il sait faire

- Exécuter du SQL sur une base d'exemple, sans compte.
- Importer une base SQLite, un script `.sql`, un CSV ou un classeur Excel.
- Se connecter à une base PostgreSQL distante, en lecture seule par défaut.
- Montrer les données à chaque étape de la requête, dans le wireframe.
- Dessiner un résultat : 21 types de graphiques, des barres aux cartes, calculés par la base sur toutes les lignes.
- Réunir des graphiques sur un dashboard, avec des variables et des filtres par clic.
- Garder en bloc libre le SQL qu'il ne connaît pas, sans le modifier.
- Demander confirmation avant d'effacer une table, et revenir en arrière sur SQLite.
- Demander à une IA d'écrire ou de corriger une requête, de proposer un graphique ou de composer un dashboard, avec sa propre clé.
- Partager une requête ou un dashboard par un lien, sans ses données sauf si l'on en joint une photo.
- Exporter en image, en PDF, en `.sql`, en CSV et en JSON.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/wireframe-sombre.webp">
  <img src="docs/images/wireframe-clair.webp" alt="La même requête en wireframe : deux tables reliées, puis chaque étape jusqu'au résultat">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-sombre.webp">
  <img src="docs/images/dashboard-clair.webp" alt="Un dashboard : chiffres clés, barres, carte de chaleur et treemap sur la base d'exemple">
</picture>

## Lancer le projet

Il faut [Node.js](https://nodejs.org) 26.15 ou plus récent. Avec nvm, `nvm install` choisit la bonne version.

```bash
npm ci
npm run dev
```

L'interface s'ouvre sur <http://localhost:5173>. Sans réglage d'envoi, les e-mails s'affichent dans le terminal. Les réglages possibles sont décrits dans [`.env.example`](.env.example).

`npm run verifier` contrôle les types et lance les tests.

## L'héberger

```bash
npm ci && npm run construire
cp .env.example .env
docker compose --env-file .env -f deploiement/compose.yaml up -d --build
```

Le site écoute sur le port 3010 de la machine. [`deploiement/activer-site.sh`](deploiement/activer-site.sh) le publie avec nginx et un certificat Let's Encrypt.

## Le dépôt

| Dossier | Contenu |
| --- | --- |
| [`sql`](sql) | Lecture et écriture du SQL, commun au serveur et à l'interface |
| [`graphiques`](graphiques) | Description des graphiques et des dashboards, et requêtes qui calculent leurs valeurs |
| [`serveur`](serveur) | API, comptes, import, exécution isolée de SQLite et de PostgreSQL |
| [`web`](web) | Interface : blocs, wireframe, éditeur de code, graphiques et dashboards |
| [`deploiement`](deploiement) | Conteneur, nginx et scripts d'envoi |
| [`docs`](docs) | [Cadrage du projet](docs/cadrage.md), [isolation de SQLite](docs/isolation-sqlite.md) |

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md) : vous pouvez utiliser, modifier et redistribuer ce projet, sauf à des fins commerciales, en citant son auteur, [Arthur Pruvost Rivière](https://github.com/Arthur-91140).

Les échanges autour du projet suivent le [code de conduite](CODE_OF_CONDUCT.md).
