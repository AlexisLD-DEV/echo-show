# Echo Show Hub — Catalogue des applications

Echo Show Hub est un tableau de bord tactile pour l’Echo Show 5 sous Android 11, au format 960 × 480.
Le contrat est minimal : déposer un dossier `apps/<id>/` contenant `app.json` et `index.html` suffit à inscrire une app.
À chaque requête sur `/apps/manifeste.json`, le pont rescane les manifestes sur le disque ; aucune recompilation du lanceur ni de l’APK n’est nécessaire.
Au chargement de l’accueil, le lanceur lit ce manifeste et répartit les tuiles par catégorie, puis par dossier.
Un tap ouvre la page de l’app dans une iframe plein écran ; le bouton ⌂ ramène à l’accueil.
La page peut conserver un état entre deux ouvertures via l’API clé-valeur du pont, sans que le lanceur gère son format.
Le catalogue décrit les sources `app.json` et `index.html` : 31 entrées du manifeste, dont 27 proposées dans le menu et 4 masquées.

## Vue d’ensemble

Les catégories sont `pc` (« Piloter l’ordinateur »), `jour` (« Au quotidien ») et `plaisir` (« Pour le plaisir »). `masque` est une valeur interne de deux manifestes. Le nom est celui du manifeste, ou l’identifiant si `nom` est absent. † : `cache: true`, tuile masquée dans le lanceur. ‡ : catégorie `jour` par défaut, non déclarée dans le manifeste. La colonne KV distingue les états propres, les lectures et les échanges utiles ; « aucun » signifie aucune KV pour cette app, pas nécessairement aucune donnée hors KV.

| ID | Nom affiché | Catégorie | Dossier | État persistant (KV) | Description |
| --- | --- | --- | --- | --- | --- |
| `agents` | Agents | `pc` | — | `agents-affichage` ; échanges `pccmd`, `pcack` | Suit les sessions Hermes et pilote leur mise au premier plan. |
| `pilote` | Ordinateur | `pc` | — | aucun état propre ; `pc`, `pcsys`, `pccmd`, `pcack` | Commande le bureau Windows, le moniteur et le multimédia. |
| `ecran2` | Dupliquer écran | `pc` | — | `miroir` ; lit `ecran2`, `fenetres` ; écrit `pccmd` | Affiche le bureau, un écran, une fenêtre ou un flux configuré. |
| `scenes` | Scènes | `pc` | — | `scenes` ; échanges `pccmd`, `pcack`, `fenetres` | Enregistre, rappelle et gère des dispositions de fenêtres. |
| `video` | Vidéo | `pc` | — | `video` (lecture) | Lit le lien vidéo publié par le pont. |
| `deck` | Deck † | `pc` | — | `deck-ui` ; lit `pc`, `pchist`, `otp` ; échanges `pccmd`, `pcack` | Réunit actions Echo et PC, métriques, graphique et aperçu des codes reçus. |
| `compte` | Compte | `jour` | — | `compte` | Présente les échéances sous forme de comptes à rebours. |
| `courrier` | Courrier | `jour` | — | `mails` (lecture) | Affiche une liste de courriels récents et distingue ceux avec un code. |
| `tableau` | Galerie | `jour` | — | aucun ; appelle `/reset/` pour d’autres apps | Ouvre les cadres animés et les apps depuis une grille de vignettes. |
| `carte` | Afficher un site | `jour` | — | aucun | Affiche la page `/tv` du site configuré, relayée par le pont. |
| `cam` | cam | `jour` ‡ | — | aucun | Affiche le flux de la caméra et propose un instantané PNG. |
| `salles` | salles | `jour` ‡ | — | `conseil` (indirect, lecture) | Affiche les séances du Conseil autour de tables virtuelles. |
| `systeme` | Système | `jour` | Système | aucun | Affiche l’état de l’Echo et la latence du pont. |
| `pc` | PC (détail) | `jour` | Système | `pc` (lecture) | Détaille les métriques du PC et la fraîcheur des mesures. |
| `pixel` | Cadres † | `plaisir` | — | aucun | Enchaîne des scènes animées en pixel art. |
| `pokemon` | Pokémon | `plaisir` | Jeux | aucun | Lance Rouge Feu dans un émulateur GBA piloté par un agent automatique. |
| `iceberg` | Iceberg | `plaisir` | Jeux | `iceberg` | Jeu d’esquive sur la banquise, sous un pigeon. |
| `grimpeur` | Grimpeur | `plaisir` | Jeux | `grimpeur` | Ascension automatique avec prises, glissades et record de hauteur. |
| `bille` | Bille | `plaisir` | Jeux | `bille` | Machine à billes animée, avec score et interactions sur le mécanisme. |
| `rouen` | Rouen | `plaisir` | Mondes | `rouenlieu` (lecture), `rouenperf` (télémétrie) | Promenade 3D dans des rues issues de données OpenStreetMap. |
| `cristaux` | Cristaux | `plaisir` | Mondes | `cristaux` | Simule un jardin de cristal qui continue à pousser entre deux ouvertures. |
| `maree` | Marée | `plaisir` | Mondes | `maree` | Anime des méduses et du plancton dans un bassin interactif. |
| `orbite` | Orbite | `plaisir` | Mondes | `orbite` | Simule un système planétaire animé où les interactions font évoluer le score. |
| `fourmiliere` | Fourmilière | `plaisir` | Mondes | `fourmiliere` | Simule une colonie, ses récoltes, son couvain et son réseau de galeries. |
| `ronron` | Ronron | `plaisir` | Mondes | `ronron` | Met en scène un chat autonome, ses chasses et sa lignée. |
| `tamagotchi` | Tamagotchi | `plaisir` | Mondes | `tamagotchi` | Reproduit un compagnon virtuel à trois boutons et le passage du temps. |
| `vitrail` | Vitrail | `plaisir` | Ambiance | `vitrail` | Anime une rosace procédurale dont la palette et le motif se changent au toucher. |
| `societe` | Société | `plaisir` | Ambiance | `societe` (lecture) | Rejoue un débat publié par le serveur, avec humeurs et tension. |
| `veille` | Veille | `plaisir` | Plaisir | aucun | Affiche une pluie de glyphes sur plusieurs plans. |
| `affiche` | Affichage † | `masque` | — | aucun | Affiche à la demande une image ou une page transmise au lanceur. |
| `vitrine` | Vitrine † | `masque` | — | `vitrine` (file temporaire, lecture) | Affiche les lots de texte, de photos et de messages vocaux transmis par le pont. |

