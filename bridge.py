#!/usr/bin/env python3
"""echo-bridge — telecommande Telegram pour Echo Show 5 (FireOS jailbreake).

Architecture : ce service tourne sur le VPS 24/7 (bot Telegram + file de commandes).
Un petit agent (agent.sh) tourne sur l'Echo Show et interroge /next en boucle, execute
la commande en local (root / toybox) et renvoie le resultat. Aucun port exotique a ouvrir :
l'agent sort vers le VPS, jamais l'inverse.

Protocole volontairement pauvre (pas de JSON cote agent : busybox/toybox n'a pas jq) :
  serveur -> agent   : "id=<id>\nsh=<base64 de la commande>\n"   (204 si rien a faire)
  agent -> serveur   : corps POST "id=<id>\ncode=<n>\nout=<base64>\nimg=<base64 png>\n"
"""
import base64
import glob
import http.client
import json
import os
import hashlib
import queue
import re
import secrets
import select
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import http.cookiejar
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DIR = os.path.dirname(os.path.abspath(__file__))
KV_DIR = os.path.join(DIR, "kv")   # depot cle/valeur : commandes PC, scenes, seances
# MEDIA etait defini nulle part : toute route /media/<nom> levait NameError et la
# connexion se fermait sans reponse (photo Telegram jamais affichee). Restaure ici.
MEDIA = os.path.join(DIR, "media")


