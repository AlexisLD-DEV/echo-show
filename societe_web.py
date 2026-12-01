"""La Société, interface de bureau locale."""
import json
import re
import threading
import time
import unicodedata
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import societe

ROOT = Path(__file__).resolve().parent
APP = ROOT / "apps/societe-web"
STORE = ROOT / "kv/debats"
CAT = json.loads((APP / "catalogue.json").read_text())
ROLES = {r["id"]: r for r in CAT["roles"]}
MODELS = {(m["fournisseur"], m["modele"]) for m in CAT["modeles"]}
LOCK = threading.RLock()
ACTIVE = {}


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def save(d):
    path = STORE / (d["id"] + ".json")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False), encoding="utf8")
    tmp.replace(path)


def read(key):
    return json.loads((STORE / (key + ".json")).read_text())


def finish(d, status, **fields):
    d.update(statut=status, fin=now(), **fields)
    save(d)


def debate(d, stop):
    replies = d["repliques"]
    misses = 0
    turn = 0
    try:
        while len(replies) < 20 and not stop.is_set():
            start = time.monotonic()
            seat = d["sieges"][turn % len(d["sieges"])]
            turn += 1
            role = ROLES[seat["role_id"]]
            person = {**role, **seat}
            context = [(r["q"], r["t"]) for r in replies[-6:]]
            answer, tension, provider = societe.repondre(person, d["sujet"], context)
            if not answer and (seat["fournisseur"] == societe.SECOURS[0]
                               and seat["modele"] != societe.SECOURS[1] and not stop.is_set()):
                person.update(zip(("fournisseur", "modele"), societe.SECOURS))
                answer, tension, provider = societe.repondre(person, d["sujet"], context)
            with LOCK:
                if stop.is_set():
                    return
                if answer:
                    misses = 0
                    if tension is not None:
                        d["tension"] = round(.6 * d["tension"] + .4 * tension)
                    model = person["modele"] if provider == person["fournisseur"] else societe.SECOURS[1]
                    replies.append(dict(q=role["nom"], t=answer, role_id=role["id"],
                                        fournisseur=provider, modele=model, tension=d["tension"]))
                    save(d)
                else:
                    misses += 1
                    if misses >= len(d["sieges"]):
                        finish(d, "arrete", erreur="Aucun modèle de la table ne répond.")
                        return
            if answer and (len(replies) == 20 or
                           (len(replies) >= 12 and societe.sujet_epuise(d["sujet"], replies))):
                break
            stop.wait(max(0, 3 - (time.monotonic() - start)))
        if not stop.is_set():
            conclusion = societe.conclure(d["sujet"], replies)
            with LOCK:
                if not stop.is_set():
                    finish(d, "termine", conclusion=conclusion,
                           erreur="" if conclusion else "La synthèse est indisponible.")
    except Exception:
        with LOCK:
            if not stop.is_set():
                finish(d, "arrete", erreur="Le débat a été interrompu par une erreur.")
    finally:
        with LOCK:
            ACTIVE.pop(d["id"], None)


def create(body):
    if not isinstance(body, dict):
        raise ValueError("Objet JSON attendu.")
    topic, seats = body.get("sujet"), body.get("sieges")
    if not isinstance(topic, str) or not 1 <= len(topic.strip()) <= 1000:
        raise ValueError("Saisissez un sujet de 1 à 1 000 caractères.")
    if not isinstance(seats, list) or not 2 <= len(seats) <= 6:
        raise ValueError("Choisissez entre deux et six sièges.")
    clean = []
    for s in seats:
        if not isinstance(s, dict) or not all(isinstance(s.get(k), str) for k in
                                              ("role_id", "fournisseur", "modele")):
            raise ValueError("Siège invalide.")
        if s["role_id"] not in ROLES or (s["fournisseur"], s["modele"]) not in MODELS:
            raise ValueError("Rôle ou modèle inconnu.")
        clean.append({k: s[k] for k in ("role_id", "fournisseur", "modele")})
    ascii_topic = unicodedata.normalize("NFKD", topic).encode("ascii", "ignore").decode()
    slug = re.sub("[^a-z0-9]+", "-", ascii_topic.lower())[:48].strip("-") or "debat"
    key = datetime.now().strftime("%Y%m%d-%H%M%S-%f-") + slug
    d = dict(id=key, sujet=topic.strip(), sieges=clean, debut=now(), fin=None,
             statut="en_cours", repliques=[], conclusion="", tension=30)
    save(d)
    stop = threading.Event()
    ACTIVE[key] = stop
    threading.Thread(target=debate, args=(d, stop), daemon=True).start()
    return {"id": key}


class Handler(BaseHTTPRequestHandler):
    def send(self, status, data, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def dispatch(self):
        url = urlsplit(self.path)
        get = self.command == "GET"
        files = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
                 "/styles.css": ("styles.css", "text/css"), "/catalogue.json": ("catalogue.json", "application/json")}
        if get and url.path in files:
            name, mime = files[url.path]
            return 200, (APP / name).read_bytes(), mime
        if get and url.path == "/api/catalogue":
            return 200, {**CAT, "sujets": json.loads((ROOT / "sujets.json").read_text())}
        if url.path == "/api/debats":
            if get:
                history = []
                for path in sorted(STORE.glob("*.json"), reverse=True):
                    d = json.loads(path.read_text())
                    summary = {k: d[k] for k in ("id", "sujet", "debut", "fin", "statut", "conclusion")}
                    history.append(dict(summary, nb_repliques=len(d["repliques"])))
                return 200, history
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 32768:
                raise ValueError("Taille du corps invalide.")
            body = json.loads(self.rfile.read(size))
            with LOCK:
                return 201, create(body)
        match = re.fullmatch(r"/api/debats/([a-z0-9-]+)(?:/(flux|stop))?", url.path)
        if match:
            key, action = match.groups()
            with LOCK:
                d = read(key)
                if get and not action:
                    return 200, d
                if get and action == "flux":
                    offset = int(parse_qs(url.query).get("depuis", ["0"])[0])
                    if offset < 0:
                        raise ValueError("Position invalide.")
                    return 200, {**{k: d.get(k) for k in ("statut", "tension", "conclusion", "erreur")},
                                 "repliques": d["repliques"][offset:]}
                if not get and action == "stop":
                    if key in ACTIVE and d["statut"] == "en_cours":
                        ACTIVE[key].set()
                        finish(d, "arrete")
                    return 200, {"statut": d["statut"]}
        return 404, {"erreur": "Route inconnue."}

    def handle_request(self):
        try:
            result = self.dispatch()
        except FileNotFoundError:
            result = 404, {"erreur": "Débat introuvable."}
        except ValueError as exc:
            result = 400, {"erreur": str(exc)}
        self.send(*result)

    do_GET = do_POST = handle_request


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8831), Handler)
    STORE.mkdir(parents=True, exist_ok=True)
    for path in STORE.glob("*.json"):
        previous = json.loads(path.read_text())
        if previous["statut"] == "en_cours":
            finish(previous, "arrete")
    server.serve_forever()
