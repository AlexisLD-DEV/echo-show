# Le kiosque Android

Le kiosque est ce qui transforme un Echo Show 5 en écran programmable : une application Android minimale qui affiche une page web en plein écran, la garde éveillée, et redémarre proprement.

## Pourquoi une application maison

Trois pistes ont été essayées avant, et écartées :

| Piste | Résultat |
|---|---|
| Le navigateur d'usine | barre d'adresse et boutons système par-dessus l'image ; `policy_control immersive.full=*` n'a aucun effet sur lui |
| WallPanel (`xyz.wallpanel.app`) | s'installe, bon thème, mais **écran blanc** sur cet appareil ; son API HTTP est fermée par défaut |
| Un simple `am start -a VIEW` | le navigateur garde son habillage ; la page n'occupe jamais tout l'écran |

Un APK de quelques centaines de lignes (WebView + `IMMERSIVE_STICKY` + `keepScreenOn` + reprise réseau) règle le problème définitivement. Il est déclaré **HOME et LAUNCHER**, ce qui suffit à le faire démarrer au boot **sans `BootReceiver`** et sans root.

## Caractéristiques

- **Plein écran réel** : `IMMERSIVE_STICKY`, pas de barre d'état, pas de barre de navigation.
- **Écran toujours allumé** : `keepScreenOn` sur la WebView.
- **Reprise sur erreur réseau** : si le pont ne répond pas au démarrage, la page réessaie au lieu d'afficher une erreur.
- **URL de démarrage dans un fichier privé** (`files/start-url`, lu aussi dans `files/home`), ce qui permet de changer la page d'accueil sans recompiler.

⚠️ **Ne jamais lancer `pm clear fr.bureau.hermeskiosk`** : cela efface le fichier privé qui contient l'URL de démarrage, et l'écran reste bloqué sur « Configuration du kiosque en attente ». La restauration se fait par :

```bash
adb shell run-as fr.bureau.hermeskiosk sh -c 'echo "https://votre-domaine.example/echo-VOTRE_CLE/apps/launcher/index.html" > files/start-url'
adb shell run-as fr.bureau.hermeskiosk sh -c 'echo "https://votre-domaine.example/echo-VOTRE_CLE/apps/launcher/index.html" > files/home'
```

## Plein écran depuis ADB

Sur le kiosque (et non dans le navigateur d'usine), l'espace se gagne **sans root** :

```bash
adb shell settings put global policy_control immersive.full=*
adb shell cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.gestural
adb shell settings put secure navigation_mode 2
```

La zone utile passe de 421 à **480 px de haut** : 59 px rendus aux applications. Une page doit se dessiner pour cette hauteur, pas pour celle d'avant le réglage.

Le bouton d'accueil survit malgré tout : la navigation gestuelle le garde en mode glissant, il réapparaît au toucher et aucun réglage extérieur ne le supprime. **On ne s'acharne pas à le cacher, on lui réserve ~46 px en bas à droite.**

## Le cache du WebView, mesuré

C'est le piège qui coûte le plus de temps sur ce projet.

> Le cache du WebView survit à `rm -rf` du dossier cache, à `am force-stop`, à `Cache-Control: no-store`, et **il ignore la query string**.

Autrement dit : `index.html?t=Date.now()` rejoue l'ancien JavaScript. Le symptôme est déroutant — le serveur sert bien la nouvelle version (`curl` le prouve), et l'écran affiche l'ancienne. On cherche alors une panne qui n'existe pas.

**Le seul remède fiable est un nom de fichier différent.** D'où le script de publication :

```bash
./deploie-app.sh mon-app        # copie index.html -> app-<horodatage>.html,
                                # écrit "fichier" dans app.json,
                                # ne garde que les 2 dernières versions
```

`app.json` porte donc le nom réellement servi, et le launcher lit `a.fichier || "index.html"`.

> **Le ménage des anciennes versions se trie par date de modification, jamais par nom.** Un tri alphabétique classe `app-1186.html` avant `app-9221.html` et supprime la version qui vient d'être créée : `app.json` pointe alors sur un fichier absent et l'écran affiche « application absente », ce qui accuse le pont alors que c'est le script de publication.

Dans ce dépôt, les `app-<horodatage>.html` ne sont pas versionnés (`.gitignore`) : on versionne la source `index.html`, la publication génère le nom.

### Le launcher est l'exception

Le launcher ne se republie pas comme les autres : son URL de démarrage vit dans le kiosque, et changer son nom de fichier laisserait l'écran sur une adresse morte. Corriger `index.html` **et** le fichier réellement servi, puis redémarrer le kiosque pour que la WebView relise la page.

## Revenir à l'accueil

```bash
# la bonne route : le pont efface la demande d'affichage puis relance le kiosque
curl -X POST https://votre-domaine.example/echo-VOTRE_CLE/a/VOTRE_CLE/kiosque
```

Il existe trois façons **qui ne marchent pas**, et il faut les connaître :

| Tentative | Symptôme |
|---|---|
| `POST /a/<clé>/app/launcher` | le launcher s'ouvre dans son propre iframe → écran noir |
| `location.replace()` sur le launcher | le kiosque restaure la dernière URL, rien ne change |
| `am start` sur une activité déjà au premier plan | « Activity not started, its current task has been brought to front » : ancien JavaScript conservé |

Et un cas plus vicieux : si la demande d'affichage n'est pas effacée **avant** de relancer, le launcher rechargé relit `etat.json`, retrouve l'ancienne demande, et rouvre l'application en boucle.

## Tester une application à distance

```bash
# lancer une app (état AFFICHAGE côté pont)
curl -X POST https://votre-domaine.example/echo-VOTRE_CLE/a/VOTRE_CLE/app/pixel

# attendre, puis capturer
adb -s <serial> exec-out screencap -p > capture.png
```

Deux règles de méthode :

- **Ouvrir l'URL d'une app dans un navigateur ne teste rien** : sans `?k=<clé>`, la page interroge `/a//kv/<nom>`, reçoit `404`, et affiche son état « rien reçu » alors que les données existent. Le seul test valide est le lancement par le pont puis une capture.
- **Une capture de navigateur ne juge ni une animation ni un rendu WebGL.** Le harnais sans écran ne fait pas tourner `requestAnimationFrame` (il photographie la première image) et Chromium rasterise en logiciel (un shader riche y sort en bruit statique). Une app parfaitement vivante y apparaît figée ou cassée. **La capture sur l'appareil est le seul juge.**

## Désactiver la veille pendant une observation

```bash
adb shell settings put system screen_off_timeout 2147483647
adb shell input keyevent KEYCODE_WAKEUP
```

Sans cela, l'écran s'éteint au bout de quelques minutes, la WebView meurt, et la capture de contrôle montre l'horloge de veille au lieu de l'application — ce qui fait conclure à un plantage.

## Redémarrer proprement

```bash
adb shell am force-stop fr.bureau.hermeskiosk
sleep 3                      # 3 s : sans cette pause, le kiosque repart
                             # sur la page qu'il avait en mémoire
adb shell am start -n fr.bureau.hermeskiosk/.KioskActivity
```