def load_env():
    p = os.path.join(DIR, ".env")
    if not os.path.exists(p):
        return
    for line in open(p, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


load_env()

PORT = int(os.getenv("EB_PORT", "8840"))
KEY = os.getenv("EB_KEY", "")
# Jeton séparé pour que le PC de l'utilisateur puisse publier ses métriques sans détenir la clé
# d'agent (laquelle permet exec, capture d'écran, redémarrage). Il n'autorise QUE deux
# choses : télécharger le script d'installation et écrire kv/pc.
METRIQUES = os.getenv("METRIQUES_TOKEN", "")

# --- Proxy pour un site externe protégé par session ---------------------------
# Pourquoi : le kiosque repart d'un WebView vierge à chaque rechargement (nécessaire
# pour recharger le JS), donc AUCUN cookie ne survit d'une ouverture à l'autre —
# vérifié en posant un cookie puis en relançant l'app : il disparaît. Une page
# distante qui s'authentifie par cookie ne peut donc pas tenir sa session.
# Solution : la session vit ici, côté serveur. Le pont se connecte au site, garde le
# cookie dans kv/web-cookies.txt, et sert la page à l'Echo depuis SON origine.
WEB_CIBLE = os.getenv("WEB_CIBLE", "https://apercu.votre-domaine.example")
WEB_JAR = http.cookiejar.LWPCookieJar(os.path.join(DIR, "kv", "web-cookies.txt"))


def _jar_charger():
    try:
        os.makedirs(KV_DIR, exist_ok=True)
        WEB_JAR.load(ignore_discard=True)
    except Exception:
        pass


MARQUEURS_AGENT = ("j'attends", "en attente d", "attente du retour", "attends le retour",
                   "retour de l'agent", "des que l'agent", "dès que l'agent", "sous-agent",
                   "subagent", "je te ferai signe", "je te fais signe", "je te tiens au courant",
                   "background process", "en attente de sa reponse")


BASE_PERSO = "https://votre-domaine.example"
BASE_PRO = "https://pro.votre-domaine.example"


def _signaux(dossier, sid):
    """Etat REEL d'une session, lu en tete de fichier : un flux ouvert = elle travaille,
    un message en attente = du travail lui a ete confie, sinon le tour est termine.
    Ces deux champs sont ecrits par Hermes lui-meme, donc bien plus fiables que de
    deviner a partir du texte du dernier message (l'ancien test cherchait un ✅, et
    affichait « EN ATTENTE » pour toute session terminee sans ce symbole).
    Retourne (flux_ouvert, message_en_attente), ou None si les champs sont absents
    (sessions du VPS Pro, format different) : on retombe alors sur l'heuristique.
    """
    f = os.path.join(dossier, sid + ".json")
    try:
        mt = os.path.getmtime(f)
    except OSError:
        return None
    cache = CACHE_SESS.get("sig:" + sid)
    if cache and cache[0] == mt:
        return cache[1]
    try:
        with open(f, encoding="utf-8", errors="replace") as fh:
            tete = fh.read(8192)
    except OSError:
        return None

    def valeur(nom):
        m = re.search('"' + nom + '"\\s*:\\s*', tete)
        if not m:
            return None
        reste = tete[m.end():]
        if reste.startswith("null"):
            return ""
        m2 = re.match(r'"([^"]*)"', reste)
        return m2.group(1) if m2 else ""

    flux = valeur("active_stream_id")
    attente = valeur("pending_user_message")
    if flux is None and attente is None:
        return None
    sig = (bool(flux), bool(attente))
    CACHE_SESS["sig:" + sid] = (mt, sig)
    return sig


def classe_etat(fin, ev, age, flux=None, attente=None):
    """✅ = tache terminee ; sinon on distingue « attend un autre agent » de « attend une decision »."""
    # Signal fiable d'abord : le flux ouvert prouve que l'agent tourne encore, et
    # l'absence de flux comme de message en attente prouve que le tour est fini.
    if flux is not None or attente is not None:
        if age > 7200:
            return "inactif"
        if flux or attente:
            return "travail"
        return "fini"
    # Tant qu'aucun evenement terminal n'est arrive, le tour est en cours : le seuil
    # de 150 s faisait basculer un agent actif vers « EN ATTENTE » des que son tour
    # depassait deux minutes et demie. Limite de securite a 1 h pour les tours zombies.
    if ev in ("submitted", "worker_started", "assistant_started"):
        return "travail" if age < 3600 else "inactif"
    if ev in ("interrupted", "error"):
        return "erreur"
    if age > 1800:
        return "inactif"
    if "✅" in (fin or ""):
        return "fini"
    bas = (fin or "").lower()
    if any(m in bas for m in MARQUEURS_AGENT):
        return "attend_agent"
    return "pret"


CACHE_SESS = {}   # cache par mtime : evite de relire chaque session a chaque poll


def _dernier_texte(dossier, sid):
    """Dernier message de l'agent, pour classer l'etat (✅ = termine, attente d'un agent)."""
    f = os.path.join(dossier, sid + ".json")
    try:
        mt = os.path.getmtime(f)
    except OSError:
        return ""
    cache = CACHE_SESS.get("txt:" + sid)
    if cache and cache[0] == mt:
        return cache[1]
    txt = ""
    try:
        with open(f, encoding="utf-8") as fh:
            d = json.load(fh)
        msgs = d.get("messages") if isinstance(d, dict) else d
        for m in reversed(msgs or []):
            c = m.get("content")
            if m.get("role") == "assistant" and isinstance(c, str) and c.strip():
                txt = c
                break
    except Exception:  # noqa: BLE001
        return ""
    CACHE_SESS["txt:" + sid] = (mt, txt[:1200])
    return txt[:1200]


def _est_systeme(txt):
    """Message injecte par Hermes, pas une demande de l'utilisateur."""
    t = str(txt or "")[:120]
    return (t.startswith("[IMPORTANT") or t.startswith("[OUT-OF-BAND")
            or "Background process" in t or t.startswith("[SYSTEM"))


def _phrase(txt, maxi=130):
    """Premiere phrase assez longue : plus lisible qu'un texte coupe au hasard."""
    import re as _re
    t = str(txt or "")
    t = _re.sub(r"```.*?```", " ", t, flags=_re.S)
    t = _re.sub(r"[`*_#>|]+", "", t)
    t = _re.sub(r"\s+", " ", t).strip()
    for morceau in _re.split(r"(?<=[.!?])\s+", t):
        if len(morceau) >= 25:
            return morceau[:maxi]
    return t[:maxi]


def _propre(txt, maxi=220):
    """Texte de message -> une ligne lisible dans une case de 300 px."""
    import re as _re
    t = str(txt or "")
    t = _re.sub(r"```.*?```", " ", t, flags=_re.S)
    t = _re.sub(r"[`*_#>]+", "", t)
    t = _re.sub(r"\s+", " ", t).strip()
    return t[:maxi]


def _echanges(dossier, sid):
    """Dernier message de l'utilisateur et derniere phrase de l'agent.

    Le fichier de session peut peser plusieurs Mo : on ne le relit que si sa
    date de modification a change.
    """
    f = os.path.join(dossier, sid + ".json")
    try:
        mt = os.path.getmtime(f)
    except OSError:
        return "", ""
    cache = CACHE_SESS.get(sid)
    if cache and cache[0] == mt:
        return cache[1], cache[2]
    moi = toi = ""
    try:
        with open(f, encoding="utf-8") as fh:
            d = json.load(fh)
        msgs = d.get("messages") if isinstance(d, dict) else d
        for m in reversed(msgs or []):
            c = m.get("content")
            if not isinstance(c, str) or len(c.strip()) < 25 or _est_systeme(c):
                continue
            if not toi and m.get("role") == "assistant":
                toi = _phrase(c)
            if not moi and m.get("role") == "user":
                moi = _phrase(c)
            if moi and toi:
                break
    except Exception:  # noqa: BLE001
        return "", ""
    CACHE_SESS[sid] = (mt, moi, toi)
    return moi, toi


class _SansRedirection(urllib.request.HTTPRedirectHandler):
    """On veut voir les 3xx pour réécrire leur en-tête Location nous-mêmes."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


_jar_charger()
WEB_OUVREUR = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(WEB_JAR), _SansRedirection)
TG_TOKEN = os.getenv("TG_TOKEN", "")
TG_CHAT = [c.strip() for c in os.getenv("TG_CHAT", "").split(",") if c.strip()]
TG_API = os.getenv("EB_TG_API", "https://api.telegram.org").rstrip("/")
CAPTURE = os.getenv(
    "EB_CAPTURE",
    "screencap -p /data/local/tmp/eb.png && echo @FILE:/data/local/tmp/eb.png",
)
WAIT_JOB = 12        # attente d'un job cote agent : court, pour detecter vite un agent mort
WAIT_RESULT = 18     # attente du resultat cote bot
LOG = os.path.join(DIR, "bridge.log")


def log(msg):
    line = "%s %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg)
    print(line, flush=True)


# ---------------------------------------------------------------- file de jobs
class File:
    def __init__(self):
        self.q = queue.Queue()
        self.lock = threading.Lock()
        self.pending = {}
        self.last_ping = 0
        self.agent_id = "-"
        self.executed = 0

    def pousser(self, cmd):
        jid = secrets.token_hex(4)
        ev = threading.Event()
        with self.lock:
            self.pending[jid] = {"ev": ev, "out": "", "img": None, "code": None}
        self.q.put((jid, cmd, time.time()))
        return jid

    def prendre(self, timeout):
        """Rend le prochain job non annule et recent, ou None."""
        limite = time.time() + timeout
        while True:
            reste = limite - time.time()
            if reste <= 0:
                return None
            try:
                jid, cmd, ne = self.q.get(timeout=min(reste, 2))
            except queue.Empty:
                continue
            with self.lock:
                p = self.pending.get(jid)
                annule = p is None or p.get("cancel")
            if annule or time.time() - ne > 60:
                # job abandonne par le bot ou trop vieux : on ne l'execute pas
                continue
            return jid, cmd

    def annuler(self, jid):
        with self.lock:
            p = self.pending.get(jid)
            if p is not None:
                p["cancel"] = True
                self.pending.pop(jid, None)

    def deposer(self, jid, code, out, img):
        with self.lock:
            p = self.pending.get(jid)
            if p is None:
                return False
            p["code"], p["out"], p["img"] = code, out, img
            p["ev"].set()
            self.executed += 1
        return True

    def attendre(self, jid, timeout):
        with self.lock:
            p = self.pending.get(jid)
        if p is None:
            return None
        ok = p["ev"].wait(timeout)
        if not ok:
            self.annuler(jid)
            return None
        with self.lock:
            self.pending.pop(jid, None)
        return p


FILE = File()


# ---------------------------------------------------------------- HTTP (agent)


def _code_pro_valide(code):
    """Code d'appairage court : evite de faire circuler NOTIF_TOKEN en clair."""
    try:
        with open(os.path.join(KV_DIR, "pro-code.json"), encoding="utf-8") as fh:
            d = json.load(fh)
        return bool(code) and d.get("code") == code and int(d.get("exp") or 0) > time.time()
    except Exception:  # noqa: BLE001
        return False


def _script_conseil():
    """Script de push des seances du Conseil, jeton injecte a l'envoi."""
    try:
        with open(os.path.join(DIR, "pro-pousse-conseil.py"), encoding="utf-8") as fh:
            return fh.read()
    except OSError:
        return ""


def _script_pro():
    """Script de push servi au VPS Pro, jeton injecte a l'envoi."""
    try:
        with open(os.path.join(DIR, "pro-pousse-sessions.py"), encoding="utf-8") as fh:
            return fh.read()
    except OSError:
        return ""


class Handler(BaseHTTPRequestHandler):
    server_version = "echo-bridge"

    def log_message(self, fmt, *args):
        pass

    def _envoyer(self, code, body=b"", ctype="text/plain; charset=utf-8", entetes=None):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        for k, v in (entetes or {}).items():
            self.send_header(k, v)
        # no-store : sans ça le navigateur et le kiosque gardent une vieille version des
        # scènes après chaque correction (constaté : patch appliqué, rendu inchangé).
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    # --- Relais noVNC vers l'ecran virtuel du VPS (Xvfb :99, x11vnc, websockify :6080) ---
    # Sert le HTML et les assets par HTTP, et surtout relaie le WebSocket de noVNC.
    # /vnc/go.html redirige vers la session avec le mot de passe VNC deja rempli : un seul
    # lien a cliquer, sans identifiant dans le chat.
    def _relais_vnc(self, cible):
        if not cible.startswith("/"):
            cible = "/" + cible
        if cible.split("?")[0].rstrip("/") == "/go.html":
            # mot de passe VNC en clair, cote serveur uniquement (le vnc.pass de x11vnc, lui,
            # est chiffre et illisible) : le lien reste propre et un seul clic suffit.
            # Le chemin du WebSocket doit etre calcule par la page : noVNC, laisse a lui-meme,
            # reclame wss://<hote>/websockify a la racine et echoue derriere le prefixe /echo-*/vnc/.
            try:
                with open("/opt/echo-show/work/ecran-virtuel/vnc.txt", encoding="utf-8") as fh:
                    mdp = fh.read().strip()
            except OSError:
                mdp = ""
            page = """<!doctype html><meta charset=utf-8><title>Ecran virtuel</title>
<style>body{background:#111;color:#ddd;font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0}</style>
<p>Connexion a l'ecran du VPS...</p>
<script>
var base = location.pathname.replace(/go[.]html$/, '').replace(/^\//, '');
var q = new URLSearchParams({autoconnect: '1', resize: 'scale',
                            path: base + 'websockify', password: __MDP__});
location.replace('vnc.html?' + q.toString());
</script>"""
            page = page.replace("__MDP__", json.dumps(mdp))
            return self._envoyer(200, page, "text/html; charset=utf-8")
        # Caddy (Go) renomme les en-tetes en Sec-Websocket-Key : toute lecture doit etre
        # insensible a la casse, sinon la cle du handshake est perdue et le navigateur
        # refuse la connexion (le 101 arrive quand meme, mais avec un accept invalide).
        _ent = {k.lower(): v for k, v in self.headers.items()}
        try:
            amont = socket.create_connection(("127.0.0.1", 6080), timeout=15)
        except OSError:
            return self._envoyer(502, "noVNC indisponible sur le VPS", "text/plain; charset=utf-8")
        try:
            if "websocket" in (_ent.get("upgrade") or "").lower():
                lignes = ["GET %s HTTP/1.1" % cible, "Host: 127.0.0.1:6080",
                          "Upgrade: websocket", "Connection: Upgrade"]
                for _k in ("sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol"):
                    if _ent.get(_k):
                        lignes.append("%s: %s" % (_k.title(), _ent[_k]))
                amont.sendall(("\r\n".join(lignes) + "\r\n\r\n").encode())
                entete = b""
                while b"\r\n\r\n" not in entete:
                    _d = amont.recv(4096)
                    if not _d:
                        break
                    entete += _d
                _l0 = entete.split(b"\r\n")[0].split()
                if len(_l0) < 2 or _l0[1] != b"101":
                    return self._envoyer(502, "handshake websocket refuse",
                                         "text/plain; charset=utf-8")
                self.wfile.write(entete)
                self.wfile.flush()
                self.close_connection = True
                while True:
                    _r, _, _ = select.select([self.connection, amont], [], [], 120)
                    if not _r:
                        return None
                    for _s in _r:
                        try:
                            _d = _s.recv(65536)
                        except OSError:
                            return None
                        if not _d:
                            return None
                        _dst = self.connection if _s is amont else amont
                        _dst.sendall(_d)
            cnx = http.client.HTTPConnection("127.0.0.1", 6080, timeout=20)
            _h = {k: v for k, v in _ent.items()
                  if k not in ("host", "connection", "if-none-match",
                               "if-modified-since", "accept-encoding", "content-length")}
            cnx.request("GET", cible, headers=_h)
            rep = cnx.getresponse()
            corps = rep.read()
            self.send_response(rep.status)
            self.send_header("Content-Type", rep.getheader("Content-Type") or "application/octet-stream")
            if rep.getheader("Location"):
                self.send_header("Location", rep.getheader("Location"))
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.send_header("Content-Length", str(len(corps)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(corps)
            cnx.close()
            return None
        finally:
            try:
                amont.close()
            except OSError:
                pass

    def _routes(self):
        p = urllib.parse.urlparse(self.path).path.strip("/").split("/")
        # /a/<key>/<action>  ou  /a/<key>/file/<nom>
        if len(p) >= 3 and p[0] == "a" and p[1] == KEY and KEY:
            return "/".join(p[2:])
        return None

    def _manifeste(self):
        """Scanne apps/*/app.json : deposer un dossier = l'app apparait sur l'accueil."""
        racine = os.path.join(DIR, "apps")
        apps = []
        try:
            for nom in sorted(os.listdir(racine)):
                f = os.path.join(racine, nom, "app.json")
                if not os.path.isfile(f) or nom == "launcher":
                    continue
                try:
                    with open(f, encoding="utf-8") as fh:
                        meta = json.load(fh)
                except Exception:  # noqa: BLE001
                    continue
                meta.setdefault("id", nom)
                meta.setdefault("nom", nom)
                meta.setdefault("ico", "\u25ab\ufe0f")
                meta.setdefault("ordre", 99)
                apps.append(meta)
        except FileNotFoundError:
            pass
        apps.sort(key=lambda a: (a.get("ordre", 99), a.get("nom", "")))
        return apps

    def do_HEAD(self):
        # EmulatorJS (et d'autres lecteurs) teste l'existence et la taille d'une ROM avec un
        # HEAD avant de la telecharger : repondre 404 ici bloquait le chargement sur
        # « Download Game Data ». _envoyer sait deja ne pas ecrire le corps en HEAD.
        return self.do_GET()

    def proxy_web(self, chemin):
        """Relaye une requête vers WEB_CIBLE en gardant la session côté serveur."""
        prefixe = "/a/%s/web" % KEY
        q = urllib.parse.urlparse(self.path).query
        url = "%s/%s%s" % (WEB_CIBLE, chemin, ("?" + q) if q else "")
        n = int(self.headers.get("Content-Length") or 0)
        corps = self.rfile.read(n) if n else None
        ctype_in = self.headers.get("Content-Type") or ""
        req = urllib.request.Request(url, data=corps, method=self.command)
        if corps is not None and ctype_in:
            req.add_header("Content-Type", ctype_in)
        req.add_header("User-Agent", "Mozilla/5.0 (Linux; Android 11; HermesKiosk) AppleWebKit/537.36")
        req.add_header("Accept-Language", "fr-FR,fr;q=0.9")
        if corps and "login" in chemin:
            try:
                ch = urllib.parse.parse_qs(corps.decode("utf-8", "replace"))
                log("proxy login: u=%r long_p=%d champs=%s"
                    % (ch.get("u"), len((ch.get("p") or [""])[0]), sorted(ch)))
            except Exception:
                pass
        try:
            r = WEB_OUVREUR.open(req, timeout=25)
            code, data, ct = r.status, r.read(), r.headers.get("Content-Type", "")
            loc = r.headers.get("Location")
            r.close()
        except urllib.error.HTTPError as e:
            code, data, ct = e.code, e.read(), e.headers.get("Content-Type", "")
            loc = e.headers.get("Location")
        except Exception as e:  # noqa: BLE001
            log("proxy web KO (%s): %s" % (chemin[:40], e))
            return self._envoyer(502, "site injoignable : %s" % e)
        try:
            WEB_JAR.save(ignore_discard=True)
        except Exception:
            pass
        if "text/html" in ct or "css" in ct:
            txt = data.decode("utf-8", "replace")
            for a, b in (('href="/', 'href="%s/' % prefixe),
                         ("href='/", "href='%s/" % prefixe),
                         ('src="/', 'src="%s/' % prefixe),
                         ("src='/", "src='%s/" % prefixe),
                         ('action="/', 'action="%s/' % prefixe),
                         ("action='/", "action='%s/" % prefixe),
                         ("url(/", "url(%s/" % prefixe),
                         (WEB_CIBLE + "/", prefixe + "/"),
                         (WEB_CIBLE, prefixe)):
                txt = txt.replace(a, b)
            if "login" in chemin and "</body>" in txt:
                txt = txt.replace("</body>", """<script>
(function(){
  document.addEventListener('submit', function(){
    var u = document.getElementById('u'), p = document.getElementById('p');
    if (u && !u.value.trim()) u.value = 'utilisateur';
    if (p) p.value = p.value.replace(/[\s\u00a0]+$/g, '').replace(/^[\s\u00a0]+/g, '');
  }, true);
}());
</script></body>""")
            data = txt.encode("utf-8")
            ct = "text/html; charset=utf-8" if "html" in ct else "text/css; charset=utf-8"
        ent = {}
        if loc:
            if loc.startswith("/"):
                ent["Location"] = prefixe + loc
            elif loc.startswith(WEB_CIBLE):
                ent["Location"] = prefixe + loc[len(WEB_CIBLE):]
            else:
                ent["Location"] = loc
        return self._envoyer(code, data, ct or "application/octet-stream", ent)

    def route_metriques(self):
        """GET /metriques/<jeton>/script.ps1 | /cmd | /agent-cmd.ps1 — routes à jeton PC."""
        p = urllib.parse.urlparse(self.path).path.strip("/").split("/")
        if len(p) != 3 or p[0] != "metriques" or p[2] not in ("script.ps1", "cmd", "agent-cmd.ps1",
                                                              "scenes"):
            return False
        if p[2] in ("cmd", "agent-cmd.ps1", "scenes") and (not METRIQUES or p[1] != METRIQUES):
            self._envoyer(404, "nope")
            return True
        if p[2] == "scenes":
            # scenes enregistrees, lues par l'agent du PC pour les restaurer
            chemin = os.path.join(KV_DIR, "scenes.json")
            if not os.path.isfile(chemin):
                return self._envoyer(200, "{}", "application/json")
            with open(chemin, "rb") as f:
                return self._envoyer(200, f.read(), "application/json")
        if p[2] == "cmd":
            # le deck dépose ses ordres dans kv/pccmd ; l'agent du PC vient les chercher.
            # + mode MIROIR : l'app « Second écran » demande un rafraîchissement continu.
            chemin = os.path.join(KV_DIR, "pccmd.json")
            rep = {}
            if os.path.isfile(chemin):
                try:
                    with open(chemin, encoding="utf-8") as f:
                        rep = json.load(f)
                except Exception:  # noqa: BLE001
                    rep = {}
            actif = False
            src = "tout"
            hwnd = 0
            m = os.path.join(KV_DIR, "miroir.json")
            if os.path.isfile(m):
                try:
                    with open(m, encoding="utf-8") as f:
                        etat = json.load(f)
                    actif = bool(etat.get("actif"))
                    src = str(etat.get("src") or "tout")[:16]
                    hwnd = int(etat.get("hwnd") or 0)
                except Exception:  # noqa: BLE001
                    actif = False
            # Garde-fou : sans lecteur (aucun GET /capture/ts depuis 30 s), on coupe.
            # Sinon un ecran quitte ou deconnecte ferait capturer le PC indefiniment.
            if actif and time.time() - MIROIR["vu"] < 30:
                rep["miroir"] = True
                rep["src"] = src
                if hwnd:
                    # fenetre choisie a la main sur l'Echo : l'agent la capture elle, seule
                    rep["hwnd"] = hwnd
            return self._envoyer(200, json.dumps(rep), "application/json")
        if p[2] == "agent-cmd.ps1":
            src = os.path.join(DIR, "agent-pc-cmd.ps1")
            if not os.path.isfile(src):
                self._envoyer(404, "script absent")
                return True
            with open(src, encoding="utf-8") as f:
                corps = f.read()
            base = os.getenv("EB_BASE", "https://votre-domaine.example/echo-VOTRE_CLE").rstrip("/")
            corps = corps.replace("<A REMPLACER>", METRIQUES)
            corps = corps.replace("https://votre-domaine.example/echo-VOTRE_CLE", base)
            self._envoyer(200, corps, "text/plain; charset=utf-8")
            return True
        if not METRIQUES or p[1] != METRIQUES:
            self._envoyer(404, "nope")
            return True
        src = os.path.join(DIR, "agent-metriques-pc.ps1")
        if not os.path.isfile(src):
            self._envoyer(404, "script absent")
            return True
        with open(src, encoding="utf-8") as f:
            corps = f.read()
        base = os.getenv("EB_BASE", "https://votre-domaine.example/echo-VOTRE_CLE").rstrip("/")
        corps = corps.replace("<A REMPLACER>", METRIQUES)
        corps = corps.replace("https://votre-domaine.example/echo-VOTRE_CLE", base)
        self._envoyer(200, corps, "text/plain; charset=utf-8")
        return True

    NOMS_ROLE = {"iris": "Iris", "marceau": "Marceau", "wanda": "Wanda", "vieux": "Le Vieux"}

    def _salles(self, heures=24):
        """Salles de debat de la Societe : un fichier par debat dans kv/debats.

        Chaque salle = un debat, avec ses participants, son etape et son age.
        """
        maintenant = time.time()
        out = []
        for f in glob.glob(os.path.join(KV_DIR, "debats", "*.json")):
            try:
                m = os.path.getmtime(f)
            except OSError:
                continue
            age = int(maintenant - m)
            if age > heures * 3600:
                continue
            try:
                with open(f, encoding="utf-8") as fh:
                    d = json.load(fh)
            except Exception:  # noqa: BLE001
                continue
            repl = d.get("repliques") or []
            sieges = d.get("sieges") or []
            noms, vus = [], set()
            for r in repl:
                q = (r.get("q") or "").strip()
                if q and q not in vus:
                    vus.add(q)
                    noms.append(q)
            for g in sieges:
                rid = g.get("role_id") or ""
                nom = self.NOMS_ROLE.get(rid) or (rid.capitalize() if rid else "")
                if nom and nom not in noms:
                    noms.append(nom)
            tours = (len(repl) // len(sieges)) + 1 if sieges else len(repl)
            st = d.get("statut") or "en_cours"
            if st == "termine":
                etape = "Séance terminée"
            elif st in ("erreur", "echec"):
                etape = "Séance interrompue"
            else:
                etape = "Tour " + str(tours)
            out.append({
                "id": d.get("id") or os.path.basename(f)[:-5],
                "sujet": (d.get("sujet") or "")[:120],
                "statut": st,
                "etape": etape,
                "participants": noms[:6],
                "repliques": len(repl),
                "tension": d.get("tension") or 0,
                "conclusion": (d.get("conclusion") or "")[:200],
                "age": age,
            })
        out.sort(key=lambda a: a["age"])
        return out[:9]

    def _agents(self, heures=2):
        """Etat des sessions Hermes, lu dans les journaux de tour du WebUI.

        Le journal change a chaque evenement (submitted, worker_started,
        assistant_started, completed) : sa date de modification est donc un
        indicateur d'activite fiable, et son dernier evenement donne l'etat.
        """
        d = "/opt/echo-show/.hermes/webui/sessions"
        titres = {}
        try:
            with open(os.path.join(d, "_index.json"), encoding="utf-8") as fh:
                for s in json.load(fh):
                    titres[s.get("session_id")] = s
        except Exception:  # noqa: BLE001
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
        maintenant = time.time()
        fenetre = heures * 3600
        # Liste d'affichage choisie par l'utilisateur : les "masquees" sortent de l'ecran,
        # les "epinglees" y restent meme hors fenetre. Les sessions ne sont jamais
        # touchees : on ne choisit que ce qui s'affiche.
        epingles, masques = [], []
        try:
            with open(os.path.join(KV_DIR, "agents-affichage.json"), encoding="utf-8") as fh:
                _af = json.load(fh)
            epingles = [str(x) for x in (_af.get("epingles") or [])]
            masques = [str(x) for x in (_af.get("masques") or [])]
        except Exception:  # noqa: BLE001
            pass
        out = []
        for sid, (m, f) in recents.items():
            age = int(maintenant - m)
            if sid in masques:
                continue
            if age > fenetre and sid not in epingles:
                continue
            dernier = None
            sujet = ""
            try:
                with open(f, encoding="utf-8", errors="replace") as fh:
                    for ligne in fh:
                        ligne = ligne.strip()
                        if not ligne:
                            continue
                        try:
                            o = json.loads(ligne)
                        except Exception:  # noqa: BLE001
                            continue
                        dernier = o
                        if o.get("event") == "submitted" and o.get("content"):
                            sujet = str(o["content"])
            except OSError:
                continue
            ev = (dernier or {}).get("event", "")
            # Les champs de la session disent la verite ; le texte du dernier message
            # n'est qu'un repli pour les formats qui ne les exposent pas.
            sig = _signaux(d, sid)
            if sig is None:
                etat = classe_etat(_dernier_texte(d, sid), ev, age)
            else:
                etat = classe_etat("", ev, age, flux=sig[0], attente=sig[1])
            meta = titres.get(sid) or {}
            out.append({
                "id": sid,
                "titre": (meta.get("title") or sid[:6]).replace("Pro · ", "").replace("Pro - ", ""),
                "modele": meta.get("model") or "",
                "age": age,
                "etat": etat,
                "sujet": " ".join(sujet.split())[:160],
                "epingle": sid in epingles,
                "url": BASE_PERSO + "/chat?resume=" + sid,
            })
        # Une session ouverte mais encore silencieuse n'a pas de journal recent :
        # _index.json la connait quand meme (updated_at), sinon elle resterait invisible.
        connus = {a["id"] for a in out}
        for sid, meta in titres.items():
            if sid in connus or sid in masques:
                continue
            maj = float(meta.get("updated_at") or 0)
            if not maj or (maintenant - maj) > fenetre:
                continue
            # au-dela de 6 h on ne garde que les sessions qui ont reellement servi :
            # un titre generique et aucun message = dechet de navigation.
            if heures > 6:
                _t = (meta.get("title") or "").strip().lower()
                if int(meta.get("message_count") or 0) < 2 or _t in (
                        "", "new chat", "nouvelle session", "sans titre", "untitled", "chat"):
                    continue
            out.append({
                "id": sid,
                "titre": (meta.get("title") or sid[:6]).replace("Pro · ", "").replace("Pro - ", ""),
                "modele": meta.get("model") or "",
                "age": int(maintenant - maj),
                "etat": "pret",
                "sujet": "",
                "epingle": sid in epingles,
                "url": BASE_PERSO + "/chat?resume=" + sid,
            })

        # Si le pousseur Pro est mort, l'ecran ne doit pas faire semblant : une carte le dit.
        try:
            with open(os.path.join(KV_DIR, "pro-sessions.json"), encoding="utf-8") as fh:
                _pj = json.load(fh)
            _retard = int(time.time()) - int(_pj.get("ts") or 0)
            if 300 < _retard < 21600:
                out.append({
                    "id": "pro-muet", "titre": "VPS Pro", "modele": "",
                    "age": _retard, "etat": "inactif", "sujet": "",
                    "moi": "Plus de nouvelles depuis " + str(_retard // 60) + " min.",
                    "toi": "Le pousseur est arrete : relance pro-pousse.py sur le VPS Pro.",
                    "pro": True,
                })
        except Exception:  # noqa: BLE001
            pass

        # Sessions poussees par le VPS Pro : autre machine, journaux inaccessibles d'ici.
        try:
            with open(os.path.join(KV_DIR, "pro-sessions.json"), encoding="utf-8") as fh:
                pj = json.load(fh)
            if int(time.time()) - int(pj.get("ts") or 0) < 120:
                for it in pj.get("sessions") or []:
                    if int(it.get("age") or 0) > 7200:
                        continue
                    # la decision d'etat est prise ici, pas sur le Pro : une regle
                    # corrigee cote pont s'applique sans redeployer le pousseur
                    it["etat"] = classe_etat(it.get("fin", ""), it.get("ev", ""), int(it.get("age") or 0))
                    it.pop("fin", None)
                    it.pop("ev", None)
                    it["pro"] = True
                    it["url"] = BASE_PRO + "/chat?resume=" + str(it.get("id") or "")
                    out.append(it)
        except Exception:  # noqa: BLE001
            pass
        out.sort(key=lambda a: (a.get("pro", False), a["id"]))  # ordre stable
        return out[:9]

    def do_GET(self):
        if self.path.rstrip("/") == "/health":
            return self._envoyer(200, json.dumps({"ok": True, "executed": FILE.executed}),
                                 "application/json")
        # Hermes OS : launcher + applications servies au navigateur de l'Echo.
        chemin = urllib.parse.urlparse(self.path).path
        if chemin == "/" or chemin == "":
            chemin = "/apps/launcher/index.html"
        if chemin == "/apps/manifeste.json":
            return self._envoyer(200, json.dumps(self._manifeste()), "application/json")
        if chemin == "/apps/etat.json":
            return self._envoyer(200, json.dumps(AFFICHAGE), "application/json")
        if chemin.startswith("/vnc/"):
            # Ecran virtuel du VPS (Xvfb :99 + x11vnc) vu depuis n'importe quel navigateur.
            # Passe par le pont : le port 6080 n'est pas ouvert et la route publique
            # /echo-<cle>/ porte deja le secret.
            return self._relais_vnc(chemin[len("/vnc"):])
        if chemin.startswith("/pro-code/"):
            _pc = chemin.strip("/").split("/")
            if len(_pc) == 3 and _pc[2] == "hermes-push-echo.service" and _code_pro_valide(_pc[1]):
                try:
                    with open(os.path.join(DIR, "hermes-push-echo.service"), encoding="utf-8") as fh:
                        return self._envoyer(200, fh.read(), "text/plain; charset=utf-8")
                except OSError:
                    return self._envoyer(404, "unite absente")
            if len(_pc) == 3 and _pc[2] == "conseil.py" and _code_pro_valide(_pc[1]):
                return self._envoyer(200, _script_conseil().replace("__JETON__", NOTIF_TOKEN),
                                     "text/plain; charset=utf-8")
            if len(_pc) == 3 and _pc[2] == "script.py" and _code_pro_valide(_pc[1]):
                return self._envoyer(200, _script_pro().replace("__JETON__", NOTIF_TOKEN),
                                     "text/plain; charset=utf-8")
            return self._envoyer(404, "code inconnu ou expire")
        if chemin.startswith("/pro/"):
            _pp = chemin.strip("/").split("/")
            if len(_pp) == 3 and NOTIF_TOKEN and _pp[1] == NOTIF_TOKEN and _pp[2] == "script.py":
                return self._envoyer(200, _script_pro().replace("__JETON__", NOTIF_TOKEN),
                                     "text/plain; charset=utf-8")
            return self._envoyer(404, "nope")
        if chemin == "/install-pluie.ps1":
            # Installe la pluie en VIDEO (mpv + mp4), sans navigateur.
            srcp = os.path.join(DIR, "apps", "pilote", "install-pluie.ps1")
            if not os.path.isfile(srcp):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(srcp, encoding="ascii", errors="replace") as fh:
                corps = fh.read()
            # la cle est injectee ici : le script peut ainsi remonter son journal
            corps = corps.replace("@CLE@", KEY)
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corps.encode("utf-8"))
            return

        if chemin == "/install-matrix.ps1":
            # Ecran de veille natif (.scr) : le script porte tout le C# et le compile
            # sur le PC. Aucun navigateur, aucun jeton necessaire.
            srcm = os.path.join(DIR, "apps", "pilote", "install-matrix.ps1")
            if not os.path.isfile(srcm):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(srcm, encoding="ascii", errors="replace") as fh:
                corps = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corps.encode("utf-8"))
            return

        if chemin == "/install-agent.ps1":
            # Le seul point d'entree qui pose l'agent au demarrage. Servi ICI pour
            # recevoir le jeton : sans lui l'agent refuse de demarrer.
            src = os.path.join(DIR, "apps", "pilote", "install-agent.ps1")
            if not os.path.isfile(src) or not METRIQUES:
                return self._envoyer(404, "indisponible", "text/plain; charset=utf-8")
            with open(src, encoding="utf-8") as fh:
                corps = fh.read().replace("<JETON>", METRIQUES)
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corps.encode("utf-8"))
            return

        if chemin == "/ecran.jpg":
            # Une image de l'ecran virtuel du VPS (Xvfb :99, 960x480).
            # Regenerée au plus ~7 fois par seconde ; sinon on ressert la
            # derniere, pour ne pas lancer un ffmpeg par requete du kiosque.
            maintenant = time.time()
            cache = getattr(Handler, "_ecran_cache", None)
            if not cache or maintenant - cache[0] > 0.14:
                try:
                    sortie = subprocess.run(
                        ["ffmpeg", "-f", "x11grab", "-video_size", "960x480",
                         "-i", ":99", "-frames:v", "1", "-f", "mjpeg", "-q:v", "6", "-"],
                        capture_output=True, timeout=6,
                        env=dict(os.environ, DISPLAY=":99"),
                    )
                    if sortie.returncode == 0 and sortie.stdout:
                        Handler._ecran_cache = (maintenant, sortie.stdout)
                        cache = Handler._ecran_cache
                except (OSError, subprocess.SubprocessError):
                    pass
            if not cache:
                return self._envoyer(503, "ecran indisponible", "text/plain; charset=utf-8")
            blob = cache[1]
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
            return

        if chemin == "/ecran.html":
            # Page du kiosque : affiche l'ecran virtuel en plein cadre.
            page = (
                "<!doctype html><meta charset=utf-8>"
                "<meta name=viewport content='width=device-width,initial-scale=1'>"
                "<style>html,body{margin:0;background:#000;height:100%;overflow:hidden}"
                "img{width:100vw;height:100vh;object-fit:contain;display:block}</style>"
                "<img id=v src='ecran.jpg' alt='ecran'>"
                "<script>var v=document.getElementById('v');"
                "function suite(){var i=new Image();"
                "i.onload=function(){v.src=i.src;setTimeout(suite,110);};"
                "i.onerror=function(){setTimeout(suite,900);};"
                "i.src='ecran.jpg?t='+Date.now();}"
                "setTimeout(suite,150);</script>"
            )
            return self._envoyer(200, page, "text/html; charset=utf-8")

        if chemin == "/pluie.vbs":
            # Raccourci autonome : ecrit son script de pilotage puis lance la video.
            fv = os.path.join(DIR, "apps", "pilote", "pluie.vbs")
            if not os.path.isfile(fv):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(fv, "rb") as fh:
                blob = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
            return

        if chemin in ("/pluie.mp4", "/mpv.zip"):
            # Gros fichiers binaires : la video de pluie de code et le lecteur
            # portable. Servis en octets, sans transformation.
            fbin = os.path.join(DIR, "apps", "pilote", chemin.lstrip("/"))
            if not os.path.isfile(fbin):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(fbin, "rb") as fh:
                blob = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
            return

        if chemin == "/matrix.b64" or chemin == "/matrix.ver":
            # L'agent PC se sert ici : base64 en texte pour echapper a l'antivirus
            # qui coupe les telechargements d'executables, et une empreinte pour
            # ne retelecharger que si la version a change.
            fscr = os.path.join(DIR, "apps", "pilote", "matrix.scr")
            if not os.path.isfile(fscr):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(fscr, "rb") as fh:
                blob = fh.read()
            if chemin == "/matrix.ver":
                corps = hashlib.sha256(blob).hexdigest()[:16]
            else:
                corps = base64.b64encode(blob).decode("ascii")
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(corps.encode("ascii"))
            return

        if chemin == "/matrix.scr":
            # Binaire de l'ecran de veille, compile et verifie cote serveur.
            # On sert le .exe tel quel : Add-Type sur le PC produisait un assembly
            # que Windows refusait de lancer ("pas une application valide").
            fscr = os.path.join(DIR, "apps", "pilote", "matrix.scr")
            if not os.path.isfile(fscr):
                return self._envoyer(404, "absent", "text/plain; charset=utf-8")
            with open(fscr, "rb") as fh:
                blob = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(blob)))
            self.end_headers()
            self.wfile.write(blob)
            return

        if chemin == "/matrix":
            # URL stable pour le plein ecran PC : sert toujours la derniere version
            # publiee de l'ecran de veille, quel que soit son app-<crc>.html.
            meta = {}
            try:
                with open(os.path.join(DIR, "apps", "veille", "app.json"), encoding="utf-8") as fh:
                    meta = json.load(fh)
            except Exception:  # noqa: BLE001
                meta = {}
            f = os.path.join(DIR, "apps", "veille", meta.get("fichier") or "index.html")
            if not os.path.isfile(f):
                return self._envoyer(404, "veille absente", "text/plain; charset=utf-8")
            with open(f, "rb") as fh:
                corps = fh.read()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(corps)))
            self.end_headers()
            self.wfile.write(corps)
            return

        if chemin.startswith("/cam/"):
            # Relais du flux MJPEG de DroidCam (Echo) : la page est servie en HTTPS,
            # elle ne peut pas lire http://192.168.1.50:4747/video directement.
            cle_cam = chemin.split("/cam/", 1)[1].strip("/")
            if cle_cam != KEY:
                return self._envoyer(404, "nope")
            try:
                amont = urllib.request.urlopen("http://IP-DE-LECHO:4747/video", timeout=10)
            except Exception:  # noqa: BLE001
                return self._envoyer(503, "camera hors ligne", "text/plain; charset=utf-8")
            self.send_response(200)
            self.send_header("Content-Type", amont.headers.get("Content-Type") or
                             "multipart/x-mixed-replace; boundary=--BoundaryString")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            try:
                while True:
                    bloc = amont.read(8192)
                    if not bloc:
                        break
                    self.wfile.write(bloc)
            except Exception:  # noqa: BLE001
                pass
            finally:
                try:
                    amont.close()
                except Exception:  # noqa: BLE001
                    pass
            return

        if chemin == "/sessions.json":
            # Toutes les sessions connues, sans filtre : sert au panneau "ajouter".
            d = "/opt/echo-show/.hermes/webui/sessions"
            titres = {}
            try:
                with open(os.path.join(d, "_index.json"), encoding="utf-8") as fh:
                    for it in json.load(fh):
                        titres[it.get("session_id")] = it
            except Exception:  # noqa: BLE001
                pass
            masques, epingles = [], []
            try:
                with open(os.path.join(KV_DIR, "agents-affichage.json"), encoding="utf-8") as fh:
                    _af = json.load(fh)
                masques = [str(x) for x in (_af.get("masques") or [])]
                epingles = [str(x) for x in (_af.get("epingles") or [])]
            except Exception:  # noqa: BLE001
                pass
            vus, liste = {}, []
            for f in glob.glob(os.path.join(d, "_turn_journal", "*.jsonl")):
                sid = os.path.basename(f).split("~")[0]
                try:
                    m = os.path.getmtime(f)
                except OSError:
                    continue
                if sid not in vus or m > vus[sid]:
                    vus[sid] = m
            maintenant = time.time()
            for sid, m in vus.items():
                meta = titres.get(sid) or {}
                age = int(maintenant - m)
                liste.append({
                    "id": sid,
                    "titre": (meta.get("title") or sid[:6]).replace("Pro · ", "").replace("Pro - ", ""),
                    "age": age,
                    "epingle": sid in epingles,
                    "masque": sid in masques,
                    # "affiche" = ce que l'ecran montre vraiment (fenetre 2 h ou epingle)
                    "affiche": (sid not in masques) and (age <= 7200 or sid in epingles),
                })
            # Une session retiree dont le journal a disparu doit rester recuperable :
            # sinon elle est masquee pour toujours et introuvable dans la liste.
            connus = set(x["id"] for x in liste)
            for sid in list(masques) + [e for e in epingles if e not in masques]:
                if sid in connus:
                    continue
                meta = titres.get(sid) or {}
                liste.append({
                    "id": sid,
                    "titre": (meta.get("title") or sid[:12]).replace("Pro · ", "").replace("Pro - ", ""),
                    "age": 10 ** 6,
                    "epingle": sid in epingles,
                    "masque": sid in masques,
                    "affiche": False,
                })
            liste.sort(key=lambda x: x["age"])
            return self._envoyer(200, json.dumps(liste[:60]), "application/json")

        if chemin == "/conseil.json":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if (q.get("k") or [""])[0] != KEY:
                return self._envoyer(404, "{}", "application/json")
            try:
                with open(os.path.join(KV_DIR, "conseil.json"), encoding="utf-8") as fh:
                    d = json.load(fh)
            except Exception:  # noqa: BLE001
                d = {"ts": 0, "seances": []}
            return self._envoyer(200, json.dumps(d), "application/json")

        if chemin == "/salles.json":
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if (q.get("k") or [""])[0] != KEY:
                return self._envoyer(404, "{}", "application/json")
            try:
                return self._envoyer(200, json.dumps(self._salles()), "application/json")
            except Exception:  # noqa: BLE001
                return self._envoyer(500, "[]", "application/json")

        if chemin == "/agents.json":
            # Titres de session = prive : exige la cle de l'app.
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if (q.get("k") or [""])[0] != KEY:
                return self._envoyer(404, "{}", "application/json")
            try:
                try:
                    h = int((q.get("h") or ["2"])[0])
                except ValueError:
                    h = 2
                h = max(1, min(24, h))
                return self._envoyer(200, json.dumps(self._agents(h)), "application/json")
            except Exception as exc:  # noqa: BLE001
                return self._envoyer(500, json.dumps({"err": str(exc)}), "application/json")
        if chemin == "/apps/pixel/liste.json":
            # Un fichier déposé dans scenes/ devient une scène disponible : pas de catalogue
            # à tenir à jour, et les sous-agents peuvent en ajouter en parallèle.
            dossier = os.path.join(DIR, "apps", "pixel", "scenes")
            try:
                noms = sorted(f for f in os.listdir(dossier) if f.endswith(".js"))
            except OSError:
                noms = []
            return self._envoyer(200, json.dumps(noms), "application/json")
        if chemin.startswith("/apps/") or chemin == "/apps":
            rel = chemin[len("/apps"):].strip("/") or "launcher/index.html"
            racine = os.path.realpath(os.path.join(DIR, "apps"))
            cible = os.path.realpath(os.path.join(racine, rel))
            if not cible.startswith(racine + os.sep) or not os.path.isfile(cible):
                return self._envoyer(404, "application absente\n")
            with open(cible, "rb") as f:
                data = f.read()
            ctype = {"html": "text/html; charset=utf-8", "js": "text/javascript",
                     "css": "text/css", "png": "image/png", "svg": "image/svg+xml",
                     "json": "application/json"}.get(cible.rsplit(".", 1)[-1],
                                                     "application/octet-stream")
            return self._envoyer(200, data, ctype)
        if self.route_metriques():
            return
        action = self._routes()
        if action is None:
            return self._envoyer(404, "nope")
        if action.startswith("web/"):
            return self.proxy_web(action[4:])
        if action.startswith("kv/"):
            nom = nom_kv(action[3:])
            if nom is None:
                return self._envoyer(400, "cle invalide\n")
            chemin = os.path.join(KV_DIR, nom + ".json")
            if not os.path.isfile(chemin):
                return self._envoyer(200, "{}", "application/json")
            with open(chemin, "rb") as f:
                return self._envoyer(200, f.read(), "application/json")
        if action == "next":
            job = FILE.prendre(WAIT_JOB)
            if job is None:
                return self._envoyer(204, "")
            jid, cmd = job
            b64 = base64.b64encode(cmd.encode("utf-8")).decode("ascii")
            return self._envoyer(200, "id=%s\nsh=%s\n" % (jid, b64))
        if action == "ping":
            FILE.last_ping = time.time()
            FILE.agent_id = self.headers.get("X-Agent", "-")
            return self._envoyer(200, "ok\n")
        if action.startswith("media/"):
            # medias recus par le bot, servis pour etre affiches sur l'Echo
            nom = os.path.basename(action[6:])
            chemin = os.path.join(MEDIA, nom)
            if not nom or not os.path.isfile(chemin):
                return self._envoyer(404, "media absent\n")
            with open(chemin, "rb") as f:
                data = f.read()
            ext = nom.rsplit(".", 1)[-1].lower()
            ctype = {"png": "image/png", "jpg": "image/jpeg",
                     "jpeg": "image/jpeg", "webp": "image/webp",
                     "gif": "image/gif", "mp4": "video/mp4", "m4v": "video/mp4",
                     "webm": "video/webm", "mov": "video/quicktime",
                     "mp3": "audio/mpeg", "m4a": "audio/mp4"}.get(ext, "application/octet-stream")
            # Chromium n'accepte de lire une video que s'il peut demander des tranches (Range) :
            # sans 206/Content-Range il affiche l'image et reste a 0:00.
            plage = (self.headers.get("Range") or "").strip()
            m_r = re.match(r"bytes=(\d*)-(\d*)$", plage)
            if m_r and (m_r.group(1) or m_r.group(2)):
                debut = int(m_r.group(1) or 0)
                fin = int(m_r.group(2)) if m_r.group(2) else len(data) - 1
                fin = min(fin, len(data) - 1)
                if debut <= fin:
                    return self._envoyer(206, data[debut:fin + 1], ctype,
                                         {"Content-Range": "bytes %d-%d/%d"
                                          % (debut, fin, len(data)),
                                          "Accept-Ranges": "bytes"})
            return self._envoyer(200, data, ctype, {"Accept-Ranges": "bytes"})
        if action.startswith("file/"):
            # distribution des scripts d'agent (liste blanche, cle d'agent requise)
            nom = action[5:]
            chemin = os.path.join(DIR, nom)
            if nom not in ("agent-pc.py", "agent.sh", "resoudre-adb.py",
                           "tailscale-android.apk", "echo.conf", "bot-avatar.png") \
                    or not os.path.isfile(chemin):
                return self._envoyer(404, "inconnu\n")
            with open(chemin, "rb") as f:
                data = f.read()
            ctype = ("application/vnd.android.package-archive" if nom.endswith(".apk")
                     else "image/png" if nom.endswith(".png")
                     else "text/plain; charset=utf-8")
            return self._envoyer(200, data, ctype)
        if action == "capture/ts":
            # version legere de la capture : l'app « Second ecran » la sonde souvent et ne
            # telecharge l'image que quand elle a change. Cette sonde vaut aussi preuve de
            # presence du lecteur (garde-fou du mode miroir).
            MIROIR["vu"] = time.time()
            chemin = os.path.join(KV_DIR, "pccapture.jpg")
            ts = os.path.getmtime(chemin) if os.path.isfile(chemin) else 0
            return self._envoyer(200, json.dumps({"ts": round(ts, 3)}), "application/json")
        if action == "capture":
            # derniere capture d'ecran envoyee par le PC (affichee par apps/pilote)
            chemin = os.path.join(KV_DIR, "pccapture.jpg")
            if not os.path.isfile(chemin):
                return self._envoyer(404, "capture absente\n")
            with open(chemin, "rb") as f:
                return self._envoyer(200, f.read(), "image/jpeg")
        return self._envoyer(404, "nope")

    def do_POST(self):
        # POST /notif/<jeton>  — hors /a/<cle>/ : _routes() renvoie None ici.
        _p = urllib.parse.urlparse(self.path).path.strip("/").split("/")
        if len(_p) == 2 and _p[0] == "pro":
            if not NOTIF_TOKEN or _p[1] != NOTIF_TOKEN:
                return self._envoyer(404, "nope")
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                obj = json.loads(brut)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            sessions = obj.get("sessions") if isinstance(obj, dict) else None
            if not isinstance(sessions, list):
                return self._envoyer(400, json.dumps({"ok": False, "err": "sessions manquant"}),
                                     "application/json")
            propre = []
            for it in sessions[:6]:
                if not isinstance(it, dict):
                    continue
                propre.append({
                    "id": str(it.get("id") or "")[:40],
                    "titre": str(it.get("titre") or "Pro")[:40],
                    "etat": str(it.get("etat") or "pret")[:10],
                    "ev": str(it.get("ev") or "")[:24],
                    "fin": str(it.get("fin") or "")[:1200],
                    "age": max(0, int(it.get("age") or 0)),
                    "moi": str(it.get("moi") or "")[:220],
                    "toi": str(it.get("toi") or "")[:220],
                    "pro": True,
                })
            with open(os.path.join(KV_DIR, "pro-sessions.json"), "w", encoding="utf-8") as fh:
                json.dump({"ts": int(time.time()), "sessions": propre}, fh)
            return self._envoyer(200, json.dumps({"ok": True, "n": len(propre)}), "application/json")
        if len(_p) == 3 and _p[0] == "a" and _p[2] == "affichage" and KEY and _p[1] == KEY:
            # Retire ou remet des sessions sur l'ecran. Aucune session n'est touchee.
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                obj = json.loads(brut)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            action = str((obj or {}).get("action") or "")
            ids = [str(x)[:80] for x in ((obj or {}).get("ids") or [])]
            chemin = os.path.join(KV_DIR, "agents-affichage.json")
            try:
                with open(chemin, encoding="utf-8") as fh:
                    etat = json.load(fh)
            except Exception:  # noqa: BLE001
                etat = {}
            epingles = [str(x) for x in (etat.get("epingles") or [])]
            masques = [str(x) for x in (etat.get("masques") or [])]
            if action == "masquer":
                for sid in ids:
                    if sid not in masques:
                        masques.append(sid)
                    if sid in epingles:
                        epingles.remove(sid)
            elif action == "afficher":
                for sid in ids:
                    if sid not in epingles:
                        epingles.append(sid)
                    if sid in masques:
                        masques.remove(sid)
            elif action == "auto":
                for sid in ids:
                    if sid in epingles:
                        epingles.remove(sid)
                    if sid in masques:
                        masques.remove(sid)
            else:
                return self._envoyer(400, json.dumps({"ok": False, "err": "action inconnue"}),
                                     "application/json")
            temporaire = chemin + ".tmp"
            with open(temporaire, "w", encoding="utf-8") as fh:
                json.dump({"epingles": epingles[-80:], "masques": masques[-200:]}, fh)
            os.replace(temporaire, chemin)
            return self._envoyer(200, json.dumps({"ok": True, "epingles": len(epingles),
                                                  "masques": len(masques)}), "application/json")

        if len(_p) == 3 and _p[0] == "a" and _p[2] == "supprimer" and KEY and _p[1] == KEY:
            # Deplace des sessions vers _corbeille : rien n'est detruit, tout est reversible.
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                obj = json.loads(brut)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            ids = obj.get("ids") if isinstance(obj, dict) else None
            if not isinstance(ids, list) or not ids:
                return self._envoyer(400, json.dumps({"ok": False, "err": "ids manquant"}),
                                     "application/json")
            dossier = os.path.join("/opt/echo-show/.hermes/webui/sessions")
            corbeille = os.path.join(dossier, "_corbeille")
            os.makedirs(corbeille, exist_ok=True)
            fait, rates = [], []
            for sid in ids[:40]:
                sid = str(sid).replace("/", "").replace("..", "")[:80]
                src = os.path.join(dossier, sid + ".json")
                if not sid or not os.path.isfile(src):
                    rates.append(sid)
                    continue
                try:
                    os.replace(src, os.path.join(corbeille, sid + ".json"))
                    fait.append(sid)
                except OSError:
                    rates.append(sid)
            CACHE_SESS.clear()
            return self._envoyer(200, json.dumps({"ok": True, "fait": fait, "rates": rates}),
                                 "application/json")

        if len(_p) == 2 and _p[0] == "conseil":
            if not NOTIF_TOKEN or _p[1] != NOTIF_TOKEN:
                return self._envoyer(404, "nope")
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                obj = json.loads(brut)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            seances = obj.get("seances") if isinstance(obj, dict) else None
            if not isinstance(seances, list):
                return self._envoyer(400, json.dumps({"ok": False, "err": "seances manquant"}),
                                     "application/json")
            propre = []
            for it in seances[:12]:
                if not isinstance(it, dict):
                    continue
                sieges = []
                for g in (it.get("sieges") or [])[:10]:
                    if not isinstance(g, dict):
                        continue
                    sieges.append({
                        "role": str(g.get("role") or "")[:14],
                        "nom": str(g.get("nom") or "")[:18],
                    })
                propre.append({
                    "id": str(it.get("id") or "")[:64],
                    "sujet": str(it.get("sujet") or "")[:140],
                    "etape": str(it.get("etape") or "")[:28],
                    "statut": str(it.get("statut") or "")[:14],
                    "sieges": sieges,
                    "repliques": max(0, int(it.get("repliques") or 0)),
                    "tension": max(0, min(100, int(it.get("tension") or 0))),
                    "age": max(0, int(it.get("age") or 0)),
                })
            with open(os.path.join(KV_DIR, "conseil.json"), "w", encoding="utf-8") as fh:
                json.dump({"ts": int(time.time()), "seances": propre}, fh)
            return self._envoyer(200, json.dumps({"ok": True, "n": len(propre)}), "application/json")

        if len(_p) == 2 and _p[0] == "notif":
            jeton = _p[1]
            if not NOTIF_TOKEN or jeton != NOTIF_TOKEN:
                return self._envoyer(404, "nope")
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                obj = json.loads(brut)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            titre = str(obj.get("titre") or "").strip()[:120]
            if not titre:
                return self._envoyer(400, json.dumps({"ok": False, "err": "titre manquant"}),
                                     "application/json")
            # File d'attente : plusieurs agents peuvent finir en meme temps, l'Echo les
            # affiche l'une apres l'autre, jamais en s'ecrasant (kv/notifs.json = liste).
            chemin = os.path.join(KV_DIR, "notifs.json")
            liste = []
            try:
                with open(chemin, encoding="utf-8") as f:
                    liste = json.load(f)
                if not isinstance(liste, list):
                    liste = []
            except Exception:  # noqa: BLE001
                liste = []
            nid = max([int(x.get("id") or 0) for x in liste if isinstance(x, dict)] or [0]) + 1
            liste.append({"id": nid,
                          "titre": titre,
                          "texte": str(obj.get("texte") or "")[:400],
                          "ic": str(obj.get("ic") or "\U0001F514")[:4],
                          "src": str(obj.get("src") or "")[:40],
                          "ts": int(time.time())})
            liste = [x for x in liste if isinstance(x, dict)][-20:]   # 20 dernieres
            with open(chemin, "w", encoding="utf-8") as f:
                json.dump(liste, f, ensure_ascii=False)
            log("notif #%d: %s" % (nid, titre))
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        if self._routes() == "ia":
            # Cerveau de l'IA qui joue : la page envoie l'ecran + son etat, le pont interroge
            # le modele de vision (Groq, gratuit) et rend la pensee + l'action a executer.
            # La cle reste ici, jamais dans la page.
            n = int(self.headers.get("Content-Length") or 0)
            brut = self.rfile.read(n).decode("utf-8", "replace") if n else "{}"
            try:
                rep = ia_decider(json.loads(brut))
            except Exception as e:  # noqa: BLE001
                log("ia: KO (%s)" % e)
                rep = {"erreur": str(e)[:160]}
            return self._envoyer(200, json.dumps(rep, ensure_ascii=False), "application/json")
        if self._routes() == "vitrine/vu":
            VITRINE["vu"] = time.time()
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        if self._routes() == "vitrine/fin":
            try:
                fait = fin_vitrine()
            except Exception as e:  # noqa: BLE001
                fait = "KO %s" % e
            return self._envoyer(200, json.dumps({"ok": True, "fait": str(fait)[:120]}),
                                 "application/json")
        p_m = urllib.parse.urlparse(self.path).path.strip("/").split("/")
        if len(p_m) == 3 and p_m[0] == "metriques" and p_m[2] == "ack":
            n_a = int(self.headers.get("Content-Length") or 0)
            raw_a = self.rfile.read(n_a).decode("utf-8", "replace") if n_a else ""
            if not METRIQUES or p_m[1] != METRIQUES:
                return self._envoyer(404, json.dumps({"ok": False}), "application/json")
            if len(raw_a) > 4000:
                return self._envoyer(413, json.dumps({"ok": False}), "application/json")
            try:
                json.loads(raw_a)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            os.makedirs(KV_DIR, exist_ok=True)
            chemin = os.path.join(KV_DIR, "pcack.json")
            # Deux agents peuvent repondre au meme ordre (un ancien et un a jour).
            # L'ancien ne connait pas certaines commandes et repond "action inconnue" :
            # son accuse ne doit pas ecraser celui de l'agent qui a vraiment execute,
            # sinon l'ecran annonce un echec alors que l'action a eu lieu.
            try:
                neuf = json.loads(raw_a.strip() or "{}")
            except ValueError:
                neuf = {}
            if isinstance(neuf, dict) and not neuf.get("version"):
                ancien = {}
                try:
                    with open(chemin) as fh:
                        ancien = json.load(fh)
                except (OSError, ValueError):
                    ancien = {}
                if (isinstance(ancien, dict) and ancien.get("version")
                        and str(neuf.get("out") or "").startswith("action inconnue")):
                    return self._envoyer(200, json.dumps({"ok": True, "ignore": True}),
                                         "application/json")
            tmp = chemin + ".tmp"
            with open(tmp, "w") as f:
                f.write(raw_a.strip() or "{}")
            os.replace(tmp, chemin)
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        if len(p_m) == 3 and p_m[0] == "metriques" and p_m[2] == "capture":
            # L'agent du PC renvoie la capture d'ecran en base64 (JPEG ~100 Ko) : l'Echo l'affiche.
            # Ecriture atomique : une capture tronquee ne doit jamais remplacer la precedente.
            n_c = int(self.headers.get("Content-Length") or 0)
            raw_c = self.rfile.read(n_c).decode("utf-8", "replace") if n_c else ""
            if not METRIQUES or p_m[1] != METRIQUES:
                return self._envoyer(404, json.dumps({"ok": False}), "application/json")
            if len(raw_c) > 2000000:
                return self._envoyer(413, json.dumps({"ok": False, "err": "trop gros"}),
                                     "application/json")
            try:
                img = base64.b64decode(json.loads(raw_c).get("image") or "", validate=False)
            except Exception:  # noqa: BLE001
                img = b""
            if not (img[:2] == b"\xff\xd8" or img[:8] == b"\x89PNG\r\n\x1a\n") or len(img) < 2000:
                return self._envoyer(400, json.dumps({"ok": False, "err": "image invalide"}),
                                     "application/json")
            os.makedirs(KV_DIR, exist_ok=True)
            chemin = os.path.join(KV_DIR, "pccapture.jpg")
            tmp = chemin + ".tmp"
            with open(tmp, "wb") as f:
                f.write(img)
            os.replace(tmp, chemin)
            log("capture PC recue: %d o" % len(img))
            return self._envoyer(200, json.dumps({"ok": True, "octets": len(img)}),
                                 "application/json")
        if len(p_m) == 3 and p_m[0] == "metriques" and p_m[2] in ("fenetres", "scene", "etatpc"):
            # listes de fenetres et scenes enregistrees : l'agent du PC pousse, l'Echo lit.
            n_s = int(self.headers.get("Content-Length") or 0)
            raw_s = self.rfile.read(n_s).decode("utf-8", "replace") if n_s else ""
            if not METRIQUES or p_m[1] != METRIQUES:
                return self._envoyer(404, json.dumps({"ok": False}), "application/json")
            if len(raw_s) > 200000:
                return self._envoyer(413, json.dumps({"ok": False, "err": "trop gros"}),
                                     "application/json")
            try:
                objet = json.loads(raw_s)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            os.makedirs(KV_DIR, exist_ok=True)
            if p_m[2] == "fenetres":
                chemin = os.path.join(KV_DIR, "fenetres.json")
                a_ecrire = objet
            elif p_m[2] == "etatpc":
                # petit etat affiche sur l'Echo : son coupe/remis, ecran eteint/allume
                chemin = os.path.join(KV_DIR, "pcsys.json")
                a_ecrire = objet
            else:
                # une scene = un nom ; on remplace celle du meme nom, les autres restent
                nom = str(objet.get("nom") or "Scene")[:40]
                objet["nom"] = nom
                objet["ts"] = int(time.time())
                chemin = os.path.join(KV_DIR, "scenes.json")
                scenes = {}
                if os.path.isfile(chemin):
                    try:
                        with open(chemin, encoding="utf-8") as f:
                            scenes = json.load(f)
                    except Exception:  # noqa: BLE001
                        scenes = {}
                if not isinstance(scenes, dict):
                    scenes = {}
                scenes[nom] = objet
                a_ecrire = scenes
            tmp = chemin + ".tmp"
            with open(tmp, "w") as f:
                json.dump(a_ecrire, f, ensure_ascii=False)
            os.replace(tmp, chemin)
            log("scene: %s ecrite (%d fenetres)"
                % (p_m[2], len(objet.get("fenetres") or [])))
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        if len(p_m) == 2 and p_m[0] == "metriques":
            n0 = int(self.headers.get("Content-Length") or 0)
            raw0 = self.rfile.read(n0).decode("utf-8", "replace") if n0 else ""
            if not METRIQUES or p_m[1] != METRIQUES:
                return self._envoyer(404, json.dumps({"ok": False}), "application/json")
            if len(raw0) > 200000:
                return self._envoyer(413, json.dumps({"ok": False, "err": "trop gros"}),
                                     "application/json")
            try:
                json.loads(raw0)
            except ValueError:
                return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                     "application/json")
            os.makedirs(KV_DIR, exist_ok=True)
            chemin = os.path.join(KV_DIR, "pc.json")
            tmp = chemin + ".tmp"
            with open(tmp, "w") as f:
                f.write(raw0)
            os.replace(tmp, chemin)
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        action = self._routes()
        if action is None:
            return self._envoyer(404, "nope")
        if action.startswith("web/"):
            return self.proxy_web(action[4:])
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n).decode("utf-8", "replace") if n else ""
        if action == "ping":
            FILE.last_ping = time.time()
            FILE.agent_id = self.headers.get("X-Agent", "-")
            return self._envoyer(200, "ok\n")
        if action.startswith("reset/"):
            cible = (action[6:] or "").strip("/")
            faits = []
            if cible == "tout":
                os.makedirs(KV_DIR, exist_ok=True)
                for f in sorted(os.listdir(KV_DIR)):
                    if f.endswith(".json") and f != "veillepc.json":   # on garde le reglage de veille
                        with open(os.path.join(KV_DIR, f), "w") as fh:
                            fh.write("{}")
                        faits.append(f[:-5])
            else:
                nom = nom_kv(cible)
                if nom is None:
                    return self._envoyer(400, json.dumps({"ok": False, "err": "cle invalide"}),
                                         "application/json")
                os.makedirs(KV_DIR, exist_ok=True)
                with open(os.path.join(KV_DIR, nom + ".json"), "w") as fh:
                    fh.write("{}")
                faits.append(nom)
            return self._envoyer(200, json.dumps({"ok": True, "remis": faits}),
                                 "application/json")
        if action.startswith("kv/"):
            nom = nom_kv(action[3:])
            if nom is None:
                return self._envoyer(400, json.dumps({"ok": False, "err": "cle invalide"}),
                                     "application/json")
            if len(raw) > 200000:
                return self._envoyer(413, json.dumps({"ok": False, "err": "trop gros"}),
                                     "application/json")
            if raw.strip():
                try:
                    json.loads(raw)
                except ValueError:
                    return self._envoyer(400, json.dumps({"ok": False, "err": "json invalide"}),
                                         "application/json")
            os.makedirs(KV_DIR, exist_ok=True)
            chemin = os.path.join(KV_DIR, nom + ".json")
            tmp = chemin + ".tmp"
            with open(tmp, "w") as f:
                f.write(raw.strip() or "{}")
            os.replace(tmp, chemin)
            return self._envoyer(200, json.dumps({"ok": True}), "application/json")
        if action == "affiche":
            # POST du corps = URL a afficher (page ou image)
            url = raw.strip()
            res = afficher_url(url)
            if res is None:
                return self._envoyer(400, json.dumps({"ok": False, "err": "url invalide"}),
                                     "application/json")
            return self._envoyer(200, json.dumps({"ok": res["code"] == 0,
                                                  "out": (res["out"] or "").strip()[:120]}),
                                 "application/json")
        if action.startswith("app/"):
            _doux = "doux=1" in (urllib.parse.urlparse(self.path).query or "")
            res = lancer_app(action[4:].strip("/"), doux=_doux)
            if res is None:
                return self._envoyer(404, json.dumps({"ok": False, "err": "app inconnue"}),
                                     "application/json")
            _ok = (res.get("code") == 0) if isinstance(res, dict) else True
            return self._envoyer(200, json.dumps({"ok": _ok, "fait": str(res)[:120]}),
                                 "application/json")
        if action == "kiosque":
            res = retour_kiosque()
            return self._envoyer(200, json.dumps({"ok": res["code"] == 0}), "application/json")
        if action.startswith("deck/"):
            # boutons du deck : catalogue ferme, aucune execution arbitraire
            nom = action[5:]
            cmd = ACTIONS.get(nom)
            if not cmd:
                return self._envoyer(404, json.dumps({"ok": False, "err": "bouton inconnu"}),
                                     "application/json")
            jid = FILE.pousser(cmd)
            res = FILE.attendre(jid, 12)
            if res is None:
                return self._envoyer(504, json.dumps({"ok": False, "err": "pas de reponse"}),
                                     "application/json")
            return self._envoyer(200, json.dumps({"ok": res["code"] == 0,
                                                  "out": (res["out"] or "").strip()[:160]}),
                                 "application/json")
        if action == "push":
            # outil de test/DEBUG, reserve au VPS (jamais expose sur internet).
            # Caddy proxifie depuis 127.0.0.1 : c'est donc l'absence d'en-tete X-Forwarded-For
            # qui distingue un appel local d'un appel venu d'internet.
            if (self.client_address[0] not in ("127.0.0.1", "::1")
                    or self.headers.get("X-Forwarded-For")):
                return self._envoyer(403, "local seulement\n")
            cmd = raw.strip()
            if not cmd:
                return self._envoyer(400, "commande vide\n")
            jid = FILE.pousser(cmd)
            res = FILE.attendre(jid, WAIT_RESULT)
            if res is None:
                return self._envoyer(504, json.dumps({"ok": False, "err": "pas de reponse agent"}),
                                     "application/json")
            return self._envoyer(200, json.dumps({"ok": True, "code": res["code"],
                                                  "out": res["out"],
                                                  "img": bool(res["img"])}),
                                 "application/json")
        if action == "out":
            d = {}
            for line in raw.split("\n"):
                if "=" in line:
                    k, v = line.split("=", 1)
                    d[k.strip()] = v.strip()
            jid = d.get("id", "")
            try:
                code = int(d.get("code") or 0)
            except ValueError:
                code = -1
            try:
                out = base64.b64decode(d.get("out") or "").decode("utf-8", "replace")
            except Exception:
                out = ""
            img = None
            if d.get("img"):
                try:
                    img = base64.b64decode(d["img"])
                except Exception:
                    img = None
            ok = FILE.deposer(jid, code, out, img)
            return self._envoyer(200 if ok else 410, "ok\n" if ok else "inconnu\n")
        return self._envoyer(404, "nope")


