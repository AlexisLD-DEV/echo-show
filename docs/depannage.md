# Dépannage

Les pannes ci-dessous ont toutes été rencontrées en service. Elles sont classées par symptôme, avec le diagnostic qui tranche et le remède.

## Le réflexe de départ

Avant toute hypothèse, trois commandes :

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8840/health   # 000 = process mort
tail -30 /opt/echo-show/bridge.log
python3 -c "import ast; ast.parse(open('bridge.py').read())"            # syntaxe
```

Un `health` qui répond `000` veut dire que le pont n'écoute pas : lire la syntaxe **avant** de chercher ailleurs. Un pont cassé redémarre en boucle, chaque appel HTTP rend `000`, et le symptôme ressemble à « l'application ne se lance pas ».

## Le pont répond 200 mais rien ne marche

**Un `200` dont le corps contient `err` est une erreur, pas une absence de données.**

C'est le piège le plus fréquent : un patch a emporté la définition d'une variable de module (`KV_DIR`, `CACHE_SESS`, une constante de chemin). Le fichier se parse, le service démarre, `/health` rend `200`, et la route concernée répond `{"err": "name 'CACHE_SESS' is not defined"}`. La page affiche alors « aucune session active » et l'on cherche une panne de données.

**Remède** : lancer `scripts/smoke-pont.sh` après chaque édition du pont. Il frappe toutes les routes et signale tout corps contenant `err`.

## L'application ne se lance pas / affiche une ancienne version

| Cause | Diagnostic | Remède |
|---|---|---|
| Cache du WebView | `curl` montre la nouvelle version, l'écran montre l'ancienne | republier avec `deploie-app.sh` (nom de fichier différent) |
| `app.json` pointe sur un fichier absent | l'écran affiche « application absente » | vérifier `a.fichier`, relancer le script de publication (tri par date, jamais par nom) |
| Demande d'affichage non purgée | le launcher rouvre la dernière app en boucle | `POST /a/<clé>/kiosque` (efface la demande puis relance) |
| Ancien JavaScript en mémoire | `am start` répond « brought to front » | `am force-stop`, **pause de 3 s**, puis `am start` |

## Le bot ne répond plus

| Symptôme | Cause probable | Vérification |
|---|---|---|
| Silence total, service « actif » | boucle `bot()` sortie sur exception, ou un `threading.Event().wait()` placé avant l'appel | une exception dans un `Thread` ne laisse aucun traceback visible |
| `getUpdates KO: HTTP Error 409` | **deux lecteurs** sur le même jeton | `ps aux \| grep bridge.py` : une instance lancée à la main en plus du service |
| Messages en attente | le fil du bot est mort ou bloqué | `curl "…/getUpdates?timeout=0&limit=5"` sans `offset` : des updates en attente = la boucle ne consomme plus |

Ne jamais passer d'`offset` à la main pendant que le service tourne : on saute des messages pour de bon.

## L'écran est noir

| Cause | Diagnostic |
|---|---|
| La demande d'affichage est vide mais `app` pointe sur le launcher | écran noir : le launcher s'ouvre dans son propre iframe |
| L'écran est en veille | `dumpsys power \| grep -i wakefulness` puis `input keyevent KEYCODE_WAKEUP` |
| Le kiosque a été `pm clear` | l'écran affiche « Configuration du kiosque en attente » : restaurer `files/start-url` |
| Mémoire saturée | `cat /proc/meminfo \| grep MemAvailable` : sous 40 Mo, le lowmemorykiller tue la WebView |

## Une commande PC sans effet

1. **L'ordre a-t-il un `ts` ?** Un ordre déposé sans horodatage est jeté comme périmé (`ordre perime ignore`), avec un `ok` trompeur côté pont.
2. **L'agent PC tourne-t-il après un redémarrage ?** Une ligne `powershell -File …` ne vit que tant que la console est ouverte. Il faut un lanceur `.vbs` au démarrage, sans fenêtre et sans droits administrateur.
3. **Le script servi est-il le bon ?** Prendre le texte exact de l'accusé de réception et le chercher dans la source. S'il appartient à une autre fonction, c'est une version périmée qui parle.
4. **Le jeton est-il le bon ?** Un marqueur `<A REMPLACER>` présent à deux endroits du gabarit devient, après injection, une comparaison avec le vrai jeton — donc toujours vraie, et le script refuse ce qu'on vient de lui donner.

## `adb` ne trouve pas l'appareil

```bash
adb devices                      # comparer la DERNIÈRE ligne à "device"
echo > /dev/tcp/IP-DE-LECHO/5555 # test direct du port
python3 resoudre-adb.py IP-DE-LECHO
```

- Le port change à chaque redémarrage ; le cache `.dernier-port` peut être périmé.
- `adb get-state` rend `device` **ou** `error: …` : tester `"device" in sortie` est donc toujours vrai.
- Un scan qui rend « aucun port ouvert » alors que l'appareil répond au ping signale souvent un retour au mode classique sur `5555`.

## Une route répond `000` alors que `/health` est à `200`

C'est une exception **dans le handler**, pas un bug de la route : typiquement un `'NoneType' object is not subscriptable` sur `res["code"]` quand l'agent Echo est muet. Lire la traceback dans `bridge.log` avant de toucher au code, et garder un `if res is None` sur toute route qui consomme une exécution.

## Une application tactile ne répond pas

| Hypothèse | Test |
|---|---|
| Le script n'a jamais démarré | `js("document.querySelector('canvas').width")` : `300` = valeur par défaut du navigateur, donc rien ne s'est exécuté |
| Une fonction appelée n'existe pas | un `TypeError` dans un `.then()` tue la chaîne : le clic est reçu, rien ne bouge |
| Le tap est mal placé | `adb shell input tap <x> <y>`, viser le centre du contrôle |

Pour lire l'erreur exacte sans console, poser `window.onerror` en tête de page et l'écrire dans l'en-tête : le WebView du kiosque n'a aucune console accessible.

## `/health` répond mais le service redémarre en boucle

Une exception à l'import, ou un port déjà pris :

```bash
ss -ltnp | grep ':8840 '
```

Et pour tuer un processus sans se tuer soi-même : `pkill -f bridge.py` tue aussi le shell qui exécute la commande. Viser le port :

```bash
ss -ltnpH | grep ':8840 ' | grep -o 'pid=[0-9]*' | cut -d= -f2 | xargs -r kill
```

## Vérifications qui ne prouvent rien

- **Une capture de navigateur** ne juge ni une animation (pas de `requestAnimationFrame` en mode sans écran), ni un rendu WebGL (rasterisation logicielle).
- **Une image noire** ne prouve pas une caméra morte : vérifier l'éclairage et le bouton de confidentialité.
- **Un code de retour seul** ne prouve pas qu'une commande a agi : `cmd input keyevent 26` répond en 59 ms avec un message d'erreur.
- **Un log ancien** ne prouve pas un état actuel : une ligne `getUpdates KO` vieille d'une heure ne dit pas que le problème persiste.
