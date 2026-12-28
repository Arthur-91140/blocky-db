# Isolation des bases SQLite

Le site exécute du SQL écrit par n'importe qui. Ce document explique ce qui
empêche une requête de sortir de sa base ou de bloquer le serveur.

## Un processus à part

Le serveur n'ouvre jamais lui-même la base d'un visiteur. Il confie la requête à
un processus séparé (`serveur/src/sqlite/executeur.ts`), lancé avec le modèle de
permissions de Node. Ce processus n'a pas accès au réseau. Il lit le code du
site, la base d'exemple et les fichiers déposés, et n'écrit que dans les dossiers
des bases. La base des comptes et la clé de chiffrement lui sont fermées, et les
secrets du serveur ne lui sont pas transmis.

## Ce que SQLite refuse

`gardien.ts` pose un autorisateur sur chaque connexion :

- `ATTACH` et `VACUUM INTO`, qui ouvriraient ou créeraient un autre fichier ;
- les `PRAGMA` qui lèveraient les plafonds ou abîmeraient le fichier. Seule une
  liste de réglages sans danger est permise ;
- les fonctions qui chargent une extension ou touchent au disque.

## Changer les contraintes d'une table

SQLite ne sait pas modifier une contrainte `CHECK` avec `ALTER TABLE`. Beaucoup de
scripts passent donc par `PRAGMA writable_schema`, puis réécrivent la définition
de la table dans `sqlite_master`. Laissé libre, ce réglage permet de rendre une
base illisible : le site ne l'active jamais pour un visiteur.

Un script peut quand même l'écrire. `definition.ts` applique alors son `UPDATE` à
une copie des définitions, compare, et n'écrit lui-même que si :

- seul le texte d'une table a changé, pas celui d'une vue, d'un index ou d'un
  déclencheur ;
- les colonnes, leurs types, leurs valeurs par défaut, les clés et les index
  automatiques restent les mêmes, ce que l'on vérifie en créant les deux versions
  dans une base vide ;
- toutes les lignes respectent la nouvelle définition.

Sinon, la définition d'avant est remise et le message dit pourquoi. Toute autre
écriture dans `sqlite_master` reste refusée.

## Les plafonds

| Plafond | Comment il est tenu |
| --- | --- |
| Durée | Une requête SQLite ne s'interrompt pas depuis Node. Passé le délai, le processus est arrêté et remplacé |
| Mémoire | La mémoire réelle du processus est relevée toutes les 50 ms. Node compile SQLite sans suivi de mémoire, `hard_heap_limit` n'y a donc aucun effet |
| Taille d'une valeur | 20 Mo |
| Taille de la base | `max_page_count`, selon le profil choisi |
| Lignes renvoyées | La lecture s'arrête au plafond, sans calculer la suite |

## Le partage

Les processus servent les visiteurs à tour de rôle. Une même personne n'en
occupe jamais autant qu'il y en a : avec deux processus ou plus, il en reste
toujours un pour les autres. Vingt de ses demandes peuvent attendre, les
suivantes sont refusées. Sans compte, une personne se reconnaît à son adresse IP,
gardée en mémoire le temps de la servir.

Le bouton « Arrêter » et la fermeture de la page arrêtent aussi le processus.
Une demande qui attendait encore sort simplement de la file.

## Les écritures

Un script s'applique en entier ou pas du tout, sauf s'il gère lui-même ses
transactions. Avant chaque écriture, le fichier est copié. Les cinq dernières
copies permettent de revenir en arrière.

Quand une écriture est arrêtée ou coupée par le délai, SQLite laisse un journal
d'annulation à côté du fichier. Le serveur rouvre aussitôt la base en écriture
pour que ce journal soit rejoué, avant toute autre requête.
