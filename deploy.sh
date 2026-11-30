#!/usr/bin/env bash
# Déploie Ricard AI sur Surge en publiant UNIQUEMENT une liste blanche de fichiers.
# Garde-fous : refuse de publier si le coffre Usinage (base SPK / moteur) s'est glissé dans le paquet.
#   bash deploy.sh            -> publie
#   bash deploy.sh --teardown -> supprime d'abord le domaine (purge TOUTES les anciennes révisions), puis publie
set -euo pipefail
cd "$(dirname "$0")"
DEST=.deploy
rm -rf "$DEST" && mkdir "$DEST"
cp index.html sw.js manifest.json favicon.png icon-152.png icon-167.png icon-180.png icon-192.png icon-512.png icon.svg CNAME "$DEST"/
cp Avatar_Benjamin.jpg Avatar_Chloe.jpg Avatar_Zya.jpg Avatar_Zelie.jpg "$DEST"/

# --- garde-fous ---
for f in usinage-core.js usinage-kb.js usinage.js build-usinage.js vault-data.js; do
  [ -e "$DEST/$f" ] && { echo "REFUSÉ : $f dans le paquet"; exit 1; }
done
if grep -q -E "USINAGE_KB_FILES *=|USINAGE_CORE *=|thermal-engine-architecture|k-drift-implementation" "$DEST/index.html"; then
  echo "REFUSÉ : du contenu du coffre Usinage est présent dans index.html"; exit 1
fi
echo "Paquet : $(ls "$DEST" | wc -l) fichiers, $(du -sk "$DEST" | cut -f1) Ko — garde-fous OK"

if [ "${1:-}" = "--teardown" ]; then
  echo "Teardown de ricard-ai.surge.sh (purge des anciennes révisions)…"
  npx --yes surge teardown ricard-ai.surge.sh || true
fi
npx --yes surge "$DEST" ricard-ai.surge.sh