`launcher` est l’accueil et est exclu par le scanner. `societe-web` et `testcookie` n’ont pas d’`app.json`. Les manifestes de `cam` et `salles` ne déclarent que `fichier`, mais sont acceptés par le scanner : celui-ci fournit leur nom, leur icône et leur ordre par défaut. **Dans cet arbre, tous les manifestes pointent sur `index.html`** : les copies horodatées (`app-<n>.html`) sont produites par `deploie-app.sh` au moment du déploiement et ne sont pas versionnées. En service, `app.json` porte donc un nom de fichier différent, et le lanceur ne se rabat sur `index.html` que si `fichier` est absent ou vide — pas si le fichier indiqué renvoie une 404.

## Fiches — Piloter l’ordinateur (`pc`)

### Sans dossier

#### Agents — `agents`
- Affiche les sessions Hermes en cartes, avec leur état et une fenêtre temporelle réglable.
- Un tap sur une carte demande son activation sur le PC ; l’appui long sélectionne une carte pour les actions de groupe.
- Le panneau `+` règle quelles sessions restent en mode automatique, sont épinglées ou sont retirées de l’affichage.
- Le pont conserve ces choix dans `agents-affichage` via `/affichage` ; ils ne modifient pas les sessions. Les commandes PC utilisent `pccmd` et `pcack`.
- Les avatars sont des cubes en SVG animé dont les visages changent selon l’état ; la liste est relue toutes les 3 secondes.

#### Ordinateur — `pilote`
- Propose des actions pour rappeler la disposition de travail, réduire les fenêtres, verrouiller le PC, basculer le moniteur ou demander un aperçu.
- Les boutons tactiles du bandeau multimédia commandent les pistes, la lecture, le volume et le mode muet.
- Un sélecteur ouvre cinq palettes ; le thème est mémorisé localement sous `pilote-theme`, sans KV de préférence.
- Consulte `pc` et `pcsys`, dépose les ordres dans `pccmd` et surveille `pcack` pour restituer le résultat.
- La capture demandée à l’agent PC s’ouvre en surimpression et se ferme au toucher.

