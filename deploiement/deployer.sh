#!/usr/bin/env bash
# Construit le site ici, l'envoie sur un serveur et le relance.
#   deploiement/deployer.sh <hôte ssh> [dossier]
set -euo pipefail
cd "$(dirname "$0")/.."

hote=${1:?"Usage : $0 <hôte ssh> [dossier]"}
dossier=${2:-blocky-db}

npm run construire
ssh "$hote" "mkdir -p '$dossier/donnees' && chmod 700 '$dossier/donnees'"
# Une archive suffit : le serveur n'a rien à installer pour la recevoir
tar -cz serveur/dist web/dist deploiement .dockerignore .env.example LICENSE.md |
  ssh "$hote" "cd '$dossier' && rm -rf serveur/dist web/dist && tar -xz"

ssh "$hote" "cd '$dossier' && bash -s" <<'DISTANT'
set -euo pipefail
if [ ! -e .env ]; then
  (umask 077 && cp .env.example .env && echo "PROPRIETAIRE=$(id -u):$(id -g)" >> .env)
  echo "Un fichier .env vient d'être créé : complétez-le, puis relancez ce script."
fi
docker compose --env-file .env -f deploiement/compose.yaml up -d --build
for _ in $(seq 30); do
  curl -fsS "http://127.0.0.1:$(grep -oP '^PORT_LOCAL=\K\d+' .env || echo 3010)/api/sante" 2>/dev/null && echo " Le site répond." && exit 0
  sleep 1
done
docker compose --env-file .env -f deploiement/compose.yaml logs --tail 40
exit 1
DISTANT
