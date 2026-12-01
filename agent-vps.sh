#!/bin/sh
# agent-vps.sh — fait tourner l'agent du pont SUR le VPS, en pilotant l'Echo par ADB
# a travers le tunnel Tailscale (IP-DE-LECHO). Rien ne reste allume en local.
#
# Boucle de supervision : le port ADB Wi-Fi change a chaque redemarrage de l'Echo, donc on
# re-resout le serial des que l'agent sort (serial mort) et periodiquement par securite.
DIR=$(dirname "$0")
BASE=$(sed -n 's/^EB_BASE=//p' "$DIR/.env" | head -1)
KEY=$(sed -n 's/^EB_KEY=//p' "$DIR/.env" | head -1)
HOTE=${EB_HOTE:-IP-DE-LECHO}
DUREE=${EB_DUREE:-600}      # duree d'un cycle avant re-resolution du port

while :; do
  SERIAL=$(python3 "$DIR/resoudre-adb.py" "$HOTE" 2>/dev/null | sed -n 's/^serial=//p')
  if [ -z "$SERIAL" ]; then
    echo "$(date '+%F %T') aucun ADB joignable sur $HOTE — nouvelle tentative dans 40 s" \
      >> "$DIR/agent-vps.log"
    sleep 40
    continue
  fi
  echo "$(date '+%F %T') ADB sur $SERIAL (cycle ${DUREE}s)" >> "$DIR/agent-vps.log"
  timeout "$DUREE" env EB_PREFIX="adb -s $SERIAL shell" \
      EB_FETCH="adb -s $SERIAL exec-out cat" EB_AGENT="echo-vps" \
      sh "$DIR/agent.sh" "$BASE" "$KEY"
  code=$?
  if [ "$code" = "3" ]; then sleep 2; else sleep 5; fi
done