#### Dupliquer écran — `ecran2`
- Reproduit tout le bureau, un écran ou une fenêtre du PC à partir de captures successives.
- Le bandeau tactile choisit la source ; une liste permet de cibler une fenêtre et un mode alterne image entière et remplissage avec recadrage.
- Écrit la consigne d’activation et de source dans `miroir` ; la liste passe par `pccmd` et `fenetres`. Le cadrage est mémorisé localement (`plein`).
- Si `ecran2` contient une URL, la page bascule sur ce flux MJPEG à la place du miroir PC.
- En mode miroir, elle interroge `/capture/ts` et ne recharge l’image que lorsque l’horodatage change.

#### Scènes — `scenes`
- Enregistre une disposition Windows et la rappelle à la demande.
- Les commandes tactiles servent à sauvegarder sous un nom, appliquer, renommer, supprimer ou demander la liste des fenêtres.
- Les dispositions sont conservées dans `scenes` ; la page réécrit cette collection pour un renommage ou une suppression.
- La sauvegarde et le rappel passent par des ordres `pccmd`, avec retour dans `pcack` ; la liste des fenêtres arrive dans `fenetres`.
- L’interface compare l’identifiant de l’accusé de réception à celui de l’ordre envoyé avant d’afficher le résultat.

#### Vidéo — `video`
- Joue les liens YouTube et Twitch intégrables, ainsi que les médias directs confiés à l’élément vidéo HTML.
- La source vient du pont, notamment après réception d’un lien par le bot ; la page n’a pas de formulaire de saisie d’URL.
- Un tap tente d’activer le son lorsqu’une lecture a démarré sans lui.
- La page lit `video` (`url` et `ts`) toutes les 3 secondes ; elle n’y écrit pas et ne conserve pas de position de lecture.
- YouTube et Twitch utilisent une iframe ; pour YouTube, l’activation du son envoie une commande `postMessage` au lecteur.

#### Deck — `deck` (masquée)
- Combine un panneau d’actions Echo/PC, des métriques et un aperçu des codes reçus.
- Les tuiles tactiles lancent les actions ; les pastilles de l’en-tête sélectionnent un thème.
- Le thème est écrit dans `deck-ui` ; `pc`, `pchist` et `otp` sont des sources lues.
- Les actions Echo passent par `/deck/<action>` ; les actions PC utilisent `pccmd` et `pcack`.
- Le graphique CPU/RAM est dessiné en Canvas 2D et peut être alimenté par l’historique `pchist`.

## Fiches — Au quotidien (`jour`)

### Sans dossier

#### Compte — `compte`
- Affiche les échéances à venir, triées, avec le nombre de jours restants et une jauge quand une date de début est disponible.
- Un tap, l’une des deux flèches horizontales ou Espace passe à l’échéance suivante.
- Lit `dates` et `index` dans `compte` ; en l’absence de liste distante, la page utilise ses valeurs par défaut.
- Au changement de sélection, la page poste seulement `{ "index": … }` : ce POST remplace le document KV et ne conserve pas une liste `dates` fournie séparément dans la même clé.
- Le calcul travaille en jours calendaires, plutôt qu’en durées glissantes de 24 heures.

#### Courrier — `courrier`
- Liste les messages récents avec expéditeur, objet et ancienneté, sans ouvrir de boîte de réception interactive.
- Les messages munis d’un code sont distingués visuellement et le code est mis en évidence.
- Aucun contrôle tactile ni raccourci de navigation n’est défini ; l’écran se rafraîchit seul.
- La page lit `mails` toutes les 15 secondes et ne modifie ni cette clé ni la boîte.
- Les chaînes provenant du flux sont échappées avant leur insertion dans le HTML.

