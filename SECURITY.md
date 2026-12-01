# Sécurité

## Signaler une vulnérabilité

N'ouvre **pas** d'issue publique pour une faille de sécurité.

Écris à `securite@seinedev.fr` avec :

- la version ou le commit concerné,
- les étapes de reproduction,
- l'impact estimé,
- si tu le souhaites, une proposition de correctif.

Réponse attendue sous 72 heures ouvrées. Une fois le correctif publié, la personne qui a signalé est créditée dans le `CHANGELOG` si elle le souhaite.

## Périmètre

Ce dépôt contient un pont HTTP, un agent d'appareil, un launcher et des applications. Les éléments suivants ne sont **pas** dans le dépôt et ne seront jamais fournis :

| Élément | Pourquoi |
|---|---|
| `.env`, `.env.ia`, `.env.societe` | jetons de bot, clés d'agent, clés de fournisseurs |
| `kv/` | contient l'état réel de l'appareil, y compris des données personnelles |
| `media/` | photos reçues par le bot |
| certificats, clés WireGuard, clés SSH | matériel d'infrastructure |

Si tu trouves un secret dans l'arbre **ou dans l'historique**, considère-le comme compromis, signale-le et fais-le révoquer — ne te contente pas de le supprimer du dernier commit.

## Modèle d'accès, en une page

1. **Le pont n'écoute que sur `127.0.0.1`.** Il n'est jamais exposé directement.
2. **Le reverse proxy expose un préfixe secret** (`/echo-<clé>/`) en HTTPS. Ce segment est un secret de chemin : quiconque le connaît peut atteindre le pont.
3. **Le pont compare ce segment à `EB_KEY`** et normalise le chemin avant de router. Une clé absente ou fausse doit répondre `404` — jamais `200` avec un corps vide, qui ferait croire à une absence de données.
4. **Quelques routes exigent en plus `?k=<clé>`** : celles qui exposent des titres de sessions ou des noms de fichiers, parce qu'elles peuvent être atteintes par une page dérivée ou un référent.
5. **Les routes d'action (`POST`)** sont une liste fermée. Il n'existe aucun point d'entrée qui exécute une commande arbitraire fournie par un client HTTP : les boutons passent par un dictionnaire figé (`ACTIONS`).

### Ce qu'une clé d'agent permet

Une clé d'agent donne le droit d'**exécuter des commandes sur l'appareil**, de **capturer l'écran** et de **redémarrer le kiosque**. Elle ne doit donc jamais être installée sur un appareil tiers (PC, téléphone, script distribué).

C'est exactement pour cette raison que le PC publie ses métriques avec un **jeton séparé** (`METRIQUES_TOKEN`), traité avant le routeur principal et limité à deux routes : écrire `kv/pc.json`, et télécharger un script de collecte. Ce jeton ne permet ni exécution, ni capture, ni lecture.

## Bonnes pratiques appliquées

- **Aucune valeur secrète dans le code.** Les scripts lisent leur configuration dans l'environnement ou dans `.env`, et les gabarits livrés contiennent des marqueurs, jamais des valeurs.
- **Un marqueur ne doit apparaître qu'à un seul endroit d'un gabarit.** La substitution étant globale, un garde-fou écrit `$Jeton -eq '<A REMPLACER>'` devient, après injection, une comparaison avec le vrai jeton — donc toujours vraie. Les contrôles portent sur une propriété (`$Jeton.Length -lt 16`), jamais sur la valeur.
- **Écriture atomique** de la base clé-valeur : fichier `.tmp` puis `os.replace`, pour qu'une coupure ne laisse pas un JSON tronqué.
- **Validation systématique** des entrées : nom de clé restreint à `^[a-z0-9_-]{1,40}$`, taille plafonnée, JSON vérifié avant écriture.
- **Aucune remontée de trace technique** vers un client : les erreurs sont journalisées côté serveur, le client reçoit un code et un message court.

## Ce que ce dépôt n'essaie pas d'être

Ce n'est pas un produit multi-utilisateur. Il n'y a pas de comptes, pas de rôles, pas de séparation des données. Le modèle de sécurité repose sur **un réseau privé, un préfixe secret et une liste d'actions fermée**. Si tu déploies ce projet, ajoute une authentification devant le proxy avant de l'exposer à Internet.
