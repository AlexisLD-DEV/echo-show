#!/bin/sh
# surveiller.sh — garde le pont Echo Show en vie. Silencieux quand tout va bien.
# A lancer par cron Hermes ; n'imprime que s'il y a un probleme (donc alerte).
DIR=/opt/echo-bridge
HOTE=IP-DE-LECHO
ALERTES=""

# 1. L'appareil est-il dans le tailnet ?
if ! sudo -n tailscale status 2>/dev/null | grep -q "echo-show-5.*\(active\|idle\)"; then
  echo "🔴 Echo Show injoignable : absent du tailnet (Tailscale tombé ou appareil éteint)."
  exit 0
fi

# 2. ADB répond-il ? (le port change à chaque reboot, le resolver s'en occupe)
SERIAL=$(python3 "$DIR/resoudre-adb.py" "$HOTE" 2>/dev/null | sed -n 's/^serial=//p')
if [ -z "$SERIAL" ]; then
  echo "🔴 Echo Show en ligne mais ADB ne répond pas (port introuvable ou appairage perdu)."
  exit 0
fi

# 3. Le kiosque est-il bien l'écran actif ?
FOCUS=$(timeout 20 adb -s "$SERIAL" shell 'dumpsys window | grep -m1 mCurrentFocus' 2>/dev/null)
case "$FOCUS" in
  *hermeskiosk*) : ;;
  # Mode jeu : un emulateur lance exprès reste au premier plan. Sans ça la garde
  # reprenait l'écran toutes les 10 min en pleine partie. Quitter le jeu ramene
  # le kiosque tout seul (il est l'activité d'accueil).
  *lemuroid*|*retroarch*|*dolphin*) : ;;
  *)
    timeout 25 adb -s "$SERIAL" shell 'am start -n fr.bureau.hermeskiosk/.KioskActivity' >/dev/null 2>&1
    ALERTES="⚠️ Kiosque relancé (il n'était plus au premier plan : $FOCUS)"
    ;;
esac

# 4. Le pont et l'agent tournent-ils ?
for svc in echo-bridge echo-agent; do
  if ! systemctl --user is-active --quiet "$svc"; then
    systemctl --user restart "$svc"
    ALERTES="$ALERTES
⚠️ service $svc relancé"
  fi
done

# 5. Mémoire : alerte si l'appareil étouffe (<60 Mo libres)
LIBRE=$(timeout 20 adb -s "$SERIAL" shell 'free -m | awk "/Mem:/ {print \$7}"' 2>/dev/null | tr -d '\r')
case "$LIBRE" in
  ''|*[!0-9]*) : ;;
  *) if [ "$LIBRE" -lt 40 ]; then
       timeout 20 adb -s "$SERIAL" shell 'am kill-all; pm trim-caches 1000M' >/dev/null 2>&1
       ALERTES="$ALERTES
⚠️ mémoire basse (${LIBRE} Mo) → caches purgés"
     fi ;;
esac

[ -n "$ALERTES" ] && echo "$ALERTES"
exit 0