def servir():
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    srv.daemon_threads = True
    log("http: 127.0.0.1:%d" % PORT)
    srv.serve_forever()


# ---------------------------------------------------------------- Telegram
def tg(methode, params=None, fichiers=None, timeout=40):
    url = "%s/bot%s/%s" % (TG_API, TG_TOKEN, methode)
    if fichiers:
        frontiere = "----eb" + secrets.token_hex(8)
        corps = b""
        for k, v in (params or {}).items():
            corps += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n"
                      % (frontiere, k, v)).encode("utf-8")
        for k, (nom, data, ctype) in fichiers.items():
            corps += ("--%s\r\nContent-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\n"
                      "Content-Type: %s\r\n\r\n" % (frontiere, k, nom, ctype)).encode("utf-8")
            corps += data + b"\r\n"
        corps += ("--%s--\r\n" % frontiere).encode("utf-8")
        req = urllib.request.Request(url, data=corps, method="POST")
        req.add_header("Content-Type", "multipart/form-data; boundary=%s" % frontiere)
    else:
        data = urllib.parse.urlencode(params or {}).encode("utf-8")
        req = urllib.request.Request(url, data=data, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def dire(chat, texte):
    """Envoie un message au chat, en reessayant : un incident reseau ne doit pas
    avaler un accuse de reception (vecu : 'sendMessage KO: Connection reset by peer'
    juste apres une photo, et l'utilisateur n'a jamais su que son envoi etait passe)."""
    for morceau in decouper(texte, 3800):
        for essai in range(3):
            try:
                tg("sendMessage", {"chat_id": chat, "text": morceau,
                                   "disable_web_page_preview": "true"})
                break
            except Exception as e:  # noqa: BLE001
                if essai == 2:
                    log("sendMessage KO: %s" % e)
                else:
                    time.sleep(1.5 * (essai + 1))


def decouper(t, n):
    return [t[i:i + n] for i in range(0, len(t), n)] or [""]


# ---------------------------------------------------------------- cerveau IA du jeu
IA = {"modele": os.environ.get("IA_MODELE", "qwen/qwen3.8-27b"),
      "cle": "", "dernier": 0.0, "appels": 0, "jour": "", "budget": 600, "min_ecart": 6.0}
IA_SYSTEME = (
    "Tu joues a Pokemon Rouge Feu (GBA). Objectif: le premier badge, a Argenta. "
    "Une seule action a la fois: marcher dans une direction ~1,5 s, appuyer A/B/START, ou attendre. "
    'Dialogue ou menu ouvert: action obligatoire {"type":"press","bouton":"A"}, jamais attendre. '
    'Ecran titre (APPUYEZ SUR START) ou logo: {"type":"press","bouton":"START"}. '
    "Ecran noir ou transition: attends. Pour sortir d'une maison: descends vers la porte. "
    "Reponds UNIQUEMENT en JSON: "
    '{"pensee":"<=18 mots en francais: ce que tu vois et pourquoi",'
    '"action":{"type":"direction","dir":"UP|DOWN|LEFT|RIGHT","ms":1500}} '
    'ou {"action":{"type":"press","bouton":"A"}} ou {"action":{"type":"attendre"}}.'
)


def _ia_env():
    """Cles des fournisseurs gratuits, lues dans .env.ia (600) puis .env."""
    if IA.get("env"):
        return IA["env"]
    d = {}
    for chemin in (os.path.join(DIR, ".env.ia"), os.path.join(DIR, ".env"),
                   "/opt/echo-show/.hermes/.env"):
        try:
            with open(chemin, encoding="utf-8") as f:
                for ligne in f:
                    ligne = ligne.strip()
                    if not ligne or ligne.startswith("#") or "=" not in ligne:
                        continue
                    k, v = ligne.split("=", 1)
                    d.setdefault(k.strip(), v.strip())
        except OSError:
            continue
    IA["env"] = d
    return d


def ia_fournisseurs():
    """Ordre d'essai : les trois cles Groq d'abord, puis les autres gratuits.

    Une cle tombee (429, quota, panne) ne doit pas arreter le jeu : on passe a
    la suivante. L'ordre tourne a chaque appel pour repartir sur la moins usee.
    """
    e = _ia_env()
    out = []
    for n in ("GROQ_KEY_1", "GROQ_KEY_2", "GROQ_KEY_3"):
        if e.get(n):
            out.append(("groq", e[n]))
    if e.get("GEMINI_KEY"):
        out.append(("gemini", e["GEMINI_KEY"]))
    if e.get("NVIDIA_KEY"):
        out.append(("nvidia", e["NVIDIA_KEY"]))
    if e.get("COHERE_KEY"):
        out.append(("cohere", e["COHERE_KEY"]))
    if e.get("AXFORGE_KEY"):
        out.append(("axforge", e["AXFORGE_KEY"]))
    if e.get("GROQ_API_KEY"):
        out.append(("groq", e["GROQ_API_KEY"]))
    if not out:
        return out
    k = IA.get("tour", 0) % max(1, min(3, len(out)))
    return out[k:] + out[:k]


def _ia_texte(d, fournisseur):
    """Extrait le texte de la reponse, quel que soit le fournisseur."""
    if fournisseur == "gemini":
        cand = (d.get("candidates") or [{}])[0]
        parts = (cand.get("content") or {}).get("parts") or []
        return "".join(p.get("text") or "" for p in parts)
    if fournisseur == "cohere":
        msg = d.get("message") or {}
        contenu = msg.get("content") or []
        return "".join(c.get("text") or "" for c in contenu if isinstance(c, dict))
    return ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""


def _ia_poste(fournisseur, cle, systeme, texte, image):
    """Envoie la demande au fournisseur ; renvoie (texte_reponse, erreur, attente)."""
    UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/128 Safari/537.36"}
    if fournisseur == "gemini":
        parts = [{"text": systeme + "\n\n" + texte}]
        if image.startswith("data:image"):
            entete, b64 = image.split(",", 1)
            mime = entete.split(";")[0].replace("data:", "") or "image/png"
            parts.append({"inline_data": {"mime_type": mime, "data": b64}})
        url = ("https://generativelanguage.googleapis.com/v1beta/models/"
               "gemini-3-flash-preview:generateContent")
        corps = json.dumps({"contents": [{"parts": parts}],
                            "generationConfig": {"maxOutputTokens": 220,
                                                 "temperature": 0.3}}).encode()
        entetes = dict(UA, **{"Content-Type": "application/json", "x-goog-api-key": cle})
    elif fournisseur == "cohere":
        contenu = [{"type": "text", "text": systeme + "\n\n" + texte}]
        if image.startswith("data:image"):
            contenu.append({"type": "image_url", "image_url": {"url": image}})
        url = "https://api.cohere.com/v2/chat"
        corps = json.dumps({"model": "command-a-03-2025", "max_tokens": 160,
                            "temperature": 0.3,
                            "messages": [{"role": "user", "content": contenu}]}).encode()
        entetes = dict(UA, **{"Content-Type": "application/json",
                              "Authorization": "Bearer " + cle})
    else:
        contenu = [{"type": "text", "text": texte}]
        if image.startswith("data:image"):
            contenu.append({"type": "image_url", "image_url": {"url": image}})
        if fournisseur == "nvidia":
            url, modele = "https://integrate.api.nvidia.com/v1/chat/completions", IA["modele"]
        elif fournisseur == "axforge":
            url, modele = "https://api.axforge.ai/v1/chat/completions", "qwen3.8-27b"
        else:
            url, modele = "https://api.groq.com/openai/v1/chat/completions", IA["modele"]
        corps = json.dumps({"model": modele, "temperature": 0.3, "max_tokens": 220,
                            "messages": [{"role": "system", "content": systeme},
                                         {"role": "user", "content": contenu}]}).encode()
        entetes = dict(UA, **{"Content-Type": "application/json",
                              "Authorization": "Bearer " + cle})
    req = urllib.request.Request(url, data=corps, headers=entetes)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode("utf-8")), "", 0
    except urllib.error.HTTPError as e:
        attente = 15
        for k, v in e.headers.items():
            if k.lower() == "retry-after":
                try:
                    attente = max(5, int(float(v)))
                except ValueError:
                    pass
        return None, ("%s HTTP %s" % (fournisseur, e.code)), attente
    except Exception as e:  # noqa: BLE001
        return None, "%s : %s" % (fournisseur, str(e)[:60]), 15


