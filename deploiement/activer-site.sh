#!/usr/bin/env bash
# Publie le site avec nginx et un certificat Let's Encrypt. À lancer une fois, sur le serveur :
#   sudo deploiement/activer-site.sh exemple.fr
set -euo pipefail

domaine=${1:?"Usage : sudo $0 <domaine> [port]"}
port=${2:-3010}
modele="$(dirname "$0")/nginx.conf"
cible=/etc/nginx/sites-available/blocky-db.conf
lien=/etc/nginx/sites-enabled/blocky-db.conf

[ "$(id -u)" -eq 0 ] || { echo "Ce script touche à nginx : lancez-le avec sudo." >&2; exit 1; }

# Si nginx refuse la configuration, on retire la nôtre : les autres sites continuent
recharger() {
  if nginx -t; then
    systemctl reload nginx
  else
    rm -f "$lien"
    echo "Configuration refusée, rien n'a changé pour les autres sites." >&2
    exit 1
  fi
}
installer() {
  sed -e "s/DOMAINE/$domaine/g" -e "s/127\.0\.0\.1:PORT/127.0.0.1:$port/" "$1" > "$cible"
  ln -sf "$cible" "$lien"
  recharger
}

if [ ! -e "/etc/letsencrypt/live/$domaine/fullchain.pem" ]; then
  mkdir -p /var/www/letsencrypt
  # Le certificat n'existe pas encore : d'abord la partie en clair, qui répond à Let's Encrypt
  temporaire=$(mktemp)
  trap 'rm -f "$temporaire"' EXIT
  awk '/^server \{/ { n++ } n < 2' "$modele" > "$temporaire"
  installer "$temporaire"
  certbot certonly --webroot -w /var/www/letsencrypt -d "$domaine" --deploy-hook "systemctl reload nginx"
fi
installer "$modele"
echo "Le site est en ligne : https://$domaine"
