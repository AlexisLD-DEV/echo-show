# Journal des versions

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le projet adhère au [versionnage sémantique](https://semver.org/lang/fr/).

## [1.0.0] — 2026-12-01

Première version publique. Le projet existait comme installation personnelle ; cette version en publie le code, la documentation et la vitrine.

### Ajouté

- **Pont HTTP** (`bridge.py`, bibliothèque standard seule) : pages, actions, base clé-valeur, relais, surveillance d'écran.
- **Launcher** à sections et dossiers, tuiles de taille fixe, état du PC en en-tête.
- **32 applications** : Agents, Ordinateur, Dupliquer écran, Scènes, Vidéo, Compte, Courrier, Galerie, Afficher un site, Système, PC, Pokémon, Iceberg, Grimpeur, Bille, Rouen, Cristaux, Marée, Orbite, Fourmilière, Ronron, Tamagotchi, Vitrail, Société, Veille, Cadres, Affichage, Deck, Vitrine…
- **Application Agents** : une carte par session, un visage et une couleur par état, grilles de 1 à 9.
- **Promenade 3D de Rouen** : géométrie extraite d'OpenStreetMap, rendu WebGL maison, caméra pilotable par URL.
- **Pilotage du PC** : métriques toutes les 10 s, fenêtres, volume, verrouillage, écran, capture aller-retour.
- **Documentation** : architecture, protocole HTTP, catalogue des applications, kiosque, installation, sécurité, dépannage.
- **Contrôle de fumée** (`scripts/smoke-pont.sh`) : frappe toutes les routes et détecte les corps contenant `err`.

### Notes de conception publiées avec cette version

- Le cache du WebView ignore la query string : la publication d'une application change le nom de fichier.
- Le contenu généré par un modèle est calculé côté serveur, jamais depuis la page.
- Un jeton séparé pour les métriques du PC, sans droit d'exécution.
- Les fichiers `app-<horodatage>.html` ne sont pas versionnés : ils sont produits par `deploie-app.sh`.

[1.0.0]: https://github.com/AlexisLD-DEV/echo-show/releases/tag/v1.0.0