def ia_decider(demande):
    """Une decision : l'ecran + l'etat en entree, une pensee + une action en sortie.

    On essaie chaque fournisseur gratuit a tour de role ; le premier qui repond
    gagne. Un quota tombe ne bloque donc plus le jeu.
    """
    fournisseurs = ia_fournisseurs()
    if not fournisseurs:
        return {"erreur": "aucune cle IA (GROQ_KEY_1, GEMINI_KEY, NVIDIA_KEY…)"}
    jour = time.strftime("%Y-%m-%d")
    if IA["jour"] != jour:
        IA["jour"], IA["appels"] = jour, 0
    ecart = time.time() - IA["dernier"]
    if ecart < IA["min_ecart"]:
        time.sleep(IA["min_ecart"] - ecart)
    image = (demande.get("image") or "").strip()
    etat = demande.get("etat") or {}
    texte = ("Etat technique: %s\nDerniere action: %s\nEcran actuel ci-dessous."
             % (json.dumps(etat, ensure_ascii=False)[:600], demande.get("derniere") or "aucune"))
    erreurs = []
    t0 = time.time()
    for fournisseur, cle in fournisseurs:
        d, err, attente = _ia_poste(fournisseur, cle, IA_SYSTEME, texte, image)
        if err:
            erreurs.append(err)
            continue
        IA["dernier"], IA["appels"] = time.time(), IA["appels"] + 1
        IA["tour"] = IA.get("tour", 0) + 1
        brut = _ia_texte(d, fournisseur) or ""
        rep = {"brut": brut[:300], "ms": int((time.time() - t0) * 1000),
               "appels": IA["appels"], "via": fournisseur}
        m = re.search(r"\{.*\}", brut, re.S)
        if m:
            try:
                choix = json.loads(m.group(0))
                rep["pensee"] = str(choix.get("pensee") or "")[:220]
                rep["action"] = choix.get("action") or {"type": "attendre"}
            except Exception:  # noqa: BLE001
                rep["pensee"] = brut.strip()[:220]
        else:
            m2 = re.search(r'"pensee"\s*:\s*"([^"]{3,220})', brut)
            rep["pensee"] = m2.group(1) if m2 else brut.strip()[:220]
        return rep
    return {"erreur": "aucun fournisseur : " + " / ".join(erreurs[-3:]),
            "attente": 12, "appels": IA["appels"]}


