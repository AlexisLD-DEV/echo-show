#!/usr/bin/env python3
"""agent-pc.py — variante PC (Windows/Linux) de agent.sh, pour piloter un Echo Show
via `adb connect` quand on n'a pas de shell root permanent sur l'appareil.

    python agent-pc.py --base https://votre-domaine.example/echo-XXXX --key CLE --serial 192.168.1.50:5555

Le PC doit avoir adb (platform-tools) et l'Echo doit accepter `adb connect`.
A lancer tant que le PC est allume ; sinon utiliser agent.sh directement sur l'appareil.
"""
import argparse
import base64
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

CAPTURE = "screencap -p /data/local/tmp/eb.png && echo @FILE:/data/local/tmp/eb.png"


def adb(serial, args, binaire=False, timeout=30):
    cmd = ["adb"] + (["-s", serial] if serial else []) + args
    p = subprocess.run(cmd, capture_output=True, timeout=timeout)
    if binaire:
        return p.stdout
    return p.returncode, (p.stdout or b"").decode("utf-8", "replace") + \
        (p.stderr or b"").decode("utf-8", "replace")


def joignable(serial):
    rc, out = adb(serial, ["get-state"])
    # get-state rend exactement "device" ; "error: no devices/emulators found" contient
    # la sous-chaine "device" — d'ou le test d'egalite stricte et non pas `in`.
    return out.strip().splitlines()[-1:] == ["device"]


def decouvrir():
    """ADB Wi-Fi change de port a chaque redemarrage : on redemande a mDNS."""
    rc, out = adb("", ["mdns", "services"])
    for ip_port in re.findall(r"(\d+\.\d+\.\d+\.\d+:\d+)", out):
        adb("", ["connect", ip_port])
        if joignable(ip_port):
            return ip_port
    return ""


def assurer(serial):
    """Rend un serial utilisable, en re-decouvrant le port si besoin."""
    if serial and serial != "auto" and joignable(serial):
        return serial
    if serial and serial != "auto":
        adb("", ["connect", serial])
        if joignable(serial):
            return serial
    trouve = decouvrir()
    if trouve:
        print("appareil retrouve en ADB Wi-Fi :", trouve)
        return trouve
    return serial


def http(url, donnees=None, timeout=45):
    req = urllib.request.Request(url, data=donnees, method="POST" if donnees else "GET")
    if donnees:
        req.add_header("Content-Type", "text/plain")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--key", required=True)
    ap.add_argument("--serial", default="")
    ap.add_argument("--nom", default="pc-adb")
    a = ap.parse_args()
    base = a.base.rstrip("/")
    etat = {"serial": assurer(a.serial)}
    print("agent-pc pret:", base, "| appareil:", etat["serial"] or "aucun")
    while True:
        try:
            code_http, rep = http("%s/a/%s/next" % (base, a.key), timeout=45)
            if code_http == 204:
                rep = ""
        except urllib.error.HTTPError as e:
            print("next:", e.code)
            time.sleep(3)
            continue
        except Exception as e:  # noqa: BLE001
            print("reseau:", e)
            time.sleep(3)
            continue
        if not rep.strip():
            try:
                http("%s/a/%s/ping" % (base, a.key), b"", timeout=10)
            except Exception:  # noqa: BLE001
                pass
            time.sleep(1)
            continue
        jid, cmd = "", ""
        for ligne in rep.splitlines():
            if ligne.startswith("id="):
                jid = ligne[3:]
            elif ligne.startswith("sh="):
                cmd = base64.b64decode(ligne[3:]).decode("utf-8", "replace")
        if not jid:
            time.sleep(1)
            continue
        etat["serial"] = assurer(etat["serial"])
        if not etat["serial"]:
            code, out = -1, "aucun appareil ADB joignable depuis ce PC"
            img = ""
        else:
            code, out = adb(etat["serial"], ["shell", cmd])
            img = ""
            if out.startswith("@FILE:") and code == 0:
                chemin = out[len("@FILE:"):].strip()
                png = adb(etat["serial"], ["exec-out", "cat", chemin], binaire=True)
                if png:
                    img = base64.b64encode(png).decode("ascii")
                out = ""
        corps = "id=%s\ncode=%s\nout=%s\n" % (
            jid, code, base64.b64encode(out.encode("utf-8")).decode("ascii"))
        if img:
            corps += "img=%s\n" % img
        try:
            http("%s/a/%s/out" % (base, a.key), corps.encode("utf-8"), timeout=90)
        except Exception as e:  # noqa: BLE001
            print("envoi resultat:", e)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
