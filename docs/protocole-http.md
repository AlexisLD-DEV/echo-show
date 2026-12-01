# Référence HTTP — Echo Show Hub

`bridge.py` sert les pages du kiosque, les échanges avec l’agent Echo et les scripts PC via `ThreadingHTTPServer`, avec la bibliothèque standard Python. Les chemins des tableaux sont ceux reçus **par le pont**, après retrait du préfixe Caddy. La colonne « Source » renvoie aux lignes de `bridge.py` ; les variantes statiques explicites sont listées séparément, les familles paramétrées une seule fois.

## Authentification et routage

- **Caddy** : la base HTTPS est `https://votre-domaine.example/echo-VOTRE_CLE`. Le segment `/echo-VOTRE_CLE/` sert de barrière au proxy ; Caddy retire ce préfixe avant de transmettre. Une requête vers `/echo-VOTRE_CLE/health` arrive ainsi sous `/health`. Pour les routes d’agent, l’URL contient aussi `/a/VOTRE_CLE/` : c’est ce deuxième segment que Python vérifie avec `EB_KEY` (l. 54, 496–501). Une clé d’agent absente ou invalide doit donner `404` avec le texte `nope`, pas une exception. Cela ne rend pas les routes sans `/a/` publiques sur Internet : elles dépendent de la barrière Caddy ou de leur propre contrôle. Le pont écoute sur la boucle locale (l. 1810–1814).
- **Query `k`** : `GET /agents.json`, `/conseil.json` et `/salles.json` exigent explicitement `?k=VOTRE_CLE`, même sous le préfixe Caddy. Sans `k` valide, ces routes renvoient `404 {}` en JSON. Le pont ne déduit pas la clé du `Referer` : une page HTML servie sans contrôle applicatif peut s’afficher, mais son script doit présenter la clé à ces lectures sensibles. À l’inverse, `/sessions.json` expose des titres **sans** contrôle `k` dans Python : ne pas exposer cette route hors de la barrière Caddy (l. 1130–1221).
- **URLs et confidentialité** : le chemin et la query peuvent se retrouver dans l’historique, les journaux du proxy ou un `Referer`, selon la configuration et la politique de référent. Le contrôle `k` est une vérification applicative, pas un deuxième facteur. Ne pas utiliser le référent comme authentifiant, ne pas publier de liens authentifiés et masquer les segments et paramètres sensibles dans les journaux. Préférer une politique `Referrer-Policy: no-referrer` pour les pages portant une clé. `log_message()` est désactivée dans le pont ; cela ne désactive ni les journaux Caddy ni les traces explicites de l’application (l. 274–276, 384–385, 546–552).
- **Secrets dédiés** : `<jeton-pc>` désigne `METRIQUES_TOKEN` ; `<jeton-notif>` désigne `NOTIF_TOKEN`, commun aux publications Pro, Conseil et notifications. Ils ne sont pas `EB_KEY`. `<code>` désigne le code d’appairage des téléchargements Pro, validé avec son expiration dans `kv/pro-code.json` (l. 353–378). Dans les exemples, `VOTRE_CLE` est le seul marqueur fictif ; le segment dans chaque route dédiée représente le secret de cette route, distinct de la clé du préfixe Caddy.

### Piège pour les contributions : GET et POST ne normalisent pas au même endroit

Dans **cette version**, il n’y a pas de fonction `_chemin_app`. En GET, les routes directes sont évaluées sur le chemin transmis, après extraction par `urlparse` (sauf `/health`, testé d’abord sur `self.path`) ; par exemple `/apps/etat.json` n’est pas reconnu sous `/a/<clé>/apps/etat.json`. Ensuite `_routes()` vérifie que le chemin normalisé commence par `a/<clé>/` et renvoie le reste sans le slash initial : `/a/<clé>/kv/demo` devient `kv/demo` (l. 879–890, 1244–1252).

