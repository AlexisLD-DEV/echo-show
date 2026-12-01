#!/usr/bin/env python3
"""Extrait Rouen depuis l'extrait OSM officiel de Haute-Normandie (fichier .pbf).

Pourquoi : Overpass tombe en 502/504 dès qu'on enchaîne les requêtes. Le fichier
Geofabrik se télécharge une fois (103 Mo) et on travaille en local, sans réseau.

Sortie : les mêmes tuiles que extrait.py, dans le même dossier.
"""
import json
import math
import os
import sys

import osmium

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from extrait import (DOSSIER, D_LAT, D_LON, COLS, ROWS, LAT0, LON0,
                     traite_batiments, traite_voirie, projet, simplifie)

ICI = os.path.dirname(os.path.abspath(__file__))

# la zone utile : les 3x3 tuiles autour de la cathédrale, avec une marge
LAT_MIN = LAT0 + (0 - 1) * D_LAT - 0.0012
LAT_MAX = LAT0 + (ROWS - 1 - 1) * D_LAT + D_LAT + 0.0012
LON_MIN = LON0 + (0 - 1) * D_LON - 0.0018
LON_MAX = LON0 + (COLS - 1 - 1) * D_LON + D_LON + 0.0018

# On ne garde que les voies où l'on peut marcher : sans ce filtre, les 3 656
# « rues » comprennent des escaliers, des sentiers et des allées de parking, et
# la promenade part dans des venelles de 40 cm.
VOIES = ("primary", "secondary", "tertiary", "residential",
         "living_street", "pedestrian", "unclassified")