#### Galerie — `tableau`
- Présente des vignettes dans les sections Cadres, Jeux, Mondes vivants et Outils ; ce classement est distinct de celui du lanceur.
- Un tap ouvre un cadre avec `?scene=<id>` ou une app au chemin déclaré dans `fichier`, sinon `index.html`.
- Les tuiles dotées de ⟲ déclenchent une remise à zéro après confirmation en deux temps ; la galerie n’a pas de KV propre.
- Le bouton vise le nom KV égal à l’ID de la tuile, hors exclusions codées ; ce n’est pas une détection de la persistance réelle.
- Les deux listes sont chargées en parallèle avec `Promise.all`, puis rendues dans un ordre fixe ; une icône remplace chaque vignette manquante.

#### Afficher un site — `carte`
- Ouvre la page `/tv` du site configuré ; l’interface de saisie du code PIN appartient à la page relayée.
- Les interactions se font dans l’iframe ; une barre temporaire propose de recharger la page.
- À l’ouverture directe, le paramètre `k` donne accès au relais du pont ; il n’existe pas de champ de saisie d’une autre URL dans l’app.
- Aucune KV JSON : le pont maintient la session distante dans un fichier de cookies côté serveur.
- Le relais `/a/VOTRE_CLE/web/...` sert la page sous la même origine et réécrit les liens et redirections nécessaires.

#### cam — `cam` (nom et catégorie par défaut)
- Affiche le flux de caméra relayé par le pont dans une balise `<img>`.
- Au toucher, **Reconnecter** relance le flux et **Photo** demande le téléchargement d’un instantané PNG.
- La page indique l’état de connexion et espace automatiquement les nouvelles tentatives après un échec.
- Pas de KV : la photo est proposée au navigateur, pas enregistrée par la page dans le pont.
- Le PNG est produit en copiant une image du flux MJPEG dans un Canvas 2D hors écran.

#### salles — `salles` (nom et catégorie par défaut ; page « Le Conseil »)
- Affiche des séances sous forme de cartes, avec participants autour d’une table, étape et indicateur de tension selon les données reçues.
- Au toucher, `−` et `+` ajustent le nombre de séances affichées entre 1 et 6 ; **Agents** ouvre la page correspondante.
- Ce réglage n’est pas mémorisé ; la page repart avec deux séances demandées.
- La page lit `/conseil.json` toutes les 4 secondes ; cette route charge `conseil` côté pont. Aucun état de séance n’est écrit par la page.
- Chaque participant est représenté par un cube en SVG dont la lévitation et le visage sont animés en CSS.

### Dossier Système

#### Système — `systeme`
- Présente l’appareil, son temps de fonctionnement si l’information est disponible, la batterie et le temps de réponse du pont.
- La tuile de capture déclenche une capture de l’Echo au toucher ; la page affiche le résultat de la demande, pas l’image.
- Aucun état propre n’est sauvegardé en KV.
- Les requêtes utilisent les actions `statut` et `capture` du pont, sous `/deck/`.
- La page extrait les indications du texte de retour et mesure le délai aller-retour avec `performance.now()`.

#### PC (détail) — `pc`
- Affiche notamment processeur, mémoire, disques et températures quand ces valeurs sont fournies.
- C’est un écran de consultation ; aucun contrôle tactile ni clavier n’est défini pour piloter le PC.
- Lit `pc` sans le modifier ; l’agent de métriques est le producteur de cette clé.
- Une mesure manquante ou trop ancienne est signalée plutôt que présentée comme une valeur actuelle.
- Le flux est relu toutes les 5 secondes ; l’âge de la dernière mesure est réaffiché chaque seconde.

## Fiches — Pour le plaisir (`plaisir`)

### Sans dossier

#### Cadres — `pixel` (masquée)
- Joue des scènes animées en pixel art et les enchaîne automatiquement.
- Un tap tire une autre scène ; `?scene=<id>` fixe la scène initiale, pas les suivantes.
- Aucun état n’est conservé : scène, durée et transition restent en mémoire de la page.
- Le pont construit `liste.json` à partir des fichiers JavaScript du dossier `scenes/` ; la page les charge dynamiquement.
- Le moteur compose les scènes en Canvas 2D sur une grille interne de 320 × 160, avec transition par balayage.

### Dossier Jeux