def nom_kv(brut):
    """Nom de cle de stockage sur : minuscules, chiffres, tiret, underscore."""
    nom = (brut or "").strip().strip("/")
    return nom if re.match(r"^[a-z0-9_-]{1,40}$", nom) else None
NAV = "org.lineageos.jelly/.MainActivity"
PUBLIC = os.getenv("EB_BASE", "").rstrip("/")
AFFICHAGE = {"affiche": "", "ts": 0, "app": "", "fermer": 0}   # demande lue par le launcher

# Canal « vitrine » : ce qui y est envoyé s'affiche en plein écran pendant 2 minutes.
VITRINE_CHAT = os.environ.get("VITRINE_CHAT", "").strip()
log("vitrine: canal=%r (TG_CHAT=%r)" % (VITRINE_CHAT, TG_CHAT))
VITRINE = {"file": [], "ts": 0.0, "lance": 0.0, "avant": "", "ack": 0.0, "vu": 0.0,
           "dernier_lot": 0.0}
# Mode miroir (app « Second ecran ») : « vu » = dernier sondage de la capture par un lecteur.
MIROIR = {"vu": 0.0}
# Jeton dedie aux notifications venues d'ailleurs (agent du VPS Pro, script, cron).
# Distinct de EB_KEY : un tiers peut dire « j'ai fini » sans approcher la cle maitresse.
NOTIF_TOKEN = os.getenv("NOTIF_TOKEN", "").strip()
VITRINE_DUREE = 120
HOME_TAP_X, HOME_TAP_Y = 936, 451           # bouton ⌂ du kiosque (960 x 480)


