/* Cyberpunk — ville nocturne sous la pluie : trois plans de buildings en parallaxe (silhouettes
 * nettement séparées), enseignes au néon qui clignotent, fenêtres allumées, véhicules volants,
 * chaussée détrempée où les néons se reflètent en colonnes brisées dans les flaques.
 * Tout est déterministe : une même valeur de t redonne exactement la même image.
 */
(function () {
  "use strict";

  const R = Math.round;
  let SOL = 124;                     // haut de la chaussée : ciel au-dessus, asphalte en dessous
  const PERIODE_MOBILIER = 400;      // le mobilier du premier plan défile plus vite que tout

  /* Palette de 15 teintes : 9 bleus de nuit + 5 néons + la pluie.
   * Le ciel s'éclaircit vers l'horizon (lueur de la ville), donc les plans lointains sont
   * volontairement plus sombres que le bas du ciel : les silhouettes se détachent. */
  const CIEL = ["#0a0716", "#130d24", "#1c1333", "#2a1945", "#3a2159"];
  const NUIT = CIEL[0];              // plan le plus proche, panneaux d'enseigne, asphalte de base
  const LOIN = "#231639";
  const MOYEN = "#170f2b";
  const PROCHE = NUIT;
  const LUEUR = "#4b2a63";           // lueur de la ville à l'horizon
  const CYAN = "#31f0e0";
  const ROSE = "#ff3fa4";
  const JAUNE = "#ffe45e";
  const VIOLET = "#9a6bff";
  const VERT = "#5cff9d";
  const NEON = [CYAN, ROSE, JAUNE, VIOLET, VERT];
  const PLUIE = "#8fc4ea";
  const ASPHALTE_CLAIR = "#16203f";

  /* Glyphes abstraits 3x5 : aucune écriture réelle, juste une silhouette de néon. */
  const GLYPHES = [
    ["###", "#.#", "#.#", "#.#", "###"],
    ["#.#", "#.#", "###", "#.#", "#.#"],
    ["..#", ".##", "#.#", "..#", "..#"],
    ["###", "..#", "###", "#..", "###"],
    ["#.#", "#.#", "###", "..#", "..#"],
    ["###", "#..", "###", "#.#", "###"],
    ["#.#", "###", "#.#", "###", "#.#"],
    [".#.", "###", ".#.", ".#.", ".#."]
  ];

  /* Véhicule volant original 10x6 : a = arête néon, b = coque, c = verrière, t = réacteurs. */
  const ENGIN = [
    "....aa....",
    "..aabbaa..",
    ".abbbbbba.",
    "abbbbbbbba",
    "a.cccccc.a",
    "..t....t.."
  ];

  /* Trois plans : plus le plan est proche, plus il est sombre, large et rapide.
   * arete = néon qui bave sur les façades, reflet = intensité renvoyée sur la chaussée. */
  const DEFS = [
    {
      graine: 1977, periode: 560, vitesse: 2.2, couleur: LOIN, arete: 0.10, reflet: 0,
      wMin: 12, wMax: 26, hMin: 24, hMax: 48, trouMin: 0, trouMax: 3,
      densiteFenetres: 0.10, colGap: 4, rangGap: 4, fenetreHaute: 1, tauxEnseigne: 0
    },
    {
      graine: 2077, periode: 480, vitesse: 6.5, couleur: MOYEN, arete: 0.14, reflet: 0.15,
      wMin: 18, wMax: 44, hMin: 32, hMax: 62, trouMin: 3, trouMax: 20,
      densiteFenetres: 0.22, colGap: 4, rangGap: 5, fenetreHaute: 1, tauxEnseigne: 0.35
    },
    {
      graine: 2177, periode: 440, vitesse: 13, couleur: PROCHE, arete: 0.18, reflet: 0.3,
      wMin: 40, wMax: 92, hMin: 54, hMax: 96, trouMin: 44, trouMax: 118,
      densiteFenetres: 0.26, colGap: 5, rangGap: 6, fenetreHaute: 2, tauxEnseigne: 0.6
    }
  ];

  let couches = [], gouttes = [], grossesGouttes = [], flaques = [], eclaboussures = [], engins = [], mobilier = [], pret = false;

  /* Bandes horizontales à 1 px : de la brume, jamais un dégradé lisse, et bien moins coûteux
   * qu'un tramage pleine surface sur un écran qui tourne en boucle. */
  function lignes(ctx, w, y, h, couleur, alpha, pas) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = couleur;
    for (let j = 0; j < h; j += pas) ctx.fillRect(0, y + j, w, 1);
    ctx.globalAlpha = 1;
  }

  /* Signature lumineuse d'une enseigne : 0 = néon stable, 1 = clignotement lent,
   * 2 = tube qui grésille. Du sinus déterministe, jamais de Math.random. */
  function luminosite(t, phase, mode) {
    if (mode === 0) return 0.76 + 0.24 * (0.5 + 0.5 * Math.sin(t * 1.9 + phase));
    if (mode === 1) {
      const p = (t * 0.5 + phase) % 1;
      if (p < 0.42) return 1;
      if (p < 0.58) return 0.1;
      if (p < 0.66) return 0.85;
      return 0.12;
    }
    const grain = Math.sin(t * 37.1 + phase * 13.7) * Math.sin(t * 11.3 + phase * 5.1);
    if (grain > 0.58) return 0.12;
    return 0.7 + 0.3 * Math.abs(Math.sin(t * 3.1 + phase));
  }

  /* Couleur d'une fenêtre : majoritairement jaune chaud, quelques écrans froids. */
  function couleurFenetre(r) {
    const v = r();
    if (v < 0.52) return JAUNE;
    if (v < 0.76) return CYAN;
    if (v < 0.9) return ROSE;
    return VIOLET;
  }

  /* Découpe une bande de buildings en une séquence qui se répète sans couture. */
  function batiments(graine, d) {
    const r = alea(graine);
    const liste = [];
    let x = Math.floor(r() * 24);
    let garde = 0;
    while (x < d.periode - 8 && garde++ < 200) {
      let w = d.wMin + Math.floor(r() * (d.wMax - d.wMin + 1));
      if (x + w > d.periode) w = d.periode - x;      // la dernière est coupée net : le raccord reste invisible
      if (w < 6) break;
      const b = {
        x: x, w: w,
        h: d.hMin + Math.floor(r() * (d.hMax - d.hMin + 1)),
        teinte: NEON[Math.floor(r() * NEON.length)],
        fens: [], signes: [], toits: [],
        antenne: r() > 0.7 && d.tauxEnseigne > 0
          ? { dx: 2 + Math.floor(r() * Math.max(1, w - 4)), h: 5 + Math.floor(r() * 9), c: r() > 0.5 ? ROSE : CYAN, p: r() * 6.283 }
          : null
      };
      // édicules de toit : cassent la régularité des rectangles
      const nbToits = Math.floor(r() * 3);
      for (let i = 0; i < nbToits; i++) {
        const tw = 2 + Math.floor(r() * Math.min(6, Math.max(1, w - 3)));
        const th = 1 + Math.floor(r() * 3);
        b.toits.push({ dx: Math.floor(r() * Math.max(1, w - tw - 1)), w: tw, h: th });
      }
      if (d.densiteFenetres > 0) {
        const cols = Math.floor((w - 3) / d.colGap);
        const rangs = Math.floor((b.h - 5) / d.rangGap);
        for (let j = 1; j < rangs; j++) {
          for (let i = 1; i < cols; i++) {
            if (r() > d.densiteFenetres) continue;
            b.fens.push({
              dx: 2 + i * d.colGap,
              dy: 3 + j * d.rangGap,
              c: couleurFenetre(r),
              p: r() * 6.283,
              h: r(),
              a: 0.4 + r() * 0.5
            });
          }
        }
      }
      liste.push(b);
      x += w + d.trouMin + Math.floor(r() * (d.trouMax - d.trouMin + 1));
    }
    return liste;
  }

  /* Accroche les enseignes sur les façades des deux plans rapprochés. */
  function poserEnseignes(graine, liste, d) {
    const r = alea(graine ^ 2654435761);
    for (let i = 0; i < liste.length; i++) {
      const b = liste[i];
      if (d.tauxEnseigne <= 0 || r() > d.tauxEnseigne) continue;
      const c = NEON[Math.floor(r() * NEON.length)];
      const p = r() * 9;
      const mode = r() > 0.5 ? (r() > 0.45 ? 1 : 2) : 0;
      const g = Math.floor(r() * GLYPHES.length);
      const vertical = b.w < 26 && b.h > 44 ? true : r() > 0.62;

      if (vertical && b.w >= 12 && b.h >= 40) {
        const h = 20;                                  // trois glyphes empilés
        b.signes.push({
          dx: 3 + Math.floor(r() * Math.max(1, b.w - 13)),
          dy: 6 + Math.floor(r() * Math.max(1, b.h - h - 12)),
          w: 9, h: h, c: c, vertical: true, p: p, mode: mode, g: g
        });
      } else {
        if (b.w < 14) continue;
        const w = Math.min(b.w - 6, 11 + Math.floor(r() * 17));
        if (w < 9) continue;
        b.signes.push({
          dx: 3 + Math.floor(r() * Math.max(1, b.w - w - 6)),
          dy: 5 + Math.floor(r() * Math.max(1, b.h - 18)),
          w: w, h: 9, c: c, vertical: false, p: p, mode: mode, g: g
        });
      }
    }
  }

  function init(W, H) {
    SOL = H - 36;                    // 124 pour un canvas de 160
    const r = alea(1010);

    couches = [];
    for (let i = 0; i < DEFS.length; i++) {
      const d = DEFS[i];
      const liste = batiments(d.graine, d);
      poserEnseignes(d.graine, liste, d);
      couches.push({ def: d, batiments: liste });
    }

    gouttes = [];
    for (let i = 0; i < 118; i++) {
      gouttes.push({
        x: Math.floor(r() * W),
        y: r() * H,
        v: 95 + r() * 130,
        l: 3 + Math.floor(r() * 3),
        a: 0.2 + r() * 0.35
      });
    }
    grossesGouttes = [];
    for (let i = 0; i < 16; i++) {                 // pluie du premier plan : plus longue, plus floue
      grossesGouttes.push({
        x: Math.floor(r() * W),
        y: r() * H,
        v: 230 + r() * 110,
        l: 7 + Math.floor(r() * 6),
        a: 0.3 + r() * 0.3
      });
    }

    flaques = [];
    for (let i = 0; i < 5; i++) {
      const ry = 3 + Math.floor(r() * 4);
      const cx = 34 + Math.floor(r() * (W - 68));
      let rx = 15 + Math.floor(r() * 20);
      rx = Math.min(rx, cx - 4, W - 4 - cx);
      if (rx < 8) rx = 8;
      flaques.push({
        cx: cx,
        cy: SOL + 10 + ry + Math.floor(r() * Math.max(1, H - SOL - 24 - ry * 2)),
        rx: rx, ry: ry,
        c: NEON[1 + Math.floor(r() * 3)],
        p: r() * 6.283,
        // trois bandes de reflet, comme un néon qui se répète dans l'eau
        bandes: [
          { dx: -0.55, l: 2, a: 0.85, p: r() * 6.283 },
          { dx: 0.08, l: 3, a: 1, p: r() * 6.283 },
          { dx: 0.62, l: 1, a: 0.6, p: r() * 6.283 }
        ]
      });
    }

    eclaboussures = [];
    for (let i = 0; i < 26; i++) {
      eclaboussures.push({
        x: Math.floor(r() * W),
        y: SOL + 3 + Math.floor(r() * (H - SOL - 7)),
        p: r()
      });
    }

    engins = [
      { periode: 21, decalage: 0, y: 30, sens: 1 },
      { periode: 34, decalage: 11, y: 46, sens: -1 },
      { periode: 27, decalage: 19, y: 19, sens: 1 }
    ];

    // mobilier urbain du premier plan : donne de la profondeur au bas de l'image
    mobilier = [];
    const rm = alea(4242);
    let mx = Math.floor(rm() * 30);
    const formes = [[2, 9], [7, 12], [14, 6], [6, 6]];
    let mGarde = 0;
    while (mx < PERIODE_MOBILIER && mGarde++ < 60) {
      const type = Math.floor(rm() * formes.length);
      mobilier.push({
        x: mx, w: formes[type][0], h: formes[type][1],
        c: NEON[Math.floor(rm() * NEON.length)], p: rm() * 6.283
      });
      mx += formes[type][0] + 16 + Math.floor(rm() * 58);
    }

    pret = true;
  }

  function dessinerEnseigne(ctx, s, bx, top, t, W, sources) {
    const x = bx + s.dx;
    const y = top + s.dy;
    if (x + s.w < -2 || x > W + 2) return;
    const v = luminosite(t, s.p, s.mode);

    // halo tramé : trois cadres de Bayer de plus en plus larges et de moins en moins denses.
    // C'est ce qui donne le retombé du néon sans jamais recourir à un flou.
    if (v > 0.2) {
      for (let m = 1; m <= 3; m++) {
        const dens = (0.34 - m * 0.09) * v;
        if (dens <= 0.02) continue;
        const e = m * 2;
        const gx = x - e, gy = y - e, gw = s.w + e * 2, gh = s.h + e * 2;
        trame(ctx, gx, gy, gw, 2, s.c, dens);
        trame(ctx, gx, gy + gh - 2, gw, 2, s.c, dens);
        trame(ctx, gx, gy, 2, gh, s.c, dens);
        trame(ctx, gx + gw - 2, gy, 2, gh, s.c, dens);
      }
    }

    // panneau sombre : sans lui, le néon ne se détache pas de la façade
    ctx.globalAlpha = 1;
    ctx.fillStyle = NUIT;
    ctx.fillRect(x - 1, y - 1, s.w + 2, s.h + 2);

    ctx.globalAlpha = v;
    ctx.fillStyle = s.c;
    ctx.fillRect(x - 1, y - 1, s.w + 2, 1);        // cadre haut
    ctx.fillRect(x - 1, y + s.h, s.w + 2, 1);      // cadre bas
    ctx.fillRect(x - 1, y - 1, 1, s.h + 2);        // cadre gauche
    ctx.fillRect(x + s.w, y - 1, 1, s.h + 2);      // cadre droit

    const pal = { "#": s.c };
    if (s.vertical) {
      for (let i = 0; i < 3; i++) {
        sprite(ctx, GLYPHES[(s.g + i) % GLYPHES.length], pal, x + 3, y + 2 + i * 6);
      }
    } else {
      const n = Math.max(1, Math.floor((s.w - 2) / 4));
      const total = n * 4 - 1;
      const depart = x + Math.max(1, Math.floor((s.w - total) / 2));
      for (let i = 0; i < n; i++) {
        sprite(ctx, GLYPHES[(s.g + i) % GLYPHES.length], pal, depart + i * 4, y + 2);
      }
    }
    ctx.globalAlpha = 1;

    sources.push({ x: R(x + s.w / 2), w: s.w, c: s.c, v: v });
  }

  function dessinerCouche(ctx, couche, t, W, sources) {
    const d = couche.def;
    const p = d.periode;
    const o = ((t * d.vitesse) % p + p) % p;
    for (let tuile = -1; tuile <= 1; tuile++) {
      const x0 = R(tuile * p - o);
      if (x0 > W || x0 + p < 0) continue;
      for (let i = 0; i < couche.batiments.length; i++) {
        const b = couche.batiments[i];
        const bx = x0 + b.x;
        if (bx > W || bx + b.w < 0) continue;
        const top = SOL - b.h;

        ctx.fillStyle = d.couleur;
        ctx.fillRect(bx, top, b.w, b.h + 1);

        // édicules de toit, avec une arête qui accroche la lumière de la ville
        for (let n = 0; n < b.toits.length; n++) {
          const to = b.toits[n];
          const tx = bx + to.dx;
          ctx.fillStyle = d.couleur;
          ctx.fillRect(tx, top - to.h, to.w, to.h);
          ctx.globalAlpha = 0.35 + d.arete;
          ctx.fillStyle = LUEUR;
          ctx.fillRect(tx, top - to.h, to.w, 1);
          ctx.globalAlpha = 1;
        }

        // arête de façade éclairée par un néon du quartier
        if (d.arete > 0) {
          ctx.globalAlpha = d.arete;
          ctx.fillStyle = b.teinte;
          ctx.fillRect(bx, top, 1, b.h);
          ctx.globalAlpha = d.arete * 0.6;
          ctx.fillRect(bx + b.w - 1, top + 4, 1, b.h - 4);
          ctx.globalAlpha = 1;
        }

        for (let n = 0; n < b.fens.length; n++) {
          const f = b.fens[n];
          if (f.h > 0.82 && Math.sin(t * 7 + f.p) < -0.35) continue;   // ampoule fatiguée
          ctx.globalAlpha = f.h > 0.94 ? f.a * 0.5 : f.a;
          ctx.fillStyle = f.c;
          ctx.fillRect(bx + f.dx, top + f.dy, 1, d.fenetreHaute);
        }
        ctx.globalAlpha = 1;

        if (b.antenne) {
          const ax = bx + b.antenne.dx;
          ctx.fillStyle = NUIT;
          ctx.fillRect(ax, top - b.antenne.h, 1, b.antenne.h);
          if (Math.sin(t * 2.6 + b.antenne.p) > 0.15) {
            ctx.fillStyle = b.antenne.c;
            ctx.fillRect(ax, top - b.antenne.h - 1, 1, 1);
          }
        }

        for (let n = 0; n < b.signes.length; n++) {
          dessinerEnseigne(ctx, b.signes[n], bx, top, t, W, sources);
        }

        if (d.reflet > 0 && b.w > 26) {
          sources.push({ x: R(bx + b.w * 0.5), w: Math.min(20, R(b.w * 0.45)), c: b.teinte, v: d.reflet * 0.6 });
        }
      }
    }
  }

  function dessinerEngins(ctx, t, W) {
    for (let i = 0; i < engins.length; i++) {
      const e = engins[i];
      const ph = ((t + e.decalage) % e.periode) / e.periode;
      if (ph > 0.55) continue;                       // l'engin est reparti hors champ
      const te = t + e.decalage;
      const k = ph / 0.55;
      const x = R(e.sens > 0 ? -14 + k * (W + 28) : W + 14 - k * (W + 28));
      const y = R(e.y + Math.sin(te * 0.8) * 2);

      // traînée de réacteurs : des pixels qui s'espacent
      for (let n = 0; n < 12; n++) {
        if ((n + Math.floor(te * 14)) % 4 === 0) continue;
        const tx = e.sens > 0 ? x - 2 - n : x + 11 + n;
        ctx.globalAlpha = 0.42 * (1 - n / 12);
        ctx.fillStyle = n < 4 ? JAUNE : ROSE;
        ctx.fillRect(tx, y + 4, 1, n < 3 ? 2 : 1);
      }
      ctx.globalAlpha = 1;

      // phare avant : deux pixels, pas de flou
      ctx.fillStyle = CYAN;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(e.sens > 0 ? x + 10 : x - 1, y + 3, 1, 2);
      ctx.globalAlpha = 1;

      sprite(ctx, ENGIN, { a: ROSE, b: LOIN, c: CYAN, t: JAUNE }, x, y, 1, e.sens < 0);
    }
  }

  function dessinerFlaque(ctx, f, t) {
    for (let j = -f.ry; j <= f.ry; j++) {
      const k = j / f.ry;
      const demi = R(f.rx * Math.sqrt(Math.max(0, 1 - k * k)));
      if (demi < 1) continue;
      const y = f.cy + j;
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = ASPHALTE_CLAIR;                // la surface de la flaque
      ctx.fillRect(f.cx - demi, y, demi * 2, 1);
      if (j === -f.ry || j === f.ry) {
        ctx.globalAlpha = 0.5;                       // liseré de pluie sur les bords
        ctx.fillStyle = PLUIE;
        ctx.fillRect(f.cx - demi, y, demi * 2, 1);
        ctx.globalAlpha = 1;
        continue;
      }
      // le néon se reflète en bandes verticales, découpées par le bord de la flaque
      const prof = 1 - Math.abs(k);
      ctx.fillStyle = f.c;
      for (let s = 0; s < f.bandes.length; s++) {
        const b = f.bandes[s];
        const wob = R(Math.sin(t * 2.2 + j * 0.8 + b.p) * 1.2);
        const bx = R(f.cx + b.dx * f.rx) + wob;
        if (Math.abs(bx - f.cx) + b.l > demi) continue;
        const brillance = 0.55 + 0.45 * Math.abs(Math.sin(t * 3.1 + j * 1.3 + b.p));
        ctx.globalAlpha = (0.18 + 0.55 * prof) * b.a * brillance;
        ctx.fillRect(bx - b.l, y, b.l * 2, 1);
      }
      ctx.globalAlpha = 1;
    }
  }

  function dessinerRue(ctx, t, W, H, sources) {
    const h = H - SOL;
    ctx.globalAlpha = 1;
    ctx.fillStyle = NUIT;
    ctx.fillRect(0, SOL, W, h);

    // bord du trottoir : arête nette, puis dalle tramée
    ctx.fillStyle = ASPHALTE_CLAIR;
    ctx.fillRect(0, SOL, W, 2);
    lignes(ctx, W, SOL + 2, 7, ASPHALTE_CLAIR, 0.3, 2);
    lignes(ctx, W, SOL + 9, 1, ASPHALTE_CLAIR, 0.7, 1);

    // asphalte détrempé : quelques filets de lumière, très discrets
    lignes(ctx, W, SOL + 12, h - 12, PLUIE, 0.05, 5);
    lignes(ctx, W, SOL + 16, h - 16, ASPHALTE_CLAIR, 0.12, 6);

    // reflets des néons : socle large au pied de l'enseigne, puis fines colonnes brisées
    const bas = H - 2;
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      const prof = Math.min(bas - (SOL + 11), 10 + Math.min(16, R(s.w * 0.5)));
      for (let j = 0; j < prof; j++) {
        const a = s.v * 0.55 * (1 - j / prof);
        if (a < 0.06) continue;
        const wob = R(Math.sin(t * 1.8 + j * 0.5 + s.x * 0.25) * (1 + j * 0.06));
        const cx = s.x + wob;
        const l = j < 3 ? Math.min(9, Math.max(3, R(s.w * 0.4))) : (j % 4 < 2 ? 2 : 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = s.c;
        ctx.fillRect(R(cx - l / 2), SOL + 11 + j, l, 1);
      }
      ctx.globalAlpha = 1;
    }

    for (let i = 0; i < flaques.length; i++) dessinerFlaque(ctx, flaques[i], t);

    // éclaboussures au sol
    ctx.fillStyle = PLUIE;
    for (let i = 0; i < eclaboussures.length; i++) {
      const e = eclaboussures[i];
      const p = (t * 1.7 + e.p) % 1;
      if (p > 0.28) continue;
      ctx.globalAlpha = 0.6 * (1 - p / 0.28);
      ctx.fillRect(e.x, e.y, 1, 1);
      if (p < 0.13) {
        ctx.fillRect(e.x - 1, e.y - 1, 1, 1);
        ctx.fillRect(e.x + 1, e.y - 1, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* Mobilier urbain du premier plan : potelets, poubelles, barrières. De simples
   * silhouettes, mais c'est ce qui donne l'échelle et la profondeur au bas de l'image. */
  function dessinerMobilier(ctx, t, W, H) {
    const o = ((t * 26) % PERIODE_MOBILIER + PERIODE_MOBILIER) % PERIODE_MOBILIER;
    for (let tuile = -1; tuile <= 1; tuile++) {
      const x0 = R(tuile * PERIODE_MOBILIER - o);
      if (x0 > W || x0 + PERIODE_MOBILIER < 0) continue;
      for (let i = 0; i < mobilier.length; i++) {
        const m = mobilier[i];
        const x = x0 + m.x;
        if (x > W || x + m.w < 0) continue;
        const y = H - m.h + 2;                         // posé au ras du bord : l'écran le coupe
        ctx.fillStyle = MOYEN;
        ctx.fillRect(x, y, m.w, H - y);
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = m.c;
        ctx.fillRect(x, y, m.w, 1);                    // arête supérieure qui prend le néon
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x, y + 1, 1, H - y - 1);          // néon qui bave sur les flancs
        ctx.fillRect(x + m.w - 1, y + 1, 1, H - y - 1);
        ctx.globalAlpha = 1;
      }
    }
  }

  function dessinerPluie(ctx, t, W, H) {
    ctx.fillStyle = PLUIE;
    for (let i = 0; i < gouttes.length; i++) {
      const g = gouttes[i];
      const y = (g.y + t * g.v) % (H + 8) - 4;
      ctx.globalAlpha = g.a;
      ctx.fillRect(R(g.x), R(y), 1, g.l);
      ctx.fillRect(R(g.x) + 1, R(y) + g.l, 1, 1);    // inclinaison donnée par le vent
    }
    for (let i = 0; i < grossesGouttes.length; i++) {
      const g = grossesGouttes[i];
      const y = (g.y + t * g.v) % (H + 16) - 8;
      ctx.globalAlpha = g.a;
      ctx.fillRect(R(g.x), R(y), 1, g.l);
      ctx.fillRect(R(g.x) + 1, R(y) + g.l - 2, 1, 2);
    }
    ctx.globalAlpha = 1;
  }

  function dessiner(t, ctx, W, H) {
    SOL = H - 36;
    if (!pret) init(W, H);

    // 1. ciel et lueur de la ville : des bandes, jamais un dégradé
    ciel(ctx, W, CIEL, 0, SOL);
    lignes(ctx, W, Math.round(SOL - 44), 44, LUEUR, 0.14, 4);
    lignes(ctx, W, Math.round(SOL - 28), 28, LUEUR, 0.2, 2);
    lignes(ctx, W, Math.round(SOL - 14), 14, ROSE, 0.1, 2);
    lignes(ctx, W, Math.round(SOL - 8), 8, ROSE, 0.16, 2);

    // 2. plans lointains et intermédiaires
    const sources = [];
    dessinerCouche(ctx, couches[0], t, W, sources);
    dessinerCouche(ctx, couches[1], t, W, sources);

    // 3. brume chaude qui sépare l'arrière-plan du premier plan
    lignes(ctx, W, Math.round(SOL - 26), 26, CIEL[3], 0.32, 2);

    // 4. véhicules : entre les plans, le premier plan peut les masquer
    dessinerEngins(ctx, t, W);

    // 5. premier plan, puis la chaussée qui reçoit ses reflets
    dessinerCouche(ctx, couches[2], t, W, sources);
    dessinerRue(ctx, t, W, H, sources);

    // 6. mobilier urbain au ras du bas de l'écran, puis la pluie devant tout
    dessinerMobilier(ctx, t, W, H);
    dessinerPluie(ctx, t, W, H);
  }

  window.SCENES["cyberpunk"] = { nom: "Cyberpunk", init: init, dessiner: dessiner, duree: [50, 95] };
})();
