/* Ruines — temple antique repris par la jungle.
 * Colonnes brisées et lierre qui grimpe, cascade sur une falaise moussue,
 * bassin à ondulations, papillons, vol d'oiseaux, rais de lumière dans la
 * canopée. Ambiance exploration, sprites et décor originaux.
 * Palette de 16 teintes : jungle, pierre, eau, lumière. */
(function () {
  const NUIT = "#0a1810", JUNGLE = "#14301f", SOUSBOIS = "#1f4a30", FEUILLE = "#2f6b43",
    FEUILLE_C = "#4f9459", MOUSSE = "#86bd6a", BRUME = "#d8ebb0", SOLEIL = "#f2f8d0",
    PIERRE_N = "#1e2b2b", PIERRE = "#3a4d4d", PIERRE_C = "#5f7370", PIERRE_H = "#8b9d94",
    EAU_N = "#175f6b", EAU = "#2f9099", EAU_C = "#67c8c2", ECUME = "#b6f0df";

  const LARG = 320, HAUT = 160;
  const SOL = 132;                                  // ligne d'eau du bassin
  const MUR = { x0: 24, x1: 220, y0: 74, y1: 122 };  // mur du fond du temple
  const ARC = { x0: 84, x1: 214, y0: 62, y1: 74 };   // architrave brisée
  const FAL = { x0: 234, x1: LARG, y0: 30 };         // falaise de droite
  const CAS = { x0: 250, x1: 272, haut: 40 };        // cascade
  const COLONNES = [
    { x: 38, haut: 90, casse: 3 },
    { x: 88, haut: 74, casse: 0 },
    { x: 148, haut: 74, casse: 0 },
    { x: 196, haut: 86, casse: 2 }
  ];
  const RAIS = [
    { x: 46, w: 16, p: 0.0 },
    { x: 100, w: 11, p: 1.7 },
    { x: 156, w: 19, p: 3.1 },
    { x: 204, w: 10, p: 4.6 }
  ];
  const PAPILLONS = [
    { x: 74, y: 104, ax: 28, ay: 11, w1: 0.27, w2: 0.43, p: 0.4 },
    { x: 158, y: 94, ax: 42, ay: 13, w1: 0.21, w2: 0.33, p: 2.1 },
    { x: 216, y: 114, ax: 22, ay: 7, w1: 0.35, w2: 0.53, p: 4.0 }
  ];
  const OISEAUX = [
    { x: 0, y: 32, v: 13 }, { x: -34, y: 40, v: 11 }, { x: -66, y: 30, v: 15 },
    { x: 152, y: 35, v: 12 }, { x: 118, y: 44, v: 14 }
  ];

  const AILES_OUVERTES = [
    ".w.....w.",
    "www...www",
    ".wwwwwww.",
    "..wwbww..",
    ".wwwwwww.",
    "www...www",
    ".w.....w."
  ];
  const AILES_FERMEES = [
    "....w....",
    "...www...",
    "..wwbww..",
    "...www...",
    "....w...."
  ];
  const PAL_PAP = { w: SOLEIL, b: NUIT };
  const OIS_HAUT = ["d...d", ".d.d.", "..d.."];
  const OIS_BAS = [".....", ".ddd.", "d...d"];
  const PAL_OIS = { d: JUNGLE };

  let masses = [], lierres = [], poussieres = [], reflets = [], feuillesEau = [], touffes = [],
    gravats = [], pret = false;

  /* ---------- briques de dessin ---------- */

  // Masse de feuillage : demi-ellipse en bandes de 1 px (pas d'ombre floue).
  function masse(ctx, x, y, rx, ry, c) {
    ctx.fillStyle = c;
    for (let dy = -ry; dy <= ry; dy++) {
      const k = 1 - (dy / ry) * (dy / ry);
      if (k <= 0) continue;
      const demi = Math.round(rx * Math.sqrt(k));
      if (demi < 1) continue;
      ctx.fillRect(Math.round(x - demi), Math.round(y + dy), demi * 2, 1);
    }
  }

  // Remplit une bande verticale dont le sommet varie, en fusionnant les colonnes
  // identiques (moins de fillRect qu'un pixel par pixel).
  function bloc(ctx, x0, x1, sommet, couleur, bas) {
    ctx.fillStyle = couleur;
    let debut = x0, haut = sommet(x0);
    for (let x = x0 + 1; x <= x1; x++) {
      const h = x < x1 ? sommet(x) : haut + 100000; // sentinelle : force l'écriture du dernier tronçon
      if (h !== haut) {
        ctx.fillRect(debut, haut, x - debut, bas - haut);
        debut = x; haut = h;
      }
    }
  }

  /* ---------- précalcul (une seule fois par entrée en scène) ---------- */

  function init(W, H) {
    const r = alea(31459);

    // Canopée : trois rangs de masses qui couvrent toute la largeur du haut.
    masses = [];
    for (let x = -12; x <= W + 14; x += 17) {
      masses.push({ x: x + Math.round(r() * 8), y: 4 + Math.round(r() * 5),
        rx: 12 + Math.round(r() * 9), ry: 11 + Math.round(r() * 8), c: JUNGLE });
    }
    for (let x = -6; x <= W + 10; x += 24) {
      masses.push({ x: x + Math.round(r() * 10), y: 9 + Math.round(r() * 11),
        rx: 9 + Math.round(r() * 7), ry: 7 + Math.round(r() * 5), c: SOUSBOIS });
    }
    for (let x = 4; x <= W; x += 30) {
      masses.push({ x: x + Math.round(r() * 12), y: 15 + Math.round(r() * 9),
        rx: 6 + Math.round(r() * 6), ry: 4 + Math.round(r() * 4), c: FEUILLE });
    }
    // Corniche de jungle au-dessus de la falaise.
    for (let x = FAL.x0 - 8; x <= W + 10; x += 15) {
      masses.push({ x: x + Math.round(r() * 8), y: 25 + Math.round(r() * 8),
        rx: 10 + Math.round(r() * 7), ry: 8 + Math.round(r() * 6),
        c: (r() > 0.5 ? SOUSBOIS : FEUILLE) });
    }

    // Lierre : sur les colonnes, sous l'architrave, pendant de la canopée.
    lierres = [];
    COLONNES.forEach((c) => {
      const n = 2 + Math.round(r() * 2);
      for (let k = 0; k < n; k++) {
        const y0 = c.haut + 3 + Math.round(r() * 12);
        lierres.push({
          x: c.x + 1 + Math.round(r() * 10), y0: y0,
          y1: Math.min(121, y0 + 16 + Math.round(r() * 24)),
          amp: 1 + Math.round(r() * 2), p: r() * 6.283,
          pas: 3 + Math.round(r() * 3), sens: r() > 0.5 ? 1 : -1
        });
      }
    });
    for (let k = 0; k < 7; k++) {
      const y0 = ARC.y0 + 1 + Math.round(r() * 3);
      lierres.push({
        x: ARC.x0 + 8 + Math.round(r() * (ARC.x1 - ARC.x0 - 16)), y0: y0,
        y1: y0 + 16 + Math.round(r() * 30), amp: 1 + Math.round(r() * 2),
        p: r() * 6.283, pas: 3 + Math.round(r() * 3), sens: r() > 0.5 ? 1 : -1
      });
    }
    for (let k = 0; k < 10; k++) {
      const y0 = 12 + Math.round(r() * 16);
      lierres.push({
        x: Math.round(r() * W), y0: y0, y1: y0 + 10 + Math.round(r() * 28),
        amp: 1 + Math.round(r() * 2), p: r() * 6.283,
        pas: 2 + Math.round(r() * 2), sens: r() > 0.5 ? 1 : -1
      });
    }
    // Lierre qui retombe de la falaise.
    for (let k = 0; k < 6; k++) {
      const y0 = 34 + Math.round(r() * 16);
      lierres.push({
        x: 276 + Math.round(r() * 42), y0: y0, y1: y0 + 12 + Math.round(r() * 26),
        amp: 1 + Math.round(r() * 2), p: r() * 6.283,
        pas: 2 + Math.round(r() * 2), sens: r() > 0.5 ? 1 : -1
      });
    }

    // Poussière en suspension dans les rais.
    poussieres = [];
    for (let i = 0; i < 26; i++) {
      poussieres.push({ x: r() * W, y: r() * SOL, v: 3 + r() * 7,
        p: r() * 6.283, a: 0.25 + r() * 0.45 });
    }

    // Reflets des colonnes et de l'architrave dans le bassin.
    reflets = [];
    COLONNES.forEach((c) => {
      reflets.push({ x: c.x + 1, w: 10, len: 4 + Math.round(r() * 3), p: r() * 6.283 });
    });
    reflets.push({ x: ARC.x0 + 12, w: 44, len: 2, p: r() * 6.283 });

    // Feuilles/flots de mousse à la surface.
    feuillesEau = [];
    for (let i = 0; i < 9; i++) {
      feuillesEau.push({ x: r() * W, y: SOL + 4 + Math.round(r() * 20),
        v: 2 + r() * 4, p: r() * 6.283, l: 3 + Math.round(r() * 4) });
    }

    // Touffes d'herbe sur la rive.
    touffes = [];
    for (let x = 2; x < W; x += 6 + Math.round(r() * 9)) {
      touffes.push({ x: x, h: 2 + Math.round(r() * 4), c: r() > 0.5 ? FEUILLE_C : MOUSSE });
    }

    // Gravats sur le dallage.
    gravats = [];
    for (let i = 0; i < 14; i++) {
      gravats.push({
        x: 24 + Math.round(r() * 196), y: 123 + Math.round(r() * 6),
        w: 2 + Math.round(r() * 4), h: 1 + Math.round(r() * 2),
        c: r() > 0.5 ? PIERRE_C : PIERRE
      });
    }

    pret = true;
  }

  /* ---------- décor ---------- */

  function fond(ctx, t, W, H) {
    // Ciel de jungle : paliers, du plus clair (trouée de lumière) au plus dense.
    ciel(ctx, W, [BRUME, MOUSSE, FEUILLE_C, FEUILLE, SOUSBOIS], 0, SOL);

    // Trouée lumineuse derrière le temple : c'est elle qui accroche les rais.
    halo(ctx, 124, 26, 44, SOLEIL, 4);
    halo(ctx, 124, 26, 20, BRUME, 3);

    // Trois plans de végétation en profondeur.
    const plans = [
      { sommet: 52, ampl: 7, f1: 0.019, f2: 0.051, c: FEUILLE_C, ph: 0 },
      { sommet: 62, ampl: 6, f1: 0.031, f2: 0.077, c: FEUILLE, ph: 40 },
      { sommet: 72, ampl: 5, f1: 0.043, f2: 0.121, c: SOUSBOIS, ph: 90 }
    ];
    for (const pl of plans) {
      ctx.fillStyle = pl.c;
      for (let x = 0; x < W; x++) {
        const s = pl.sommet + Math.round(
          pl.ampl * Math.sin((x + pl.ph) * pl.f1) + pl.ampl * 0.6 * Math.sin((x + pl.ph) * pl.f2));
        const y = Math.max(0, Math.min(SOL - 1, s));
        ctx.fillRect(x, y, 1, SOL - y);
      }
    }
    // Trame sur le plan le plus proche : cassure du plat, pas de dégradé lisse.
    trame(ctx, 0, 74, W, 22, NUIT, 0.14);
    trame(ctx, 0, 96, W, 20, NUIT, 0.22);

    // Troncs lointains qui filent dans la canopée : la jungle derrière le temple.
    const troncs = [14, 46, 72, 168, 214, 228, 300, 314];
    for (const x of troncs) {
      ctx.fillStyle = SOUSBOIS;
      ctx.fillRect(x, 24, 3, 62);
      ctx.fillStyle = JUNGLE;
      ctx.fillRect(x + 2, 24, 1, 62);
      masse(ctx, x + 1, 28, 7, 5, (x % 3 === 0) ? JUNGLE : SOUSBOIS);
    }
  }

  function canopee(ctx, t) {
    for (const m of masses) {
      const dx = Math.sin(t * 0.5 + m.x * 0.05) * (m.ry > 8 ? 1.2 : 0.7);
      masse(ctx, m.x + dx, m.y, m.rx, m.ry, m.c);
    }
    // Feuilles claires accrochées au bord bas de la canopée.
    for (let i = 0; i < 14; i++) {
      const x = 6 + i * 23;
      const y = 20 + ((i * 7) % 9) + Math.round(Math.sin(t * 0.6 + i) * 1.5);
      ctx.fillStyle = i % 3 === 0 ? MOUSSE : FEUILLE_C;
      ctx.fillRect(x, y, 2, 1);
      ctx.fillRect(x + (i % 2 ? 1 : -1), y + 1, 1, 1);
    }
  }

  function temple(ctx) {
    // Mur du fond : sommet irrégulier, ruine.
    bloc(ctx, MUR.x0, MUR.x1,
      (x) => MUR.y0 + 2 + Math.round(
        1.8 * Math.sin((x - MUR.x0) * 0.19) + 1.4 * Math.sin((x - MUR.x0) * 0.43)),
      PIERRE, MUR.y1);

    // Assises : joints appareillés en trois rangs, quelques blocs plus clairs.
    for (let rangee = 0; rangee < 3; rangee++) {
      const by = MUR.y0 + 10 + rangee * 12;
      ctx.fillStyle = PIERRE_N;
      ctx.fillRect(MUR.x0, by + 5, MUR.x1 - MUR.x0, 1);
      for (let bx = MUR.x0 + 4 + (rangee % 2) * 9; bx < MUR.x1 - 4; bx += 18) {
        ctx.fillRect(bx, by, 1, 5);
      }
      for (let bx = MUR.x0 + 12 + (rangee % 2) * 9; bx < MUR.x1 - 14; bx += 54) {
        ctx.fillStyle = PIERRE_C;
        ctx.fillRect(bx, by, 10, 5);
        ctx.fillStyle = PIERRE_N;
      }
    }

    // La jungle reprend le pied du mur.
    trame(ctx, MUR.x0, MUR.y1 - 16, MUR.x1 - MUR.x0, 16, JUNGLE, 0.30);
    trame(ctx, MUR.x0, MUR.y1 - 7, MUR.x1 - MUR.x0, 7, SOUSBOIS, 0.45);

    // Porte : encadrement clair, trou noir, lueur au fond.
    ctx.fillStyle = PIERRE_H; ctx.fillRect(107, 91, 32, 31);
    ctx.fillStyle = PIERRE_N; ctx.fillRect(110, 94, 26, 28);
    ctx.fillStyle = NUIT; ctx.fillRect(112, 96, 22, 26);
    ctx.fillStyle = PIERRE_C; ctx.fillRect(114, 98, 3, 24);
    ctx.fillStyle = PIERRE_N; ctx.fillRect(135, 98, 2, 24);

    // Architrave brisée : elle ne porte plus que sur deux colonnes.
    bloc(ctx, ARC.x0, ARC.x1,
      (x) => ARC.y0 + (x > 192 ? Math.round((x - 192) * 0.5) : 0), PIERRE_C, ARC.y1);
    ctx.fillStyle = PIERRE_N; ctx.fillRect(ARC.x0, ARC.y1 - 2, ARC.x1 - ARC.x0, 2);
    ctx.fillStyle = PIERRE_H; ctx.fillRect(ARC.x0, ARC.y0, 100, 1);
    ctx.fillStyle = PIERRE;
    for (let x = ARC.x0 + 6; x < 186; x += 12) ctx.fillRect(x, ARC.y0 + 2, 3, 5);

    // Colonnes.
    COLONNES.forEach((c) => colonne(ctx, c));

    // Stylobate : deux degrés.
    ctx.fillStyle = PIERRE_H; ctx.fillRect(20, 122, 204, 1);
    ctx.fillStyle = PIERRE_C; ctx.fillRect(20, 123, 204, 3);
    ctx.fillStyle = PIERRE; ctx.fillRect(16, 126, 212, 5);
    ctx.fillStyle = PIERRE_N; ctx.fillRect(16, 131, 212, 1);

    // Gravats et mousses sur le dallage.
    for (const g of gravats) {
      ctx.fillStyle = g.c;
      ctx.fillRect(g.x, g.y, g.w, g.h);
      ctx.fillStyle = PIERRE_N;
      ctx.fillRect(g.x, g.y + g.h - 1, g.w, 1);
    }
  }

  function colonne(ctx, c) {
    const w = 12, bas = 122;
    const creneaux = [0, 2, 1, 3, 0, 2, 1, 0, 3, 1, 2, 0];
    const sommet = (x) => {
      if (!c.casse) return c.haut;
      const i = (((x - c.x) % 12) + 12) % 12;
      return c.haut + Math.round(creneaux[i] * (c.casse / 2));
    };
    const teinte = (x) => {
      const i = x - c.x;
      if (i === 0 || i === 11) return PIERRE_N;
      if (i <= 2) return PIERRE_H;
      if (i <= 7) return (i % 3 === 0) ? PIERRE : PIERRE_C; // cannelures
      return PIERRE;
    };
    let debut = c.x, haut = sommet(c.x), col = teinte(c.x);
    for (let x = c.x + 1; x <= c.x + w; x++) {
      const h = x < c.x + w ? sommet(x) : haut + 100000;
      const cc = x < c.x + w ? teinte(x) : col;
      if (h !== haut || cc !== col) {
        ctx.fillStyle = col;
        ctx.fillRect(debut, haut, x - debut, bas - haut);
        debut = x; haut = h; col = cc;
      }
    }
    // Chapiteau des colonnes intactes, dents de scie des autres.
    if (!c.casse) {
      ctx.fillStyle = PIERRE_H; ctx.fillRect(c.x - 2, c.haut - 4, w + 4, 4);
      ctx.fillStyle = PIERRE; ctx.fillRect(c.x - 2, c.haut - 2, w + 4, 1);
    }
    // Base moulurée et mousse au pied.
    ctx.fillStyle = PIERRE_H; ctx.fillRect(c.x - 2, 117, w + 4, 3);
    ctx.fillStyle = PIERRE_N; ctx.fillRect(c.x - 2, 120, w + 4, 2);
    trame(ctx, c.x - 2, 110, w + 4, 10, SOUSBOIS, 0.32);
    trame(ctx, c.x + 32 - w, 114, w, 6, FEUILLE, 0.22);
  }

  function lierre(ctx, v, t) {
    const h = Math.max(1, v.y1 - v.y0);
    // Tige : petits tronçons fusionnés, balancement progressif vers le bas.
    let yD = v.y0, xC = null;
    for (let y = v.y0; y <= v.y1 + 2; y += 2) {
      const k = Math.min(1, (y - v.y0) / h);
      const x = y <= v.y1
        ? Math.round(v.x + Math.sin(t * 0.8 + v.p + k * 2.2) * v.amp * k * v.sens)
        : null;
      if (xC === null) { xC = x; yD = y; }
      if (x !== xC) {
        ctx.fillStyle = FEUILLE;
        ctx.fillRect(xC, yD, 1, Math.max(1, y - yD));
        yD = y; xC = x;
      }
    }
    // Feuilles le long de la tige.
    for (let y = v.y0; y <= v.y1; y += v.pas) {
      const k = Math.min(1, (y - v.y0) / h);
      const x = Math.round(v.x + Math.sin(t * 0.8 + v.p + k * 2.2) * v.amp * k * v.sens);
      const cote = ((y - v.y0) / v.pas) % 2 < 1 ? 1 : -1;
      ctx.fillStyle = FEUILLE_C;
      ctx.fillRect(x + cote, y, 2, 1);
      ctx.fillStyle = MOUSSE;
      ctx.fillRect(x + cote, y - 1, 1, 1);
    }
  }

  function falaise(ctx, t) {
    // Masse rocheuse, crête irrégulière.
    bloc(ctx, FAL.x0, FAL.x1,
      (x) => FAL.y0 + Math.round(6 * Math.sin(x * 0.09) + 4 * Math.sin(x * 0.31)),
      PIERRE, SOL);
    // Strates horizontales.
    for (let y = FAL.y0 + 16; y < SOL; y += 9) {
      ctx.fillStyle = PIERRE_N;
      ctx.fillRect(FAL.x0, y, FAL.x1 - FAL.x0, 1);
      ctx.fillStyle = PIERRE_C;
      ctx.fillRect(FAL.x0 + ((y / 9) % 2 ? 3 : 12), y + 1, 14, 1);
    }
    // Mousse sur la roche : haut et pied.
    trame(ctx, FAL.x0, FAL.y0 + 4, FAL.x1 - FAL.x0, 24, FEUILLE, 0.34);
    trame(ctx, FAL.x0, FAL.y0 + 4, FAL.x1 - FAL.x0, 12, FEUILLE_C, 0.16);
    trame(ctx, FAL.x0, SOL - 18, FAL.x1 - FAL.x0, 18, SOUSBOIS, 0.40);

    // Buissons accrochés aux vires de la falaise.
    masse(ctx, 282, 62, 9, 5, FEUILLE);
    masse(ctx, 306, 74, 8, 5, SOUSBOIS);
    masse(ctx, 292, 98, 7, 4, FEUILLE);
    masse(ctx, 312, 112, 8, 5, JUNGLE);

    // Lèvre de pierre : l'eau sort de la roche, pas du vide.
    ctx.fillStyle = PIERRE;
    ctx.fillRect(CAS.x0 - 6, CAS.haut - 6, CAS.x1 - CAS.x0 + 12, 6);
    ctx.fillStyle = PIERRE_C;
    ctx.fillRect(CAS.x0 - 6, CAS.haut - 6, CAS.x1 - CAS.x0 + 12, 1);
    ctx.fillStyle = PIERRE_N;
    ctx.fillRect(CAS.x0 - 6, CAS.haut - 1, CAS.x1 - CAS.x0 + 12, 1);
    trame(ctx, CAS.x0 - 6, CAS.haut - 6, CAS.x1 - CAS.x0 + 12, 3, FEUILLE, 0.40);
  }

  function cascade(ctx, t) {
    const w = CAS.x1 - CAS.x0, h = SOL - CAS.haut;
    // Voile d'eau.
    ctx.fillStyle = EAU;
    ctx.fillRect(CAS.x0, CAS.haut, w, h);
    // Bords dans l'ombre.
    ctx.fillStyle = EAU_N;
    ctx.fillRect(CAS.x0, CAS.haut, 2, h);
    ctx.fillRect(CAS.x1 - 2, CAS.haut, 2, h);
    // Veines qui descendent (déterministes : même motif à chaque passage).
    for (let i = 0; i < 18; i++) {
      const base = CAS.x0 + 2 + ((i * 9) % (w - 4));
      const vx = base + Math.round(Math.sin(t * 1.3 + i * 1.7) * 0.7);
      const y = CAS.haut + (((i * 41) + t * (54 + (i % 5) * 11)) % h);
      const len = 4 + (i % 4) * 6;
      const y0 = Math.round(y), y1 = Math.min(SOL - 1, y0 + len);
      if (y1 <= y0) continue;
      ctx.fillStyle = (i % 3 === 0) ? ECUME : EAU_C;
      ctx.fillRect(vx, y0, (i % 5 === 0) ? 2 : 1, y1 - y0);
    }
    // Trame claire sur la moitié haute : l'eau se délite en tombant.
    trame(ctx, CAS.x0 + 2, CAS.haut, w - 4, 32, EAU_C, 0.20);
    // Le voile s'évase et se délite vers le bassin : largeur et densité par ligne,
    // sinon la gerbe se lit comme un bloc.
    const cxc = Math.round((CAS.x0 + CAS.x1) / 2);
    for (let i = 0; i < 18; i++) {
      const y = SOL - 18 + i;
      const demi = Math.round(3 + i * 0.85);
      trame(ctx, cxc - demi, y, demi * 2, 1, (i % 2 ? EAU_C : ECUME), 0.22 + i * 0.035);
    }
    // Écume du seuil.
    ctx.fillStyle = ECUME;
    ctx.fillRect(CAS.x0 - 1, CAS.haut, w + 2, 2);
    ctx.fillStyle = EAU_C;
    ctx.fillRect(CAS.x0 - 3, CAS.haut + 1, w + 6, 1);
  }

  function eclaboussures(ctx, t) {
    const cx = Math.round((CAS.x0 + CAS.x1) / 2);
    // Gerbe de pied de cascade.
    ctx.fillStyle = ECUME;
    ctx.fillRect(cx - 10, SOL - 2, 20, 2);
    ctx.fillStyle = EAU_C;
    ctx.fillRect(cx - 15, SOL - 1, 30, 2);
    // Gouttes projetées : trajectoires fermées et reproductibles.
    for (let i = 0; i < 16; i++) {
      const ph = (t * 1.35 + i * 0.213) % 1;
      const dir = i % 2 ? 1 : -1;
      const dx = Math.round(dir * (2 + ph * (7 + (i % 5) * 4)));
      const dy = Math.round(-Math.sin(ph * Math.PI) * (9 + (i % 6) * 3));
      ctx.fillStyle = (i % 3 === 0) ? ECUME : EAU_C;
      ctx.fillRect(cx + dx, SOL - 1 + dy, 1, 1);
    }
  }

  function bassin(ctx, t, W, H) {
    // Bandes d'eau : haut éclairé, bas profond.
    ctx.fillStyle = EAU_C; ctx.fillRect(0, SOL, W, 2);
    ctx.fillStyle = EAU; ctx.fillRect(0, SOL + 2, W, 6);
    ctx.fillStyle = EAU_N; ctx.fillRect(0, SOL + 8, W, H - SOL - 8);
    trame(ctx, 0, SOL + 8, W, 12, EAU, 0.30);
    trame(ctx, 0, SOL + 20, W, H - SOL - 20, NUIT, 0.30);

    // Reflets verticaux du temple, déhanchés par l'eau.
    ctx.globalAlpha = 0.18;
    for (const rf of reflets) {
      for (let x = 0; x < rf.w; x++) {
        const wob = Math.round(Math.sin(t * 1.6 + x * 0.6 + rf.p) * 1.2);
        ctx.fillStyle = PIERRE_C;
        ctx.fillRect(rf.x + x, SOL + 2 + wob, 1, rf.len);
      }
    }
    ctx.globalAlpha = 1;

    // Reflet de la cascade dans le bassin : trame claire au pied du voile.
    trame(ctx, CAS.x0, SOL + 2, CAS.x1 - CAS.x0, 14, ECUME, 0.22);
    trame(ctx, CAS.x0 - 4, SOL + 2, CAS.x1 - CAS.x0 + 8, 6, EAU_C, 0.30);

    // Clapotis : tirets qui dérivent.
    for (let i = 0; i < 26; i++) {
      const y = SOL + 3 + ((i * 5) % (H - SOL - 5));
      const vitesse = 8 + (i % 6) * 5;
      const x = (((i * 53) + t * vitesse) % (W + 30)) - 15;
      ctx.fillStyle = (i % 4 === 0) ? EAU_C : (i % 3 === 0 ? EAU : EAU_N);
      ctx.fillRect(Math.round(x), y, 4 + (i % 5) * 4, 1);
    }

    // Ondulations concentriques au point d'impact.
    const cx = (CAS.x0 + CAS.x1) / 2;
    for (let k = 0; k < 3; k++) {
      const p = (t * 0.55 + k / 3) % 1;
      const rx = 4 + p * 30, ry = 1.5 + p * 8;
      ctx.globalAlpha = 0.75 * (1 - p);
      ctx.fillStyle = ECUME;
      for (let a = 0; a < 40; a++) {
        const ang = (a / 40) * Math.PI * 2;
        const x = Math.round(cx + Math.cos(ang) * rx);
        const y = Math.round(SOL + 3 + Math.sin(ang) * ry);
        if (y >= SOL && y < H) ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // Deuxième foyer d'ondulations, plus large, au centre du bassin.
    for (let k = 0; k < 2; k++) {
      const p = (t * 0.4 + k / 2 + 0.3) % 1;
      const rx = 8 + p * 46, ry = 2 + p * 11;
      ctx.globalAlpha = 0.5 * (1 - p);
      ctx.fillStyle = EAU_C;
      for (let a = 0; a < 44; a++) {
        const ang = (a / 44) * Math.PI * 2;
        const x = Math.round(120 + Math.cos(ang) * rx);
        const y = Math.round(SOL + 12 + Math.sin(ang) * ry);
        if (y >= SOL && y < H) ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // Feuilles flottantes.
    for (const f of feuillesEau) {
      const x = (((f.x + t * f.v) % (W + 20)) + W + 20) % (W + 20) - 10;
      const y = f.y + Math.round(Math.sin(t * 1.1 + f.p) * 1);
      ctx.fillStyle = FEUILLE;
      ctx.fillRect(Math.round(x), y, f.l, 1);
      ctx.fillStyle = MOUSSE;
      ctx.fillRect(Math.round(x) + 1, y, 1, 1);
    }
  }

  function rais(ctx, t) {
    for (let i = 0; i < RAIS.length; i++) {
      const r = RAIS[i];
      const bal = Math.sin(t * 0.22 + r.p) * 6;
      const xg = Math.round(r.x + bal), xd = Math.round(r.x + r.w + bal);
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = SOLEIL;
      ctx.beginPath();
      ctx.moveTo(xg, 0);
      ctx.lineTo(xd, 0);
      ctx.lineTo(xd + 54, SOL);
      ctx.lineTo(xg + 30, SOL);
      ctx.closePath();
      ctx.fill();
      // Cœur du rai, plus dense : deux polygones plats, aucune ombre floue.
      ctx.globalAlpha = 0.10;
      ctx.beginPath();
      ctx.moveTo(xg + 4, 0);
      ctx.lineTo(Math.max(xg + 5, xd - 4), 0);
      ctx.lineTo(Math.max(xg + 5, xd - 4) + 40, SOL);
      ctx.lineTo(xg + 28, SOL);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function poussiere(ctx, t) {
    ctx.fillStyle = SOLEIL;
    for (const p of poussieres) {
      const y = (p.y + t * p.v) % SOL;
      const x = p.x + Math.sin(t * 0.5 + p.p) * 3;
      ctx.globalAlpha = Math.max(0, p.a * (0.55 + 0.45 * Math.sin(t * 1.7 + p.p)));
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  function oiseaux(ctx, t, W) {
    // Vol d'oiseaux qui traverse la trouée de lumière (derrière le temple).
    for (let i = 0; i < OISEAUX.length; i++) {
      const o = OISEAUX[i];
      const x = (((o.x + t * o.v) % (W + 60)) + W + 60) % (W + 60) - 30;
      const y = o.y + Math.round(Math.sin(t * 0.9 + i) * 1.5);
      const art = Math.sin(t * 7 + i * 0.8) > 0 ? OIS_HAUT : OIS_BAS;
      sprite(ctx, art, PAL_OIS, x, y, 1, false);
    }
  }

  function papillons(ctx, t) {
    // Papillons : trajectoires de Lissajous, ailes qui battent. Dessinés devant
    // le temple, sinon le mur les avale.
    for (const p of PAPILLONS) {
      const x = p.x + Math.sin(t * p.w1 + p.p) * p.ax;
      const y = p.y + Math.sin(t * p.w2 + p.p * 1.7) * p.ay;
      const art = Math.sin(t * 13 + p.p) > 0 ? AILES_OUVERTES : AILES_FERMEES;
      sprite(ctx, art, PAL_PAP, x, y, 1, Math.cos(t * 0.7 + p.p) < 0);
    }
  }

  function premierPlan(ctx, t, W, H) {
    // Rive et feuillage sombre qui encadrent le bassin.
    masse(ctx, 6, 152, 30, 13, JUNGLE);
    masse(ctx, 26, 156, 18, 9, SOUSBOIS);
    masse(ctx, W - 6, 150, 28, 14, JUNGLE);
    masse(ctx, W - 26, 156, 16, 9, SOUSBOIS);
    masse(ctx, 154, 168, 46, 12, NUIT);

    // Fougères et herbes découpées sur la rive.
    for (const f of touffes) {
      ctx.fillStyle = f.c;
      const bal = Math.round(Math.sin(t * 1.2 + f.x * 0.3) * 0.8);
      ctx.fillRect(f.x + bal, 131 - f.h, 1, f.h);
      ctx.fillRect(f.x + bal + (f.h % 2 ? 1 : -1), 130 - f.h, 1, f.h - 1);
    }
    // Feuilles claires sur les masses du premier plan.
    trame(ctx, 0, 146, 46, 14, FEUILLE, 0.20);
    trame(ctx, W - 46, 146, 46, 14, FEUILLE, 0.20);
    masse(ctx, 14, 146, 12, 6, FEUILLE);
    masse(ctx, W - 14, 145, 11, 6, FEUILLE);

    // Ombre de contact en bas de l'image, irrégulière (jamais de bande noire nette).
    ctx.fillStyle = NUIT;
    for (let x = 0; x < W; x += 4) {
      const d = 1 + ((x * 7) % 3);
      ctx.fillRect(x, H - d, 4, d);
    }
  }

  /* ---------- boucle ---------- */

  function dessiner(t, ctx, W, H) {
    if (!pret) init(W, H);

    fond(ctx, t, W, H);
    canopee(ctx, t);
    oiseaux(ctx, t, W);
    temple(ctx);
    falaise(ctx, t);
    cascade(ctx, t);
    for (const v of lierres) lierre(ctx, v, t);
    rais(ctx, t);
    poussiere(ctx, t);
    papillons(ctx, t);
    bassin(ctx, t, W, H);
    eclaboussures(ctx, t);

    // Lueur au fond de la porte : quelque chose attend là-dedans.
    const puls = 0.45 + 0.35 * Math.sin(t * 1.3);
    ctx.globalAlpha = Math.max(0, puls);
    ctx.fillStyle = ECUME;
    ctx.fillRect(121, 117, 3, 3);
    ctx.fillRect(126, 114, 1, 1);
    ctx.fillRect(118, 120, 1, 1);
    ctx.globalAlpha = 1;

    premierPlan(ctx, t, W, H);
  }

  window.SCENES["ruines"] = { nom: "Ruines", init: init, dessiner: dessiner, duree: [55, 100] };
})();