def fin_vitrine():
    """Ferme la vitrine et remet l'application qui était à l'écran avant elle."""
    avant = VITRINE.get("avant") or ""
    AFFICHAGE["affiche"] = ""
    AFFICHAGE["app"] = ""
    AFFICHAGE["ts"] = 0
    VITRINE["file"] = []
    VITRINE["ts"] = 0.0
    VITRINE["dernier_lot"] = 0.0
    # On vide AUSSI la KV : sinon, à la prochaine ouverture, l'app relit les lots
    # déjà passés (elle ne connaît que les ts qu'elle a vus) et les rejoue jusqu'à
    # 2 h — un envoi neuf se retrouve alors derrière du vieux contenu, et une
    # fermeture le détruit. Vécu : photo Instagram jamais affichée.
    try:
        publie_vitrine()
    except Exception as e:  # noqa: BLE001
        log("vitrine: vidage kv KO (%s)" % e)
    log("vitrine: fermeture, retour vers %r" % (avant or "galerie"))
    if avant in ("vitrine", "launcher"):
        avant = ""                     # se replier sur soi-meme = boucle sans fin
    if avant and os.path.isdir(os.path.join(DIR, "apps", avant)):
        return lancer_app(avant)
    # pas d'app précédente : on demande au launcher de refermer sa vue
    AFFICHAGE["fermer"] = time.time()
    return "fermer"


def veille_vitrine():
    """Filet de securite : si l'app ne se ferme pas (pont redemarre, page figee), on
    rend l'ecran au bout du temps de la file. Tourne en permanence, survit aux redemarrages."""
    while True:
        time.sleep(10)
        try:
            if not VITRINE["file"] or AFFICHAGE.get("app") != "vitrine":
                continue
            fin_prevue = VITRINE["file"][-1]["ts"] + VITRINE_DUREE * len(VITRINE["file"]) + 60
            if time.time() > fin_prevue:
                log("vitrine: filet de securite, l'app ne s'est pas fermee")
                fin_vitrine()
        except Exception as e:  # noqa: BLE001
            log("veille vitrine KO: %s" % e)


def publie_vitrine():
    """Ecrit l'envoi courant dans kv/vitrine.json, lu par l'app du meme nom."""
    chemin = os.path.join(DIR, "kv", "vitrine.json")
    with open(chemin + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"ts": VITRINE["ts"], "duree": VITRINE_DUREE, "file": VITRINE["file"]},
                  f, ensure_ascii=False)
    os.replace(chemin + ".tmp", chemin)


