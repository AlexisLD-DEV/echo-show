#!/usr/bin/env python3
"""Demande la version au PC via le pont et attend son accuse correspondant."""
import json
import os
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CMD = ROOT / "kv" / "pccmd.json"
ACK = ROOT / "kv" / "pcack.json"
EXPECTED = "sol-20261201-9"
request_id = "version-" + uuid.uuid4().hex
body = {"id": request_id, "cmd": "agentversion", "arg": "", "ts": int(time.time())}
tmp = CMD.with_name(CMD.name + "." + request_id + ".tmp")
tmp.write_text(json.dumps(body), encoding="utf-8")
os.replace(tmp, CMD)
deadline = time.monotonic() + 25
while time.monotonic() < deadline:
    try:
        ack = json.loads(ACK.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        ack = {}
    if ack.get("id") == request_id:
        print(json.dumps(ack, ensure_ascii=False))
        if ack.get("ok") and ack.get("version") == EXPECTED and ack.get("sha256") and ack.get("pid"):
            sys.exit(0)
        sys.exit(1)
    time.sleep(0.5)
print("Aucun accuse correspondant en 25 s : agent absent, ancien ou commande ecrasee", file=sys.stderr)
sys.exit(1)