En POST, `_p` découpe d’abord le **chemin brut reçu par le pont**, sans la query mais avec le segment `a` et la clé. Ainsi `/a/<clé>/affichage` donne `['a', '<clé>', 'affichage']` ; tester `_p == ['affichage']` ne peut pas fonctionner. Les branches dédiées `/conseil/<jeton-notif>`, `/pro/<jeton-notif>` et `/notif/<jeton-notif>` sont traitées **hors** de `/a/`, avant le dispatch général. D’autres branches POST, dont `kv/`, passent bien par `_routes()` et comparent l’action extraite. Conserver le modèle de la branche modifiée, et tester la présence et l’absence de la clé (l. 1330–1366, 1444–1487, 1675–1709).

## Routes GET

Pas de corps de requête prévu, sauf relais web qui transmet les octets reçus s’il y en a. « — » signifie qu’aucun paramètre n’est lu par la route. Les réponses JSON utilisent `application/json`. Les routes sous `/a/<clé>/` ont toutes le `404 nope` commun en cas de clé invalide.

### Santé et agent Echo

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/health` | — | `200` JSON `{"ok":true,"executed":N}` | `executed` compte les dépôts de résultats de jobs acceptés ; n’atteste pas que l’agent est joignable. Pas de query : le test porte sur `self.path` et tolère les slashs finaux. | 323–331, 880–882 |
| `/a/<clé>/ping` | En-tête facultatif `X-Agent` (`-` par défaut) | `200` texte `ok\n` | Actualise l’horodatage et l’identifiant de l’agent. | 1267–1270 |
| `/a/<clé>/next` | — | `200` texte `id=<id>\nsh=<base64>\n` ou `204` sans corps | Sondage long de 12 s ; retire le prochain job valide de la file ; `sh` encode la commande UTF-8. | 269, 297–314, 1260–1266 |

### Applications et manifeste

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/` | — | `200` HTML du lanceur | Sert `apps/launcher/index.html` ; `404 application absente` si le fichier manque. | 884–886, 1231–1243 |
| `/apps` | — | `200` HTML du lanceur | Même résultat avec `/apps/` ; `404 application absente` si absent. | 1231–1243 |
| `/apps/manifeste.json` | — | `200` tableau JSON d’objets `app.json` | Scanne `apps/*/app.json`, hors `launcher` ; valeurs par défaut pour `id`, `nom`, `ico`, `ordre` ; tri par ordre puis nom. | 503–525, 887–888 |
| `/apps/pixel/liste.json` | — | `200` tableau JSON de noms de fichiers | Fichiers `.js` triés ; `[]` si le répertoire est inaccessible. | 1222–1230 |
| `/apps/<chemin>` | Chemin relatif sous `apps/` | `200` octets (HTML, JS, CSS, PNG, SVG, JSON, sinon `application/octet-stream`) | Le chemin réel doit rester dans `apps/` et désigner un fichier ; sinon `404 application absente`. Les routes explicites ci-dessus priment. | 1231–1243 |

### État d’affichage

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/apps/etat.json` | — | `200` JSON `{"affiche":"","ts":0,"app":"","fermer":0}` à l’initialisation | État en mémoire (`AFFICHAGE`) : URL, horodatage, application demandée et signal de fermeture. | 889–890, 2049, 2085–2089 |

### Base clé-valeur

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/a/<clé>/kv/<nom>` | Nom `^[a-z0-9_-]{1,40}$` | `200` JSON : contenu brut du fichier ou `{}` si absent | `400 cle invalide` en texte pour un nom invalide. La lecture ne revalide pas le JSON stocké. | 1251–1259, 2043–2046 |