def traiter_vitrine(chat, m):
    """Un envoi sur le canal vitrine : texte, photo(s) ou vocal, plein écran 2 minutes.

    Texte : remplace le texte affiche. Photos : s'ajoutent au diaporama du lot courant.
    Vocal : telecharge puis converti en mp3 (le WebView du Jelly ne lit pas l'ogg-opus
    de Telegram de facon fiable). """
    now = time.time()
    vocal0 = bool(m.get("voice") or m.get("audio"))
    genre = "vocal" if vocal0 else "image" if (m.get("photo") or
            (m.get("document") or {}).get("mime_type", "").startswith("image/")) else "texte"
    # Un envoi = un lot, affiche 2 min a son tour. Les photos d'une meme rafale (45 s)
    # se regroupent en un seul diaporama ; deux textes, eux, s'enchainent.
    dernier = VITRINE["file"][-1] if VITRINE["file"] else None
    if (dernier is None or now - VITRINE["dernier_lot"] > 45
            or dernier.get("genre") != genre or (genre == "texte" and dernier["items"])):
        if not VITRINE["file"]:
            _a = AFFICHAGE.get("app") or ""
            VITRINE["avant"] = "" if _a in ("vitrine", "launcher") else _a   # rendre l'ecran a la fermeture
        VITRINE["file"].append({"ts": now, "genre": genre, "items": []})
        VITRINE["dernier_lot"] = now
    VITRINE["ts"] = now
    items = VITRINE["file"][-1]["items"]
    vocal = m.get("voice") or m.get("audio")
    photos = m.get("photo") or []
    doc = m.get("document") or {}
    texte = (m.get("text") or m.get("caption") or "").strip()
    try:
        if vocal:
            nom = recuperer_photo(vocal["file_id"])
            if nom:
                mp3 = os.path.splitext(nom)[0] + ".mp3"
                r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i",
                                    os.path.join(MEDIA, nom), "-ar", "44100", "-b:a", "128k",
                                    os.path.join(MEDIA, mp3)], timeout=90)
                items.insert(0, {"t": "vocal", "v": "media/" + (mp3 if r.returncode == 0 else nom),
                                 "s": float(vocal.get("duration") or 0)})
        elif photos:
            nom = recuperer_photo(photos[-1]["file_id"])
            if nom:
                items.append({"t": "image", "v": "media/" + nom})
        elif doc.get("mime_type", "").startswith("image/"):
            nom = recuperer_photo(doc["file_id"])
            if nom:
                items.append({"t": "image", "v": "media/" + nom})
        if texte:
            items.insert(0, {"t": "texte", "v": texte})
    except Exception as e:  # noqa: BLE001
        log("vitrine KO: %s" % e)
        return
    if not items:
        return
    VITRINE["file"][-1]["items"] = items[-12:]
    VITRINE["file"] = [l for l in VITRINE["file"] if now - l["ts"] < 1800][-20:]
    publie_vitrine()
    if now - VITRINE["ack"] > 4:                    # accuse de reception, sans spammer une rafale
        VITRINE["ack"] = now
        genres = [i["t"] for i in VITRINE["file"][-1]["items"]]
        quel = ("diaporama" if genres.count("image") > 1 else
                "photo" if "image" in genres else
                "vocal" if "vocal" in genres else "texte")
        # Position honnete : un envoi qui arrive derriere deux autres n'est PAS
        # « a l'ecran » tout de suite (2 min par envoi).
        rang = len(VITRINE["file"])
        quand = ("\u00e0 l'\u00e9cran" if rang <= 1 else
                 "%de dans la file (\u2248 %d min)" % (rang, 2 * (rang - 1)))
        dire(chat, "\u2705 %s \u00b7 %s \u00b7 2 min (touche l'\u00e9cran pour fermer)"
             % (quand, quel))
    if now - VITRINE["lance"] > 30:                 # pas de relance du kiosque a chaque photo
        VITRINE["lance"] = now
        VITRINE["vu"] = 0.0
        try:
            lancer_app("vitrine", doux=True)        # le launcher bascule sans redemarrer
        except Exception as e:  # noqa: BLE001
            log("vitrine lance KO: %s" % e)
        def _garde():
            time.sleep(7)
            if time.time() - (VITRINE.get("vu") or 0) > 7:   # l'app n'a pas repondu
                log("vitrine: lancement doux sans effet, relance complete")
                try:
                    lancer_app("vitrine")
                except Exception as e:  # noqa: BLE001
                    log("vitrine relance KO: %s" % e)
        threading.Thread(target=_garde, daemon=True).start()
        # la demande doit expirer, sinon le launcher relance l'app a chaque demarrage



def afficher_url(url):
    """Programme l'affichage d'une page ou d'une image sur l'Echo.

    L'affichage se fait dans le kiosque (iframes du launcher), pas dans le navigateur :
    Jelly laissait sa barre d'adresse et les boutons systeme par-dessus l'image.
    """
    if not re.match(r"^https?://", url or ""):
        return None
    AFFICHAGE["affiche"] = url
    AFFICHAGE["app"] = ""
    AFFICHAGE["ts"] = time.time()
    # Ramene le kiosque au premier plan (et reveille l'ecran) : le launcher lit
    # /apps/etat.json dans les 2 s et ouvre l'app Affichage.
    # Relance franche : un simple `am start` ramene la tache existante sans recharger
    # le launcher, qui garderait donc son ancien etat en memoire.
    return executer("wm dismiss-keyguard; cmd statusbar collapse; "
                    "am force-stop fr.bureau.hermeskiosk; sleep 1; "
                    "am start -n fr.bureau.hermeskiosk/.KioskActivity")


def lancer_app(app, doux=False):
    """Ouvre une application du launcher (deck, tableau, cadres...) sur l'Echo."""
    app = (app or "").strip().strip("/")
    if not app or "/" in app or app.startswith("."):
        return None
    dossier = os.path.join(DIR, "apps", app)
    if not os.path.isdir(dossier):
        return None
    AFFICHAGE["affiche"] = ""
    AFFICHAGE["app"] = app
    AFFICHAGE["ts"] = time.time()
    if doux:
        # le launcher deja charge lit etat.json toutes les 2 s : aucun redemarrage,
        # donc aucun voile « HERMES / Connexion » et aucun ecran noir
        return "doux"
    return executer("wm dismiss-keyguard; cmd statusbar collapse; "
                    "am force-stop fr.bureau.hermeskiosk; sleep 1; "
                    "am start -n fr.bureau.hermeskiosk/.KioskActivity")


def retour_kiosque():
    # On efface la demande d'affichage AVANT de relancer : sinon le launcher rechargé
    # retrouve l'ancienne demande dans etat.json et rouvre l'image (boucle sans fin).
    AFFICHAGE["affiche"] = ""
    AFFICHAGE["app"] = ""          # sans ça le launcher rouvre la dernière app en boucle
    AFFICHAGE["ts"] = 0
    return executer("wm dismiss-keyguard; cmd statusbar collapse; "
                    "am force-stop fr.bureau.hermeskiosk; sleep 1; "
                    "am start -n fr.bureau.hermeskiosk/.KioskActivity")


def recuperer_photo(file_id):
    """Telecharge une photo recue par le bot et rend son nom de fichier local."""
    rep = tg("getFile", {"file_id": file_id})
    chemin = (rep.get("result") or {}).get("file_path")
    if not chemin:
        return None
    url = "%s/file/bot%s/%s" % (TG_API, TG_TOKEN, chemin)
    ext = os.path.splitext(chemin)[1].lower() or ".jpg"
    os.makedirs(MEDIA, exist_ok=True)
    nom = secrets.token_hex(8) + ext
    with urllib.request.urlopen(url, timeout=60) as r, open(os.path.join(MEDIA, nom), "wb") as f:
        f.write(r.read())
    # menage : on garde les 20 derniers
    fichiers = sorted((os.path.join(MEDIA, x) for x in os.listdir(MEDIA)),
                      key=lambda p: os.path.getmtime(p), reverse=True)
    for vieux in fichiers[20:]:
        try:
            os.remove(vieux)
        except OSError:
            pass
    return nom


VIDEO = {"nom": "", "expire": 0.0, "chat": ""}
RE_LIEN_VIDEO = re.compile(r"https?://(?:www\.|m\.)?(?:youtube\.com|youtu\.be|twitch\.tv)/\S+",
                           re.I)


def publier_video(url):
    """Ecrit kv/video : l'app « Video » le rejoue (l'ecran n'appelle jamais le reseau)."""
    os.makedirs(KV_DIR, exist_ok=True)
    chemin = os.path.join(KV_DIR, "video.json")
    tmp = chemin + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"url": url, "ts": int(time.time())}, f)
    os.replace(tmp, chemin)


def lire_video(chat, url, quel="lien"):
    """Affiche un lien YouTube/Twitch en plein ecran sur l'Echo."""
    publier_video(url)
    lancer_app("video")
    dire(chat, "\u25b6\ufe0f %s lancé sur l'Echo (touche l'écran si le son ne démarre pas)." % quel)


def video_telegram(chat, m):
    """Video recue par le bot : bouton de lecture valable 2 minutes.

    Telegram plafonne le telechargement d'un bot a 20 Mo : au-dela on renvoie vers un lien.
    """
    v = m.get("video") or {}
    doc = m.get("document") or {}
    if not v and str(doc.get("mime_type", "")).startswith("video/"):
        v = doc
    if not v:
        return False
    taille = int(v.get("file_size") or 0)
    if taille > 20 * 1024 * 1024:
        dire(chat, "\U0001f3ac vidéo trop lourde (%.1f Mo, plafond Telegram 20 Mo).\n"
                   "Envoie plutôt un lien YouTube ou Twitch." % (taille / 1048576.0))
        return True
    nom = recuperer_photo(v["file_id"])          # meme telechargement, extension d'origine
    if not nom:
        dire(chat, "\U0001f3ac vidéo reçue, mais impossible à récupérer.")
        return True
    VIDEO["nom"] = nom
    VIDEO["chat"] = chat
    VIDEO["expire"] = time.time() + 120
    tg("sendMessage", {"chat_id": chat,
                       "text": "\U0001f3ac vidéo prête — bouton valable 2 minutes.",
                       "reply_markup": json.dumps({"inline_keyboard": [[
                           {"text": "\u25b6 Lire sur l'Echo",
                            "callback_data": "v:" + nom}]]})})
    return True


def video_clic(cq):
    """Clic sur le bouton : lecture si les 2 minutes courent encore."""
    data = cq.get("data") or ""
    chat = str(((cq.get("message") or {}).get("chat") or {}).get("id", ""))
    nom = data[2:] if data.startswith("v:") else ""
    try:
        tg("answerCallbackQuery", {"callback_query_id": cq.get("id", "")})
    except Exception:  # noqa: BLE001
        pass
    if not nom or nom != VIDEO["nom"]:
        dire(chat, "\u231b Ce bouton ne correspond plus à la vidéo en attente.")
        return
    if time.time() > VIDEO["expire"]:
        dire(chat, "\u231b Délai passé (2 min) — renvoie la vidéo.")
        return
    if not os.path.isfile(os.path.join(MEDIA, nom)):
        dire(chat, "\u26a0\ufe0f fichier absent du serveur — renvoie la vidéo.")
        return
    # L'Echo lit le fichier en HTTPS public : servi par le pont en HTTP/1.0 local, Chromium
    # refuse de lire la video (le player reste a 0:00), alors qu'en HTTPS/2 il la lit.
    base = os.getenv("EB_BASE", "https://votre-domaine.example/echo-VOTRE_CLE").rstrip("/")
    publier_video("%s/a/%s/media/%s" % (base, KEY, nom))
    lancer_app("video")
    VIDEO["expire"] = 0.0                        # un bouton = une lecture
    dire(chat, "\u25b6\ufe0f vidéo lancée sur l'Echo.")


def envoyer_photo(chat, png, legende=""):
    try:
        p = {"chat_id": chat}
        if legende:
            p["caption"] = legende[:1000]
        tg("sendPhoto", p, {"photo": ("ecran.png", png, "image/png")}, timeout=60)
        return True
    except Exception as e:  # noqa: BLE001
        log("sendPhoto KO: %s" % e)
        return False


# ---------------------------------------------------------------- commandes
TOUCHES = {
    "accueil": "KEYCODE_HOME", "haut": "KEYCODE_DPAD_UP", "bas": "KEYCODE_DPAD_DOWN",
    "gauche": "KEYCODE_DPAD_LEFT", "droite": "KEYCODE_DPAD_RIGHT", "ok": "KEYCODE_DPAD_CENTER",
    "retour": "KEYCODE_BACK", "menu": "KEYCODE_MENU", "veille": "KEYCODE_SLEEP",
    "reveil": "KEYCODE_WAKEUP", "muet": "KEYCODE_VOLUME_MUTE",
    "lecture": "KEYCODE_MEDIA_PLAY_PAUSE", "suivant": "KEYCODE_MEDIA_NEXT",
    "precedent": "KEYCODE_MEDIA_PREVIOUS", "power": "KEYCODE_POWER",
}

# Boutons du Hermes Deck (interface tactile). Catalogue ferme : le deck ne peut
# declencher que ce qui est liste ici, jamais une commande arbitraire.
ACTIONS = {
    # `am start` réveille l'écran (Dozing → Awake, mesuré) en 90 ms contre 1080 ms
    # pour KEYCODE_WAKEUP : mêmes droits, 12× plus rapide, et on retombe sur l'accueil.
    "reveil": "wm dismiss-keyguard; cmd statusbar collapse; "
              "am start -n fr.bureau.hermeskiosk/.KioskActivity",
    "veille": "input keyevent KEYCODE_SLEEP",
    # `am start` (72 ms) au lieu de `input keyevent KEYCODE_HOME` (1100 ms) :
    # le kiosque EST le home de l'appareil, inutile de passer par une injection de touche.
    "accueil": "am start -n fr.bureau.hermeskiosk/.KioskActivity",
    "retour": "input keyevent KEYCODE_BACK",
    "lecture": "input keyevent KEYCODE_MEDIA_PLAY_PAUSE",
    # `media volume` n'existe pas sur LineageOS (« media: inaccessible or not found ») :
    # les touches volume sont la seule voie fiable, et elles sont plus rapides.
    "vol_moins": "input keyevent KEYCODE_VOLUME_DOWN",
    "vol_plus": "input keyevent KEYCODE_VOLUME_UP",
    "muet": "input keyevent KEYCODE_VOLUME_MUTE",
    "pixelframe": "am start -n fr.bureau.pixelframe/.FrameActivity",
    "capture": "screencap -p /data/local/tmp/eb.png && echo @FILE:/data/local/tmp/eb.png",
    "statut": "echo \"$(getprop ro.product.model) · up $(uptime | sed 's/.*up //;s/,.*//') · $(dumpsys battery | grep -i level)\"",
}

INCONNUE = "Commande inconnue. /aide"
AIDE = """🎙 Echo Show — télécommande
🖼 Envoie-moi une PHOTO : je l'affiche en plein écran sur l'Echo
🌐 /affiche <adresse> — affiche une page web
🏠 /kiosque — revient à l'accueil
🎮 /cadres · /deck · /tableau · /ronron · /tamagotchi · /iceberg · /pc
💤 /veillepc on|off — l'écran suit ton PC Hermes
📺 /ecran — capture l'écran
🕹 /accueil /retour /haut /bas /gauche /droite /ok
🔊 /vol 40 — volume · /muet
▶️ /lecture /suivant /precedent
💤 /veille · /reveil
📱 /app <paquet> — lance une app · /apps (liste)
🌐 /ouvre <url> — ouvre une adresse
⌨️ /texte <mot> — tape du texte
🔧 /statut · /exec <commande> · /reboot
🔌 /pont — état du pont"""


