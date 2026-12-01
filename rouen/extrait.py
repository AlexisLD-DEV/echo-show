#!/usr/bin/env python3
"""Extrait la géométrie 3D de Rouen depuis OpenStreetMap (Overpass) et la range en tuiles.

Deux leçons apprises à la dure :
  - une grosse requête (2x2 km, bâtiments + rues + eau) fait tomber Overpass (502/504) ;
  - une requête mixte sur 400 m passe parfois, mais deux requêtes séparées (bâtiments
    d'un côté, voirie et eau de l'autre) passent nettement plus vite et plus sûrement.
On alterne aussi les serveurs : quand l'un est saturé, le suivant répond.

Sortie : rouen/tuiles/t_<col>_<row>.json
"""
import json, math, os, sys, time, urllib.request, urllib.parse

LAT0, LON0 = 49.4402, 1.0935          # cathédrale de Rouen : origine du repère
M_LAT = 111132.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))

D_LAT = 0.0038                         # ~420 m
D_LON = 0.0057                         # ~410 m
COLS, ROWS = 3, 3

SERVEURS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.openstreetmap.fr/api-server/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
_serveur = 0

DOSSIER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tuiles")


def interroge(requete, essais=3, timeout=110):
    """Essaie chaque serveur à tour de rôle ; renvoie None si tous échouent."""
    global _serveur
    for n in range(essais):
        for _ in range(len(SERVEURS)):
            url = SERVEURS[_serveur % len(SERVEURS)]
            _serveur += 1
            try:
                corps = urllib.parse.urlencode({"data": requete}).encode()
                req = urllib.request.Request(
                    url, data=corps,
                    headers={"User-Agent": "HermesKiosk/1.0 (Echo Show Rouen)"})
                with urllib.request.urlopen(req, timeout=timeout) as r:
                    brut = r.read().decode()
                if brut.lstrip().startswith("{"):
                    return json.loads(brut)
                print("      %s : reponse non JSON" % url.split("/")[2])
            except Exception as e:                  # noqa: BLE001
                print("      %s : %s" % (url.split("/")[2], str(e)[:70]))
        time.sleep(8 * (n + 1))
    return None


def projet(lat, lon):
    return ((lon - LON0) * M_LON, (lat - LAT0) * M_LAT)   # x vers l'est, z vers le nord


def simplifie(pts, tolerance=1.1):
    """Douglas-Peucker : une empreinte de maison n'a pas besoin de 30 points."""
    if len(pts) < 5:
        return pts

    def ecart(p, a, b):
        (x, z), (x1, z1), (x2, z2) = p, a, b
        dx, dz = x2 - x1, z2 - z1
        if dx == 0 and dz == 0:
            return math.hypot(x - x1, z - z1)
        t = max(0, min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz)))
        return math.hypot(x - (x1 + t * dx), z - (z1 + t * dz))

    def recu(i, j, garde):
        if j <= i + 1:
            return
        dmax, k = 0, -1
        for k2 in range(i + 1, j):
            d = ecart(pts[k2], pts[i], pts[j])
            if d > dmax:
                dmax, k = d, k2
        if k > 0 and dmax > tolerance:
            garde[k] = True
            recu(i, k, garde)
            recu(k, j, garde)

    garde = [False] * len(pts)
    garde[0] = garde[-1] = True
    recu(0, len(pts) - 1, garde)
    return [p for p, g in zip(pts, garde) if g]


HAUTEURS = {"church": 28, "cathedral": 60, "chapel": 16, "tower": 30,
            "apartments": 15, "office": 17, "hotel": 16, "retail": 10,
            "commercial": 12, "school": 11, "public": 13, "hospital": 18,
            "industrial": 10, "garage": 4, "shed": 3, "roof": 6, "yes": 11}


def hauteur(tags):
    try:
        if tags.get("height"):
            return max(3.0, min(70.0, float(str(tags["height"]).replace("m", "").strip())))
    except Exception:                                # noqa: BLE001
        pass
    try:
        if tags.get("building:levels"):
            return max(3.0, min(70.0, float(tags["building:levels"]) * 3.1 + 1.2))
    except Exception:                                # noqa: BLE001
        pass
    return float(HAUTEURS.get(tags.get("building", "yes"), 11))


MATERIAUX = {"stone": 1, "limestone": 1, "sandstone": 1, "granite": 1,
             "brick": 2, "brickwork": 2,
             "concrete": 3, "cement_block": 3, "reinforced_concrete": 3,
             "wood": 4, "timber_frame": 6, "plaster": 0, "stucco": 0,
             "metal": 5, "glass": 5, "steel": 5}

TOITS = {"slate": 0, "tile": 1, "roof_tiles": 1, "clay": 1, "zinc": 2, "metal": 2,
         "copper": 3, "asbestos": 2, "concrete": 4, "thatch": 5}


