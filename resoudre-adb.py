#!/usr/bin/env python3
"""resoudre-adb.py — retrouve le port ADB Wi-Fi d'un appareil quand il a change.

Le debug Wi-Fi d'Android 11+ (FireOS 8) ecoute sur un port ephemere qui change a chaque
redemarrage, et mDNS ne traverse pas un tunnel VPN : d'ou ce scan.

    python3 resoudre-adb.py 10.0.0.2            # depuis le VPS via le tunnel
    python3 resoudre-adb.py 192.168.1.50         # depuis le LAN

Sortie : la ligne "serial=IP:PORT" du port retenu, rien d'autre sur stdout.
"""
import asyncio
import ipaddress
import os
import subprocess
import sys

PLAGES = [(5555, 5555), (30000, 61000)]   # 5555 = adb tcpip classique, le reste = Wi-Fi debugging
CONCURRENCE = 800
TIMEOUT = 0.45


async def ouvert(hote, port, sem):
    async with sem:
        try:
            r, w = await asyncio.wait_for(asyncio.open_connection(hote, port), TIMEOUT)
            w.close()
            return port
        except Exception:  # noqa: BLE001
            return None


async def scanner(hote):
    sem = asyncio.Semaphore(CONCURRENCE)
    taches = []
    for debut, fin in PLAGES:
        taches += [ouvert(hote, p, sem) for p in range(debut, fin)]
    trouves = []
    for coro in asyncio.as_completed(taches):
        p = await coro
        if p:
            trouves.append(p)
    return sorted(trouves)


def est_adb(serial):
    try:
        subprocess.run(["adb", "connect", serial], capture_output=True, timeout=20)
        out = subprocess.run(["adb", "-s", serial, "get-state"],
                             capture_output=True, timeout=20).stdout.decode("utf-8", "replace")
        return out.strip().splitlines()[-1:] == ["device"]
    except Exception:  # noqa: BLE001
        return False


def main():
    if len(sys.argv) < 2:
        sys.exit("usage: resoudre-adb.py <ip>")
    hote = sys.argv[1]
    try:
        ipaddress.ip_address(hote)
    except ValueError:
        sys.exit("IP invalide: %s" % hote)

    # Cache du dernier port valide : evite un scan complet (25 s) a chaque re-resolution.
    cache = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".dernier-port")
    if os.path.exists(cache):
        try:
            dernier = "%s:%d" % (hote, int(open(cache).read().strip()))
        except Exception:  # noqa: BLE001
            dernier = ""
        if dernier and est_adb(dernier):
            print("serial=%s" % dernier)
            return 0

    ports = asyncio.run(scanner(hote))
    print("ports ouverts: %s" % (ports or "aucun"), file=sys.stderr)
    for p in ports:
        serial = "%s:%d" % (hote, p)
        if est_adb(serial):
            try:
                with open(cache, "w") as f:
                    f.write(str(p))
            except Exception:  # noqa: BLE001
                pass
            print("serial=%s" % serial)
            return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
