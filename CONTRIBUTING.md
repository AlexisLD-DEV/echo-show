# Contribuer

Merci de l'intérêt. Ce projet est un objet personnel, publié parce qu'il peut servir d'exemple : un pont HTTP minimal, un kiosque Android sans root, et une trentaine de pages autonomes. Les contributions sont bienvenues si elles respectent les contraintes ci-dessous.

## Avant d'ouvrir une demande

1. **Chercher dans les documents.** `docs/depannage.md` couvre les pannes réelles ; `docs/protocole-http.md` décrit chaque route et ses pièges.
2. **Reproduire le problème** avec les commandes du document concerné, et noter le code de retour HTTP en plus du message affiché.
3. **Ouvrir une issue** avec le contexte : version de Python, version d'Android, sortie exacte, et ce qui était attendu.

## Règles de code

| Sujet | Règle |
|---|---|
| Dépendances | **aucune** côté pont : bibliothèque standard uniquement. Une dépendance ajoutée est un refus. |
| Style Python | 4 espaces, lignes ≤ 100 caractères, `snake_case`, docstrings en français |
| JavaScript | pas de framework, pas de build, `var`/`const` selon le fichier existant |
| PowerShell | **ASCII pur** (Windows PowerShell 5.1 lit l'UTF-8 sans BOM de façon aléatoire), compatible 5.1 (pas de `? :`, ni `??`, ni `&&`) |
| Commentaires | expliquer **pourquoi**, pas ce que le code fait ; une ligne de contexte vaut mieux qu'un paragraphe |
| Messages de commit | à l'infinitif, en français, atomiques (`Pont : corrige la route POST des actions`) |

### Interdits

- Une valeur secrète en clair, même en commentaire, même fictive.
- Une adresse IP publique, un nom d'hôte d'infrastructure ou un chemin absolu personnel dans du code versionné.
- Un `except:` nu, un `eval`, une exécution de commande construite depuis une entrée HTTP.
- Un fichier de données réel (`kv/`, `media/`, journaux) dans une demande de fusion.

## Vérifier avant de proposer

```bash
python3 -m py_compile bridge.py agent-pc.py resoudre-adb.py societe.py
python3 -c "import ast;ast.parse(open('bridge.py').read())"
sh scripts/smoke-pont.sh          # frappe toutes les routes du pont
node --check apps/<app>/index.html  # non : extraire le <script> et le passer à node --check
```

`scripts/smoke-pont.sh` est le contrôle le plus utile : il signale toute réponse dont le corps contient `err`, ce qui attrape une variable supprimée par un patch — un cas que `ast.parse` ne voit pas.

## Ajouter une application

Voir `docs/applications.md`, section « Ajouter une application ». En résumé : un dossier, un `app.json`, un `index.html`, un `ordre` unique, et l'ajout du nom dans le tuple de commandes du bot. Publier ensuite avec `deploie-app.sh`, jamais en éditant `index.html` seul.

## Sécurité

Ne jamais ouvrir d'issue publique pour une faille : voir [SECURITY.md](SECURITY.md).
