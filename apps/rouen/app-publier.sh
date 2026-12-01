#!/usr/bin/env bash
# deployer.sh — publie la version courante de index.html sur l'Echo.
#
# Le WebView du Jelly garde les pages en cache malgré le paramètre ?t= : la seule
# méthode fiable trouvée est un NOM DE FICHIER différent à chaque version.
# On copie donc index.html vers app-<crc>.html et on met app.json à jour.
#
#   bash app-publier.sh            # depuis apps/rouen/
set -euo pipefail
cd "$(dirname "$0")"

test -f index.html || { echo "index.html absent" >&2; exit 1; }
CRC=$(cksum index.html | cut -d' ' -f1)
CIBLE="app-${CRC}.html"

if [ -f "$CIBLE" ] && [ "$(cksum <"$CIBLE" | cut -d' ' -f1)" = "$CRC" ]; then
  echo "déjà publié : $CIBLE"
else
  cp index.html "$CIBLE"
  echo "copié : index.html -> $CIBLE"
fi

python3 - "$CIBLE" <<'PY'
import json, sys
chemin = "app.json"
with open(chemin, encoding="utf-8") as f:
    d = json.load(f)
d["fichier"] = sys.argv[1]
with open(chemin, "w", encoding="utf-8") as f:
    json.dump(d, f, ensure_ascii=False, indent=2)
    f.write("\n")
print("app.json -> fichier =", d["fichier"])
PY

ls -1t app-*.html | tail -n +4 | while read -r vieux; do
  echo "  (ancienne version conservée : $vieux)"
done