def construire(texte):
    """Retourne (commande shell, capture?) ou (None, message a renvoyer)."""
    t = (texte or "").strip()
    if not t:
        return None, None
    mots = t.split(maxsplit=1)
    cmd = mots[0].lower().lstrip("/")
    if "@" in cmd:
        cmd = cmd.split("@")[0]
    arg = mots[1].strip() if len(mots) > 1 else ""

    if cmd in ("aide", "help", "menu", "start"):
        return None, AIDE
    if cmd == "ecran":
        return CAPTURE, None
    if cmd == "accueil":
        # même raccourci que le deck : 72 ms au lieu de 1100 ms
        return ACTIONS["accueil"], False
    if cmd == "kiosque":
        return ACTIONS["accueil"], False
    if cmd == "veillepc":
        actif = arg.lower() in ("on", "1", "oui", "true")
        with open(os.path.join(KV_DIR, "veillepc.json"), "w") as f:
            f.write(json.dumps({"actif": actif}))
        if actif:
            return None, ("✅ L'écran suivra ton PC.\n"
                          "Veille 90 s après son extinction, réveil dès qu'il republie.")
        return None, "✅ L'écran ne suit plus le PC (toujours allumé)."
    if cmd in ("cadres", "pixel", "tableau", "deck", "systeme", "ronron",
               "tamagotchi", "pc", "carte", "iceberg"):
        return "APP:" + ("pixel" if cmd == "cadres" else cmd), False
    if cmd == "affiche":
        if not arg:
            return None, ("Envoie /affiche <adresse> pour afficher une page sur l'Echo,\n"
                          "ou envoie-moi directement une photo : je l'affiche en plein écran.")
        return "AFFICHE:" + arg, False
    if cmd in TOUCHES:
        return "input keyevent %s" % TOUCHES[cmd], False
    if cmd == "vol":
        if not arg.isdigit() or not (0 <= int(arg) <= 100):
            return None, "Donne un volume entre 0 et 100 : /vol 40"
        return "media volume --stream 3 --set %d" % int(arg), False
    if cmd == "app":
        if not arg:
            return None, "Quel paquet ? /app com.amazon.xyz — la liste est dans /apps"
        return ("c=$(cmd package resolve-activity --brief %s | tail -1); "
                "case \"$c\" in */*) am start -n $c ;; *) echo \"application introuvable\" ;; esac" % arg), False
    if cmd == "apps":
        return "pm list packages -3 | sed 's/^package://' | sort", False
    if cmd == "ouvre":
        if not arg:
            return None, "Quelle adresse ? /ouvre https://exemple.fr"
        return ("am start -a android.intent.action.VIEW -d '%s'" % arg.replace("'", "")), False
    if cmd == "texte":
        if not arg:
            return None, "Quel texte ? /texte bonjour (accents non gérés par input)"
        return "input text '%s'" % arg.replace(" ", "%s").replace("'", ""), False
    if cmd == "statut":
        return ("echo \"modele: $(getprop ro.product.name)\"; "
                "echo \"android: $(getprop ro.build.version.release)\"; "
                "echo \"uptime: $(uptime)\"; "
                "echo \"batterie: $(dumpsys battery | grep -i level)\"; "
                "echo \"reseau: $(ip route | head -2)\""), False
    if cmd == "exec":
        if not arg:
            return None, "Quelle commande ? /exec ls /sdcard"
        return arg, False
    if cmd == "reboot":
        return "reboot", False
    return None, INCONNUE


def executer(cmd, essais=2):
    """Pousse une commande et attend le resultat.

    Un job peut etre livre a un agent dont la connexion long-poll est morte (agent
    redemarre, wifi coupe) : le job disparait alors sans bruit. On retente UNE fois,
    et seulement si l'agent s'est manifeste recemment — sinon on ne fait pas naitre
    un /reboot fantome.
    """
    for i in range(essais):
        jid = FILE.pousser(cmd)
        res = FILE.attendre(jid, 5 if i < essais - 1 else WAIT_RESULT)
        if res is not None:
            return res
        frais = FILE.last_ping and time.time() - FILE.last_ping < 60
        if not frais:
            return None
    return None


def afficher_et_repondre(chat, url):
    """Affiche une URL sur l'Echo et rend compte de la latence reelle."""
    debut = time.time()
    res = afficher_url(url)
    if res is None:
        return dire(chat, "Adresse refusée : il faut une URL http(s).")
    if res["code"] != 0:
        return dire(chat, "⚠️ L'Echo a refusé l'affichage :\n%s" % (res["out"] or "")[:200])
    dire(chat, "🖥 Affiché sur l'Echo (%.1f s)\n%s\n\n/kiosque pour revenir à l'accueil."
         % (time.time() - debut, url[:120]))


def traiter_photo(chat, message):
    """Une photo recue par le bot est affichee sur l'ecran de l'Echo."""
    photos = message.get("photo") or []
    doc = message.get("document") or {}
    if photos:
        file_id = photos[-1]["file_id"]
    elif doc.get("mime_type", "").startswith("image/"):
        file_id = doc["file_id"]
    else:
        return dire(chat, "Je ne sais afficher que des images.")
    try:
        tg("sendChatAction", {"chat_id": chat, "action": "typing"}, timeout=5)
    except Exception:  # noqa: BLE001
        pass
    try:
        nom = recuperer_photo(file_id)
    except Exception as e:  # noqa: BLE001
        return dire(chat, "Téléchargement impossible : %s" % e)
    if not nom:
        return dire(chat, "Telegram n'a pas fourni le fichier.")
    if not PUBLIC:
        return dire(chat, "EB_BASE n'est pas configure : impossible de servir l'image.")
    url = "%s/a/%s/media/%s" % (PUBLIC, KEY, nom)
    afficher_et_repondre(chat, url)


def traiter(chat, texte):
    cmd, msg = construire(texte)
    if cmd is None:
        return dire(chat, msg or AIDE)

    # Accuse de reception visuel : sans ça, une commande qui prend 1 a 2 s laisse
    # croire que rien ne se passe (vecu du 29/11 sur /ecran).
    try:
        tg("sendChatAction", {"chat_id": chat,
                              "action": "upload_photo" if cmd == CAPTURE else "typing"},
           timeout=5)
    except Exception:  # noqa: BLE001
        pass

    if cmd.startswith("APP:"):
        nom = cmd[4:]
        res = lancer_app(nom)
        if res is None:
            return dire(chat, "Application inconnue : %s" % nom)
        return dire(chat, "▶️ %s lancé sur l'Echo (%s)" % (nom, (res["out"] or "").strip()[:60]))
    if cmd.startswith("AFFICHE:"):
        return afficher_et_repondre(chat, cmd[8:])

    res = executer(cmd)
    if res is None:
        return dire(chat, "⌛ Pas de réponse de l'Echo. Pont hors ligne ? (/pont)")
    if res.get("img"):
        leg = "📺 écran"
        if res.get("out", "").strip():
            leg += "\n" + res["out"].strip()[:900]
        if envoyer_photo(chat, res["img"], leg):
            return
    out = (res.get("out") or "").strip()
    code = res.get("code")
    if not out:
        out = "✅ fait (code %s)" % code
    elif code not in (0, None):
        out = "⚠️ code %s\n%s" % (code, out)
    dire(chat, out)


def etat_pont(chat):
    if not FILE.last_ping:
        return dire(chat, "🔴 Pont jamais vu. L'agent ne tourne pas sur l'Echo.")
    age = int(time.time() - FILE.last_ping)
    etat = "✅ en ligne" if age < 90 else "⚠️ silencieux depuis %d s" % age
    dire(chat, "%s\nvu il y a %d s · %d commandes exécutées\nagent: %s"
         % (etat, age, FILE.executed, FILE.agent_id))


def bot():
    log("bot: démarrage (chat autorisé: %s)" % (", ".join(TG_CHAT) or "aucun"))
    offset = 0
    while True:
        try:
            r = tg("getUpdates", {"offset": offset, "timeout": 30,
                                  "allowed_updates": '["message","callback_query"]'}, timeout=45)
        except Exception as e:  # noqa: BLE001
            log("getUpdates KO: %s" % e)
            time.sleep(4)
            continue
        for u in r.get("result", []):
            offset = u["update_id"] + 1
            cq = u.get("callback_query")
            if cq:                                  # bouton « Lire sur l'Echo »
                try:
                    video_clic(cq)
                except Exception as e:  # noqa: BLE001
                    log("callback KO: %s" % e)
                continue
            m = u.get("message") or {}
            chat = str((m.get("chat") or {}).get("id", ""))
            texte = m.get("text") or ""
            if not chat:
                continue
            if VITRINE_CHAT and chat == VITRINE_CHAT:
                texte_v = (texte or "").strip()
                media = bool(m.get("photo") or m.get("voice") or m.get("audio")
                             or (m.get("document") or {}).get("mime_type"))
                if media:                           # photo, vocal, fichier : direction la vitrine
                    try:
                        traiter_vitrine(chat, m)
                    except Exception as e:  # noqa: BLE001
                        log("vitrine: mise a jour KO (%s)" % e)
                    continue
                if texte_v and not texte_v.startswith("/"):
                    lien_v = RE_LIEN_VIDEO.search(texte_v)
                    if lien_v:                      # un lien YouTube/Twitch n'est pas du texte
                        lire_video(chat, lien_v.group(0).rstrip(".,;)»"))
                        continue
                    cmd, rep = construire(texte_v)
                    if cmd is None and (not rep or rep == INCONNUE):
                        try:
                            traiter_vitrine(chat, m)    # pas une commande : on l'affiche
                        except Exception as e:  # noqa: BLE001
                            log("vitrine: texte KO (%s)" % e)
                        continue
                # sinon : commande normale, le flux continue plus bas
            if TG_CHAT and chat not in TG_CHAT:
                log("refus chat %s" % chat)
                continue
            if m.get("video") or str((m.get("document") or {}).get("mime_type", "")).startswith("video/"):
                try:
                    video_telegram(chat, m)
                except Exception as e:  # noqa: BLE001
                    log("video KO: %s" % e)
                    dire(chat, "⚠️ erreur interne : %s" % e)
                continue
            image = (m.get("photo")
                     or (m.get("document") or {}).get("mime_type", "").startswith("image/"))
            if image:
                try:
                    traiter_photo(chat, m)
                except Exception as e:  # noqa: BLE001
                    log("photo KO: %s" % e)
                    dire(chat, "⚠️ erreur interne : %s" % e)
                continue
            if not texte:
                continue
            try:
                c = texte.strip().split()[0].lower().lstrip("/").split("@")[0]
                lien = RE_LIEN_VIDEO.search(texte)
                if lien:
                    lire_video(chat, lien.group(0).rstrip(".,;)»"))
                elif c == "pont":
                    etat_pont(chat)
                else:
                    traiter(chat, texte)
            except Exception as e:  # noqa: BLE001
                log("traitement KO (%s): %s" % (texte[:40], e))
                dire(chat, "⚠️ erreur interne : %s" % e)


# ---- L'ecran de l'Echo suit celui du PC -------------------------------------
# Le PC publie ses metriques toutes les ~12 s dans kv/pc.json. Plus rien depuis 3 min :
# PC eteint ou en veille, on eteint l'ecran de l'Echo. Il revient : on rallume et on
# remet l'accueil. Evite un ecran allume dans le vide toute la nuit.
ADB = os.getenv("ADB_BIN", "adb")
ADB_CIBLE = os.getenv("ADB_CIBLE", "IP-DE-LECHO:44459")
ECRAN = {"eteint": False}
ECRAN_SEUIL = int(os.getenv("ECRAN_SEUIL", "180"))


def age_pc():
    """Age en secondes de la derniere publication du PC (None si jamais vu)."""
    try:
        return time.time() - os.path.getmtime(os.path.join(KV_DIR, "pc.json"))
    except OSError:
        return None


def ecran_auto_actif():
    """kv/ecran_auto.json = {"actif": false} pour desactiver ; absent = actif."""
    chemin = os.path.join(KV_DIR, "ecran_auto.json")
    if not os.path.isfile(chemin):
        return True
    try:
        with open(chemin, encoding="utf-8") as f:
            return bool(json.load(f).get("actif", True))
    except Exception:  # noqa: BLE001
        return True


def affichage_en_cours():
    """Miroir actif ou video lancee il y a moins de 15 min : on ne coupe pas l'ecran."""
    if MIROIR["vu"] > 0 and time.time() - MIROIR["vu"] < 30:
        return True
    try:
        return time.time() - os.path.getmtime(os.path.join(KV_DIR, "video.json")) < 900
    except OSError:
        return False


def decision_ecran(age, eteint, miroir, affichage, seuil=180):
    """Que faire de l'ecran ? (fonction pure : testable sans materiel)"""
    if age is None:
        return "rien"                     # PC jamais vu : on ne touche a rien
    if eteint and age < 30:
        return "reveiller"
    if not eteint and age > seuil and not miroir and not affichage:
        return "eteindre"
    return "rien"


def adb_ecran(code):
    """code 223 = veille, 224 = reveil (KEYCODE_SLEEP / KEYCODE_WAKEUP)."""
    try:
        r = subprocess.run([ADB, "-s", ADB_CIBLE, "shell", "input", "keyevent", str(code)],
                           capture_output=True, timeout=25)
        return r.returncode == 0
    except Exception as e:  # noqa: BLE001
        log("ecran: adb KO (%s)" % e)
        return False


def surveille_ecran():
    while True:
        try:
            if ecran_auto_actif():
                quoi = decision_ecran(age_pc(), ECRAN["eteint"], False, affichage_en_cours(),
                                      ECRAN_SEUIL)
                if quoi == "eteindre" and adb_ecran(223):
                    ECRAN["eteint"] = True
                    log("ecran: PC muet, ecran de l'Echo eteint")
                elif quoi == "reveiller" and adb_ecran(224):
                    ECRAN["eteint"] = False
                    retour_kiosque()
                    log("ecran: PC de retour, ecran rallume")
        except Exception as e:  # noqa: BLE001
            log("ecran: boucle KO (%s)" % e)
        time.sleep(20)


def main():
    if not KEY:
        sys.exit("EB_KEY manquant dans .env")
    # La memoire de la vitrine est vide au demarrage : une KV qui traine vient
    # d'un processus precedent, l'app la rejouerait telle quelle. On la vide.
    try:
        publie_vitrine()
    except Exception as e:  # noqa: BLE001
        log("vitrine: vidage kv au demarrage KO (%s)" % e)
    threading.Thread(target=servir, daemon=True).start()
    if not TG_TOKEN:
        log("TG_TOKEN absent : serveur d'agent seul, bot Telegram desactive")
        threading.Event().wait()          # rien d'autre a lancer : on garde le process
    threading.Thread(target=veille_vitrine, daemon=True).start()
    threading.Thread(target=surveille_ecran, daemon=True).start()
    while True:                           # si une mise a jour fait tomber le fil, on le relance
        try:
            bot()
        except Exception as e:  # noqa: BLE001
            log("bot: boucle interrompue (%s), relance dans 5 s" % e)
            time.sleep(5)


if __name__ == "__main__":
    main()