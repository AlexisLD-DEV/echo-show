#!/usr/bin/env python3
"""La Société — quatre voix, quatre fournisseurs, qui débattent d'un sujet lancé depuis Telegram.

  Telegram (@EchoShow5_2_bot) -> ce service -> kv/societe.json -> app "Société" sur l'Echo

Chaque personnage a son propre moteur (AxForge, NVIDIA, Gemini, Aion) : quotas indépendants et
voix vraiment différentes. Une réplique = un appel, écrit au fil de l'eau ; l'app du kiosque le
relit toutes les 2 s. Aucune clé ne sort du serveur.
"""
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request

DIR = os.path.dirname(os.path.abspath(__file__))
KV = os.path.join(DIR, "kv", "societe.json")
ENV = os.path.join(DIR, ".env.societe")
TG_API = "https://api.telegram.org"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128 Safari/537.36"

# Quatre fournisseurs, quatre quotas séparés. Mesures du 29/11 (réplique de 25 mots, en français) :
# axforge/qwen3.8-27b 1,9 s · nvidia/ultra-550b 1,1 s · gemini-3-flash 0,8 s · aion-3.5 4,0 s.
PERSOS = [
    {"nom": "Iris", "role": "la rationnelle", "ton": "#4a86d8",
     "fournisseur": "axforge", "modele": "qwen3.8-27b",
     "consigne": "Tu es Iris, la rationnelle. Tu veux des faits, des chiffres, des définitions "
                 "propres. Tu coupes court aux élans lyriques et tu pointes les erreurs de raisonnement."},
    {"nom": "Marceau", "role": "le râleur", "ton": "#d88a3d",
     "fournisseur": "nvidia", "modele": "nvidia/nemotron-3-ultra-550b-a55b",
     "consigne": "Tu es Marceau, le râleur. Tout te fatigue, tout était mieux avant. Tu râles avec "
                 "des exemples concrets et du vécu, en une phrase qui claque."},
    {"nom": "Wanda", "role": "l'enthousiaste", "ton": "#3da87a",
     "fournisseur": "gemini", "modele": "gemini-3-flash-preview",
     "consigne": "Tu es Wanda, l'enthousiaste. Tu vois le potentiel de tout, tu proposes des idées "
                 "joyeuses, tu rebondis sur les autres avec énergie."},
    # Aion écarté du débat : aion-3.5 part en raisonnement interminable (réponse vide, 200 à 800 jetons
    # brûlés par appel) et pond des dissertations au lieu de répliques. Sa clé reste pour un usage lent.
    {"nom": "Le Vieux", "role": "le philosophe", "ton": "#8a6ad8",
     "fournisseur": "cohere", "modele": "command-a-03-2025",
     "consigne": "Tu es Le Vieux, le philosophe. Tu prends de la hauteur, tu ramènes le sujet à une "
                 "question plus profonde, avec une image simple et une pointe d'ironie douce."},
]

REGLE = ("Tu participes à une discussion à quatre autour d'une table de salon. Tu parles français, à voix "
         "haute, comme dans la vie. Une à deux phrases, 30 mots maximum. Jamais de préambule, jamais de "
         "« en tant que », jamais de liste, jamais de narration. Tu réagis vraiment à ce qui vient d'être "
         "dit. Réponds uniquement par un objet JSON : "
         '{"t":"ta réplique","tension":42}  où tension est un entier de 0 (calme) à 100 (explosif).')

# Aion 3.5 part en raisonnement interminable dès qu'on lui demande du JSON (800 jetons brûlés, réponse
# vide) : il reçoit donc une consigne sans JSON et sa réplique garde la tension précédente.
REGLE_LIBRE = ("Tu participes à une discussion à quatre autour d'une table de salon. Tu parles français, à "
               "voix haute, comme dans la vie. Une à deux phrases, 30 mots maximum. Jamais de préambule, "
               "jamais de liste, jamais de narration. Tu réagis vraiment à ce qui vient d'être dit. "
               "Réponds seulement par ta réplique, sans JSON, sans guillemets, sans commentaire.")
SANS_JSON = ("aion",)