class Collecteur(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.elements = []
        self.rue_entiere = []
        self.arbres = []      # (lat, lon, forme, hauteur)
        self.feux = []        # (lat, lon) des feux tricolores
        self.lampes = []      # (lat, lon) des lampadaires
        self.panneaux = []    # (lat, lon) des panneaux

    def node(self, n):
        t = n.tags
        interet = (t.get("natural") == "tree" or t.get("highway") == "traffic_signals"
                   or t.get("highway") == "street_lamp" or t.get("traffic_sign"))
        if not interet:
            return
        try:
            lon, lat = n.location.lon, n.location.lat
        except osmium.InvalidLocationError:
            return
        if not (LON_MIN <= lon <= LON_MAX and LAT_MIN <= lat <= LAT_MAX):
            return
        if t.get("natural") == "tree":
            # forme : 0 feuillu, 1 conifère, 2 arbuste — déduite des tags quand ils existent
            feuille = (t.get("leaf_type") or "").lower()
            genre = (t.get("genus") or "").lower()
            try:
                haut = float(str(t.get("height", "")).replace("m", "") or 0)
            except ValueError:
                haut = 0.0
            if feuille == "needleleaved" or genre in ("pinus", "picea", "abies", "cupressus", "taxus"):
                forme = 1
            elif haut and haut < 4.0:
                forme = 2
            else:
                forme = 0
            self.arbres.append((lat, lon, forme, haut))
        elif t.get("highway") == "traffic_signals":
            self.feux.append((lat, lon))
        elif t.get("highway") == "street_lamp":
            self.lampes.append((lat, lon))
        else:
            self.panneaux.append((lat, lon))

    def way(self, w):
        t = w.tags
        VEGE = ("grass", "forest", "wood", "meadow", "village_green", "scrub", "orchard")
        vege = (t.get("landuse") in VEGE or t.get("natural") in VEGE
                or t.get("leisure") in ("park", "garden", "pitch", "playground"))
        parking = t.get("amenity") == "parking"
        if not (t.get("building") or t.get("highway") in VOIES
                or t.get("natural") == "water" or vege or parking):
            return
        geo = []
        try:
            for n in w.nodes:
                lon, lat = n.location.lon, n.location.lat
                if LON_MIN <= lon <= LON_MAX and LAT_MIN <= lat <= LAT_MAX:
                    geo.append({"lat": lat, "lon": lon})
                else:
                    geo.append(None)        # point hors zone : cassure
        except osmium.InvalidLocationError:
            return
        # on conserve les morceaux continus qui restent dans la zone
        if t.get("highway") in VOIES:
            entier = []
            try:
                for n in w.nodes:
                    lon, lat = n.location.lon, n.location.lat
                    entier.append({"lat": lat, "lon": lon})
            except osmium.InvalidLocationError:
                entier = []
            dedans = any(LON_MIN <= q["lon"] <= LON_MAX and LAT_MIN <= q["lat"] <= LAT_MAX
                         for q in entier)
            if len(entier) >= 2 and dedans:
                self.rue_entiere.append({"tags": dict(t), "geometry": entier})

        morceau = []
        for p in geo + [None]:
            if p is None:
                if len(morceau) >= (3 if t.get("building") else 2):
                    self.elements.append({"tags": dict(t), "geometry": morceau})
                morceau = []
            else:
                morceau.append(p)


def main():
    source = os.path.join(ICI, "haute-normandie.osm.pbf")
    if not os.path.isfile(source):
        print("fichier manquant :", source)
        return 1
    print("lecture du pbf (peut prendre 1 à 2 minutes) ...", flush=True)
    h = Collecteur()
    h.apply_file(source, locations=True)
    print("ways retenus dans la zone :", len(h.elements), flush=True)
    print("rues entieres :", len(h.rue_entiere), flush=True)

    bat, hts, coul, mats, toits = traite_batiments(h.elements)
    rues, larg, eaux = traite_voirie(h.elements)
    print("batiments %d | rues %d | eaux %d" % (len(bat), len(rues), len(eaux)), flush=True)

    os.makedirs(DOSSIER, exist_ok=True)
    tuiles = {}
    for row in range(ROWS):
        for col in range(COLS):
            tuiles[(col, row)] = {"b": [], "h": [], "c": [], "m": [], "rt": [],
                                  "r": [], "lw": [], "e": [], "v": [], "vt": [],
                                  "ar": [], "pk": [], "sg": [], "sl": [], "ts": []}

    # chaque bâtiment va dans la tuile de son centre
    def tuile_de(x, z):
        # calcul direct : distance en mètres depuis l'origine, ramenée en tuiles
        pas_x = D_LON * 111320.0 * math.cos(math.radians(LAT0))
        pas_z = D_LAT * 111132.0
        col = int(math.floor(x / pas_x)) + 1
        row = int(math.floor(z / pas_z)) + 1
        return max(0, min(COLS - 1, col)), max(0, min(ROWS - 1, row))

    for i, emp in enumerate(bat):
        cx = sum(emp[k] for k in range(0, len(emp), 2)) / (len(emp) / 2)
        cz = sum(emp[k + 1] for k in range(0, len(emp), 2)) / (len(emp) / 2)
        c, r = tuile_de(cx, cz)
        t = tuiles[(c, r)]
        t["b"].append(emp)
        t["h"].append(hts[i])
        t["c"].append(coul[i])
        t["m"].append(mats[i])
        t["rt"].append(toits[i])

    # rues et eaux : dans chaque tuile traversée (au centre du segment)
    for i, p in enumerate(rues):
        for k in range(0, len(p) - 3, 2):
            cx = (p[k] + p[k + 2]) / 2
            cz = (p[k + 1] + p[k + 3]) / 2
            c, r = tuile_de(cx, cz)
            tuiles[(c, r)]["r"].append([p[k], p[k + 1], p[k + 2], p[k + 3]])
            tuiles[(c, r)]["lw"].append(larg[i])
    for p in eaux:
        cx = sum(p[k] for k in range(0, len(p), 2)) / (len(p) / 2)
        cz = sum(p[k + 1] for k in range(0, len(p), 2)) / (len(p) / 2)
        c, r = tuile_de(cx, cz)
        tuiles[(c, r)]["e"].append(p)

    # végétation et parkings : polygone entier dans la tuile de son centre
    for e in h.elements:
        t0 = e["tags"]
        geo = e["geometry"]
        if len(geo) < 3:
            continue
        est_parking = t0.get("amenity") == "parking"
        est_vege = (t0.get("landuse") in ("grass", "forest", "wood", "meadow",
                                          "village_green", "scrub", "orchard")
                    or t0.get("natural") in ("wood", "grass", "scrub")
                    or t0.get("leisure") in ("park", "garden", "pitch", "playground"))
        if not (est_parking or est_vege):
            continue
        pts = [projet(q["lat"], q["lon"]) for q in geo]
        plat = []
        for x, z in simplifie(pts, 1.6):
            plat += [round(x, 1), round(z, 1)]
        if len(plat) < 6:
            continue
        cx = sum(plat[k] for k in range(0, len(plat), 2)) / (len(plat) / 2)
        cz = sum(plat[k + 1] for k in range(0, len(plat), 2)) / (len(plat) / 2)
        c, r = tuile_de(cx, cz)
        if est_parking:
            tuiles[(c, r)]["pk"].append(plat)
        else:
            genre = 1 if (t0.get("landuse") in ("forest", "wood")
                          or t0.get("natural") in ("wood", "scrub")) else (
                          2 if t0.get("leisure") in ("pitch", "playground") else 0)
            tuiles[(c, r)]["v"].append(plat)
            tuiles[(c, r)]["vt"].append(genre)

    for lat, lon, forme, haut in h.arbres:
        x, z = projet(lat, lon)
        c, r = tuile_de(x, z)
        tuiles[(c, r)]["ar"].append([round(x, 1), round(z, 1), forme, round(haut, 1)])
    for lat, lon in h.lampes:
        x, z = projet(lat, lon)
        c, r = tuile_de(x, z)
        tuiles[(c, r)]["sl"].append([round(x, 1), round(z, 1)])
    for lat, lon in h.panneaux:
        x, z = projet(lat, lon)
        c, r = tuile_de(x, z)
        tuiles[(c, r)]["ts"].append([round(x, 1), round(z, 1)])
    for lat, lon in h.feux:
        x, z = projet(lat, lon)
        c, r = tuile_de(x, z)
        tuiles[(c, r)]["sg"].append([round(x, 1), round(z, 1)])

    total = 0
    for (c, r), t in sorted(tuiles.items()):
        chemin = os.path.join(DOSSIER, "t_%d_%d.json" % (c, r))
        json.dump(t, open(chemin, "w"), separators=(",", ":"))
        total += len(t["b"])
        print("  t_%d_%d : %d bat, %d vege, %d arbres, %d lampes, %d panneaux, %d o"
              % (c, r, len(t["b"]), len(t["v"]), len(t["ar"]),
                 len(t["sl"]), len(t["ts"]), os.path.getsize(chemin)), flush=True)
    # ---- rues entieres pour la promenade (la caméra suit UNE polyligne)
    import math as _m
    rues_json = []
    for e in h.rue_entiere:
        pts = []
        for p in e["geometry"]:
            x = (p["lon"] - LON0) * 111320.0 * _m.cos(_m.radians(LAT0))
            z = (p["lat"] - LAT0) * 111132.0
            pts.append(round(x, 1)); pts.append(round(z, 1))
        if len(pts) >= 4:
            rues_json.append({"p": pts,
                              "n": (e["tags"].get("name") or "").strip()[:48],
                              "l": {"primary": 14, "secondary": 11, "tertiary": 9,
                                    "residential": 7, "living_street": 6,
                                    "pedestrian": 8, "unclassified": 6}.get(
                                        e["tags"].get("highway"), 7)})
    chemin_rues = os.path.join(DOSSIER, "..", "rues.json")
    json.dump({"r": rues_json}, open(chemin_rues, "w"), separators=(",", ":"))
    print("rues pour la promenade : %d (%d o)"
          % (len(rues_json), os.path.getsize(chemin_rues)), flush=True)
    print("TOTAL batiments :", total)
    return 0


if __name__ == "__main__":
    sys.exit(main())