def materiau(tags):
    """Indice de matériau de façade, pour colorer juste : pierre, brique, béton, bois."""
    brut = (tags.get("building:material") or "").lower().split(";")[0].strip()
    if brut in MATERIAUX:
        return MATERIAUX[brut]
    t = tags.get("building", "yes")
    if t in ("church", "cathedral", "chapel", "public", "civic"):
        return 1                                   # pierre
    if t in ("house", "terrace", "farm", "barn"):
        return 0                                   # enduit clair
    if t in ("industrial", "warehouse", "garage", "shed", "hangar"):
        return 3                                   # béton / tôle
    if t in ("apartments", "office", "hotel"):
        return 1 if tags.get("start_date", "1900") < "1900" else 0
    return 0


def toiture(tags):
    """Indice de couverture : ardoise par défaut (Rouen), tuile si déclarée."""
    brut = (tags.get("roof:material") or "").lower().split(";")[0].strip()
    if brut in TOITS:
        return TOITS[brut]
    col = (tags.get("roof:colour") or "").lower()
    if "red" in col or "brown" in col or "orange" in col:
        return 1
    if "grey" in col or "black" in col or "slate" in col:
        return 0
    return 0


def teinte(tags, h):
    """Teinte de façade : pierre claire pour le centre ancien, brique, ardoise."""
    t = tags.get("building", "yes")
    if t in ("church", "cathedral", "chapel", "public"):
        return 3                                     # pierre beige
    if t in ("industrial", "garage", "shed"):
        return 5                                     # gris
    if "colombage" in (tags.get("name") or "").lower():
        return 4
    return 0 if h < 12 else (1 if h < 18 else 2)      # trois paliers de hauteur


def traite_batiments(els):
    bat, hts, coul, mats, toits = [], [], [], [], []
    for e in els:
        tags = e.get("tags", {})
        geo = e.get("geometry") or []
        if not tags.get("building") or len(geo) < 3:
            continue
        pts = simplifie([projet(p["lat"], p["lon"]) for p in geo])
        if len(pts) < 3:
            continue
        plat = []
        for x, z in pts:
            plat += [round(x, 1), round(z, 1)]
        h = hauteur(tags)
        bat.append(plat)
        hts.append(round(h, 1))
        coul.append(teinte(tags, h))
        mats.append(materiau(tags))
        toits.append(toiture(tags))
    return bat, hts, coul, mats, toits


def traite_voirie(els):
    rues, larg, eaux = [], [], []
    for e in els:
        tags = e.get("tags", {})
        geo = e.get("geometry") or []
        if len(geo) < 2:
            continue
        pts = [projet(p["lat"], p["lon"]) for p in geo]
        if tags.get("highway"):
            plat = []
            for x, z in pts:
                plat += [round(x, 1), round(z, 1)]
            rues.append(plat)
            larg.append({"primary": 14, "secondary": 11, "tertiary": 9,
                         "residential": 7, "living_street": 6, "pedestrian": 8,
                         "unclassified": 6, "footway": 2.5}.get(tags["highway"], 6))
        elif tags.get("natural") == "water" or tags.get("leisure") == "park":
            plat = []
            for x, z in simplifie(pts, 2.0):
                plat += [round(x, 1), round(z, 1)]
            eaux.append(plat)
    return rues, larg, eaux


def main():
    os.makedirs(DOSSIER, exist_ok=True)
    total = 0
    for row in range(ROWS):
        for col in range(COLS):
            sortie = os.path.join(DOSSIER, "t_%d_%d.json" % (col, row))
            if os.path.isfile(sortie):
                d = json.load(open(sortie))
                print("  deja fait : %s (%d batiments)" % (os.path.basename(sortie), len(d["b"])))
                total += len(d["b"])
                continue
            lat1 = LAT0 + (row - 1) * D_LAT
            lat2 = lat1 + D_LAT
            lon1 = LON0 + (col - 1) * D_LON
            lon2 = lon1 + D_LON
            bbox = "%f,%f,%f,%f" % (lat1, lon1, lat2, lon2)
            print("tuile %d,%d ..." % (col, row), flush=True)

            q1 = '[out:json][timeout:100];way["building"](%s);out geom;' % bbox
            d1 = interroge(q1)
            if d1 is None:
                print("   ABANDON batiments")
                continue
            bat, hts, coul = traite_batiments(d1["elements"])
            print("   %d batiments" % len(bat), flush=True)
            time.sleep(4)

            q2 = ('[out:json][timeout:100];('
                  'way["highway"~"^(primary|secondary|tertiary|residential|living_street|pedestrian|unclassified)$"](%s);'
                  'way["natural"="water"](%s);'
                  'way["leisure"="park"](%s);'
                  ');out geom;' % (bbox, bbox, bbox))
            d2 = interroge(q2)
            if d2 is None:
                print("   voirie indisponible, on garde les batiments")
                rues, larg, eaux = [], [], []
            else:
                rues, larg, eaux = traite_voirie(d2["elements"])
            print("   %d rues, %d eaux" % (len(rues), len(eaux)), flush=True)

            tuile = {"b": bat, "h": hts, "c": coul, "r": rues, "lw": larg, "e": eaux}
            json.dump(tuile, open(sortie, "w"), separators=(",", ":"))
            total += len(bat)
            print("   -> %s (%d o)" % (os.path.basename(sortie), os.path.getsize(sortie)), flush=True)
            time.sleep(5)
    print("TOTAL batiments :", total)


if __name__ == "__main__":
    main()