#### Pokémon — `pokemon`
- Démarre Rouge Feu en mode GBA et superpose l’état et les décisions du contrôleur automatique.
- La page désactive la barre de commandes de l’émulateur ; elle ne définit pas de commandes tactiles ou clavier propres.
- Le contrôleur injecte des appuis simulés et alterne réflexes locaux et décisions obtenues du pont via `/ia`.
- Aucune sauvegarde de partie dans la KV n’est implémentée dans cette page.
- EmulatorJS charge le cœur GBA en WebAssembly et une ROM attendue dans `apps/pokemon/rom.gba`, absente de cet arbre source.

#### Iceberg — `iceberg`
- Il faut esquiver les projectiles du pigeon en déplaçant le personnage le long de la banquise.
- Au toucher, un tap lance ou relance la manche puis fixe la position cible ; le déplacement suit aussi le doigt maintenu.
- Au clavier, les flèches déplacent le personnage ; Espace ou Entrée lance ou relance la partie.
- `iceberg` conserve le meilleur score et son horodatage, pas la manche en cours.
- Le jeu est rendu en Canvas 2D ; le code essaie aussi la reconnaissance vocale ou un détecteur de luminosité à partir de la caméra si ces API sont accessibles.

#### Grimpeur — `grimpeur`
- Le grimpeur monte automatiquement ; une prise cassée provoque une glissade, pas une fin de partie.
- Un tap dans le tiers gauche ou droit force le prochain côté ; au milieu, il déclenche le cri qui fait apparaître une prise bonus.
- `grimpeur` conserve le record, la hauteur, le compteur de prises ratées, l’état de charge du cri et la graine.
- L’ascension s’effectue sur une tour procédurale : chaque prise dépend de la graine et de son indice.
- Le dessin adopte une esthétique 1 bit en Canvas 2D, sur une matrice logique de 160 × 80.

#### Bille — `bille`
- Les billes circulent automatiquement dans la machine ; leur parcours alimente le score.
- Au toucher, l’entonnoir ajoute une bille et enclenche un ralenti ; le moulin accélère et une bille touchée reçoit une impulsion.
- `bille` conserve le record, le score, le multiplicateur, le compteur de billes, la graine et un horodatage.
- L’app projette en Canvas 2D les éléments de décor et les billes, alors que le manifeste décrit une machine « 3D ».
- Le moteur rapproche le point touché des positions projetées des pièces et des billes pour choisir l’action.

### Dossier Mondes

#### Rouen — `rouen`
- La caméra parcourt automatiquement un décor issu d’OpenStreetMap ; la page peut afficher le nom de la rue en cours.
- Les boutons tactiles basculent entre promenade et vue aérienne, ou forcent le mode nuit.
- `?x=…&z=…&dir=…&h=…` fixe une caméra ; `?tour=1` lance une orbite, réglable avec `tourx`, `tourz`, `tourr`, `tourh`, `tours` et `tourp`.
- Ne sauvegarde pas la promenade : lit un cadrage récent dans `rouenlieu` et écrit ses mesures de rendu dans `rouenperf`.
- Le moteur est en WebGL maison, avec géométrie par tuiles et résolution interne adaptée à la cadence.

#### Cristaux — `cristaux`
- Simule la croissance d’un jardin avec des branches et des arches de cristal, y compris un rattrapage de l’absence au chargement.
- Un tap dans le sol sème un germe si la limite le permet ; un tap près d’une branche déclenche une pulsation.
- `cristaux` conserve la graine, les temps de simulation, les germes, les branches et les arches.
- La page peut reprendre ce monde à partir d’un instantané versionné plutôt que de générer un autre jardin.
- Le Canvas 2D dessine le monde tandis que la sauvegarde représente les branches et arches en tableaux numériques compacts.

#### Marée — `maree`
- Le plancton se déplace dans le bassin et nourrit les méduses ; la scène évolue sans intervention.
- Un tap dans l’eau crée une onde et déplace du plancton ; toucher une méduse peut la faire gonfler et libérer une nuée.
- Toucher la méduse corail augmente le multiplicateur lorsqu’elle est disponible.
- `maree` mémorise le record, le score, le multiplicateur, le nombre de méduses et la graine.
- Les halos et cloches sont composés en Canvas 2D à partir de sprites, sur une surface interne de 480 × 240.

