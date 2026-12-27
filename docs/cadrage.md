# Cadrage

Ce document garde les choix faits avant d'écrire la première ligne de code.
Il se met à jour quand un choix change.

## Le produit

blocky-db sert à construire et à exécuter des requêtes SQL dans le navigateur.
La même requête se lit et se modifie de trois façons : en blocs, en wireframe
et en SQL. Modifier l'une met les deux autres à jour.

| Sujet | Décision |
| --- | --- |
| But | Un outil de requêtes, pas un cours |
| Public | Site ouvert à tous |
| Écrans | Ordinateur. Un dashboard se lit aussi sur téléphone |
| Langues | Français et anglais |
| Thèmes | Clair et sombre, selon le système, avec un bouton pour forcer |
| Zoom | De 50 à 200 % pour tout l'affichage, retenu dans le navigateur. Les blocs, le wireframe et le schéma gardent en plus leur propre échelle |

## Les moteurs

| Sujet | Décision |
| --- | --- |
| SQLite | Bases importées, stockées et exécutées sur le serveur |
| PostgreSQL | Connexion à une base distante |
| Import | `.sqlite` ou `.db`, script `.sql`, CSV, Excel `.xlsx` |
| Export | Résultats en CSV et JSON, base SQLite modifiée, requête `.sql`, image des blocs, du wireframe, des graphiques et des dashboards |
| Base d'exemple | Jeux vidéo, disponible sans compte |
| Limites | Trois profils au choix à la création du compte, modifiables dans les paramètres : 20, 50 ou 200 Mo par base, 5, 10 ou 30 s par requête, 3, 5 ou 10 bases |

## Les blocs

| Sujet | Décision |
| --- | --- |
| Bibliothèque | Google Blockly |
| Finesse | Un bloc par clause avec des menus, et des blocs imbriqués quand l'expression se complique |
| Vocabulaire | Mots-clés SQL, aide au survol dans la langue de l'interface |
| Lecture | SELECT avec jointures, regroupements, sous-requêtes, CTE, UNION et fonctions de fenêtre |
| Écriture | INSERT, UPDATE, DELETE |
| Hors blocs | CREATE, ALTER, DROP, vues, index et transactions s'écrivent en SQL |
| SQL sans équivalent | Seule la partie inconnue devient un bloc « SQL libre » |

## Le wireframe

| Sujet | Décision |
| --- | --- |
| Forme | Tables reliées par des fils, puis étapes jusqu'au résultat, sur le même plan |
| Jointures | Tracées d'après les clés étrangères, ou en tirant un fil entre deux colonnes |
| Aperçu | Un clic sur une étape montre les premières lignes à ce stade et leur nombre |
| Structure | Plan de la base en lecture, d'où l'on peut partir pour écrire une requête |

## L'éditeur

| Sujet | Décision |
| --- | --- |
| Synchronisation | En direct dès que le SQL est valide. Sinon les vues gardent leur dernier état correct |
| Disposition | Panneaux libres. Au départ : visuel et SQL en haut, résultats sur toute la largeur en bas |
| Requêtes | Plusieurs onglets, chacun avec ses vues et son résultat |
| Requêtes fermées | Les vingt dernières de chaque base se rouvrent, avec leur discussion. On peut effacer la liste |
| Arrêt | Une requête qui dure s'arrête d'un clic, en quittant la page ou en fermant son onglet. Une écriture arrêtée ne laisse rien à moitié fait, sauf si le script gère lui-même ses transactions |
| Erreurs | Expliquées dans la langue de l'interface et montrées à l'endroit fautif, message d'origine dépliable |
| Pannes d'affichage | Un panneau en panne le dit et laisse les autres en place. Si toute la page s'arrête, on peut recharger, enregistrer ses requêtes ou repartir de zéro |
| Requêtes destructrices | Confirmation avec le nombre de lignes touchées, et retour en arrière sur SQLite |

## Les comptes

| Sujet | Décision |
| --- | --- |
| Sans compte | Tout l'éditeur, sur la base d'exemple uniquement |
| Connexion | E-mail et mot de passe, lien reçu par e-mail, GitHub, Google |
| Inscription | Ouverte, avec e-mail vérifié |
| Partage | Un lien ouvre la requête ou le dashboard en lecture, avec un bouton pour en faire une copie. Aucune donnée n'est partagée, sauf si l'on choisit d'en joindre une photo |
| Durée des liens | Sans compte, 90 jours : personne ne pourrait les retirer. Avec un compte, jusqu'à ce qu'on les supprime |
| Requêtes gardées | Ouvertes ou fermées, dans le navigateur, et dans le compte quand on est connecté. Deux versions qui divergent sont réunies, aucune requête ne se perd |

