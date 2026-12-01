#!/opt/echo-show/.hermes/hermes-agent/venv/bin/python
"""cdp.py — parle a l'emulateur qui tourne dans le kiosque de l'Echo, via Chrome DevTools.

Le kiosque expose une WebView debuggable : on s'y branche par ADB, et on peut lire l'ecran,
injecter des boutons et evaluer du JS dans la page. Utilise partout par le cerveau de l'IA.

    ./cdp.py eval "1+1"
    ./cdp.py press A 200        # A/B/START/SELECT/UP/DOWN/LEFT/RIGHT/L/R
    ./cdp.py shot /tmp/x.png
    ./cdp.py state              # etat memoire decode (position, carte, equipe)
"""
import base64
import itertools
import json
import os
import subprocess
import sys
import time
import urllib.request

import websocket

DIR = os.path.dirname(os.path.abspath(__file__))
PORT_FILE = os.path.join(DIR, ".dernier-port")
HOTE = "IP-DE-LECHO"
PKG = "fr.bureau.hermeskiosk"
LOCAL = 9222

# index libretro des boutons (voir EJS_emulator.keyMap)
BOUTONS = {"B": 0, "Y": 1, "SELECT": 2, "START": 3, "UP": 4, "DOWN": 5,
           "LEFT": 6, "RIGHT": 7, "A": 8, "X": 9, "L": 10, "R": 11}


def adb(*args, timeout=40):
    port = open(PORT_FILE).read().strip()
    return subprocess.run(["adb", "-s", "%s:%s" % (HOTE, port)] + list(args),
                          capture_output=True, text=True, timeout=timeout)


def brancher():
    """Forward le socket devtools du kiosque et rend une fonction d'evaluation."""
    pid = adb("shell", "pidof", PKG).stdout.strip()
    if not pid:
        raise SystemExit("kiosque absent (pidof %s vide)" % PKG)
    adb("forward", "--remove-all")
    adb("forward", "tcp:%d" % LOCAL, "localabstract:webview_devtools_remote_%s" % pid)
    for _ in range(10):
        try:
            cibles = json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % LOCAL, timeout=5))
            if cibles:
                break
        except Exception:
            time.sleep(0.5)
    else:
        raise SystemExit("devtools muet sur le kiosque")
    ws = websocket.create_connection(cibles[0]["webSocketDebuggerUrl"], timeout=120,
                                     suppress_origin=True)
    ids = itertools.count(1)

    def ev(expr, timeout=60):
        i = next(ids)
        ws.send(json.dumps({"id": i, "method": "Runtime.evaluate",
                            "params": {"expression": expr, "returnByValue": True,
                                       "awaitPromise": True, "timeout": timeout * 1000}}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == i:
                r = m.get("result", {})
                if "exceptionDetails" in r:
                    return "EXC: " + json.dumps(r["exceptionDetails"])[:300]
                return r.get("result", {}).get("value")
        # noqa: BLE001

    return ev, ws


W = "document.getElementById('cadre').contentWindow"
G = W + ".EJS_emulator.gameManager"


def presser(ev, nom, ms=120):
    i = BOUTONS[nom.upper()]
    ev("%s.simulateInput(0, %d, 1)" % (G, i))
    time.sleep(ms / 1000.0)
    ev("%s.simulateInput(0, %d, 0)" % (G, i))


def capture(ev, chemin):
    """Screenshot de l'emulateur lui-meme (pas de screencap ADB).
    gameManager.screenshot() rend un Uint8Array de PNG : on le passe en base64 par morceaux."""
    data = ev("(async()=>{const g=document.getElementById('cadre').contentWindow"
              ".EJS_emulator.gameManager; const u=await g.screenshot();"
              "let s=''; const C=0x8000;"
              "for(let i=0;i<u.length;i+=C){s+=String.fromCharCode.apply(null,u.subarray(i,i+C));}"
              "return btoa(s)})()")
    if not data or not isinstance(data, str) or len(data) < 100:
        raise SystemExit("capture impossible : %s" % str(data)[:160])
    with open(chemin, "wb") as f:
        f.write(base64.b64decode(data))
    return chemin


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "state"
    ev, ws = brancher()
    if cmd == "eval":
        print(ev(sys.argv[2]))
    elif cmd == "press":
        presser(ev, sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 120)
        print("ok")
    elif cmd == "shot":
        print(capture(ev, sys.argv[2]))
    elif cmd == "state":
        print(ev(open(os.path.join(DIR, "cerveau-etat.js")).read()))
    else:
        raise SystemExit(__doc__)
    ws.close()