### Sessions et agents

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/sessions.json` | — | `200` tableau JSON : `id`, `titre`, `age`, `epingle`, `masque`, `affiche` | Au plus 60 entrées triées par âge en secondes ; sessions connues des journaux et entrées d’affichage orphelines. `affiche` tient compte du masque, de l’épinglage et de la fenêtre de 2 h. Pas de `k` dans Python. | 1130–1186 |
| `/agents.json` | `k` requis ; `h` en heures, entier borné à 1–24, défaut 2 si absent ou illisible | `200` tableau JSON : entrées locales `id`, `titre`, `modele`, `age`, `etat`, `sujet`, `epingle`, `url` ; variantes Pro avec `pro`, `moi`, `toi` | Au plus 9 entrées ; fenêtre `h` pour les sessions locales, compte tenu des masques et épingles ; la source Pro suit ses propres seuils de fraîcheur. `404 {}` ou `500 {"err":"…"}`. | 735–877, 1208–1221 |
| `/conseil.json` | `k` requis | `200` JSON `{"ts":N,"seances":[…]}` ; repli `{"ts":0,"seances":[]}` | Lit la publication du Conseil. `404 {}` si `k` est absent ou invalide. | 1188–1197 |
| `/salles.json` | `k` requis | `200` tableau JSON : `id`, `sujet`, `statut`, `etape`, `participants`, `repliques`, `tension`, `conclusion`, `age` | Débats locaux des dernières 24 h, triés par âge, 9 maximum ; `404 {}` ou `500 []`. | 680–733, 1199–1206 |

### Médias et capture PC

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/a/<clé>/media/<nom>` | Nom de fichier ; `Range: bytes=début-fin` facultatif | `200` octets complets ou `206` octets partiels avec `Content-Range` ; `Accept-Ranges: bytes` | Images, vidéos, audio selon l’extension ; sinon `application/octet-stream`. Réponses prévues : `404 media absent` si absent ; une plage non exploitable donne `200` complet, pas `416`. `bytes=-N` est traité comme `0-N`, pas comme un suffixe. Le répertoire est la constante de module `MEDIA` (`media/` à côté du pont). Si cette constante disparaît, la connexion se ferme **sans réponse HTTP** au lieu de renvoyer une erreur : une route qui rend une connexion coupée plutôt qu'un code signale une constante de module manquante, pas une absence de fichier. | 1271–1298 |
| `/cam/<clé>` | Clé d’agent dans ce segment | `200` flux MJPEG multipart ; type fourni par l’amont ou valeur de repli | `404 nope` si la clé ne correspond pas ; `503 camera hors ligne` si l’amont est indisponible. | 1100–1128 |
| `/a/<clé>/capture` | — | `200` octets avec `Content-Type: image/jpeg` | Dernière capture du PC ; `404 capture absente` si absente. Des octets PNG peuvent aussi avoir été déposés. | 1321–1327, 1593–1605 |
| `/a/<clé>/capture/ts` | — | `200` JSON `{"ts":N}` | Date de modification en secondes Unix, arrondie à 3 décimales ; `0` si absente. Actualise la présence du lecteur pour le miroir. | 1313–1320 |

### Fichiers d’installation

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/a/<clé>/file/<nom>` | Liste blanche : `agent-pc.py`, `agent.sh`, `resoudre-adb.py`, `tailscale-android.apk`, `echo.conf`, `bot-avatar.png` | `200` octets : texte UTF-8 déclaré, APK ou PNG | `404 inconnu` si le nom n’est pas autorisé ou le fichier manque. Téléchargement uniquement. | 1299–1312 |
| `/install-agent.ps1` | — | `200` texte PowerShell | Injecte le jeton PC dans le script ; `404 indisponible` si le fichier ou le jeton manque. Réponse à garder privée. | 948–961 |
| `/pro-code/<code>/hermes-push-echo.service` | Code d’appairage valide et non expiré | `200` texte de l’unité | `404 code inconnu ou expire` ou `404 unite absente`. | 353–360, 896–903, 910 |
| `/pro-code/<code>/conseil.py` | Code d’appairage valide et non expiré | `200` texte Python avec jeton de notification injecté | Corps vide si le fichier source est absent ou illisible ; `404 code inconnu ou expire`. | 363–369, 896–897, 904–910 |
| `/pro-code/<code>/script.py` | Code d’appairage valide et non expiré | `200` texte Python avec jeton de notification injecté | Corps vide si le fichier source est absent ou illisible ; `404 code inconnu ou expire`. | 372–378, 896–897, 907–910 |
| `/pro/<jeton-notif>/script.py` | Jeton de notification | `200` texte Python avec jeton injecté | Corps vide si le fichier source est absent ou illisible ; `404 nope` si le jeton est invalide. | 372–378, 911–916 |

### Relais web et écran virtuel / VNC

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/a/<clé>/web/<chemin>` | Chemin vers `WEB_CIBLE` ; query transmise | Statut et corps de l’amont (HTML, CSS ou autres octets) | Cookies conservés côté pont ; réécriture de certains liens HTML/CSS et `Location` vers le relais. `502 site injoignable` en cas d’erreur de connexion. | 533–600, 1249–1250 |
| `/vnc/go.html` | — | `200` HTML | Redirection JavaScript vers le client noVNC ; réponse sensible pouvant contenir le mot de passe VNC configuré. | 406–429, 891–895 |
| `/vnc/<chemin>` | Chemin relatif ; en-têtes `Upgrade` et `Sec-WebSocket-*` pour WebSocket, notamment `websockify` | HTTP : statut, type et octets de l’amont ; WebSocket : `101`, puis flux bidirectionnel | Query non transmise. `502` si noVNC est injoignable ou refuse le handshake ; inactivité WebSocket limitée à 120 s. | 433–494, 891–895 |
| `/ecran.html` | — | `200` HTML | Page du kiosque qui rafraîchit l’image de l’écran virtuel. | 993–1008 |
| `/ecran.jpg` | — | `200` JPEG | Capture de l’écran virtuel, cache rafraîchi au plus toutes les 0,14 s ; `503 ecran indisponible` sans image en cache. | 963–991 |

