#!/usr/bin/env python3
"""Sert le dossier du pont pour tester une app en local, avec les vraies tuiles.

    python3 test-pont.py 8898
    → http://127.0.0.1:8898/echo-test/apps/rouen/index.html?k=test&x=571&z=-156

Répond aussi aux routes kv (GET/POST) pour que les apps fonctionnent sans le pont.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

RACINE = "/opt/echo-bridge/apps"
KV = {}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _env(self, code, corps, ctype="application/octet-stream"):
        b = corps.encode("utf-8") if isinstance(corps, str) else corps
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        chemin = self.path.split("?")[0]
        if "/a/" in chemin and "/kv/" in chemin:
            return self._env(200, json.dumps(KV.get(chemin.rsplit("/kv/", 1)[1], {})), "application/json")
        if "/apps/" in chemin:
            rel = chemin.split("/apps/", 1)[1]
            f = os.path.join(RACINE, rel)
            if os.path.isfile(f):
                ct = "text/html; charset=utf-8" if f.endswith(".html") else \
                     "application/json" if f.endswith(".json") else "image/png" if f.endswith(".png") else "text/plain"
                return self._env(200, open(f, "rb").read(), ct)
        return self._env(404, "nope", "text/plain")

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        corps = self.rfile.read(n).decode("utf-8", "replace")
        if "/kv/" in self.path:
            KV[self.path.rsplit("/kv/", 1)[1]] = json.loads(corps or "{}")
            return self._env(200, '{"ok":true}', "application/json")
        return self._env(200, '{"ok":true}', "application/json")


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8898
    print("test : http://127.0.0.1:%d/echo-test/apps/rouen/index.html?k=test" % port)
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
