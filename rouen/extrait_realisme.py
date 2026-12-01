#!/usr/bin/env python3
"""extrait_realisme.py — le mobilier de rue, les passages piétons et les couleurs déclarées.

Ajoute trois clés aux tuiles existantes (la géométrie n'est pas retouchée) :

  "fu"  mobilier de rue      [x, z, type, ...]        type : voir MOBILIER
  "cr"  passages piétons     [x, z, angle, ...]       angle = sens de la rue traversée (rad)
  "cc"  couleurs déclarées   [r, g, b, ...] par bâtiment, dans l'ordre de "b" ; -1 si aucune

Tout vient d'OpenStreetMap : rien n'est inventé. Les types absents d'une tuile ne sont pas écrits.

    /opt/echo-show/.hermes/hermes-agent/venv/bin/python extrait_realisme.py
"""
import json
import math
import os

import osmium

ICI = os.path.dirname(os.path.abspath(__file__))
PBF = os.path.join(ICI, "haute-normandie.osm.pbf")
TUILES = os.path.join(os.path.dirname(ICI), "apps", "rouen", "tuiles")

LAT0, LON0 = 49.4402, 1.0935
D_LAT, D_LON = 0.0038, 0.0057
COLS, ROWS = 3, 3
M_LAT = 111132.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
PAS_X = D_LON * M_LON
PAS_Z = D_LAT * M_LAT

MOBILIER = {                      # code lisible -> type posé dans la tuile
    "borne": 1,                   # barrier=bollard : protège le trottoir
    "banc": 2,
    "corbeille": 3,
    "boite_lettres": 4,
    "passage": 5,                 # highway=crossing (repère, dessiné par le moteur)
    "fontaine": 6,
    "feux": 7,                    # highway=traffic_signals
    "arret_bus": 8,
    "abri_velo": 9,
    "horodateur": 10,
    "poubelle_enterree": 11,
    "cabine": 12,
}

COULEURS = {
    "white": (245, 243, 238), "blanc": (245, 243, 238),
    "beige": (222, 208, 182), "cream": (235, 228, 210),
    "yellow": (226, 199, 128), "jaune": (226, 199, 128),
    "red": (166, 88, 74), "rouge": (166, 88, 74),
    "brown": (124, 96, 74), "marron": (124, 96, 74),
    "grey": (168, 168, 164), "gray": (168, 168, 164), "gris": (168, 168, 164),
    "black": (96, 96, 98), "noir": (96, 96, 98),
    "orange": (200, 138, 78),
    "pink": (208, 168, 160), "rose": (208, 168, 160),
    "green": (140, 154, 132), "vert": (140, 154, 132),
    "blue": (138, 152, 170), "bleu": (138, 152, 170),
}


def projet(lat, lon):
    return ((lon - LON0) * M_LON, (lat - LAT0) * M_LAT)


def dans_la_zone(x, z):
    return (-PAS_X - 30) <= x <= ((COLS - 1) * PAS_X + 30) and \
           (-PAS_Z - 30) <= z <= ((ROWS - 1) * PAS_Z + 30)


def tuile_de(x, z):
    col = int(math.floor(x / PAS_X)) + 1
    row = int(math.floor(z / PAS_Z)) + 1
    if not (0 <= col < COLS and 0 <= row < ROWS):
        return None
    return col, row


def couleur(brut):
    if not brut:
        return None
    v = brut.lower().split(";")[0].strip()
    if v.startswith("#") and len(v) == 7:
        try:
            return (int(v[1:3], 16), int(v[3:5], 16), int(v[5:7], 16))
        except ValueError:
            return None
    for mot, rgb in COULEURS.items():
        if mot in v:
            return rgb
    return None


TYPES_BAT = {"house": 1, "detached": 1, "terrace": 1, "semidetached_house": 1,
             "bungalow": 1, "farm": 8, "barn": 8, "apartments": 2, "residential": 2,
             "dormitory": 2, "retail": 3, "commercial": 3, "kiosk": 3, "supermarket": 3,
             "church": 4, "cathedral": 4, "chapel": 4, "religious": 4, "mosque": 4,
             "synagogue": 4, "temple": 4, "industrial": 5, "warehouse": 5, "hangar": 5,
             "shed": 5, "garage": 5, "garages": 5, "factory": 5, "service": 5,
             "public": 6, "civic": 6, "school": 6, "university": 6, "college": 6,
             "hospital": 6, "government": 6, "train_station": 6, "transportation": 6,
             "yes": 7, "roof": 9, "construction": 9, "ruins": 9, "hut": 1}


