#!/usr/bin/env python3
"""Pousse les seances du Conseil vers l'ecran Echo.

Tourne sur le VPS Pro. Cherche les fichiers de seance ecrits par le Conseil,
les normalise et les envoie au pont de l'Echo. Aucune dependance externe.

    python3 pro-pousse-conseil.py --une-fois   # un envoi et sort
    python3 pro-pousse-conseil.py              # boucle toutes les 60 s
"""
import glob
import json
import os
import sys
import time
import urllib.request

CIBLE = "https://votre-domaine.example/echo-VOTRE_CLE/conseil/__JETON__"
MAXI = 12
AGE_MAX = 48 * 3600

# Dossiers ou le Conseil peut ecrire ses seances (le premier qui contient gagne).
PISTES = [
    "kv/seances", "kv/sessions", "kv/conseil", "kv/debats",
    "data/seances", "seances", "sessions",
]
IGNORE = {".git", "node_modules", "venv", ".venv", "__pycache__", ".cache",
          "site-packages", "dist", "build"}


def dossiers(racine):
    """Parcourt la racine en descendant au plus 3 niveaux, sans les gros arbres."""
    base = racine.rstrip("/").count("/")
    for chemin, sous, _ in os.walk(racine):
        if chemin.count("/") - base >= 3:
            sous[:] = []
            continue
        sous[:] = [d for d in sous if d not in IGNORE and not d.startswith(".")]
        yield chemin


def candidats(racine):
    """Fichiers JSON recents qui ressemblent a une seance (un champ 'sieges')."""
    vus, out = set(), []
    for dossier in dossiers(racine):
        for f in glob.glob(os.path.join(dossier, "*.json")):
            try:
                m = os.path.getmtime(f)
            except OSError:
                continue
            if time.time() - m > AGE_MAX or f in vus:
                continue
            vus.add(f)
            try:
                with open(f, encoding="utf-8") as fh:
                    d = json.load(fh)
            except Exception:  # noqa: BLE001
                continue
            if isinstance(d, dict) and isinstance(d.get("sieges"), list) and d["sieges"]:
                # Ne garder que Le Conseil : ses sieges portent un role metier.
                # Les debats classiques n'ont que role_id (+ fournisseur, modele).
                metier = any(_role_brut(g) for g in d["sieges"] if isinstance(g, dict))
                if metier:
                    out.append((m, f, d))
    out.sort(key=lambda x: -x[0])
    return out


def _role_brut(siege):
    """Vrai si le siege porte un role metier ecrit (signature du Conseil)."""
    for k in ("role", "role_libelle", "libelle", "rubrique", "metier", "specialite"):
        v = siege.get(k)
        if isinstance(v, str) and v.strip():
            return True
    return False


def role_de(siege):
    for k in ("role", "role_libelle", "libelle", "rubrique", "metier", "specialite"):
        v = siege.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip().upper()[:14]
    rid = siege.get("role_id") or ""
    return str(rid).upper()[:14]


def nom_de(siege):
    for k in ("nom", "persona", "name", "prenom", "avatar"):
        v = siege.get(k)
        if isinstance(v, str) and v.strip():
            return v.strip()[:18]
    rid = siege.get("role_id") or ""
    return str(rid).capitalize()[:18]


def normalise(m, f, d):
    repl = d.get("repliques")
    if repl is None:
        repl = d.get("messages")
    if isinstance(repl, int):
        nb = repl
    elif isinstance(repl, list):
        nb = len(repl)
    else:
        nb = 0
    sieges = [{"role": role_de(s), "nom": nom_de(s)}
              for s in (d.get("sieges") or []) if isinstance(s, dict)][:10]
    statut = d.get("statut") or ""
    if not statut:
        statut = "Terminé" if d.get("fin") else "En cours"
    statut = {"termine": "Terminé", "en_cours": "En cours", "arrete": "Arrêté",
              "erreur": "Arrêté", "echec": "Arrêté"}.get(statut, statut)
    etape = ""
    for k in ("etape", "etape_projet", "phase", "cadre"):
        v = d.get(k)
        if isinstance(v, str) and v.strip():
            etape = v.strip()[:28]
            break
    return {
        "id": str(d.get("id") or os.path.basename(f)[:-5])[:64],
        "sujet": str(d.get("sujet") or d.get("titre") or d.get("question") or "Sans titre")[:140],
        "etape": etape,
        "statut": statut[:14],
        "sieges": sieges,
        "repliques": nb,
        "tension": int(d.get("tension") or 0),
        "age": max(0, int(time.time() - m)),
    }


def envoie(seances):
    corps = json.dumps({"seances": seances}).encode("utf-8")
    req = urllib.request.Request(CIBLE, data=corps, method="POST",
                                 headers={"Content-Type": "application/json",
                                          "User-Agent": "conseil-push/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode("utf-8", "replace")


def tour(racine):
    trouves = candidats(racine)
    if not trouves:
        print("aucune seance trouvee sous " + racine)
        return 0
    seances = [normalise(m, f, d) for m, f, d in trouves[:MAXI]]
    print("envoi de " + str(len(seances)) + " seances -> " + envoie(seances))
    for s in seances[:3]:
        print("  " + s["statut"].ljust(10) + " | " + s["sujet"][:52] +
              " | " + ", ".join(g["nom"] for g in s["sieges"]))
    return len(seances)


def main():
    racine = os.path.expanduser("~")
    for a in sys.argv[1:]:
        if a.startswith("--racine="):
            racine = os.path.expanduser(a.split("=", 1)[1])
    une = "--une-fois" in sys.argv
    while True:
        try:
            tour(racine)
        except Exception as e:  # noqa: BLE001
            print("echec: " + str(e))
        if une:
            return
        time.sleep(60)


if __name__ == "__main__":
    main()
