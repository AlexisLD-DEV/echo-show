#!/usr/bin/env python3
"""extrait_commerces.py — sort d'OSM les commerces et les places, pour les tuiles de Rouen.

Ce que ça produit :
  apps/rouen/commerces.json   la liste des enseignes : nom, marque, catégorie, couleur
  apps/rouen/tuiles/*.json    deux clés ajoutées aux tuiles existantes :
                                "poi" : [x, z, index dans la liste, ...]
                                "sq"  : polygones de places (pavés)
  apps/rouen/saintmarc.json   ce qu'il faut pour cadrer la place Saint-Marc

On ne régénère pas les tuiles : on les relit et on ajoute les clés. Les bâtiments, rues
et surfaces restent ceux du fichier déjà produit.

    venv/bin/python extrait_commerces.py
"""
import json
import math
import os

import osmium

ICI = os.path.dirname(os.path.abspath(__file__))
PBF = os.path.join(ICI, "haute-normandie.osm.pbf")
APP = os.path.join(os.path.dirname(ICI), "apps", "rouen")
TUILES = os.path.join(APP, "tuiles")

LAT0, LON0 = 49.4402, 1.0935
D_LAT, D_LON = 0.0038, 0.0057
COLS, ROWS = 3, 3
M_LAT = 111132.0
M_LON = 111320.0 * math.cos(math.radians(LAT0))
PAS_X = D_LON * M_LON
PAS_Z = D_LAT * M_LAT

# Bruit de mobilier urbain : ces « amenities » ne sont pas des commerces
BRUIT = {"bench", "waste_basket", "bicycle_parking", "recycling", "waste_disposal",
         "vending_machine", "drinking_water", "shelter", "clock", "fountain",
         "post_box", "bicycle_repair_station", "charging_station", "parking",
         "parking_space", "bus_station", "taxi", "bureau_de_change", "atm",
         "bicycle_rental", "smoking_area", "public_bookcase", "grit_bin", "toilets"}

# catégorie → (code, couleur de fond, texte clair ou sombre)
CATEGORIES = {
    "tabac":        (1,  [0.72, 0.12, 0.12], "clair"),
    "presse":       (2,  [0.13, 0.18, 0.30], "clair"),
    "boulangerie":  (3,  [0.62, 0.42, 0.18], "clair"),
    "banque":       (4,  [0.10, 0.32, 0.62], "clair"),
    "pharmacie":    (5,  [0.10, 0.48, 0.28], "clair"),
    "alimentation": (6,  [0.86, 0.84, 0.78], "sombre"),
    "cafe":         (7,  [0.24, 0.16, 0.12], "clair"),
    "restaurant":   (8,  [0.36, 0.16, 0.14], "clair"),
    "mode":         (9,  [0.20, 0.20, 0.24], "clair"),
    "beaute":       (10, [0.52, 0.26, 0.44], "clair"),
    "sante":        (11, [0.24, 0.44, 0.52], "clair"),
    "service":      (12, [0.30, 0.32, 0.36], "clair"),
    "loisir":       (13, [0.30, 0.42, 0.22], "clair"),
    "essence":      (14, [0.86, 0.68, 0.12], "sombre"),
    "hotel":        (15, [0.36, 0.26, 0.18], "clair"),
    "autre":        (16, [0.42, 0.42, 0.44], "clair"),
}

# couleurs officielles des enseignes les plus reconnaissables (fond, texte)
MARQUES = {
    "lcl":                     "#0a2f6b",
    "crédit agricole":         "#0a7a3d",
    "credit agricole":         "#0a7a3d",
    "société générale":        "#e2001a",
    "societe generale":        "#e2001a",
    "bnp paribas":             "#00915a",
    "caisse d'épargne":        "#e2001a",
    "caisse d'epargne":        "#e2001a",
    "crédit mutuel":           "#0a4ea2",
    "credit mutuel":           "#0a4ea2",
    "cic":                     "#0a4ea2",
    "bred":                    "#0a4ea2",
    "banque populaire":        "#0a4ea2",
    "la poste":                "#ffcd00",
    "la banque postale":       "#0a3d8f",
    "carrefour city":          "#0a3d8f",
    "carrefour":               "#0a3d8f",
    "u express":               "#e2001a",
    "monoprix":                "#e2001a",
    "franprix":                "#e2001a",
    "casino":                  "#e2001a",
    "aldi":                    "#00457c",
    "lidl":                    "#0050aa",
    "subway":                  "#0a8a3c",
    "mcdonald's":              "#ffc72c",
    "mc donald's":             "#ffc72c",
    "kfc":                     "#e4002b",
    "domino's":                "#006491",
    "pizza hut":               "#e2001a",
    "quick":                   "#e2001a",
    "starbucks":               "#00704a",
    "paul":                    "#8a1c2b",
    "brioche dorée":           "#8a1c2b",
    "optique":                 "#0a4ea2",
    "pharmacie":               "#0a7a3d",
    "tabac":                   "#c8102e",
    "boulangerie":             "#8a5a1e",
    "e.leclerc":               "#0a4ea2",
    "leclerc":                 "#0a4ea2",
    "decathlon":               "#0a4ea2",
    "darty":                   "#e2001a",
    "fnac":                    "#e2b100",
    "normal":                  "#e2001a",
    "action":                  "#0a4ea2",
    "kiabi":                   "#e2001a",
    "sostrene grene":          "#0a4ea2",
    "orchestra":               "#0a4ea2",
    "gifi":                    "#e2001a",
    "centrakor":               "#0a4ea2",
    "bureau vallée":           "#0a4ea2",
    "5àsec":                   "#0a4ea2",
    "speed rabbit pizza":      "#e2001a",
    "la mie câline":           "#c8102e",
    "marie blachère":          "#c8102e",
}