# Si le moteur d'un personnage tousse (quota, panne), il parle quand même via NVIDIA.
SECOURS = ("nvidia", "nvidia/nemotron-3.5-lightning-30b-a3b")
CLES = {"nvidia": "NVIDIA_API_KEY", "axforge": "AXFORGE_API_KEY", "aion": "AION_API_KEY",
        "gemini": "GEMINI_API_KEY", "cohere": "COHERE_API_KEY"}

ETAT = {"sujet": "", "debats": 0, "actif": False, "arret": False, "chat": None, "ts": 0}
SUJETS_FICHIER = os.path.join(DIR, "sujets.json")
MAX_REPLIQUES = 20          # garde-fou : on ne part pas en boucle infinie
MIN_REPLIQUES = 12          # trois tours de table avant de demander si le sujet est épuisé


def sujets():
    try:
        with open(SUJETS_FICHIER, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return []


def clavier():
    """La liste proposée sous le message : trois familles de questions."""
    lignes = [[{"text": "%s · %s" % (s["famille"], s["texte"][:44]), "callback_data": "sujet:%d" % i}]
              for i, s in enumerate(sujets())]
    lignes.append([{"text": "✍️ Poser ma propre question", "callback_data": "libre"}])
    return {"inline_keyboard": lignes}


def proposer_sujets(intro="Choisis un sujet, ou écris le tien :"):
    dire(intro, clavier=clavier())


def env():
    d = {}
    try:
        with open(ENV, encoding="utf-8") as f:
            for l in f:
                if "=" in l:
                    k, v = l.strip().split("=", 1)
                    d[k] = v
    except OSError:
        pass
    for k in ("SOCIETE_TG_TOKEN", "NVIDIA_API_KEY", "AXFORGE_API_KEY", "GEMINI_API_KEY",
              "AION_API_KEY", "COHERE_API_KEY"):
        if os.environ.get(k):
            d[k] = os.environ[k]
    return d


def log(t):
    print(time.strftime("%H:%M:%S") + " " + t, flush=True)


# ------------------------------------------------------------------ les quatre moteurs
def _http(url, corps, entetes, toc=90):
    h = {"Content-Type": "application/json", "User-Agent": UA, "Accept": "application/json"}
    h.update(entetes)
    req = urllib.request.Request(url, data=json.dumps(corps).encode(), headers=h)
    with urllib.request.urlopen(req, timeout=toc) as r:
        return json.loads(r.read())


def appel(fournisseur, modele, systeme, demande, cle):
    """Rend le texte brut du modèle, quel que soit le fournisseur."""
    if fournisseur == "gemini":
        # Gemini 3 « réfléchit » par défaut et brûle son budget de jetons : on coupe (0,8 s au lieu de 2 s).
        d = _http("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % modele,
                  {"systemInstruction": {"parts": [{"text": systeme}]},
                   "contents": [{"parts": [{"text": demande}]}],
                   "generationConfig": {"maxOutputTokens": 300, "temperature": 0.85,
                                        "thinkingConfig": {"thinkingBudget": 0}}},
                  {"x-goog-api-key": cle})
        cand = (d.get("candidates") or [{}])[0]
        return "".join(p.get("text", "") for p in ((cand.get("content") or {}).get("parts") or []))
    if fournisseur == "cohere":
        d = _http("https://api.cohere.com/v2/chat",
                  {"model": modele, "max_tokens": 300, "temperature": 0.85,
                   "messages": [{"role": "system", "content": systeme},
                                {"role": "user", "content": demande}]},
                  {"Authorization": "Bearer " + cle})
        return "".join(c.get("text", "") for c in ((d.get("message") or {}).get("content") or []))
    urls = {"nvidia": "https://integrate.api.nvidia.com/v1/chat/completions",
            "axforge": "https://api.axforge.ai/v1/chat/completions",
            "aion": "https://api.aionlabs.ai/v1/chat/completions"}
    corps = {"model": modele, "max_tokens": 300, "temperature": 0.85,
             "messages": [{"role": "system", "content": systeme},
                          {"role": "user", "content": demande}]}
    if fournisseur == "nvidia":
        # Sans ça les Nemotron « réfléchissent » 12 à 45 s pour ne rien dire.
        corps["chat_template_kwargs"] = {"thinking": False}
    d = _http(urls[fournisseur], corps, {"Authorization": "Bearer " + cle})
    return ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""


def repondre(perso, sujet, fil):
    """Une réplique, avec repli sur NVIDIA si le moteur du personnage est indisponible."""
    contexte = "\n".join("%s : %s" % (q, t) for q, t in fil[-6:]) or "(personne n'a encore parlé)"
    demande = "Sujet : %s\n\nCe qui vient d'être dit :\n%s\n\nÀ toi." % (sujet, contexte)
    systeme = perso["consigne"] + " " + (REGLE_LIBRE if perso["fournisseur"] in SANS_JSON else REGLE)
    essais = [(perso["fournisseur"], perso["modele"])]
    if perso["fournisseur"] != SECOURS[0]:
        essais.append(SECOURS)
    brut, moteur_utilise = "", perso["fournisseur"]
    for fournisseur, modele in essais:
        cle = env().get(CLES.get(fournisseur, ""), "")
        if not cle:
            continue
        try:
            brut = (appel(fournisseur, modele, systeme, demande, cle) or "").strip()
            if brut:
                moteur_utilise = fournisseur
                if (fournisseur, modele) != essais[0]:
                    log("%s : secours sur %s" % (perso["nom"], fournisseur))
                break
        except Exception as e:  # noqa: BLE001
            log("%s : %s KO (%s)" % (perso["nom"], fournisseur, str(e)[:70]))
    if not brut:
        return "", None, perso["fournisseur"]
    texte, tension = brut, None
    m = re.search(r"\{.*\}", brut, re.S)
    if m:
        try:
            j = json.loads(m.group(0))
            texte = str(j.get("t") or "").strip() or brut
            if isinstance(j.get("tension"), (int, float)):
                tension = int(max(0, min(100, j["tension"])))
        except Exception:  # noqa: BLE001
            pass
    if texte.startswith("{"):                 # JSON mal formé : on récupère le champ "t" à la main
        mt = re.search(r'"t"\s*:\s*"((?:[^"\\]|\\.)*)"', brut)
        if mt:
            texte = mt.group(1).encode().decode("unicode_escape", "ignore")
    texte = re.sub(r"\s+", " ", texte).strip()
    if len(texte) > 240:                      # coupe propre : fin de phrase, sinon fin de mot
        bout = texte[:240]
        fin = max(bout.rfind(". "), bout.rfind("! "), bout.rfind("? "))
        texte = bout[:fin + 1] if fin > 120 else bout[:bout.rfind(" ")] + "…"
    return texte, tension, moteur_utilise


def sujet_epuise(sujet, repliques):
    """Le débat s'arrête quand les personnages n'ont plus rien à ajouter, pas à un compte rond."""
    fil = "\n".join("%s : %s" % (r["q"], r["t"]) for r in repliques)
    demande = ("Sujet : %s\n\nDiscussion :\n%s\n\nTout l'essentiel a-t-il été dit, ou reste-t-il "
               "un angle important à explorer ? Réponds par un seul mot : FIN ou CONTINUE." % (sujet, fil))
    cle = env().get("NVIDIA_API_KEY", "")
    if not cle:
        return False
    try:
        corps = {"model": "nvidia/nemotron-3.5-lightning-30b-a3b", "max_tokens": 8, "temperature": 0,
                 "chat_template_kwargs": {"thinking": False},
                 "messages": [{"role": "user", "content": demande}]}
        d = _http("https://integrate.api.nvidia.com/v1/chat/completions", corps,
                  {"Authorization": "Bearer " + cle}, toc=25)
        rep = ((d.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
        return "FIN" in rep.upper()
    except Exception as e:  # noqa: BLE001
        log("test de fin KO (%s)" % str(e)[:60])
        return False


def conclure(sujet, repliques):
    """La réponse rendue à celui qui a posé la question : une synthèse courte et actionnable."""
    if not repliques:
        return ""
    fil = "\n".join("%s : %s" % (r["q"], r["t"]) for r in repliques)
    demande = ("Sujet posé par la personne : %s\n\nCe qu'ont dit les quatre :\n%s\n\n"
               "Rédige LA RÉPONSE finale pour la personne, en français, 5 lignes maximum, sans "
               "préambule et sans les nommer. Quatre lignes étiquetées :\n"
               "RÉPONSE : la conclusion en une ou deux phrases.\n"
               "ACCORD : ce sur quoi tout le monde tombe d'accord.\n"
               "FRICTION : le vrai point de désaccord, en une phrase.\n"
               "ACTION : une chose concrète à faire ensuite." % (sujet, fil))
    systeme = ("Tu es le secrétaire de séance d'une discussion à quatre. Tu écris pour la personne "
               "qui a posé la question : ton bref, factuel, utile, jamais de flatterie.")
    for fournisseur, modele in (("axforge", "qwen3.8-27b"), SECOURS):
        cle = env().get(CLES.get(fournisseur, ""), "")
        if not cle:
            continue
        try:
            t = (appel(fournisseur, modele, systeme, demande, cle) or "").strip()
            if t:
                return t[:900]
        except Exception as e:  # noqa: BLE001
            log("synthèse %s KO (%s)" % (fournisseur, str(e)[:70]))
    return ""


# ------------------------------------------------------------------ écriture pour l'Echo
def ecrire(sujet, repliques, tension, lieu="la table du salon", conclusion=""):
    """Le format attendu par l'app : on le respecte à la lettre."""
    scene = {"ts": ETAT["ts"], "lieu": lieu, "tension": tension, "sujet": sujet,
             "persos": [{"nom": p["nom"], "role": p["role"], "ton": p["ton"],
                         "moteur": p["fournisseur"]} for p in PERSOS],
             "repliques": repliques}
    if conclusion:
        scene["conclusion"] = conclusion
    tmp = KV + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(scene, f, ensure_ascii=False, indent=1)
    os.replace(tmp, KV)


def ouvrir_ecran():
    """Bascule l'Echo sur l'app Société pour que le débat se voie tout de suite."""
    try:
        cfg = {}
        with open(os.path.join(DIR, ".env"), encoding="utf-8") as f:
            for l in f:
                if "=" in l:
                    k, v = l.strip().split("=", 1)
                    cfg[k] = v
        cle = cfg.get("EB_KEY", "")
        if not cle:
            return
        base = "http://127.0.0.1:%s" % cfg.get("EB_PORT", "8840")
        urllib.request.urlopen(urllib.request.Request(
            "%s/a/%s/app/societe" % (base, cle), data=b"{}",
            headers={"Content-Type": "application/json"}), timeout=15).read()
        log("écran basculé sur l'app Société")
    except Exception as e:  # noqa: BLE001
        log("ouverture de l'app KO : %s" % str(e)[:90])


def tg(methode, **params):
    tok = env().get("SOCIETE_TG_TOKEN")
    if not tok:
        return None
    req = urllib.request.Request("%s/bot%s/%s" % (TG_API, tok, methode),
                                 data=json.dumps(params).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read())
    except Exception as e:  # noqa: BLE001
        log("telegram %s KO: %s" % (methode, e))
        return None


def dire(texte, clavier=None):
    chat = os.environ.get("SOCIETE_CHAT") or ETAT.get("chat")
    if not chat:
        return
    params = {"chat_id": chat, "text": texte, "disable_web_page_preview": True}
    if clavier:
        params["reply_markup"] = clavier
    tg("sendMessage", **params)


# ------------------------------------------------------------------ le débat
def debattre(sujet, tours=0):
    ETAT["actif"], ETAT["arret"], ETAT["sujet"] = True, False, sujet
    ETAT["ts"] = time.time()
    ETAT["debats"] += 1
    repliques, tension = [], 30
    log("débat %d : %s" % (ETAT["debats"], sujet))
    ecrire(sujet, [], tension)
    maxi = tours if tours else MAX_REPLIQUES
    i = 0
    while i < maxi:
        if ETAT["arret"]:
            log("débat interrompu")
            break
        # tous les tours de table, on demande si le sujet est épuisé
        if tours == 0 and i >= MIN_REPLIQUES and i % len(PERSOS) == 0 and sujet_epuise(sujet, repliques):
            log("sujet épuisé après %d répliques" % len(repliques))
            break
        perso = PERSOS[i % len(PERSOS)]
        i += 1
        texte, t, moteur = repondre(perso, sujet, [(r["q"], r["t"]) for r in repliques])
        if not texte:
            continue
        if t is not None:
            tension = max(5, min(100, int(0.6 * tension + 0.4 * t)))
        repliques.append({"q": perso["nom"], "t": texte,
                          "tension": tension, "cri": tension >= 80 and len(texte) < 90})
        ecrire(sujet, repliques, tension)
        log("%-9s %-8s %s" % (perso["nom"], moteur, texte[:80]))
        # une réplique toutes les 4 à 7 s : ça se lit sur l'écran de l'Echo
        time.sleep(max(4.0, min(7.0, len(texte) * 0.18)))
    conclusion = conclure(sujet, repliques)
    if conclusion:
        ecrire(sujet, repliques, tension, conclusion=conclusion)
        dire("Réponse :\n\n" + conclusion)
        log("synthèse rendue (%d car.)" % len(conclusion))
    ETAT["actif"] = False
    log("débat terminé : %d répliques" % len(repliques))
    return repliques


# ------------------------------------------------------------------ Telegram
def boucle_telegram():
    vus = 0
    log("bot en écoute")
    while True:
        tok = env().get("SOCIETE_TG_TOKEN")
        if not tok:
            time.sleep(10)
            continue
        try:
            url = "%s/bot%s/getUpdates?timeout=30&offset=%d" % (TG_API, tok, vus + 1)
            with urllib.request.urlopen(url, timeout=45) as r:
                d = json.loads(r.read())
        except Exception:  # noqa: BLE001
            time.sleep(3)
            continue
        for u in d.get("result", []):
            vus = max(vus, u["update_id"])
            cb = u.get("callback_query")
            if cb:                                   # un sujet choisi dans la liste
                tg("answerCallbackQuery", callback_query_id=cb["id"])
                chat = str((cb.get("message") or {}).get("chat", {}).get("id") or "")
                if not chat:
                    continue
                ETAT["chat"] = chat
                data = cb.get("data") or ""
                if data == "libre":
                    dire("Écris-moi ta question en une phrase, et les quatre s'y mettent.")
                    continue
                if data.startswith("sujet:"):
                    try:
                        sujet = sujets()[int(data.split(":")[1])]["texte"]
                    except Exception:  # noqa: BLE001
                        continue
                    if ETAT["actif"]:
                        ETAT["arret"] = True
                        time.sleep(2)
                    dire("Le salon s'ouvre sur : « %s »" % sujet)
                    ouvrir_ecran()
                    threading.Thread(target=debattre, args=(sujet,), daemon=True).start()
                continue
            m = u.get("message") or u.get("edited_message") or {}
            chat = str((m.get("chat") or {}).get("id") or "")
            texte = (m.get("text") or "").strip()
            if not chat or not texte:
                continue
            ETAT["chat"] = chat
            if texte in ("/stop", "stop"):
                ETAT["arret"] = True
                dire("J'arrête le débat.")
                continue
            if texte.startswith("/"):
                proposer_sujets("Voici la liste. Tu peux aussi m'écrire ta propre question.")
                continue
            if ETAT["actif"]:
                ETAT["arret"] = True
                time.sleep(2)
            dire("Le salon s'ouvre sur : « %s »" % texte[:300])
            ouvrir_ecran()
            threading.Thread(target=debattre, args=(texte,), daemon=True).start()


if __name__ == "__main__":
    if "--sujet" in sys.argv:
        s = sys.argv[sys.argv.index("--sujet") + 1]
        debattre(s, tours=int(sys.argv[sys.argv.index("--tours") + 1])
                 if "--tours" in sys.argv else 8)
    else:
        boucle_telegram()
