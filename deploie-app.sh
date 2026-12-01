#!/bin/bash
# Déploie une app de l'Echo sous un NOM DE FICHIER NEUF.
#
# Pourquoi : le WebView du kiosque garde « index.html » en cache indéfiniment.
# Ni « Cache-Control: no-store », ni un « ?t=… » ne le font recharger — seul un
# CHEMIN différent. On copie donc index.html vers app-<version>.html et on pointe
# app.json dessus ; le launcher et la galerie lisent ce champ « fichier ».
#
# Usage : ./deploie-app.sh rouen
set -e
id="$1"
[ -n "$id" ] || { echo "usage: $0 <id-app>"; exit 1; }
dir="apps/$id"
src="$dir/index.html"
[ -f "$src" ] || { echo "introuvable : $src"; exit 1; }

ver=$(date +%s | cut -c7-13)
nom="app-$ver.html"
cp "$src" "$dir/$nom"

python3 - "$dir/app.json" "$nom" <<'PY'
import glob, json, os, sys
chemin, nom = sys.argv[1], sys.argv[2]
d = json.load(open(chemin)) if os.path.isfile(chemin) else {}
d["fichier"] = nom
with open(chemin, "w") as fh:
    json.dump(d, fh, ensure_ascii=False, indent=2)
    fh.write("\n")
# on ne garde que les deux dernieres versions, par DATE (un tri alphabetique
# supprimait la version qui venait d'etre creee quand son nom etait plus petit)
tous = glob.glob(os.path.join(os.path.dirname(chemin), "app-*.html"))
for vieux in sorted(tous, key=lambda p: os.path.getmtime(p))[:-2]:
    if os.path.basename(vieux) != nom:
        os.remove(vieux)
print("app.json ->", nom)
PY
echo "déployé : $dir/$nom"