#### Orbite — `orbite`
- Anime un système solaire où les planètes orbitent et évoluent pendant que le score progresse.
- Un tap sur une planète lui donne une impulsion ; dans le vide, il peut lancer une sonde.
- La comète est une cible fugace : la capter augmente le multiplicateur et donne des points.
- `orbite` conserve le record, le score, le multiplicateur, le nombre de planètes et la graine, pas la position instantanée des corps.
- Le Canvas 2D réutilise des particules et précompose les nébuleuses dans des canvas auxiliaires.

#### Fourmilière — `fourmiliere`
- La colonie récolte des miettes, élève son couvain et creuse des galeries.
- Le toucher dépose une miette en surface, accélère le creusement près d’une galerie ou encourage la ponte dans la salle royale selon les ressources.
- `fourmiliere` conserve population, réserves, galeries, salles, couvain, individus, graine et horodatage ; une copie locale peut prendre le relais.
- À l’ouverture, la simulation rejoue jusqu’à sept jours d’absence et peut résumer les changements.
- Le Canvas 2D travaille à 240 × 120 et réutilise des sprites préparés hors écran.

#### Ronron — `ronron`
- Le chat chasse, joue et se repose de manière autonome ; la progression donne accès à des chatons.
- Au toucher, il est possible de caresser ou de réveiller le chat, de lancer la balle, de prendre la cible dorée ou de choisir un chaton proposé.
- `ronron` conserve notamment le génome, la génération, la lignée, les scores, le multiplicateur et les statistiques.
- La cible dorée augmente le multiplicateur ; la caresse améliore temporairement le rendement.
- Le moteur projette des volumes et les zones tactiles dans un Canvas 2D, sans contexte WebGL.

#### Tamagotchi — `tamagotchi`
- Suit un compagnon virtuel depuis l’œuf, avec besoins, soins et vieillissement, en rejouant le temps écoulé à l’ouverture.
- Au toucher, A fait défiler, B sélectionne ou agit, C annule ; après la mort, un appui long permet de repartir avec un œuf.
- Un bouton ou un double tap sur la coque bascule entre les rendus fidèle et HD.
- `tamagotchi` conserve l’état du compagnon ; la page possède aussi une copie locale et garde la préférence de rendu dans `tamagotchi_rendu`.
- Le rendu Canvas 2D conserve la grille LCD logique de 32 × 16 dans les deux modes.

### Dossier Ambiance

#### Vitrail — `vitrail`
- Affiche une rosace colorée dont les couches tournent et changent d’échelle.
- Un tap change de palette ; un appui long génère un autre motif et avance aussi la palette.
- `vitrail` conserve l’indice de palette et la graine du motif, pas la phase de rotation.
- Le motif est reconstruit quand la palette ou la graine change, puis réutilisé à chaque image.
- La rosace est préparée hors écran et recomposée dans le Canvas 2D avec des couches additives.

#### Société — `societe`
- Rejoue une conversation publiée par le serveur, sous forme de personnages, bulles, humeurs et jauge de tension.
- L’affichage est autonome ; la page ne propose ni commande tactile ou clavier ni appel direct à un modèle.
- Lit `societe` toutes les 2 secondes ; n’écrit ni les répliques ni la position de lecture en KV.
- Un nouvel horodatage relance la lecture au début ; les répliques ajoutées au même ensemble poursuivent le défilement.
- Les bulles sont affichées à cadence variable, séparément de la cadence de rafraîchissement du flux.

### Dossier Plaisir

#### Veille — `veille`
- Anime une pluie de glyphes sur plusieurs plans, sans contrôle nécessaire pour démarrer.
- Un tap dans le coin supérieur droit ouvre temporairement un panneau de mesures de rendu.
- Aucun état n’est enregistré, ni en KV ni dans le stockage local.
- Le Canvas 2D réutilise des glyphes prérendus et un fond mis en cache en mémoire.
- La boucle `requestAnimationFrame` s’interrompt lorsque la page est masquée et reprend à son retour.

## Fiches — Modes internes (`masque`)

### Sans dossier

