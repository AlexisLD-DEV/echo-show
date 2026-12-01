#!/bin/sh
# Fumee du pont : frappe TOUTES les routes et signale celles qui repondent
# un corps contenant "err".
#
# Pourquoi ce script existe : un remplacement de chaine dans bridge.py peut
# emporter la definition d'une variable module-level (CACHE_SESS, KV_DIR).
# Le fichier se parse, le service demarre, /health rend 200 -- et la route
# concernee rend {"err": "name 'X' is not defined"}. La page affiche alors
# « aucune session » ou « rien ne se passe », et on cherche une panne de
# donnees. Un 200 dont le corps contient err est un NameError.
#
# Usage :  sh scripts/smoke-pont.sh      (depuis la racine du depot)
# Sortie : une ligne par route, puis le compte d'echecs. Code retour 1 si echec.

cd "$(dirname "$0")/.." || exit 2
[ -f .env ] || { echo '.env introuvable : lancer depuis la racine du depot'; exit 2; }

K=$(grep -o '^EB_KEY=.*' .env | cut -d= -f2)
MT=$(grep -o '^METRIQUES_TOKEN=.*' .env | cut -d= -f2)
B=http://127.0.0.1:8840
fails=0

check() {          # $1 = etiquette, $2 = url
    corps=$(curl -s --max-time 8 "$2" 2>/dev/null)
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "$2" 2>/dev/null)
    cas=$code
    case "$corps" in
        *'"err"'*) cas="$code + ERR"; fails=$((fails + 1)) ;;
    esac
    case "$code" in
        200|204) ;;
        *) fails=$((fails + 1)) ;;
    esac
    printf '%-28s %s\n' "$1" "$cas"
    [ "$cas" != "$code" ] && printf '    -> %s\n' "$(printf '%s' "$corps" | cut -c1-160)"
}

check health                  "$B/health"
check manifeste               "$B/apps/manifeste.json"
check agents                  "$B/agents.json?k=$K&h=2"
check sessions-toutes         "$B/sessions.json?k=$K"
check salles                  "$B/salles.json?k=$K"
check conseil                 "$B/conseil.json?k=$K"
check matrix                  "$B/matrix"
check scenes-pc               "$B/metriques/$MT/scenes"
check cmd-pc                  "$B/metriques/$MT/cmd"

# une action POST sans effet : prouve le routage do_POST (qui garde /a/<cle>/ dans son chemin)
post=$(curl -s --max-time 8 -X POST "$B/a/$K/affichage" \
    -H 'Content-Type: application/json' -d '{"action":"auto","ids":[]}' 2>/dev/null)
case "$post" in
    *'"ok": true'*|*'"ok":true'*) printf '%-28s 200\n' 'POST affichage' ;;
    *) printf '%-28s KO  -> %s\n' 'POST affichage' "$(printf '%s' "$post" | cut -c1-120)" ;
       fails=$((fails + 1)) ;;

esac

echo
echo "echecs : $fails"
[ "$fails" -eq 0 ] || echo 'Un corps avec err = NameError probable : verifier les noms module-level du pont.'
[ "$fails" -eq 0 ]