### Métriques et commandes PC

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/metriques/<jeton-pc>/script.ps1` | Jeton PC | `200` texte PowerShell | Injecte le jeton PC et la base configurée ; `404 nope` ou `404 script absent`. | 602–607, 663–676 |
| `/metriques/<jeton-pc>/agent-cmd.ps1` | Jeton PC | `200` texte PowerShell | Script de l’agent de commandes, avec les mêmes substitutions ; `404 nope` ou `404 script absent`. | 602–610, 651–662 |
| `/metriques/<jeton-pc>/cmd` | Jeton PC | `200` JSON : dernier ordre `pccmd` ou `{}` ; surcouche `miroir`, `src`, `hwnd` si applicable | Lecture sans retrait. Le miroir n’est ajouté que s’il est actif et qu’un lecteur a sondé `/capture/ts` depuis moins de 30 s. `404 nope` si jeton invalide. | 608–610, 618–650 |
| `/metriques/<jeton-pc>/scenes` | Jeton PC | `200` JSON : scènes indexées par nom, ou `{}` | `404 nope` si jeton invalide. | 608–617 |

### Matrice et veille

| Chemin | Paramètres | Réponse | Remarques | Source |
|---|---|---|---|---|
| `/matrix` | — | `200` HTML | Page de veille : fichier indiqué par `apps/veille/app.json` ou `index.html` par défaut ; `404 veille absente`. | 1078–1098 |
| `/matrix.ver` | — | `200` texte ASCII | 16 premiers caractères hexadécimaux du SHA-256 du `.scr` ; `404 absent`. | 1041–1059 |
| `/matrix.b64` | — | `200` texte ASCII | Écran de veille `.scr` encodé en base64 ; `404 absent`. | 1041–1059 |
| `/matrix.scr` | — | `200 application/octet-stream` | Binaire natif de l’écran de veille ; `404 absent`. | 1061–1076 |
| `/install-matrix.ps1` | — | `200` texte PowerShell | Installateur de l’écran de veille natif ; `404 absent`. | 933–946 |
| `/install-pluie.ps1` | — | `200` texte PowerShell | Installateur de la veille vidéo ; injecte la clé d’agent pour la remontée du journal. Réponse à garder privée ; `404 absent`. | 917–931 |
| `/pluie.vbs` | — | `200 application/octet-stream` | Lanceur autonome de la veille vidéo ; `404 absent`. | 1010–1023 |
| `/pluie.mp4` | — | `200 application/octet-stream` | Vidéo de veille complète, sans gestion de plage dans cette branche ; `404 absent`. | 1025–1039 |
| `/mpv.zip` | — | `200 application/octet-stream` | Archive du lecteur portable ; `404 absent`. | 1025–1039 |

`HEAD` délègue à `do_GET()` (l. 527–531). Le helper `_envoyer()` omet le corps pour `HEAD`, mais plusieurs branches qui écrivent directement n’appliquent pas ce garde-fou. Un `HEAD` n’est pas une sonde sans effet de bord pour `/a/<clé>/next` ou `/a/<clé>/capture/ts`.

## Routes POST

Sauf relais web, les branches qui lisent un corps utilisent `Content-Length` puis décodent en UTF-8 avec substitution des caractères invalides ; les limites ci-dessous portent sur le **nombre de caractères décodés**, après lecture, sauf indication contraire. Envoyer du JSON avec `Content-Type: application/json` ; le pont ne conditionne pas son analyse JSON à cet en-tête. « Sans plafond explicite » signifie qu’aucun garde-fou de taille n’est codé dans la branche, pas qu’un proxy accepte une taille illimitée. Les routes sous `/a/<clé>/` conservent le `404 nope` commun pour une clé invalide.

### Affichage, applications et stockage

| Chemin | Corps et validation | Réponse et effets | Source |
|---|---|---|---|
| `/a/<clé>/app/<id>` | Aucun corps utile. `<id>` : dossier d’application existant, non vide, sans slash interne ni point initial. Query facultative `doux=1` (test de sous-chaîne). | `200` JSON `{ok,fait}` : met à jour `AFFICHAGE`, relance le kiosque sauf en mode doux. `404 {ok:false,err:"app inconnue"}` si la fonction renvoie `None` (ID invalide ou absence de résultat de l’agent après une demande non douce). | 1738–1746, 2224–2241, 2494–2510 |
| `/a/<clé>/affiche` | URL en texte brut ; doit commencer par un schéma HTTP ou HTTPS en minuscules ; sans plafond explicite. | `200` JSON `{ok,out}` (`out` limité à 120 caractères) ; `400 {ok:false,err:"url invalide"}` également si l’agent ne renvoie aucun résultat, même si l’URL a été mise en mémoire. | 1728–1737, 2204–2221, 2494–2510 |
| `/a/<clé>/kiosque` | Aucun corps utile. | `200` JSON `{ok}` après effacement de la demande d’affichage et relance du kiosque ; exception possible si l’agent ne rend aucun résultat. | 1747–1749, 2244–2252 |
| `/a/<clé>/deck/<nom>` | Aucun corps utile ; nom issu du catalogue `ACTIONS` : `reveil`, `veille`, `accueil`, `retour`, `lecture`, `vol_moins`, `vol_plus`, `muet`, `pixelframe`, `capture`, `statut`. | `200` JSON `{ok,out}` ; `out` limité à 160 caractères ; `404 bouton inconnu`, `504 pas de reponse` (attente 12 s), en JSON `{ok:false,err}`. | 1750–1764, 2382–2401 |
| `/a/<clé>/kv/<nom>` | Valeur JSON quelconque, ou `{}` si corps vide ou blanc ; nom `^[a-z0-9_-]{1,40}$` ; 200 000 caractères maximum. | `200 {"ok":true}` ; `400` (`cle invalide`, `json invalide`) ou `413 trop gros`, en JSON `{ok:false,err}`. Remplace la valeur entière. | 1707–1727, 2043–2046 |
| `/a/<clé>/reset/<nom>` | Aucun corps utile ; nom KV ou valeur réservée `tout`. | `200` JSON `{ok,remis}` ; écrit `{}` pour une clé ou pour tous les fichiers `.json` de premier niveau sauf `veillepc.json` avec `tout` ; `400 cle invalide` en JSON. | 1686–1706 |
| `/a/<clé>/vitrine/vu` | Aucun corps lu. | `200 {"ok":true}` ; enregistre la présence du lecteur. | 1534–1536 |
| `/a/<clé>/vitrine/fin` | Aucun corps lu. | `200` JSON `{ok:true,fait}` ; clôt la vitrine et revient à la vue précédente ou demande la fermeture ; une exception est signalée par `fait` commençant par `KO`. | 1537–1543, 2065–2089 |
| `/a/<clé>/ia` | Objet JSON : `image` (image encodée), `etat`, `derniere` ; sans plafond explicite dans le handler. | `200` JSON : `brut`, `ms`, `appels`, `via` et, selon la réponse, `pensee`, `action` ; erreur de traitement ou JSON invalide : `{erreur:…}` avec HTTP `200` (certains échecs ajoutent `attente`, `appels`). | 1522–1533, 1996–2040 |

### Sessions, conseil et notifications

| Chemin | Corps et validation | Réponse et effets | Source |
|---|---|---|---|
| `/a/<clé>/affichage` | Objet JSON `{action,ids}` ; `action` vaut `masquer`, `afficher` (épingle), `auto` (retire le réglage) ; `ids` tableau, éléments tronqués à 80 caractères. Sans plafond explicite. | `200` JSON `{ok,epingles,masques}` (compteurs avant troncature). Conserve les 80 dernières épingles et les 200 derniers masques ; ne modifie pas les sessions. `400 json invalide` ou `action inconnue`. | 1365–1410 |
| `/a/<clé>/supprimer` | Objet JSON avec tableau `ids` non vide ; au plus 40 éléments traités, identifiants nettoyés et tronqués à 80 caractères. | `200` JSON `{ok,fait,rates}` ; déplace les fichiers de sessions vers `_corbeille`, sans effacement définitif. `400 json invalide` ou `ids manquant`. Sans plafond explicite. | 1412–1442 |
| `/pro/<jeton-notif>` | Objet JSON avec `sessions` (tableau, 6 premières entrées, non-objets ignorés) ; troncature par champ : `id` et `titre` à 40, `etat` à 10, `ev` à 24, `fin` à 1 200, `moi` et `toi` à 220 caractères. `age` est converti en entier et borné à 0 minimum. Sans plafond explicite. | `200` JSON `{ok,n}` ; écrit `kv/pro-sessions.json` avec `ts`, `sessions`. `400 json invalide` ou `sessions manquant` ; `404 nope` si jeton invalide. | 1333–1364 |
| `/conseil/<jeton-notif>` | Objet JSON avec `seances` (tableau, 12 premières entrées) : `id` (64), `sujet` (140), `etape` (28), `statut` (14), `sieges` (10 premiers, `role` à 14 et `nom` à 18 caractères), `repliques`, `tension`, `age`. Valeurs numériques converties en entiers ; `tension` bornée à 0–100, `age` et `repliques` à 0 minimum. Sans plafond explicite. | `200` JSON `{ok,n}` ; écrit `kv/conseil.json` avec `ts`, `seances`. `400 json invalide` ou `seances manquant` ; `404 nope` si jeton invalide. | 1444–1482 |
| `/notif/<jeton-notif>` | Objet JSON : `titre` non vide (120 caractères max après troncature), `texte` (400), `ic` (4) et `src` (40) facultatifs. Sans plafond explicite. | `200 {"ok":true}` ; ajoute une notification horodatée à `kv/notifs.json` (20 dernières). `400 json invalide` ou `titre manquant` ; `404 nope` si jeton invalide. | 1484–1521 |

Les erreurs `400` de ces branches utilisent `{ok:false,err:…}`. La syntaxe JSON est contrôlée, mais tous les types et conversions ne le sont pas : fournir les formes indiquées, notamment les tableaux et les champs numériques.

### Métriques et retours du PC

| Chemin | Corps et validation | Réponse et effets | Source |
|---|---|---|---|
| `/metriques/<jeton-pc>` | Valeur JSON requise ; 200 000 caractères max. | `200 {"ok":true}` ; remplace `kv/pc.json`. | 1655–1674 |
| `/metriques/<jeton-pc>/ack` | JSON requis ; 4 000 caractères max. Pour l’accusé de commande, envoyer notamment `version` et `out`. | `200 {"ok":true}` et écrit `kv/pcack.json` ; `200 {"ok":true,"ignore":true}` si un accusé non versionné « action inconnue » ne doit pas écraser un accusé versionné. | 1544–1582 |
| `/metriques/<jeton-pc>/capture` | Objet JSON `{"image":"…"}` (base64) ; 2 000 000 caractères max ; décodage non strict, signature JPEG ou PNG et au moins 2 000 octets décodés. | `200` JSON `{ok,octets}` ; remplace `kv/pccapture.jpg`. `400 image invalide`, y compris si le JSON ou le base64 est inexploitable. | 1583–1608 |
| `/metriques/<jeton-pc>/fenetres` | Objet JSON, notamment `fenetres` sous forme de liste ; 200 000 caractères max. | `200 {"ok":true}` ; remplace `kv/fenetres.json`. | 1609–1626, 1648–1654 |
| `/metriques/<jeton-pc>/scene` | Objet JSON ; `nom` (40 caractères max après troncature, défaut `Scene`), `fenetres` sous forme de liste ; 200 000 caractères max. | `200 {"ok":true}` ; remplace ou crée la scène du même nom dans `kv/scenes.json` et ajoute `ts` côté pont. | 1609–1623, 1631–1654 |
| `/metriques/<jeton-pc>/etatpc` | Objet JSON ; 200 000 caractères max. | `200 {"ok":true}` ; remplace `kv/pcsys.json`. | 1609–1623, 1627–1630, 1648–1654 |

Codes communs aux POST PC : `404 {"ok":false}` si le jeton manque ou est invalide ; `413` si le corps est trop gros (`err:"trop gros"`, sauf `/ack` qui ne fournit pas `err`) ; `400 {ok:false,err:…}` pour le JSON invalide ou l’image invalide selon la route. Ces écritures utilisent `.tmp` puis `os.replace`.

### Agent Echo et relais web

| Chemin | Corps et validation | Réponse et effets | Source |
|---|---|---|---|
| `/a/<clé>/ping` | Aucun corps utile ; en-tête facultatif `X-Agent`. | `200` texte `ok\n` ; même effet que le GET. | 1680–1685 |
| `/a/<clé>/out` | Texte `clé=valeur` par ligne : `id` du job, `code` entier (défaut 0, `-1` si invalide), `out` en base64 UTF-8, `img` facultatif en base64. Sans plafond explicite. | `200` texte `ok\n` pour un job attendu ; `410 inconnu\n` si le job n’est plus attendu ou n’existe pas. | 323–331, 1784–1806 |
| `/a/<clé>/push` | Commande shell en texte brut, non vide ; sans plafond explicite. Réservé à la boucle locale, sans valeur non vide de `X-Forwarded-For`. | `403 local seulement` via le proxy ; `400 commande vide` ; `504` JSON `{ok:false,err}` après 18 s sans résultat ; `200` JSON `{ok:true,code,out,img}` (`img` booléen, `code` peut être non nul). | 270, 1765–1783 |
| `/a/<clé>/web/<chemin>` | Corps brut transmis avec son `Content-Type`, query conservée ; sans plafond explicite dans le pont. | Statut et corps de l’amont, ou `502 site injoignable` ; même réécriture et même stockage des cookies qu’en GET. | 533–600, 1675–1679 |

`POST /a/<clé>/file/…`, `POST /a/<clé>/conseil/<jeton-notif>` et `POST /a/<clé>/pro/<jeton-notif>` **ne sont pas implémentés**. `file/` est une lecture GET ; les deux publications à jeton sont à la racine du pont. Ces formes POST aboutissent à `404 nope`.

## Stockage clé-valeur

Chaque valeur de l’API KV réside dans `kv/<nom>.json`, à côté du pont (`KV_DIR`). Le nom est validé après retrait des espaces périphériques puis des slashs périphériques, selon `^[a-z0-9_-]{1,40}$`. L’écriture vérifie la syntaxe JSON du corps non blanc, conserve le texte après `strip()` (ou écrit `{}`), écrit dans `kv/<nom>.json.tmp`, puis remplace la destination via `os.replace`. Le remplacement du fichier est atomique ; ce n’est ni une fusion ni une transaction entre plusieurs clés. `reset/` et certaines écritures dédiées (Pro, Conseil, notifications) écrivent directement : l’atomicité du POST KV ne s’étend pas à tous les fichiers de `kv/`. Une clé KV invalide donne `400` ; une clé d’agent invalide donne `404` avant l’accès KV (l. 36, 496–501, 1246–1259, 1362–1364, 1480–1482, 1517–1521, 1675–1727, 2043–2046).

## Exemples curl

Les commandes ci-dessous sont des gabarits. Le marqueur du préfixe Caddy et celui de `/a/` ou de `k` désignent la même clé ; dans les routes dédiées, le marqueur du dernier segment secret désigne le jeton PC ou de notification correspondant. Ne pas exécuter les actions d’écriture contre un écran utilisé sans intention de le modifier.

```sh
BASE='https://votre-domaine.example/echo-VOTRE_CLE'