def projet(lat, lon):
    return ((lon - LON0) * M_LON, (lat - LAT0) * M_LAT)


def tuile_de(x, z):
    col = int(math.floor(x / PAS_X)) + 1
    row = int(math.floor(z / PAS_Z)) + 1
    return max(0, min(COLS - 1, col)), max(0, min(ROWS - 1, row))


def dans_la_zone(x, z):
    """Le PBF couvre toute la Haute-Normandie : sans ce filtre on sort 15 000 commerces."""
    return (-PAS_X - 40) <= x <= ((COLS - 1) * PAS_X + 40) and \
           (-PAS_Z - 40) <= z <= ((ROWS - 1) * PAS_Z + 40)


def categorie(t):
    shop = (t.get("shop") or "").lower()
    am = (t.get("amenity") or "").lower()
    if shop in ("tobacco",) or t.get("tobacco") == "yes":
        return "tabac"
    if shop in ("newsagent", "stationery") or t.get("newsagent") == "yes":
        return "presse"
    if shop in ("bakery", "pastry", "confectionery"):
        return "boulangerie"
    if am == "bank" or shop in ("money_lender", "financial") or t.get("office") == "financial":
        return "banque"
    if am == "pharmacy" or shop == "chemist":
        return "pharmacie"
    if shop in ("supermarket", "convenience", "greengrocer", "butcher", "deli", "grocery",
                "cheese", "seafood", "wine", "alcohol", "beverages"):
        return "alimentation"
    if am in ("cafe", "bar", "pub", "biergarten"):
        return "cafe"
    if am in ("restaurant", "fast_food", "food_court", "ice_cream"):
        return "restaurant"
    if shop in ("clothes", "shoes", "bag", "jewelry", "fabric", "boutique", "fashion"):
        return "mode"
    if shop in ("hairdresser", "beauty", "cosmetics", "perfumery", "tattoo"):
        return "beaute"
    if am in ("doctors", "dentist", "clinic", "veterinary", "hospital") or shop in ("optician", "hearing_aids", "medical_supply"):
        return "sante"
    if am in ("fuel", "car_wash") or shop in ("car_repair", "car", "tyres", "bicycle"):
        return "essence"
    if am in ("hotel", "guest_house", "hostel"):
        return "hotel"
    if shop in ("sports", "books", "music", "toys", "games", "art", "photo", "florist",
                "pet", "garden_centre", "mobile_phone", "electronics", "computer", "hifi"):
        return "loisir"
    if am in ("post_office", "police", "townhall", "library", "kindergarten", "school",
              "college", "university", "social_facility", "place_of_worship"):
        return "service"
    if shop in ("estate_agent", "travel_agency", "insurance", "laundry", "dry_cleaning",
                "copyshop", "funeral_directors", "locksmith", "motorcycle_repair", "kiosk"):
        return "service"
    return "autre"


def hexa(c):
    if not c:
        return None
    c = c.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if len(c) != 6:
        return None
    try:
        return [int(c[0:2], 16) / 255.0, int(c[2:4], 16) / 255.0, int(c[4:6], 16) / 255.0]
    except ValueError:
        return None


def couleur_marque(nom, marque, cat):
    for cle in ((marque or "").lower().strip(), (nom or "").lower().strip()):
        if cle in MARQUES:
            c = hexa(MARQUES[cle])
            if c:
                return c
        for connu, val in MARQUES.items():
            if len(connu) > 4 and connu in cle:
                c = hexa(val)
                if c:
                    return c
    return CATEGORIES[cat][1]