## PostgreSQL distant

| Sujet | Décision |
| --- | --- |
| Mot de passe | Oublié à la fin de la session, sauf si l'on demande de l'enregistrer chiffré |
| Écriture | Lecture seule par défaut, un interrupteur par connexion autorise l'écriture |
| Adresses | Internet seulement, en IPv4. Les adresses privées et locales sont refusées. En IPv6, rien ne distingue une machine du réseau local d'un serveur distant |
| Isolation | Un processus à part, sans accès aux fichiers : un serveur mal intentionné ne peut pas faire tomber le site |
| Partage | Douze liaisons ouvertes au plus par compte, pour qu'aucun ne prenne toutes celles du site |
| Arrêt | Demandé au serveur distant par le protocole de PostgreSQL. S'il n'obéit pas en deux secondes, la liaison est coupée |
| Chiffrement | TLS dès que possible, avertissement et confirmation sinon |

## L'IA

Un panneau aide à écrire une requête, à la modifier, à l'expliquer, à
l'améliorer ou à la corriger. Il commente aussi un résultat, propose des
questions et crée des tables. Il s'ouvre en colonne à droite, par un petit
bouton posé sur l'éditeur SQL.

| Sujet | Décision |
| --- | --- |
| Clé | Chacun donne la sienne. Elle est oubliée à la fin de la session, sauf si l'on demande de l'enregistrer chiffrée. Un compte est nécessaire |
| Fournisseurs | Anthropic, OpenAI, Google, Mistral, ou une adresse libre au format d'OpenAI. Chacun choisit son modèle |
| Adresse libre | En `https`, sur Internet seulement, avec les mêmes refus que PostgreSQL. Aucune redirection n'est suivie |
| Données envoyées | Réglage par base, gardé dans le navigateur : la structure seule au départ, puis quelques valeurs, puis les résultats. Une réponse faite avec plus de données n'est pas rappelée au modèle quand on en permet moins |
| Proposition | Les changements sont montrés ligne par ligne. Rien n'est remplacé sans un clic, et « Annuler » revient en arrière |
| Vérification | La base contrôle la requête sans l'exécuter. Si elle la refuse, le modèle a deux essais pour la corriger. Un script qui crée ses tables n'est contrôlé que jusqu'à la première création |
| Exécution | Toujours par l'utilisateur |
| Discussions | Une par requête, gardées dans le compte. Elle s'efface avec sa requête, quand celle-ci ne peut plus être rouverte. Jamais jointes à un lien partagé |

Les branchements ont été écrits d'après la documentation des fournisseurs et
testés sur des réponses simulées, sans clé réelle.

## Les visualisations

Un résultat se montre aussi en graphique. Plusieurs graphiques se réunissent
sur un dashboard.

| Sujet | Décision |
| --- | --- |
| Usages | Explorer un résultat, suivre des chiffres, présenter, partager |
| Place | Une bascule « Tableau / Graphique » dans le panneau Résultat, et un bouton qui détache le graphique dans son propre panneau |
| Construction | Un formulaire guidé pour les cas simples. Un mode avancé sur le modèle de Power BI : des champs à glisser, la mise en forme, l'analyse. Les deux modifient le même graphique |
| Types courants | Barres, lignes, aires, secteurs, nuage de points |
| Suivi | Chiffre clé, jauge, radar, calendrier, chandeliers |
| Statistiques | Histogramme, boîte à moustaches, carte de chaleur, bulles |
| Hiérarchies et flux | Treemap, sunburst, Sankey, entonnoir, réseau |
| Cartes | Pays colorés, ou points placés par leurs coordonnées sur un fond de rues |
| Regroupements | Calculés par la base, autour de la requête et sans la modifier. Un bouton permet de les écrire dans le SQL |
| Précision | Toutes les valeurs, jusqu'à 200 000 lignes. Au-delà, le minimum, la moyenne et le maximum par tranche : le graphique le dit, et un zoom relit les vraies valeurs |
| Couleurs | Une palette à part, pour ne pas confondre une série et une clause SQL. Ses teintes viennent du thème redux-color de Mermaid, plus foncées en thème clair pour rester lisibles |
| Gestes | Infobulle, légende cliquable, lignes derrière un point, zoom, descente d'un niveau, plein écran |
| Exports | PNG, SVG, valeurs en CSV, et PDF par l'impression du navigateur |

