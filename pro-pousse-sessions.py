#!/usr/bin/env python3
"""Pousse l'etat des sessions Hermes vers l'Echo Show.

A lancer sur le serveur Pro : python3 pro-pousse-sessions.py
Boucle toutes les 10 s, sans dependance externe.
"""
import glob
import json
import os
import re
import time
import urllib.request

CIBLE = "https://votre-domaine.example/echo-VOTRE_CLE/pro/__JETON__"
DOSSIERS = ["/opt/echo-show/.hermes/webui/sessions",
            os.path.expanduser("~/.hermes/webui/sessions")]


def dossier():
    for d in DOSSIERS:
        if os.path.isdir(os.path.join(d, "_turn_journal")):
            return d
    return None


def est_systeme(t):
    t = str(t or "")[:120]
    return (t.startswith("[IMPORTANT") or t.startswith("[OUT-OF-BAND")
            or "Background process" in t or t.startswith("[SYSTEM"))


def phrase(t, maxi=130):
    t = str(t or "")
    t = re.sub(r"```.*?```", " ", t, flags=re.S)
    t = re.sub(r"[`*_#>|]+", "", t)
    t = re.sub(r"\s+", " ", t).strip()
    for morceau in re.split(r"(?<=[.!?])\s+", t):
        if len(morceau) >= 25:
            return morceau[:maxi]
    return t[:maxi]


def propre(t, maxi=200):
    t = re.sub(r"```.*?```", " ", str(t or ""), flags=re.S)
    t = re.sub(r"[`*_#>]+", "", t)
    return re.sub(r"\s+", " ", t).strip()[:maxi]


def dernier_texte(d, sid):
    """Dernier message de l'agent : le pont y cherche le ✅ ou une attente d'agent."""
    try:
        with open(os.path.join(d, sid + ".json"), encoding="utf-8") as fh:
            dd = json.load(fh)
    except Exception:
        return ""
    msgs = dd.get("messages") if isinstance(dd, dict) else dd
    for m in reversed(msgs or []):
        c = m.get("content")
        if m.get("role") == "assistant" and isinstance(c, str) and c.strip():
            return c[:1200]
    return ""


def echanges(d, sid):
    try:
        with open(os.path.join(d, sid + ".json"), encoding="utf-8") as fh:
            dd = json.load(fh)
    except Exception:
        return "", ""
    msgs = dd.get("messages") if isinstance(dd, dict) else dd
    moi = toi = ""
    for m in reversed(msgs or []):
        c = m.get("content")
        if not isinstance(c, str) or len(c.strip()) < 25 or est_systeme(c):
            continue
        if not toi and m.get("role") == "assistant":
            toi = phrase(c)
        if not moi and m.get("role") == "user":
            moi = phrase(c)
        if moi and toi:
            break
    return moi, toi


def collecte():
    d = dossier()
    if not d:
        return []
    titres = {}
    try:
        with open(os.path.join(d, "_index.json"), encoding="utf-8") as fh:
            for s in json.load(fh):
                titres[s.get("session_id")] = (s.get("title") or "").replace("Pro \u00b7 ", "")
    except Exception:
        pass
    recents = {}
    for f in glob.glob(os.path.join(d, "_turn_journal", "*.jsonl")):
        sid = os.path.basename(f).split("~")[0]
        try:
            m = os.path.getmtime(f)
        except OSError:
            continue
        if sid not in recents or m > recents[sid][0]:
            recents[sid] = (m, f)
    out = []
    for sid, (m, f) in recents.items():
        age = int(time.time() - m)
        if age > 43200:
            continue
        dernier = None
        try:
            with open(f, errors="replace") as fh:
                for ligne in fh:
                    ligne = ligne.strip()
                    if not ligne:
                        continue
                    try:
                        dernier = json.loads(ligne)
                    except Exception:
                        pass
        except OSError:
            continue
        ev = (dernier or {}).get("event", "")
        if ev in ("interrupted", "error"):
            etat = "erreur"
        elif age > 7200:
            etat = "inactif"
        elif age < 150 and ev in ("submitted", "worker_started", "assistant_started"):
            etat = "travail"
        else:
            etat = "pret"
        moi, toi = echanges(d, sid)
        out.append({"id": sid, "titre": titres.get(sid) or sid[:6], "age": age,
                    "etat": etat, "ev": ev, "fin": dernier_texte(d, sid),
                    "moi": moi, "toi": toi})
    out.sort(key=lambda a: a["age"])
    return out[:6]


def pousse():
    corps = json.dumps({"sessions": collecte()}).encode("utf-8")
    # Cloudflare devant le domaine renvoie 403 aux User-Agent de bibliotheque :
    # sans cet en-tete le push echoue en silence (mesure : curl 200, urllib 403).
    req = urllib.request.Request(CIBLE, data=corps, headers={
        "Content-Type": "application/json",
        "User-Agent": ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                       "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"),
    })
    urllib.request.urlopen(req, timeout=10).read()


JOURNAL = "/opt/echo-show/work/pro-pousse.log"


def note(txt):
    ligne = time.strftime("%H:%M:%S") + "  " + txt
    print(ligne, flush=True)
    try:
        with open(JOURNAL, "a", encoding="utf-8") as fh:
            fh.write(ligne + "\n")
    except Exception:
        pass


if __name__ == "__main__":
    d = dossier()
    note("demarrage - dossier %s - %d sessions vues" % (d or "INTROUVABLE", len(collecte())))
    while True:
        try:
            pousse()
        except Exception as exc:
            note("echec envoi: %s" % exc)
        time.sleep(10)
