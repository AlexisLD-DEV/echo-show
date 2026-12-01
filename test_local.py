#!/usr/bin/env python3
"""Test de bout en bout SANS Telegram : mock de l'API + vrai bridge + vrai agent.sh.

Lance : mock Telegram (8899) -> bridge.py (8841) -> agent.sh (shell local).
Prouve que le circuit bot -> file -> agent -> resultat -> bot fonctionne.
"""
import json
import os
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DIR = os.path.dirname(os.path.abspath(__file__))
SCRATCH = "/opt/echo-show/.hermes/cache/scratch/echo-bridge-test"
os.makedirs(SCRATCH, exist_ok=True)
PORT_BRIDGE = 8841
PORT_MOCK = 8899
KEY = "cle-de-test-0123456789"
CHAT = "835986048"

MESSAGES = ["/aide", "/exec echo bonjour-echo", "/vol 40", "/statut", "/ecran",
            "/exec echo 'sortie longue' && echo ligne2", "/nimportequoi", "/pont"]
recus = []      # (methode, chat, texte)
photos = []


class Mock(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _j(self, obj):
        b = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        corps = self.rfile.read(n) if n else b""
        meth = self.path.rsplit("/", 1)[-1]
        if meth == "getUpdates":
            if MESSAGES:
                txt = MESSAGES.pop(0)
                uid = 1000 + len(recus) + 1
                return self._j({"ok": True, "result": [{
                    "update_id": uid,
                    "message": {"message_id": uid, "text": txt,
                                "chat": {"id": int(CHAT), "type": "private"}}}]})
            time.sleep(0.5)
            return self._j({"ok": True, "result": []})
        if meth == "sendMessage":
            d = urllib.parse.parse_qs(corps.decode("utf-8", "replace"))
            recus.append(("sendMessage", d.get("chat_id", [""])[0], d.get("text", [""])[0]))
            return self._j({"ok": True, "result": {"message_id": 1}})
        if meth == "sendPhoto":
            recus.append(("sendPhoto", "", "photo"))
            i = corps.find(b"\r\n\r\n")
            debut = corps.find(b"\x89PNG")
            if debut > 0:
                fin = corps.find(b"\r\n--", debut)
                photos.append(corps[debut:fin])
            return self._j({"ok": True, "result": {"message_id": 2}})
        return self._j({"ok": False, "description": "inconnu"})


def attendre_port(port, delai=15):
    fin = time.time() + delai
    while time.time() < fin:
        try:
            urllib.request.urlopen("http://127.0.0.1:%d/health" % port, timeout=1).read()
            return True
        except Exception:  # noqa: BLE001
            time.sleep(0.2)
    return False


def main():
    png = os.path.join(SCRATCH, "faux-ecran.png")
    with open(png, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + b"faux-ecran-pour-le-test" * 20)
    threading.Thread(target=lambda: ThreadingHTTPServer(("127.0.0.1", PORT_MOCK), Mock).serve_forever(),
                     daemon=True).start()
    env = dict(os.environ, EB_PORT=str(PORT_BRIDGE), EB_KEY=KEY, TG_TOKEN="test",
               TG_CHAT=CHAT, EB_TG_API="http://127.0.0.1:%d" % PORT_MOCK,
               EB_CAPTURE="echo @FILE:%s" % png)
    log = open(os.path.join(SCRATCH, "bridge.log"), "w")
    b = subprocess.Popen([sys.executable, os.path.join(DIR, "bridge.py")], env=env,
                         stdout=log, stderr=subprocess.STDOUT)
    if not attendre_port(PORT_BRIDGE):
        print("KO: bridge ne repond pas"); b.kill(); return 1
    env_agent = dict(os.environ, EB_AGENT="agent-de-test",
                     EB_CAPTURE="echo @FILE:%s" % png, EB_TMP=SCRATCH)
    a = subprocess.Popen(["sh", os.path.join(DIR, "agent.sh"),
                          "http://127.0.0.1:%d" % PORT_BRIDGE, KEY], env=env_agent,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    fin = time.time() + 70
    while MESSAGES or len(recus) < 8:
        if time.time() > fin:
            break
        time.sleep(0.5)
    a.kill(); b.kill()
    print("reponses capturees : %d" % len(recus))
    for m, c, t in recus:
        print("--- %s -> %s" % (m, (t or "")[:300].replace("\n", " | ")))
    print("photos recues : %d (tailles %s)" % (len(photos), [len(p) for p in photos]))
    ok = all([
        any("/ecran" in t or "Echo Show" in t for _, _, t in recus),
        any("bonjour-echo" in t for _, _, t in recus),
        any("⚠️ code" in t or "volume" in t.lower() for _, _, t in recus),
        len(photos) == 1,
        any("ligne2" in t for _, _, t in recus),
        any("Commande inconnue" in t for _, _, t in recus),
    ])
    print("RESULTAT :", "OK" if ok else "ECHEC")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
