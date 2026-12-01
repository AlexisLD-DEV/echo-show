# Echo Show Hub

**Un Echo Show 5 transformé en tableau de bord personnel, piloté par Telegram et par un simple pont HTTP en Python.**

Un écran tactile de 5 pouces posé sur une étagère, un serveur qui tourne 24/7, et un bot Telegram : voilà toute l'infrastructure. L'appareil n'ouvre aucun port, ne dépend d'aucun cloud, et se laisse reprogrammer par simple dépôt de fichiers.

![Le menu d'accueil](docs/screenshots/launcher.png)

---

## Ce que c'est

L'appareil est un Echo Show 5 sous Android 11 (960 × 480, 1 Go de RAM). Il a été **détourné de son usage d'enceinte connectée** : un kiosque maison remplace l'interface d'Amazon, un launcher affiche des tuiles, et chaque application est une page HTML autonome.

Le pilotage passe par un **pont HTTP unique** (`bridge.py`, 2 787 lignes, bibliothèque standard de Python seulement). Ce pont sert les pages au kiosque, reçoit les commandes du bot Telegram, expose une base clé-valeur en JSON, et relaie les ordres vers un PC sous Windows qui publie ses métriques et accepte des actions.

Trois principes tiennent tout l'ensemble :

- **Aucun port entrant sur l'appareil.** Il est derrière une box, puis derrière un tunnel privé. C'est le serveur qui parle, jamais l'inverse.
- **Aucune dépendance externe.** Pas de framework, pas de base de données, pas de service tiers : des fichiers JSON, `http.server`, et `adb`.
- **Déposer un dossier suffit à ajouter une application.** Le manifeste est scanné à chaque requête, il n'y a rien à recompiler.

| | |
|---|---|
| **Écran** | 960 × 480, tactile, 1 Go de RAM |
| **Pont** | Python 3.11+, bibliothèque standard uniquement, ~2 800 lignes |
| **Applications** | 32 dossiers, 25 tuiles visibles, 4 familles |
| **Code** | 33 500 lignes au total (HTML, JS, Python, PowerShell) |
| **Latence mesurée** | 0,20 s pour revenir à l'accueil, 0,21 s pour lancer une app |

---

## En images

Toutes les captures viennent de l'appareil, sauf celle de l'app Agents, composée avec un jeu de démonstration pour ne pas exposer de conversations réelles.

### Voir les agents travailler

L'application **Agents** lit l'état des sessions d'assistants qui tournent sur le serveur et le résume en un coup d'œil : une carte par session, un visage, une couleur par état. Chaque état dessine ses propres yeux et sa propre bouche, pour être reconnaissable à un mètre et demi sans lire le libellé.

![Six sessions dans six états différents](docs/screenshots/agents.png)

| État | Couleur | Signification |
|---|---|---|
| Travaille | vert | le tour est en cours, le flux est ouvert |
| Attend un agent | orange | le travail est délégué, la réponse n'est pas revenue |
| En attente | jaune | il manque une décision humaine |
| Terminé | vert clair | le tour est fini |
| Erreur | rouge | le tour s'est interrompu |
| Endormi | gris | plus d'activité dans la fenêtre affichée |

### Les scènes et les jeux

| | |
|---|---|
| ![Promenade 3D dans les rues de Rouen](docs/screenshots/rouen.png) | ![Scène pixel art](docs/screenshots/pixel.png) |
| **Rouen** — promenade 3D dans les vraies rues, géométrie extraite d'OpenStreetMap, 26 i/s et 21 900 sommets sur un Mali-T720 | **Cadres** — douze scènes pixel art animées, choisies dans une galerie |
| ![Un chat qui chasse tout seul](docs/screenshots/ronron.png) | ![Un jardin de cristaux](docs/screenshots/cristaux.png) |
| **Ronron** — un chat en 3D projetée qui vit et chasse seul, générations et génome persistants | **Cristaux** — un monde qui pousse pendant l'absence et raconte ce qui s'est passé |

| | |
|---|---|
| ![Rosace de verre animée](docs/screenshots/vitrail.png) | ![Quatre personnages qui débattent](docs/screenshots/societe.png) |
| **Vitrail** — une rosace de verre qui tourne, palette au tap | **Société** — quatre personnages qui débattent d'un sujet, généré côté serveur |

### Piloter l'ordinateur

![Panneau de pilotage du PC](docs/screenshots/pilote.png)

**Ordinateur** range les fenêtres, coupe le son, verrouille la session ou éteint l'écran. Le PC publie ses métriques toutes les dix secondes ; l'écran affiche son état en haut du menu (`PC · 17 % · 9,1 Go`).

### La galerie et l'état des machines

| | |
|---|---|
| ![Galerie de cadres et de mondes](docs/screenshots/tableau.png) | ![État de l'appareil](docs/screenshots/systeme.png) |
| **Galerie** — 22 cadres, jeux, mondes et outils, une tuile par élément, sans défilement | **Système** — appareil, batterie, latence réelle du pont et de l'agent |

Et deux autres, parmi les vingt-cinq : **Orbite** (système solaire néon qui vit seul) et **Iceberg** (esquive de cacas de pigeons, pilotable au doigt, au clavier ou à la voix).

| | |
|---|---|
| ![Système solaire néon](docs/screenshots/orbite.png) | ![Jeu Iceberg](docs/screenshots/iceberg.png) |

---

## Comment ça marche

```
   Telegram  ──►  bot  ──┐
                          ├──►  pont HTTP (Python, 127.0.0.1:8840)  ──►  ADB / tunnel privé  ──►  Echo Show 5
   navigateur ───────────┘            │                                                        (kiosque + launcher)
                                      ├── /apps/*          pages servies à l'écran
                                      ├── kv/*.json        état persistant (écriture atomique)
                                      ├── /sessions.json   état des agents du serveur
                                      └── /a/<clé>/…       actions et commandes
                                                                     ▲
                                       PC Windows ── métriques ──────┘
                                                 ── ordres (fenêtres, volume, écran)
```

1. **Le bot Telegram et le pont tournent sur le serveur, 24/7.** L'appareil, lui, se contente d'afficher ce qu'on lui envoie.
2. **Le kiosque est une application Android maison** (`fr.bureau.hermeskiosk`), WebView plein écran, déclarée HOME et LAUNCHER : il démarre au boot, sans root et sans récepteur de démarrage.
3. **L'agent côté appareil fait un long-poll sortant** vers le pont, en `clé=valeur` et base64 — le shell d'Android n'a pas `jq`, et échapper du JSON en shell POSIX casse au premier guillemet.
4. **Les commandes passent par ADB**, sur un tunnel privé. C'est ce qui permet de piloter un appareil sans port entrant et sans serveur local.

### Le contrat qui rend les applications triviales

Un dossier dans `apps/`, deux fichiers, et l'application existe :

```
apps/ma-page/
├── app.json      { "nom": "Ma page", "ico": "🧪", "desc": "…", "ordre": 50, "cat": "jour" }
└── index.html    page autonome, plein écran
```

Le launcher scanne le disque à chaque requête (`/apps/manifeste.json`), range les tuiles par section (`pc`, `jour`, `plaisir`) et par dossier (`Jeux`, `Mondes`, `Ambiance`). Pour garder un état entre deux affichages, l'application écrit dans la base clé-valeur du pont :

```js
await fetch(BASE + "/a/" + CLE + "/kv/ma-page", { method: "POST", body: JSON.stringify({score: 42}) });
```

Aucune migration, aucun schéma, aucune reconstruction.

---

## Démarrage rapide

Le pont tourne seul, sans dépendance :

```bash
git clone https://github.com/<compte>/echo-show.git
cd echo-show
cp .env.example .env          # renseigner EB_KEY, TG_TOKEN, TG_CHAT
python3 bridge.py             # écoute sur 127.0.0.1:8840
curl -s localhost:8840/health # {"ok": true, "executed": 0}
```

Côté appareil, l'agent s'installe en une commande depuis l'appareil lui-même (le pont lui sert ses propres scripts) :

```bash
sh /sdcard/agent.sh https://votre-domaine.example/echo-VOTRE_CLE
```

Le reste — appairage ADB, compilation du kiosque, publication derrière un reverse proxy, durcissement — est décrit pas à pas dans [docs/installation.md](docs/installation.md).

---

## Documentation

| Document | Contenu |
|---|---|
| [docs/architecture.md](docs/architecture.md) | la chaîne complète, du bot au pixel, et les décisions qui l'ont façonnée |
| [docs/protocole-http.md](docs/protocole-http.md) | toutes les routes du pont, paramètres, codes de retour, pièges |
| [docs/applications.md](docs/applications.md) | catalogue des applications et guide d'ajout |
| [docs/kiosque.md](docs/kiosque.md) | le kiosque Android, le plein écran, les pièges du WebView |
| [SECURITY.md](SECURITY.md) | modèle d'accès, ce qui n'est jamais versionné, ce qu'une clé permet |
| [docs/depannage.md](docs/depannage.md) | les pannes réelles et leur diagnostic |
| [CHANGELOG.md](CHANGELOG.md) | l'historique des versions |

---

## Sécurité

- **Aucun secret dans ce dépôt.** Pas de `.env`, pas de clé d'agent, pas de jeton de bot, pas de certificat. Les fichiers d'exemple sont des gabarits.
- **La clé d'agent est un segment du chemin** derrière le reverse proxy, et certaines routes exigent en plus un paramètre `k`. Ce n'est pas un substitut à une authentification forte : c'est un secret de chemin, à traiter comme un mot de passe.
- **Ce qu'une clé d'agent permet** : exécuter des commandes sur l'appareil, capturer l'écran, redémarrer le kiosque. Elle ne doit jamais être confiée à un appareil tiers — c'est pourquoi les métriques du PC passent par un jeton séparé qui ne sait qu'écrire une valeur.
- **Le pont n'écoute que sur `127.0.0.1`.** L'exposition est le travail d'un reverse proxy, avec HTTPS et un en-tête de proxy pour distinguer le trafic local.

Pour signaler une vulnérabilité : voir [SECURITY.md](SECURITY.md).

---

## Licence

MIT — voir [LICENSE](LICENSE).

---

# English

**An Echo Show 5 turned into a personal dashboard, driven by Telegram and a single Python HTTP bridge.**

A five-inch touchscreen on a shelf, a server running around the clock, and a Telegram bot. That is the whole infrastructure. The device opens no inbound port, depends on no cloud service, and can be reprogrammed by dropping a folder on disk.

![The home menu](docs/screenshots/launcher.png)

## What it is

The device is an Echo Show 5 running Android 11 (960 × 480, 1 GB of RAM). It has been **taken away from its speaker duties**: a home-made kiosk app replaces Amazon's interface, a launcher shows tiles, and every application is a standalone HTML page.

Everything is driven by a **single HTTP bridge** (`bridge.py`, 2,787 lines, Python standard library only). It serves pages to the kiosk, receives commands from the Telegram bot, exposes a JSON key-value store, and relays orders to a Windows PC that publishes its metrics and accepts actions.

Three principles hold it together:

- **No inbound port on the device.** It sits behind a router, then behind a private tunnel. The server always initiates.
- **No external dependency.** No framework, no database, no third-party service: JSON files, `http.server` and `adb`.
- **Dropping a folder is enough to add an application.** The manifest is scanned on every request; nothing is rebuilt.

| | |
|---|---|
| **Screen** | 960 × 480, touch, 1 GB of RAM |
| **Bridge** | Python 3.11+, standard library only, ~2,800 lines |
| **Applications** | 32 folders, 25 visible tiles, 4 families |
| **Code** | 33,500 lines in total (HTML, JS, Python, PowerShell) |
| **Measured latency** | 0.20 s to return home, 0.21 s to launch an app |

## In pictures

Every screenshot comes from the device itself, except the Agents one, which was composed with demo data so that no real conversation is exposed.

### Watching agents work

The **Agents** application reads the state of assistant sessions running on the server and summarises it at a glance: one card per session, one face, one colour per state. Each state draws its own eyes and mouth, so it can be recognised from a metre and a half without reading the label.

![Six sessions in six different states](docs/screenshots/agents.png)

| State | Colour | Meaning |
|---|---|---|
| Working | green | the turn is running, the stream is open |
| Waiting on an agent | orange | work is delegated, the answer has not come back |
| Waiting | yellow | a human decision is needed |
| Finished | light green | the turn is complete |
| Error | red | the turn was interrupted |
| Asleep | grey | no activity within the displayed window |

### Scenes and games

| | |
|---|---|
| ![3D walk through the streets of Rouen](docs/screenshots/rouen.png) | ![Pixel art scene](docs/screenshots/pixel.png) |
| **Rouen** — a 3D walk through real streets, geometry extracted from OpenStreetMap, 26 fps and 21,900 vertices on a Mali-T720 | **Frames** — twelve animated pixel art scenes picked from a gallery |
| ![A cat hunting on its own](docs/screenshots/ronron.png) | ![A garden of crystals](docs/screenshots/cristaux.png) |
| **Ronron** — a projected 3D cat that lives and hunts alone, with persistent generations and genome | **Crystals** — a world that grows while you are away and reports what happened |

| | |
|---|---|
| ![Animated stained glass rose](docs/screenshots/vitrail.png) | ![Four characters arguing](docs/screenshots/societe.png) |
| **Stained glass** — a rotating rose window, palette on tap | **Society** — four characters debating a topic, generated server-side |

### Driving the computer

![PC control panel](docs/screenshots/pilote.png)

**Computer** arranges windows, mutes, locks the session or turns the screen off. The PC publishes its metrics every ten seconds; the screen shows its state at the top of the menu (`PC · 17 % · 9.1 GB`).

### The gallery and the state of the machines

| | |
|---|---|
| ![Frames and worlds gallery](docs/screenshots/tableau.png) | ![Device state](docs/screenshots/systeme.png) |
| **Gallery** — 22 frames, games, worlds and tools, one tile per item, no scrolling | **System** — device, battery, measured latency of the bridge and the agent |

And two more, out of twenty-five: **Orbit** (a neon solar system that lives on its own) and **Iceberg** (dodging pigeon droppings, playable with touch, keyboard or voice).

| | |
|---|---|
| ![Neon solar system](docs/screenshots/orbite.png) | ![Iceberg game](docs/screenshots/iceberg.png) |

## How it works

```
   Telegram  ──►  bot  ──┐
                          ├──►  HTTP bridge (Python, 127.0.0.1:8840)  ──►  ADB / private tunnel  ──►  Echo Show 5
   browser  ─────────────┘            │                                                         (kiosk + launcher)
                                      ├── /apps/*          pages served to the screen
                                      ├── kv/*.json        persistent state (atomic writes)
                                      ├── /sessions.json   state of the server's agents
                                      └── /a/<key>/…       actions and commands
                                                                        ▲
                                       Windows PC ── metrics ───────────┘
                                                  ── orders (windows, volume, screen)
```

1. **The Telegram bot and the bridge run on the server, around the clock.** The device only displays what it is sent.
2. **The kiosk is a home-made Android app** (`fr.bureau.hermeskiosk`), a full-screen WebView declared HOME and LAUNCHER: it starts at boot, without root and without a boot receiver.
3. **The device agent long-polls outwards** to the bridge in `key=value` and base64 — Android's shell has no `jq`, and escaping JSON in POSIX shell breaks at the first quote.
4. **Commands travel over ADB**, through a private tunnel. That is what allows driving a device with no inbound port and no local server.

### The contract that makes applications trivial

One folder in `apps/`, two files, and the application exists:

```
apps/my-page/
├── app.json      { "nom": "My page", "ico": "🧪", "desc": "…", "ordre": 50, "cat": "jour" }
└── index.html    standalone full-screen page
```

The launcher scans the disk on every request (`/apps/manifeste.json`) and arranges tiles by section (`pc`, `jour`, `plaisir`) and by folder (`Jeux`, `Mondes`, `Ambiance`). To keep state between two displays, the app writes to the bridge's key-value store:

```js
await fetch(BASE + "/a/" + KEY + "/kv/my-page", { method: "POST", body: JSON.stringify({score: 42}) });
```

No migration, no schema, no rebuild.

## Quick start

The bridge runs on its own, with no dependency:

```bash
git clone https://github.com/<account>/echo-show.git
cd echo-show
cp .env.example .env          # set EB_KEY, TG_TOKEN, TG_CHAT
python3 bridge.py             # listens on 127.0.0.1:8840
curl -s localhost:8840/health # {"ok": true, "executed": 0}
```

On the device, the agent installs in one command from the device itself (the bridge serves its own scripts):

```bash
sh /sdcard/agent.sh https://your-domain.example/echo-YOUR_KEY
```

Everything else — ADB pairing, building the kiosk, publishing behind a reverse proxy, hardening — is described step by step in [docs/installation.md](docs/installation.md).

## Documentation

| Document | Content |
|---|---|
| [docs/architecture.md](docs/architecture.md) | the full chain, from bot to pixel, and the decisions behind it |
| [docs/protocole-http.md](docs/protocole-http.md) | every bridge route, parameters, return codes, pitfalls |
| [docs/applications.md](docs/applications.md) | application catalogue and how to add one |
| [docs/kiosque.md](docs/kiosque.md) | the Android kiosk, full screen, WebView pitfalls |
| [SECURITY.md](SECURITY.md) | access model, what is never versioned, what a key grants |
| [docs/depannage.md](docs/depannage.md) | real failures and how to diagnose them |
| [CHANGELOG.md](CHANGELOG.md) | release history |

## Security

- **No secret in this repository.** No `.env`, no agent key, no bot token, no certificate. Example files are templates only.
- **The agent key is a path segment** behind the reverse proxy, and some routes also require a `k` parameter. It is not a substitute for strong authentication: it is a path secret, to be treated like a password.
- **What an agent key grants**: executing commands on the device, capturing the screen, restarting the kiosk. It must never be handed to a third-party device — which is why the PC metrics use a separate token that can only write one value.
- **The bridge only listens on `127.0.0.1`.** Exposure is the job of a reverse proxy, with HTTPS and a proxy header to tell local traffic apart.

To report a vulnerability: see [SECURITY.md](SECURITY.md).

## Licence

MIT — see [LICENSE](LICENSE).
