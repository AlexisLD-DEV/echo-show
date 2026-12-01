# Architecture

Ce document décrit la chaîne complète, du message Telegram au pixel affiché, et les décisions qui l'ont façonnée. Il suppose connus les principes généraux du [README](../README.md).

## Vue d'ensemble

```
┌──────────────┐   long-poll sortant    ┌───────────────────────────────┐
│  Echo Show 5 │ ◄───────────────────── │  pont (bridge.py)             │
│  Android 11  │                        │  127.0.0.1:8840               │
│  960 × 480   │   HTTP (pages, KV)     │  ThreadingHTTPServer          │
│  1 Go RAM    │ ─────────────────────► │  bibliothèque standard seule  │
└──────┬───────┘                        └───────┬───────────────────────┘
       │ ADB (tunnel privé)                     │
       │                                        ├── bot Telegram (getUpdates)
       │                                        ├── kv/*.json (état persistant)
       │                                        ├── apps/* (pages servies)
       │                                        └── relais /pro, /conseil, /web
       │                                                ▲
┌──────▼───────┐   métriques (POST)              ┌──────┴───────┐
│  agent.sh    │ ────────────────────────────────►│  PC Windows  │
│  agent-vps.sh│   commandes (GET long-poll)      │  agent-pc    │
└──────────────┘ ◄────────────────────────────────└──────────────┘
```

Quatre composants, un seul point d'entrée réseau : le pont. L'appareil et le PC n'ont aucun port ouvert ; ils **sortent** chercher le travail.

## Les composants

### 1. Le pont — `bridge.py`

Un serveur HTTP de la bibliothèque standard (`ThreadingHTTPServer`), volontairement pauvre.

| Responsabilité | Détail |
|---|---|
| Servir les pages | `/apps/<chemin>` lit un fichier sous `apps/`, avec contrôle de traversée (`realpath` doit rester dans la racine) |
| Router les actions | `POST /a/<clé>/<action>` sur une **liste fermée** ; aucune commande arbitraire |
| Tenir l'état | `kv/<nom>.json`, écriture atomique `.tmp` + `os.replace`, nom validé `^[a-z0-9_-]{1,40}$` |
| Piloter le bot | boucle `getUpdates` avec acquittement par `offset`, relancée par un `while True` extérieur |
| Distribuer les scripts | `/a/<clé>/file/<nom>` sur liste blanche stricte |
| Relayer | proxys vers des services tiers (`/web/*` avec `LWPCookieJar`, `/pro/*`, `/conseil/<jeton>`) |
| Surveiller | un fil qui éteint l'écran quand le PC dort et le rallume quand il revient |

Pourquoi si peu de dépendances : le pont tourne sur un VPS modeste, redémarre souvent pendant le développement d'une application, et doit rester diagnosticable par `curl` et `tail`. Chaque dépendance ajoutée serait un mode de panne de plus.

### 2. Le kiosque — `fr.bureau.hermeskiosk`

Une application Android maison, WebView plein écran, déclarée **HOME et LAUNCHER**. Détail dans [kiosque.md](kiosque.md).

### 3. L'agent d'appareil — `agent.sh`, `agent-vps.sh`

Boucle de long-poll : `GET /agent` côté pont, exécution locale, réponse en `clé=valeur` + base64.

- `agent-vps.sh` résout le port ADB (il change à chaque redémarrage) puis lance `agent.sh` avec `EB_PREFIX="adb -s <serial> shell"` et `EB_FETCH="adb -s <serial> exec-out cat"`.
- Le protocole évite le JSON : le shell d'Android n'a pas `jq`, et échapper du JSON en shell POSIX casse au premier guillemet.
- Le corps POST part sur `stdin` (`curl --data-binary @-`) : les systèmes de fichiers Android ne sont pas toujours inscriptibles.

### 4. L'agent PC — `agent-pc-cmd.ps1`, `agent-metriques-pc.ps1`

- **Métriques** : toutes les 10 s, CPU, RAM, disques, températures si disponibles, publiées avec un **jeton dédié** qui ne sait qu'écrire `kv/pc.json`.
- **Commandes** : long-poll de `kv/pccmd`, exécution (fenêtres, volume, verrouillage, écran), acquittement dans `kv/pcack`.

## Le cycle d'une commande

Exemple : « affiche la photo que je viens d'envoyer ».

1. **Telegram** → le bot reçoit un message avec une photo.
2. **Le pont** télécharge le fichier (`getFile`), l'écrit dans `media/`, garde les 20 derniers.
3. Il pose la demande dans `AFFICHAGE` (en mémoire) : `affiche`, `ts`, `app`.
4. Il redémarre le kiosque (`am force-stop` puis `am start`).
5. **Le launcher**, au chargement, lit `/apps/etat.json` et ouvre l'application `affiche` en iframe.
6. L'application charge `/a/<clé>/media/<nom>` et affiche l'image **entière, sans recadrage**.
7. **Expiration** : une veille permanente (pas un `threading.Timer`, qui meurt au redémarrage du pont) remet l'écran sur l'application précédente.

Le point 7 est un piège payé cher : un minuteur de thread disparaît avec le processus, et l'écran reste alors bloqué sur l'image pour toujours.

## Décisions structurantes

| Décision | Raison |
|---|---|
| Le pont écoute sur `127.0.0.1` seul | l'exposition est le travail du proxy ; un pont qui écoute sur `0.0.0.0` finit toujours exposé par erreur |
| La clé d'agent est dans le **chemin** | permet un préfixe secret sans système de comptes, et rend les URL auto-portantes pour l'appareil |
| Les actions sont une liste fermée | une page publique ne doit jamais pouvoir composer une commande arbitraire |
| Un jeton séparé pour les métriques | un PC n'a pas besoin de pouvoir exécuter des commandes sur l'écran |
| L'état vit dans des fichiers JSON | pas de service à maintenir, inspection à la main, sauvegarde triviale |
| Les pages sont autonomes (une par dossier) | une application cassée ne casse pas les autres, et la suppression est un `mv` |
| Le contenu généré est calculé **côté serveur** | une page ne parle jamais au modèle : pas de jeton exposé, pas de coût à chaque affichage |

## Contraintes matérielles, mesurées

L'appareil impose le design. Ces chiffres viennent de mesures sur l'appareil, pas d'estimations.

| Contrainte | Mesure | Conséquence |
|---|---|---|
| GPU Mali-T720 | 26 i/s à 21 900 sommets | rendu WebGL maison, plafond `devicePixelRatio = 1`, échelle adaptative |
| RAM | 1 Go, ~550 Mo pris par le kiosque et ses WebView | un jeu 3D moderne est tué par le lowmemorykiller ; viser du 2D de moins de 20 Mo |
| Zone utile | 960 × 480, dont ~46 px réservés au bouton d'accueil | toute barre d'actions s'arrête à `right: 46px` |
| Cache WebView | le cache survit à `force-stop`, à `no-store` et à la query string | publier une app **change le nom de fichier** |
| Latence | accueil 0,20 s · lancement 0,21 s · capture 0,7–0,9 s · touches 1,08 s | les touches sont au plancher : `input keyevent` démarre un processus à chaque fois |

## Ce qui n'est pas dans ce dépôt

L'état réel (`kv/`), les médias reçus (`media/`), les secrets (`.env*`), les binaires (APK, ROM, extrait OpenStreetMap) et les journaux. Voir [SECURITY.md](../SECURITY.md).