### Les dashboards

| Sujet | Décision |
| --- | --- |
| Place | Une page à part, avec sa propre adresse |
| Tuiles | Chacune garde sa copie de la requête et interroge sa propre base. Changer la requête d'origine ne la casse pas |
| Filtres | Des variables écrites dans le SQL, comme `:pays`, dont la valeur se choisit en haut de la page. Un clic sur un graphique filtre aussi les autres |
| Actualisation | À l'ouverture, sur demande, et toutes les 1, 5, 15 ou 60 minutes si on le souhaite |
| Sans compte | Possible sur la base d'exemple. Le dashboard reste dans le navigateur, puis rejoint le compte si l'on en crée un |
| Enregistrement | Tout seul, dans le compte. Si le compte ne répond pas, les changements attendent dans le navigateur. Deux versions qui divergent donnent deux dashboards, aucune ne se perd |
| Partage | En lecture. Une base privée ne montre ses chiffres que si l'on joint une photo des résultats, figée et datée. La fenêtre liste ce qui partira, tuile par tuile. Il faut un compte, pour pouvoir la retirer |
| Poids d'une photo | 6 Mo par lien, 60 Mo par compte. Trop lourde, elle est refusée au lieu d'être coupée |
| Téléphone | Lecture seulement, les tuiles l'une sous l'autre |
| Fichier | Un dashboard s'enregistre dans un fichier et se réimporte |
| IA | Elle propose ou modifie un graphique, compose un dashboard, commente et répare une tuile, avec les mêmes règles que pour une requête. Les valeurs d'un graphique suivent le réglage des résultats |

## La réalisation

| Sujet | Décision |
| --- | --- |
| Langage | TypeScript partout |
| Navigateur | React et Vite, React Flow pour le wireframe, CodeMirror pour le SQL |
| Graphiques | Apache ECharts, et react-grid-layout pour la grille des dashboards |
| Cartes | Frontières de Natural Earth servies par le site. MapLibre et OpenStreetMap pour le fond de rues, demandé à un service extérieur au moment d'afficher la carte |
| Serveur | Node et Fastify |
| Mise en ligne | `blocky-db.pruvost-rivière.fr` |
| Dépôt | GitHub, public |
| Licence | PolyForm Noncommercial 1.0.0 : utilisation, modification et redistribution libres hors usage commercial, avec mention de l'auteur |
| Contact | `blocky-db@pruvost-rivière.fr`, aussi utilisée pour les e-mails du site |

## Le dessin

Quatre maquettes ont été comparées sur la même requête. La direction retenue
est « Établi » : fond blanc ou presque noir, filets fins, aucun décor. La
couleur est réservée aux clauses SQL et garde le même sens partout : le bleu
de `SELECT` est le même dans les blocs et le wireframe. L'éditeur de code en
prend une version plus foncée ou plus claire, pour rester lisible. Les
graphiques ont leur propre palette.

Les blocs suivent le style de la [démonstration du site de Blockly](https://github.com/RaspberryPiFoundation/blockly-samples/tree/main/examples/devsite-landing-demo) :
rendu par défaut de la bibliothèque, aplats clairs, texte noir, champs clairs
et liseré de la couleur du fond. Ses sept couleurs vont à sept familles. Seul le
jaune change : celui du site, `#ffca28`, était trop vif à côté des autres.

| Famille | Couleur |
| --- | --- |
| `SELECT`, `WITH`, `UNION` | Bleu `#2196f3` |
| `FROM`, `JOIN` | Vert `#a5d6a7` |
| `WHERE`, `HAVING` et les conditions | Jaune `#f0d078` |
| `GROUP BY` et les agrégats | Lavande `#d1c4e9` |
| `ORDER BY`, `LIMIT` | Turquoise `#4db6ac` |
| Fonctions et calculs | Taupe `#d7ccc8` |
| `INSERT`, `UPDATE`, `DELETE` | Rose `#ef9a9a` |

| Sujet | Décision |
| --- | --- |
| Police | Atkinson Hyperlegible Next, et sa version Mono pour le code et les valeurs. Elle distingue bien `0` et `O`, `1`, `l` et `I` |
| Logo | Trois blocs emboîtés qui forment le cylindre d'une base de données, dans l'ordre d'une requête : `SELECT`, `FROM`, `WHERE`. Mêmes teintes que les blocs, un peu plus vives |

## Écarté pour l'instant

Plan d'exécution, modification des cellules dans le tableau et historique des
requêtes ne font pas partie de la première version.