#### Affichage — `affiche` (masquée)
- Affiche une image ou une page demandée par le pont, par exemple à partir d’un envoi au bot.
- L’URL se transmet par `?u=<URL encodée>` ; la page n’a pas de contrôle propre hors interactions de la page intégrée.
- Le lanceur consulte `/apps/etat.json` et fournit ce paramètre lorsqu’une nouvelle demande d’affichage arrive.
- Aucun état KV : la demande d’ouverture est tenue en mémoire par le pont.
- Le type d’affichage est choisi d’après l’extension : image dans `<img>`, sinon iframe avec `referrerpolicy="no-referrer"`.

#### Vitrine — `vitrine` (masquée)
- Affiche temporairement des envois issus du canal du bot : texte, photos, diaporama ou message vocal.
- Le bouton de lecture lance le vocal ; toucher ailleurs ferme la vitrine. Un indicateur montre le temps restant du lot.
- Lit `vitrine`, une file temporaire publiée par le pont ; ne conserve pas d’historique propre.
- Signale son ouverture et sa fin aux routes `/vitrine/vu` et `/vitrine/fin`, sous le préfixe d’agent.
- Les photos sont chargées dans des couches alternées pour assurer la transition du diaporama.

## Ajouter une application

1. Créer `apps/<id>/` et y déposer un `index.html` autonome avec ses éventuelles ressources. L’identifiant est le nom du dossier ; le scanner le prend comme `id` si celui-ci n’est pas déclaré.
2. Créer `app.json` en UTF-8. Squelette d’une tuile visible (choisir un `ordre` encore libre) :

   ```json
   {
     "nom": "Exemple",
     "ico": "▫️",
     "desc": "Description courte de l’application",
     "ordre": 100,
     "cat": "jour",
     "dossier": "",
     "cache": false
   }
   ```

3. Utiliser une catégorie `pc`, `jour` ou `plaisir`. `dossier` vide ou absent laisse la tuile au premier niveau, sinon il regroupe les tuiles du même nom dans la catégorie. `cache: true` masque la tuile dans le lanceur, sans retirer le dossier ni l’entrée du manifeste ; la Galerie applique sa propre liste d’exclusions.
4. Attribuer un `ordre` entier, positif et unique. Le pont trie par ordre puis par nom ; le code du lanceur utilise `a.ordre || 99`, donc `0` y est traité comme `99`. Le dépôt comporte déjà un doublon à `21` (`iceberg`, `vitrine`) : ne pas reproduire ce cas.
5. Pour ajouter une commande Telegram directe, ajouter l’ID au tuple `if cmd in (...)` de `construire()` dans `bridge.py`, celui qui renvoie `APP:`. Le scan automatique n’enregistre pas la commande du bot ; ne pas confondre ce tuple avec `/app`, qui vise les paquets Android.
6. Prévoir le plein écran et la zone du bouton ⌂ en bas à droite. Base CSS pour une app Canvas :

   ```css
   html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
   canvas { display: block; width: 100vw; height: 100vh; touch-action: none; }
   ```

7. Lire le paramètre `k` fourni par le lanceur et former les chemins vers le pont depuis le préfixe qui précède `/apps/`. Exemple d’ouverture directe : `https://votre-domaine.example/apps/exemple/index.html?k=VOTRE_CLE`. Sans `k`, une app dépendante du pont peut afficher un état vide trompeur.
8. Depuis la racine du projet, publier avec `bash publier-app.sh exemple` : le script copie `index.html` vers `app-<crc>.html`, renseigne `fichier` dans le manifeste et conserve les versions précédentes. L’autre script du dépôt, `./deploie-app.sh exemple`, utilise un nom dérivé de l’horodatage et élague les copies anciennes par date de modification. Le champ `fichier` est donc renseigné par le script, pas requis dans le squelette initial.
9. Contrôler que le nouveau fichier indiqué par `fichier` est servi, recharger l’accueil et rouvrir la tuile. Le lanceur ajoute `&t=…` à l’URL des tuiles, mais ce paramètre ne suffit pas à invalider le cache du WebView ; changer le chemin est nécessaire. Vérifier le plein écran et les gestes sur l’Echo, notamment pour l’animation et le WebGL.

