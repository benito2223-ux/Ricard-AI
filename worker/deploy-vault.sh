#!/usr/bin/env bash
# Régénère le coffre Usinage, crée le jeton s'il n'existe pas, l'enregistre comme secret Cloudflare
# et déploie le Worker. Prérequis (une fois) : npx wrangler login
#   bash worker/deploy-vault.sh [--skip-source-check]
set -euo pipefail
cd "$(dirname "$0")"
TOKEN_FILE="${VAULT_TOKEN_FILE:-$HOME/Desktop/ricard-coffre-jeton.txt}"

node ../../SPK-Usinage/ricard/build-vault.js "$@"

if [ ! -s "$TOKEN_FILE" ]; then
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$TOKEN_FILE"
  echo "Nouveau jeton créé : $TOKEN_FILE (à coller dans Réglages → 🔒 Coffre Usinage)"
  NEW=1
fi
if [ "${NEW:-0}" = 1 ] || [ "${FORCE_SECRET:-0}" = 1 ]; then
  printf '%s' "$(cat "$TOKEN_FILE")" | npx --yes wrangler secret put VAULT_TOKEN
fi
npx --yes wrangler deploy

# Vérification (le jeton n'est jamais affiché)
URL=https://ricard-zai-proxy.ricard-ai.workers.dev/vault/usinage.js
ORIGIN=https://ricard-ai.surge.sh
sans=$(curl -s -o /dev/null -w "%{http_code}" -H "Origin: $ORIGIN" "$URL")
faux=$(curl -s -o /dev/null -w "%{http_code}" -H "Origin: $ORIGIN" -H "Authorization: Bearer 00000" "$URL")
bon=$(curl -s -o /tmp/vault.out -w "%{http_code} %{size_download}o" -H "Origin: $ORIGIN" -H "Authorization: Bearer $(cat "$TOKEN_FILE")" "$URL")
echo "Sans jeton : HTTP $sans (401 attendu) · Faux jeton : HTTP $faux (401 attendu) · Bon jeton : $bon (200 attendu)"
rm -f /tmp/vault.out