# Santé et protocole agent (ping, sans retirer un job de la file)
curl -sS "$BASE/health"
curl -sS -X POST -H 'X-Agent: demo' "$BASE/a/VOTRE_CLE/ping"

# Applications, état et ouverture douce
curl -sS "$BASE/apps/manifeste.json"
curl -sS "$BASE/apps/etat.json"
curl -sS -X POST "$BASE/a/VOTRE_CLE/app/pixel?doux=1"

# Stockage et remise à zéro ciblée
curl -sS -H 'Content-Type: application/json' --data-binary '{"score":42}' "$BASE/a/VOTRE_CLE/kv/demo"
curl -sS "$BASE/a/VOTRE_CLE/kv/demo"
curl -sS -X POST "$BASE/a/VOTRE_CLE/reset/demo"

# Sessions, affichage des sessions et Conseil
curl -sS "$BASE/agents.json?k=VOTRE_CLE&h=2"
curl -sS -H 'Content-Type: application/json' --data-binary '{"action":"auto","ids":[]}' "$BASE/a/VOTRE_CLE/affichage"
curl -sS "$BASE/conseil.json?k=VOTRE_CLE"
# Le dernier segment représente ici le jeton de notification ; un tableau vide remplace la publication.
curl -sS -H 'Content-Type: application/json' --data-binary '{"seances":[]}' "$BASE/conseil/VOTRE_CLE"