def type_batiment(t):
    return TYPES_BAT.get((t.get("building") or "yes").lower(), 7)


def type_mobilier(t):
    if t.get("barrier") == "bollard":
        return MOBILIER["borne"]
    if t.get("amenity") == "bench":
        return MOBILIER["banc"]
    if t.get("amenity") == "waste_basket":
        return MOBILIER["corbeille"]
    if t.get("amenity") == "post_box":
        return MOBILIER["boite_lettres"]
    if t.get("highway") == "crossing":
        return MOBILIER["passage"]
    if t.get("amenity") in ("drinking_water", "fountain"):
        return MOBILIER["fontaine"]
    if t.get("highway") == "traffic_signals":
        return MOBILIER["feux"]
    if t.get("highway") == "bus_stop" or t.get("public_transport") == "platform":
        return MOBILIER["arret_bus"]
    if t.get("amenity") == "bicycle_parking":
        return MOBILIER["abri_velo"]
    if t.get("amenity") == "parking_meter":
        return MOBILIER["horodateur"]
    if t.get("amenity") == "recycling" and t.get("recycling_type") == "container":
        return MOBILIER["poubelle_enterree"]
    if t.get("amenity") == "telephone":
        return MOBILIER["cabine"]
    return 0


def main():
    mobilier = {}       # (c,r) -> [x,z,type,...]
    passages = {}       # (c,r) -> [x,z,angle,...]
    rues = []           # segments de rue pour orienter les passages
    coul_bat = []       # (x, z, rgb) des bâtiments à couleur déclarée
    infos_bat = []      # (x, z, type, décennie, colombage) lus dans OSM

    class Collecteur(osmium.SimpleHandler):
        def node(self, n):
            t = {x.k: x.v for x in n.tags}
            typ = type_mobilier(t)
            if not typ:
                return
            try:
                x, z = projet(n.location.lat, n.location.lon)
            except osmium.InvalidLocationError:
                return
            if not dans_la_zone(x, z):
                return
            tuile = tuile_de(x, z)
            if not tuile:
                return
            if typ == MOBILIER["passage"]:
                passages.setdefault(tuile, []).extend([round(x, 1), round(z, 1), 0.0])
            else:
                mobilier.setdefault(tuile, []).extend([round(x, 1), round(z, 1), typ])

        def way(self, w):
            t = {x.k: x.v for x in w.tags}
            if t.get("highway") and not t.get("area"):
                try:
                    pts = [projet(p.lat, p.lon) for p in w.nodes]
                except Exception:
                    return
                for i in range(len(pts) - 1):
                    a, b = pts[i], pts[i + 1]
                    if dans_la_zone(a[0], a[1]) or dans_la_zone(b[0], b[1]):
                        rues.append((a[0], a[1], b[0], b[1]))
                return
            if t.get("building"):
                # type réel + époque réelle : ce qui distingue un colombage d'un immeuble 1970
                try:
                    pts0 = [projet(p.lat, p.lon) for p in w.nodes]
                except Exception:
                    pts0 = []
                if pts0:
                    bx = sum(q[0] for q in pts0) / len(pts0)
                    bz = sum(q[1] for q in pts0) / len(pts0)
                    if dans_la_zone(bx, bz):
                        arch = (t.get("building:architecture") or "").lower()
                        nom = (t.get("name") or "").lower()
                        colon = 1 if ("colombage" in arch or "colombage" in nom or
                                      "half_timber" in arch) else 0
                        an = 0
                        brut = (t.get("start_date") or "")[:4]
                        if brut.isdigit():
                            an = int(brut) // 10 * 10
                        infos_bat.append((bx, bz, type_batiment(t), an, colon))
            if t.get("building") and (t.get("building:colour") or t.get("colour")):
                rgb = couleur(t.get("building:colour") or t.get("colour"))
                if not rgb:
                    return
                try:
                    pts = [projet(p.lat, p.lon) for p in w.nodes]
                except Exception:
                    return
                cx = sum(p[0] for p in pts) / len(pts)
                cz = sum(p[1] for p in pts) / len(pts)
                if dans_la_zone(cx, cz):
                    coul_bat.append((cx, cz, rgb))

    Collecteur().apply_file(PBF, locations=True)
    print("mobilier : %d pièces | passages : %d | bâtiments colorés : %d"
          % (sum(len(v) for v in mobilier.values()) // 3,
             sum(len(v) for v in passages.values()) // 3, len(coul_bat)))

    # orientation des passages : on prend le segment de rue le plus proche
    def oriente(x, z):
        meilleur, dmin = 0.0, 1e9
        for (ax, az, bx, bz) in rues:
            ex, ez = bx - ax, bz - az
            l2 = ex * ex + ez * ez
            if l2 < 1:
                continue
            t = max(0.0, min(1.0, ((x - ax) * ex + (z - az) * ez) / l2))
            qx, qz = ax + ex * t, az + ez * t
            d = (x - qx) ** 2 + (z - qz) ** 2
            if d < dmin:
                dmin, meilleur = d, math.atan2(ex, ez)
        return meilleur, math.sqrt(dmin)

    for tuile, plat in passages.items():
        for i in range(0, len(plat), 3):
            ang, d = oriente(plat[i], plat[i + 1])
            plat[i + 2] = round(ang, 3) if d < 30 else round(ang + math.pi / 2, 3)

    # écriture dans les tuiles
    total_cc = 0
    for c in range(COLS):
        for r in range(ROWS):
            chemin = os.path.join(TUILES, "t_%d_%d.json" % (c, r))
            if not os.path.isfile(chemin):
                continue
            with open(chemin, encoding="utf-8") as f:
                d = json.load(f)
            if (c, r) in mobilier:
                d["fu"] = mobilier[(c, r)]
            if (c, r) in passages:
                d["cr"] = passages[(c, r)]
            # couleur déclarée par bâtiment, alignée sur l'ordre de "b"
            bat = d.get("b") or []
            if bat and coul_bat:
                cc = []
                for p in bat:
                    n = len(p) // 2
                    bx = sum(p[k] for k in range(0, len(p), 2)) / n
                    bz = sum(p[k + 1] for k in range(0, len(p), 2)) / n
                    meilleur, dmin = -1, 1e9
                    for (ux, uz, rgb) in coul_bat:
                        dd = (ux - bx) ** 2 + (uz - bz) ** 2
                        if dd < dmin:
                            dmin, meilleur = dd, rgb
                    if dmin <= 4.0:                    # même bâtiment (2 m de tolérance)
                        cc.append(meilleur[0]); cc.append(meilleur[1]); cc.append(meilleur[2])
                        total_cc += 1
                    else:
                        cc.extend([-1, -1, -1])
                d["cc"] = cc
            # type de bâtiment, décennie de construction, colombage : alignés sur "b"
            if bat and infos_bat:
                bt, ep, cl = [], [], []
                for p in bat:
                    n = len(p) // 2
                    bx = sum(p[k] for k in range(0, len(p), 2)) / n
                    bz = sum(p[k + 1] for k in range(0, len(p), 2)) / n
                    meilleur, dmin = (0, 0, 0), 1e9
                    for (ux, uz, typ, an, colon) in infos_bat:
                        dd = (ux - bx) ** 2 + (uz - bz) ** 2
                        if dd < dmin:
                            dmin, meilleur = dd, (typ, an, colon)
                    if dmin <= 9.0:
                        bt.append(meilleur[0]); ep.append(meilleur[1]); cl.append(meilleur[2])
                    else:
                        bt.append(7); ep.append(0); cl.append(0)
                d["bt"], d["ep"], d["cl"] = bt, ep, cl
            with open(chemin, "w", encoding="utf-8") as f:
                json.dump(d, f, ensure_ascii=False, separators=(",", ":"))

    print("couleurs appliquées à %d bâtiments" % total_cc)


if __name__ == "__main__":
    main()