# Installation

De zéro à un Echo Show qui affiche ses tuiles. Compter une heure, dont l'essentiel en appairage et en compilation.

## Prérequis

| Élément | Détail |
|---|---|
| Un serveur | Linux, Python 3.11+, accessible en SSH. Un VPS à 5 €/mois suffit |
| Un Echo Show 5 | Android 11, mode développeur activé, débogage USB/Wi-Fi autorisé |
| Un reverse proxy | Caddy, nginx ou équivalent, avec HTTPS |
| Un bot Telegram | créé en deux minutes avec @BotFather, gratuit |
| (facultatif) Un PC Windows | pour les métriques et le pilotage à distance |

Aucune base de données, aucun serveur d'application, aucun compte cloud.

## 1. Le pont

```bash
git clone https://github.com/<compte>/echo-show.git /opt/echo-show
cd /opt/echo-show
python3 -c "import secrets; print(secrets.token_hex(16))"   # -> EB_KEY
cp .env.example .env
```

Renseigner `.env` : `EB_KEY` (la valeur ci-dessus), `TG_TOKEN` (BotFather), `TG_CHAT` (l'identifiant du chat autorisé, obtenu par `https://api.telegram.org/bot<jeton>/getMe` puis en écrivant au bot).

```bash
python3 bridge.py            # écoute sur 127.0.0.1:8840
curl -s localhost:8840/health
# {"ok": true, "executed": 0}
```

## 2. Service systemd (utilisateur)

```ini
# ~/.config/systemd/user/echo-bridge.service
[Unit]
Description=Pont Echo Show
After=network-online.target

[Service]
WorkingDirectory=/opt/echo-show
ExecStart=/usr/bin/python3 /opt/echo-show/bridge.py
Restart=always
RestartSec=3
StandardOutput=append:/opt/echo-show/bridge.log
StandardError=append:/opt/echo-show/bridge.log

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now echo-bridge
systemctl --user status echo-bridge
```

`StandardOutput=append:` plutôt que le journal : `journalctl --user` peut répondre « No journal files were opened due to insufficient permissions », et le fichier est lisible sans droits particuliers.

## 3. Exposition derrière le proxy

Le pont n'écoute que sur `127.0.0.1`. Le proxy expose un préfixe secret :

```caddyfile
votre-domaine.example {
    handle_path /echo-VOTRE_CLE/* {
        reverse_proxy 127.0.0.1:8840
    }
}
```

Vérifier que la clé est bien exigée :

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://votre-domaine.example/echo-fausse-cle/health   # 404
curl -s -o /dev/null -w '%{http_code}\n' https://votre-domaine.example/echo-VOTRE_CLE/health   # 200
```

## 4. Appairer l'appareil

L'appareil est derrière une box : on utilise un tunnel privé (WireGuard ou Tailscale) entre le serveur et lui, et ADB par-dessus.

```bash
adb connect IP-DE-LECHO:5555
# l'appareil affiche « Autoriser le débogage ? » : valider à la télécommande
adb devices          # doit lister <ip>:5555  device
```

Le port ADB Wi-Fi **change à chaque redémarrage**. `resoudre-adb.py` le retrouve et le met en cache :

```bash
python3 resoudre-adb.py IP-DE-LECHO
```

Sur l'appareil, empêcher la coupure du tunnel :

```bash
adb shell settings put global always_on_vpn_app com.tailscale.ipn
adb shell settings put global always_on_vpn_lockdown 0
```

## 5. L'agent d'appareil

Le pont sert ses propres scripts, ce qui évite de les recopier à la main :

```bash
adb push agent.sh /sdcard/agent.sh
adb shell sh /sdcard/agent.sh https://votre-domaine.example/echo-VOTRE_CLE
```

En service, côté serveur :

```ini
# ~/.config/systemd/user/echo-agent.service
[Service]
ExecStart=/opt/echo-show/agent-vps.sh
Restart=always
```

`agent-vps.sh` résout le port, puis lance `agent.sh` avec `EB_PREFIX` et `EB_FETCH` — sans `EB_FETCH`, un fichier demandé par `@FILE:` n'est jamais rapatrié.

## 6. Le kiosque

L'APK se compile avec le SDK Android (JDK + SDK, pas sur le serveur en général) et s'installe par ADB :

```bash
adb install -r hermeskiosk.apk
adb shell am start -n fr.bureau.hermeskiosk/.KioskActivity
```

Le déclarer HOME et LAUNCHER suffit à le faire démarrer au boot. Renseigner ensuite son URL de démarrage (voir [kiosque.md](kiosque.md)).

## 7. Vérifier de bout en bout

```bash
# 1. le pont répond
curl -s localhost:8840/health
# 2. l'agent est vivant (aucune update en attente = la boucle consomme)
curl -s "https://api.telegram.org/bot$TG_TOKEN/getUpdates?timeout=0&limit=5"
# 3. une app se lance et s'affiche
curl -X POST https://votre-domaine.example/echo-VOTRE_CLE/a/VOTRE_CLE/app/pixel
adb -s <serial> exec-out screencap -p > /tmp/verif.png
# 4. l'état persistant fonctionne
curl -X POST --data-binary '{"score":42}' \
     https://votre-domaine.example/echo-VOTRE_CLE/a/VOTRE_CLE/kv/essai
curl -s https://votre-domaine.example/echo-VOTRE_CLE/a/VOTRE_CLE/kv/essai
```

Le contrôle le plus complet est `scripts/smoke-pont.sh` : il frappe **toutes** les routes et signale toute réponse dont le corps contient `err` (un `200` avec `err` est une variable non définie, pas une absence de données).

## 8. Durcissement

- [ ] Le pont n'écoute que sur `127.0.0.1` : `ss -ltnp | grep 8840`
- [ ] La clé d'agent fait au moins 32 caractères hexadécimaux
- [ ] `.env` en `chmod 600`
- [ ] Le pare-feu n'ouvre que 22, 80 et 443
- [ ] Les mises à jour du bot passent par **un seul** lecteur (deux `getUpdates` sur le même jeton se répondent `409`)
- [ ] Une sauvegarde de `kv/` existe : c'est le seul état irremplaçable

## Mise à jour

```bash
cd /opt/echo-show && git pull
systemctl --user restart echo-bridge
# après édition du pont, toujours valider avant de redémarrer :
python3 -c "import ast; ast.parse(open('bridge.py').read())"
```