**Pièges de publication.** Déposer directement dans `apps/` expose déjà le manifeste au prochain scan : préparer les essais en dehors de ce dossier. Ne pas traiter `launcher` comme une app ordinaire : son URL d’accueil peut pointer sur un fichier fixe, qu’il faut conserver et synchroniser avec `index.html`. Une demande à distance passe par `POST /a/VOTRE_CLE/app/<id>` (état mémoire consulté par le lanceur), jamais par `kv/etat`. Cette branche du lanceur utilise `e.fichier` s’il est fourni dans l’état, sinon `index.html` ; elle ne relit pas le manifeste pour choisir la version. Vérifier par la tuile le fichier réellement publié.

## État persistant

Le pont stocke une valeur JSON par nom dans `kv/<nom>.json`. Le nom de stockage est distinct de la clé d’accès `VOTRE_CLE` : il suit `^[a-z0-9_-]{1,40}$`. `GET /a/VOTRE_CLE/kv/<nom>` renvoie le JSON brut, ou `{}` si le fichier n’existe pas. `POST` valide le JSON, accepte jusqu’à 200 000 caractères après décodage UTF-8 et **remplace** la valeur entière ; un corps vide équivaut à `{}`. Un nom ou un JSON invalide donne une 400, une taille excessive une 413, et une clé d’accès invalide une 404.

Pour le POST KV, le pont écrit dans `kv/<nom>.json.tmp`, puis remplace atomiquement le fichier cible avec `os.replace`. Ce mécanisme n’est ni une fusion ni une transaction entre plusieurs clés. Exemple sur une clé de démonstration (ne pas utiliser une clé d’app en service pour tester) :

```sh
curl -fsS -X POST -H 'Content-Type: application/json' --data-binary '{"score":42}' \
  'https://votre-domaine.example/a/VOTRE_CLE/kv/exemple'
curl -fsS 'https://votre-domaine.example/a/VOTRE_CLE/kv/exemple'
```

### Remise à zéro

- `POST /a/VOTRE_CLE/reset/<nom>` écrit `{}` dans le fichier, sans le supprimer. Ce chemin écrit directement, contrairement au POST KV atomique.
- `POST /a/VOTRE_CLE/reset/tout` vide tous les `.json` à la racine de `kv/` sauf `veillepc.json` ; il ne se limite pas aux sauvegardes des jeux. La réponse indique les noms traités dans `remis`.
- Dans la Galerie, ⟲ demande confirmation avant d’appeler la route. Le nom visé est l’ID de l’app, ce qui ne couvre pas les clés qui portent un autre nom ni les réglages locaux.
- Fermer l’app avant de vider sa KV : une app encore ouverte peut réécrire son état. Avec Tamagotchi ou Fourmilière, une copie dans `localStorage` peut également réintroduire l’état ; une remise à zéro du pont ne l’efface pas.

### Clés repérées dans les sources

| Usage | Noms KV | Données |
| --- | --- | --- |
| Jeux et mondes | `bille`, `cristaux`, `fourmiliere`, `grimpeur`, `iceberg`, `maree`, `orbite`, `ronron`, `tamagotchi` | Scores, records, instantanés ou paramètres de simulation selon l’app. |
| Préférences et dispositions | `agents-affichage`, `compte`, `deck-ui`, `scenes`, `vitrail` | Visibilité des cartes, position/liste d’échéances, thème, dispositions et composition de la rosace. |
| Liaison avec le PC | `pc`, `pchist`, `pcsys`, `pccmd`, `pcack`, `fenetres`, `miroir`, `ecran2` | Métriques, historique, état système, ordres, résultats, liste de fenêtres et réglages du miroir ou du flux. |
| Flux reçus | `conseil`, `mails`, `otp`, `societe`, `video`, `vitrine` | Séances, messages, codes, répliques, source vidéo et file de vitrine ; les fiches précisent les lecteurs. |
| Position et diagnostic de Rouen | `rouenlieu`, `rouenperf` | Cadrage fourni par le pont et mesures de rendu remontées par l’app. |
| Fonctions d’accueil et de veille | `notifs`, `pro-sessions`, `ecran_auto`, `veillepc` | Notifications de l’accueil, sessions reçues par le pont et réglages de veille présents dans le code. |

Les noms ci-dessus sont des identifiants de stockage, non des valeurs lues en service. Les cookies du site relayé, les captures JPEG du PC, les préférences dans `localStorage` et les demandes d’affichage en mémoire ne sont pas des valeurs KV JSON.
