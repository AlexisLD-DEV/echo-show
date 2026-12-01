#!/system/bin/sh
# agent.sh — a executer SUR l'Echo Show (FireOS, root) ou sur le PC qui fait le pont.
# Boucle : demande la prochaine commande au VPS, l'execute en local, renvoie le resultat.
#
#   sh agent.sh https://votre-domaine.example/<chemin-secret> <CLE>
#
# Variables utiles :
#   EB_CURL   binaire curl (defaut: curl)         EB_PREFIX  prefixe de commande (defaut: vide,
#   EB_CAPTURE commande de capture d'ecran         ex: "adb -s 192.168.1.50:5555 shell")
#   EB_AGENT  nom affiche dans /pont

BASE="${1:-}"; KEY="${2:-}"
[ -z "$BASE" ] && { echo "usage: sh agent.sh <base-url> <cle>"; exit 1; }
BASE=${BASE%/}
CURL="${EB_CURL:-curl}"
PREFIX="${EB_PREFIX:-}"
FETCH="${EB_FETCH:-}"
CAPTURE="${EB_CAPTURE:-screencap -p /data/local/tmp/eb.png && echo @FILE:/data/local/tmp/eb.png}"
NOM="${EB_AGENT:-$(getprop ro.product.name 2>/dev/null || hostname 2>/dev/null || echo agent)}"
DERNIER_PING=0
TMP="${EB_TMP:-/data/local/tmp}"
b64() { base64 | tr -d '\r\n'; }

echo "agent pret : $BASE (agent=$NOM)"
"$CURL" -s -m 10 -o /dev/null "$BASE/a/$KEY/ping" -H "X-Agent: $NOM" 2>/dev/null
while :; do
  R=$("$CURL" -s --max-time 45 "$BASE/a/$KEY/next" 2>/dev/null)
  if [ -z "$R" ]; then
    # Sommeil court : un job déposé pendant une pause de 3 s coûtait 3 s de latence.
    # Le ping ne sert qu'à /pont, inutile de le refaire à chaque cycle vide.
    NOW=$(date +%s)
    if [ $((NOW - DERNIER_PING)) -ge 60 ]; then
      "$CURL" -s -m 10 -o /dev/null "$BASE/a/$KEY/ping" -H "X-Agent: $NOM" 2>/dev/null
      DERNIER_PING=$NOW
    fi
    sleep 0.4
    continue
  fi
  ID=$(printf '%s\n' "$R" | sed -n 's/^id=//p' | head -1)
  SH=$(printf '%s\n' "$R" | sed -n 's/^sh=//p' | head -1)
  [ -z "$ID" ] && { sleep 1; continue; }
  CMD=$(printf '%s' "$SH" | base64 -d 2>/dev/null)

  if [ -n "$PREFIX" ]; then
    OUT=$($PREFIX "$CMD" 2>&1)
    CODE=$?
    # Le port ADB Wi-Fi change à chaque redémarrage de l'appareil. Inutile de continuer
    # avec un serial mort : on sort, le superviseur re-résout le port.
    case "$OUT" in
      *"device not found"*|*"device offline"*|*"no devices/emulators found"*|*"error: closed"*)
        echo "serial perdu: $PREFIX → re-resolution" >&2
        exit 3
        ;;
    esac
  else
    OUT=$(sh -c "$CMD" 2>&1)
    CODE=$?
  fi

  IMG=""
  case "$OUT" in
    @FILE:*)
      F=${OUT#@FILE:}
      F=$(printf '%s' "$F" | tr -d '\r\n')
      # EB_FETCH sert quand l'appareil est distant (adb) : le fichier n'est pas sur cette machine.
      if [ -n "$FETCH" ]; then
        IMG=$($FETCH "$F" 2>/dev/null | b64)
      elif [ -f "$F" ]; then
        IMG=$(b64 < "$F")
      fi
      OUT=""
      ;;
  esac

  # Corps envoye sur stdin : aucun fichier temporaire, aucune dependance au systeme de fichiers.
  if [ -n "$IMG" ]; then
    {
      printf 'id=%s\ncode=%s\n' "$ID" "$CODE"
      printf 'out=%s\n' "$(printf '%s' "$OUT" | b64 | cut -c1-400000)"
      printf 'img=%s\n' "$IMG"
    } | "$CURL" -s -m 90 -X POST --data-binary @- \
        "$BASE/a/$KEY/out" -H "Content-Type: text/plain" >/dev/null 2>&1
  else
    {
      printf 'id=%s\ncode=%s\nout=%s\n' "$ID" "$CODE" \
        "$(printf '%s' "$OUT" | b64 | cut -c1-400000)"
    } | "$CURL" -s -m 60 -X POST --data-binary @- \
        "$BASE/a/$KEY/out" -H "Content-Type: text/plain" >/dev/null 2>&1
  fi
done
