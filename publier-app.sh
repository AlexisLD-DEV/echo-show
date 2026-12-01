#!/usr/bin/env bash
# publier-app.sh — publie une app du launcher avec contournement du cache WebView.
#
#   bash publier-app.sh deck        # depuis /opt/echo-bridge
#   bash publier-app.sh rouen
#
# Le Jelly garde les pages en cache malgré ?t= : le seul moyen fiable trouvé est un nom
# de fichier différent à chaque version. On copie index.html -> app-<crc>.html et on met
# « fichier » dans app.json. Les anciennes versions sont conservées.
set -euo pipefail

APP="${1:?usage: publier-app.sh <nom-app>}"
DIR="$(cd "$(dirname "$0")" && pwd)/apps/$APP"
[ -f "$DIR/index.html" ] || { echo "index.html absent dans $DIR" >&2; exit 1; }

CRC=$(cksum "$DIR/index.html" | cut -d' ' -f1)
CIBLE="app-${CRC}.html"

if [ -f "$DIR/$CIBLE" ]; then
  echo "déjà publié : $APP/$CIBLE"
else
  cp "$DIR/index.html" "$DIR/$CIBLE"
  echo "publié : $APP/index.html -> $CIBLE"
fi

python3 - "$DIR/app.json" "$CIBLE" <<'PY'
import json, sys
chemin, cible = sys.argv[1], sys.argv[2]
with open(chemin, encoding="utf-8") as f:
    d = json.load(f)
if d.get("fichier") == cible:
    print("app.json déjà à jour")
else:
    d["fichier"] = cible
    with open(chemin, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("app.json -> fichier =", cible)
PY

ls -1t "$DIR"/app-*.html 2>/dev/null | tail -n +4 | sed 's/^/  ancienne version gardée : /'