# Média (le fichier et le répertoire MEDIA doivent être disponibles) et présence du lecteur de capture
curl -sS -H 'Range: bytes=0-1023' -o extrait.bin "$BASE/a/VOTRE_CLE/media/demo.mp4"
curl -sS "$BASE/a/VOTRE_CLE/capture/ts"

# Fichier d’installation
curl -sS -o agent.sh "$BASE/a/VOTRE_CLE/file/agent.sh"

# Relais web et écran virtuel
curl -sS -o page.html "$BASE/a/VOTRE_CLE/web/tv"
curl -sS -o ecran.jpg "$BASE/ecran.jpg"

# Métriques PC : le segment sous /metriques/ représente le jeton PC
curl -sS "$BASE/metriques/VOTRE_CLE/scenes"
curl -sS -H 'Content-Type: application/json' --data-binary '{"ts":0}' "$BASE/metriques/VOTRE_CLE"

# Matrice / veille
curl -sS "$BASE/matrix.ver"

# Deck et présence de la vitrine
curl -sS -X POST "$BASE/a/VOTRE_CLE/deck/statut"
curl -sS -X POST "$BASE/a/VOTRE_CLE/vitrine/vu"
```

## Erreurs fréquentes

| Symptôme | Diagnostic | Contrôle |
|---|---|---|
| `200` avec un champ `err` | Si `err` indique `name '…' is not defined`, une variable manque (`NameError`) : ce n’est ni un succès ni une liste vide. Le statut seul ne suffit pas ; dans cette version, la branche d’exception d’`/agents.json` renvoie `500` avec `err`, et `/ia` peut renvoyer `200` avec `erreur`. | Lire le corps, relever la route et vérifier la définition dans le module. | 
| `404 nope` | Clé absente ou incorrecte dans le chemin d’agent, ou jeton dédié invalide ; le même retour couvre une route ou une méthode non reconnue. Pour les lectures contrôlées par `k`, la réponse est plutôt `404 {}`. | Contrôler le chemin réellement reçu après Caddy et le type de secret attendu ; ne pas substituer `?k=` à `/a/<clé>/`. |
| Réponse vide sans statut HTTP (par exemple « Empty reply from server ») | Exception non interceptée dans un handler, par exemple si `/kiosque` indexe un résultat d’agent absent. À distinguer d’un vrai `204` de `/next`, d’un téléchargement Pro source absent qui peut rendre `200` vide et d’une réponse `HEAD` attendue sans corps. | Vérifier `/health`, l’état de l’agent, puis la traceback du pont avant de modifier le routage. |
| `200` avec `ok:false` | Certaines actions répondent `200` même si la commande exécutée a échoué. Sur `/push`, `ok:true` signifie seulement qu’un résultat a été reçu. | Lire `ok`, `out` et, si fourni, `code` ; contrôler l’effet côté écran. |