def main():
    liste = []          # [{n, m, c, col}]
    index = {}          # (nom, marque, cat) -> position
    poi = {}            # (col,row) -> [x, z, idx, ...]
    places = {}         # (col,row) -> [anneau, ...]
    noms = {}           # (col,row) -> [[nom, x, z], ...]  noms des places
    decoupe = {"boulangerie": 0, "tabac": 0, "banque": 0, "pharmacie": 0}

    def ajoute(x, z, nom, marque, cat, couleur=None):
        cle = (nom or marque or "", marque or "", cat)
        if cle not in index:
            col = couleur or couleur_marque(nom, marque, cat)
            index[cle] = len(liste)
            liste.append({"n": (nom or marque or "")[:46], "m": (marque or "")[:40],
                          "c": cat, "col": [round(v, 3) for v in col]})
        c, r = tuile_de(x, z)
        poi.setdefault((c, r), []).extend([round(x, 1), round(z, 1), index[cle]])

    class Collecteur(osmium.SimpleHandler):
        def node(self, n):
            t = {x.k: x.v for x in n.tags}
            shop, am = t.get("shop"), t.get("amenity")
            if not shop and not am:
                return
            if am in BRUIT and shop is None:
                return
            if am in BRUIT and shop is not None and shop not in ("tobacco", "bakery"):
                pass
            nom = t.get("name") or ""
            marque = t.get("brand") or ""
            if not nom and not marque:
                return
            try:
                lat, lon = n.location.lat, n.location.lon
            except osmium.InvalidLocationError:
                return
            x, z = projet(lat, lon)
            if not dans_la_zone(x, z):
                return
            cat = categorie(t)
            decoupe[cat] = decoupe.get(cat, 0) + 1
            ajoute(x, z, nom, marque, cat)

        def way(self, w):
            t = {x.k: x.v for x in w.tags}
            # places et marchés : polygones pavés
            est_place = (t.get("amenity") == "marketplace" or t.get("place") == "square"
                         or (t.get("highway") == "pedestrian" and t.get("area") == "yes"))
            try:
                pts = [projet(p.lat, p.lon) for p in w.nodes]
            except Exception:
                return
            if len(pts) < 4:
                return
            milieu = pts[len(pts) // 2]
            if not dans_la_zone(milieu[0], milieu[1]):
                return
            if est_place:
                cx = sum(p[0] for p in pts) / len(pts)
                cz = sum(p[1] for p in pts) / len(pts)
                c, r = tuile_de(cx, cz)
                plat = []
                for x, z in pts:
                    plat += [round(x, 1), round(z, 1)]
                places.setdefault((c, r), []).append(plat)
                nom = t.get("name") or ""
                if nom:
                    noms.setdefault((c, r), []).append([nom, round(cx, 1), round(cz, 1)])
                return
            shop, am = t.get("shop"), t.get("amenity")
            if not shop and not am:
                return
            if am in BRUIT and not shop:
                return
            nom = t.get("name") or ""
            marque = t.get("brand") or ""
            if not nom and not marque:
                return
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            cat = categorie(t)
            ajoute(cx, cz, nom, marque, cat)

    Collecteur().apply_file(PBF, locations=True)

    # ---- écriture ----
    with open(os.path.join(APP, "commerces.json"), "w", encoding="utf-8") as f:
        json.dump({"categories": {k: {"code": v[0], "col": v[1]} for k, v in CATEGORIES.items()},
                   "liste": liste}, f, ensure_ascii=False, separators=(",", ":"))

    total_poi = 0
    for (c, r), points in poi.items():
        chemin = os.path.join(TUILES, "t_%d_%d.json" % (c, r))
        if not os.path.isfile(chemin):
            continue
        with open(chemin, encoding="utf-8") as f:
            d = json.load(f)
        d["poi"] = points
        if (c, r) in places:
            d["sq"] = places[(c, r)]
        if (c, r) in noms:
            d["sqn"] = noms[(c, r)]
        with open(chemin, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
        total_poi += len(points) // 3

    for (c, r), polys in places.items():
        chemin = os.path.join(TUILES, "t_%d_%d.json" % (c, r))
        if not os.path.isfile(chemin) or (c, r) in poi:
            continue
        with open(chemin, encoding="utf-8") as f:
            d = json.load(f)
        d["sq"] = polys
        if (c, r) in noms:
            d["sqn"] = noms[(c, r)]
        with open(chemin, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, separators=(",", ":"))

    # ---- repère de la place Saint-Marc ----
    sx, sz = projet(49.43879, 1.10139)
    with open(os.path.join(APP, "saintmarc.json"), "w", encoding="utf-8") as f:
        json.dump({"nom": "Place Saint-Marc", "x": round(sx, 1), "z": round(sz, 1),
                   "lat": 49.43879, "lon": 1.10139}, f, ensure_ascii=False)

    print("enseignes uniques :", len(liste))
    print("points d'intérêt  :", total_poi)
    print("places pavées     :", sum(len(v) for v in places.values()))
    print("par catégorie     :", {k: v for k, v in sorted(decoupe.items(), key=lambda x: -x[1])[:10]})
    print("place Saint-Marc  : x=%.0f z=%.0f (tuile %s)" % (sx, sz, tuile_de(sx, sz)))


if __name__ == "__main__":
    main()