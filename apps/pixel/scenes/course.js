/* Course infinie — endless runner procédural.
 *
 * Chaque boucle tire une graine neuve : biome, météo, vitesse, agencement des trous,
 * pics et plateformes changent, donc aucune run ne ressemble à la précédente.
 * Le coureur saute tout seul (il anticipe les obstacles) ; à la chute, la run se
 * termine et une nouvelle démarre 1,4 s plus tard.
 */
(function () {
  const SOL_Y = 128;          // hauteur du sol à l'écran
  const HX = 58;              // position fixe du coureur à l'écran
  const GRAV = 980;           // gravité px/s²
  const SAUT = 268;           // impulsion de saut px/s

  const BIOMES = {
    prairie: {
      nom: "Prairie", astre: "soleil", etoiles: false, meteo: null,
      ciel: ["#5c94fc", "#6ba3fd", "#7db2fe", "#8fc1ff"],
      herbe: ["#4ec24e", "#3aa03a"], terre: "#8b5a2b", terre2: "#6f4520",
      loin: "#2b6f5e", loin2: "#245c50", decor: "#2f8a2f", accent: "#ffd166"
    },
    crepuscule: {
      nom: "Crépuscule", astre: "soleil", etoiles: false, meteo: null,
      ciel: ["#2b1e4a", "#4a2a5e", "#8c3f66", "#d96a4a"],
      herbe: ["#3c5a4a", "#2c4438"], terre: "#3a2b2a", terre2: "#2a1f1e",
      loin: "#1d2b3a", loin2: "#141e2a", decor: "#243b2f", accent: "#ffb454"
    },
    desert: {
      nom: "Désert", astre: "soleil", etoiles: false, meteo: null,
      ciel: ["#f6c667", "#f3b45c", "#ef9f55", "#e88a52"],
      herbe: ["#d9a76a", "#c4914f"], terre: "#a9763d", terre2: "#8a5c2e",
      loin: "#c08457", loin2: "#a86c44", decor: "#7c8f4a", accent: "#fff0b8"
    },
    neige: {
      nom: "Neige", astre: "lune", etoiles: true, meteo: "neige",
      ciel: ["#0e1a2e", "#16263f", "#22354f", "#31465f"],
      herbe: ["#dfe9f5", "#c2d2e6"], terre: "#8fa2b8", terre2: "#74879c",
      loin: "#2a3d54", loin2: "#1e2d40", decor: "#3d5266", accent: "#bfe6ff"
    },
    nuit: {
      nom: "Nuit", astre: "lune", etoiles: true, meteo: null,
      ciel: ["#0d1830", "#132244", "#1a2c52", "#22385f"],
      herbe: ["#2f6b4f", "#265741"], terre: "#2a3340", terre2: "#1e2632",
      loin: "#243a4f", loin2: "#1a2c3d", decor: "#2b5343", accent: "#8fe3a0"
    },
    pluie: {
      nom: "Averse", astre: null, etoiles: false, meteo: "pluie",
      ciel: ["#33404f", "#3d4a5c", "#47566a", "#526178"],
      herbe: ["#3f6b4a", "#325639"], terre: "#4a3f34", terre2: "#38302a",
      loin: "#26303c", loin2: "#1c2530", decor: "#2d4b34", accent: "#9fd0ff"
    }
  };

  const NOMS_BIOMES = Object.keys(BIOMES);

  // glyphes 3x5 pour le compteur (pas de fillText : le texte serait flou une fois agrandi x3)
  const CHIFFRES = {
    "0": ["111", "101", "101", "101", "111"],
    "1": ["010", "110", "010", "010", "111"],
    "2": ["111", "001", "111", "100", "111"],
    "3": ["111", "001", "111", "001", "111"],
    "4": ["101", "101", "111", "001", "001"],
    "5": ["111", "100", "111", "001", "111"],
    "6": ["111", "100", "111", "101", "111"],
    "7": ["111", "001", "010", "010", "010"],
    "8": ["111", "101", "111", "101", "111"],
    "9": ["111", "101", "111", "001", "111"]
  };

  let e = null;          // état de la run
  let numRun = 0;
  let dernierT = -1;

  function bits(ctx, motif, x, y, coul) {
    ctx.fillStyle = coul;
    for (let j = 0; j < motif.length; j++) {
      for (let i = 0; i < motif[j].length; i++) {
        if (motif[j][i] === "1") ctx.fillRect(x + i, y + j, 1, 1);
      }
    }
  }

  function nombre(ctx, txt, x, y, coul) {
    let cx = x;
    for (const c of String(txt)) {
      const m = CHIFFRES[c];
      if (m) { bits(ctx, m, cx, y, coul); cx += 4; }
      else cx += 3;
    }
  }

  function solide(xAbs) {
    for (const tr of e.trous) if (xAbs > tr.x && xAbs < tr.x + tr.w) return false;
    return true;
  }

  function surPlateforme(xAbs, yHeros) {
    for (const p of e.plates) {
      if (xAbs > p.x && xAbs < p.x + p.w) {
        const dessus = SOL_Y - p.h;
        if (yHeros >= dessus - 2 && yHeros <= dessus + 6) return dessus;
      }
    }
    return null;
  }

  function ajouterPieces(x, n, hauteur) {
    for (let i = 0; i < n; i++) {
      e.pieces.push({ x: x + i * 11, y: SOL_Y - hauteur - Math.sin((i / (n - 1 || 1)) * Math.PI) * 14, pris: false, p: e.r() * 6 });
    }
  }

  function generer(limite) {
    while (e.fin < limite) {
      const r = e.r();
      let largeur = 46 + Math.floor(r * 54);
      if (r < 0.38) {
        if (e.r() > 0.45) ajouterPieces(e.fin + 16, 3 + Math.floor(e.r() * 3), 18);
      } else if (r < 0.52) {
        e.trous.push({ x: e.fin + 22, w: 14 + Math.floor(e.r() * 12) });
        largeur += 18;
        if (e.r() > 0.5) ajouterPieces(e.fin + 24, 2 + Math.floor(e.r() * 3), 34);
      } else if (r < 0.68) {
        e.pics.push({ x: e.fin + 22, n: 1 + Math.floor(e.r() * 3) });
      } else if (r < 0.84) {
        e.plates.push({ x: e.fin + 14, w: 26 + Math.floor(e.r() * 30), h: 24 + Math.floor(e.r() * 12) });
        if (e.r() > 0.4) ajouterPieces(e.fin + 20, 3, 30 + Math.floor(e.r() * 8));
      } else if (r < 0.93) {
        // double obstacle : trou puis pics, séquence qui demande d'enchaîner
        e.trous.push({ x: e.fin + 20, w: 13 + Math.floor(e.r() * 9) });
        largeur += 16;
        e.pics.push({ x: e.fin + 20 + 58 + Math.floor(e.r() * 12), n: 1 });
      } else {
        e.plates.push({ x: e.fin + 10, w: 20, h: 30 });
        e.pics.push({ x: e.fin + 38, n: 2 });
      }
      e.fin += largeur;
    }
  }

  function nouvelleRun(W, H) {
    numRun++;
    const graine = (Date.now() ^ Math.imul(numRun, 2654435761)) >>> 0;
    const r = alea(graine);
    const biome = BIOMES[NOMS_BIOMES[Math.floor(r() * NOMS_BIOMES.length)]];
    e = {
      r: r, biome: biome, graine: graine,
      camX: 0, vitesse: 74 + r() * 26, score: 0, fin: 230,
      trous: [], pics: [], plates: [], pieces: [], fin: 0,
      heros: { y: SOL_Y, vy: 0, auSol: true, sautFrame: 0 },
      particules: [], mort: false, tMort: 0, surPlate: null,
      nuages: [], arbres: [], meteoP: [], evenement: null
    };
    for (let i = 0; i < 6; i++) {
      e.nuages.push({ x: r() * (W + 120), y: 12 + r() * 40, l: 12 + r() * 16, e: 0.1 + r() * 0.25 });
    }
    for (let i = 0; i < 14; i++) {
      e.arbres.push({ x: r() * (W + 120), h: 12 + r() * 20, e: 0.45 + r() * 0.2 });
    }
    const meteo = biome.meteo;
    if (meteo) {
      const nb = meteo === "pluie" ? 90 : 60;
      for (let i = 0; i < nb; i++) {
        e.meteoP.push({ x: r() * W, y: r() * H, v: meteo === "pluie" ? 120 + r() * 90 : 12 + r() * 18, p: r() * 6, t: meteo });
      }
    }
    generer(W + 460);
  }

  function init(W, H) {
    numRun = 0;
    dernierT = -1;
    nouvelleRun(W, H);
  }

  function mourir(t) {
    if (e.mort) return;
    e.mort = true;
    e.tMort = t;
    for (let i = 0; i < 14; i++) {
      e.particules.push({ x: HX + 4, y: e.heros.y - 6, vx: (e.r() - 0.5) * 90, vy: -e.r() * 120, vie: 0.8 });
    }
  }

  function simuler(t, dt, W, H) {
    if (e.mort) {
      if (t - e.tMort > 1.4) nouvelleRun(W, H);
      return;
    }
    // la vitesse monte avec le score : la run se tend progressivement
    e.vitesse = Math.min(200, e.vitesse + dt * 1.6);
    e.camX += e.vitesse * dt;
    generer(e.camX + W + 320);

    const h = e.heros;
    const xAbs = e.camX + HX;
    const avant = (px) => xAbs + px;

    // anticipation : on saute pour que l'obstacle soit franchi au milieu de la trajectoire
    let cible = null;
    for (const tr of e.trous) {
      const d = tr.x - xAbs;
      if (d > -4 && (!cible || d < cible.d)) cible = { d: d, l: tr.w };
    }
    for (const p of e.pics) {
      const d = p.x - xAbs;
      if (d > -4 && (!cible || d < cible.d)) cible = { d: d, l: p.n * 8 };
    }
    if (h.auSol && cible) {
      const portee = e.vitesse * 0.55;                      // distance parcourue pendant le saut
      const marge = Math.max(5, (portee - cible.l) / 2);     // on décolle juste ce qu'il faut
      if (cible.d <= marge) {
        h.vy = -SAUT;
        h.auSol = false;
        h.sautFrame = 1;
      }
    }

    h.vy += GRAV * dt;
    h.y += h.vy * dt;

    const dessusPlate = surPlateforme(xAbs, h.y);
    const sol = solide(xAbs) ? SOL_Y : 999;
    let plancher = sol;
    if (dessusPlate !== null) plancher = Math.min(plancher, dessusPlate);

    if (h.y >= plancher && h.vy >= 0) {
      if (plancher === 999) {
        mourir(t);                     // chute dans le trou
      } else {
        h.y = plancher;
        h.vy = 0;
        h.auSol = true;
      }
    } else if (h.y < plancher) {
      h.auSol = false;
    }
    // trou : sans ce test le coureur tombait hors écran et la run continuait sans fin
    if (h.y > H + 12) mourir(t);

    // pics : la pointe tue
    for (const p of e.pics) {
      const px = p.x, pw = p.n * 8;
      if (xAbs + 4 > px && xAbs - 4 < px + pw && h.y > SOL_Y - 9) mourir(t);
    }

    // pièces
    for (const c of e.pieces) {
      if (c.pris) continue;
      if (Math.abs(c.x - xAbs) < 9 && Math.abs(c.y - (h.y - 7)) < 12) {
        c.pris = true;
        e.score += 1;
        for (let i = 0; i < 4; i++) {
          e.particules.push({ x: HX + 3, y: c.y, vx: (e.r() - 0.5) * 40, vy: -40 - e.r() * 40, vie: 0.4 });
        }
      }
    }

    // poussière sous les pieds
    if (h.auSol && e.r() > 0.55) {
      e.particules.push({ x: HX - 2, y: h.y - 1, vx: -e.vitesse * 0.25, vy: -8 - e.r() * 14, vie: 0.35 });
    }
    for (const p of e.particules) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.vie -= dt;
    }
    e.particules = e.particules.filter(p => p.vie > 0);

    // ménage derrière la caméra
    e.trous = e.trous.filter(o => o.x + o.w > e.camX - 40);
    e.pics = e.pics.filter(o => o.x + o.n * 8 > e.camX - 40);
    e.plates = e.plates.filter(o => o.x + o.w > e.camX - 40);
    e.pieces = e.pieces.filter(o => o.x > e.camX - 40);
  }

  function dessiner(t, ctx, W, H) {
    const dt = dernierT < 0 ? 0 : Math.min(0.05, t - dernierT);
    dernierT = t;
    simuler(t, dt, W, H);

    const b = e.biome;

    // ciel
    for (let i = 0; i < b.ciel.length; i++) {
      const hh = Math.ceil((SOL_Y + 8) / b.ciel.length);
      ctx.fillStyle = b.ciel[i];
      ctx.fillRect(0, Math.round(i * hh), W, hh + 1);
    }

    // astre
    if (b.astre === "soleil") {
      halo(ctx, 262, 34, 22, b.accent, 4);
      ctx.fillStyle = b.accent;
      ctx.beginPath(); ctx.arc(262, 34, 9, 0, Math.PI * 2); ctx.fill();
    } else if (b.astre === "lune") {
      halo(ctx, 258, 30, 18, "#cfe3ff", 4);
      ctx.fillStyle = "#e8f1ff";
      ctx.beginPath(); ctx.arc(258, 30, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = b.ciel[1];
      ctx.beginPath(); ctx.arc(254, 28, 6, 0, Math.PI * 2); ctx.fill();
    }
    if (b.etoiles) {
      const r = alea(4242);
      for (let i = 0; i < 40; i++) {
        const sx = Math.round(r() * W), sy = Math.round(r() * 70);
        ctx.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(t * (1 + r() * 2) + i));
        ctx.fillStyle = "#eaf2ff";
        ctx.fillRect(sx, sy, 1, 1);
      }
      ctx.globalAlpha = 1;
    }

    // nuages / parallaxe lointaine
    for (const n of e.nuages) {
      const x = ((n.x - e.camX * n.e) % (W + 120) + W + 120) % (W + 120) - 40;
      ctx.fillStyle = b.astre === "soleil" ? "#ffffff" : "#3a4a63";
      ctx.globalAlpha = b.astre === "soleil" ? 0.9 : 0.5;
      ctx.fillRect(Math.round(x), Math.round(n.y), Math.round(n.l), 4);
      ctx.fillRect(Math.round(x + 3), Math.round(n.y - 2), Math.round(n.l - 6), 3);
      ctx.globalAlpha = 1;
    }

    // montagnes
    ctx.fillStyle = b.loin2;
    for (let x = 0; x < W; x++) {
      const wx = x + e.camX * 0.3;
      const hh = 20 + Math.round(9 * Math.sin(wx * 0.03) + 5 * Math.sin(wx * 0.07));
      ctx.fillRect(x, SOL_Y - 14 - hh, 1, hh + 14);
    }
    ctx.fillStyle = b.loin;
    for (let x = 0; x < W; x++) {
      const wx = x + e.camX * 0.5;
      const hh = 10 + Math.round(7 * Math.sin(wx * 0.05 + 2) + 4 * Math.sin(wx * 0.11));
      ctx.fillRect(x, SOL_Y - 6 - hh, 1, hh + 6);
    }

    // arbres / buissons proches
    for (const a of e.arbres) {
      const x = ((a.x - e.camX * a.e) % (W + 140) + W + 140) % (W + 140) - 50;
      const base = SOL_Y + 2;
      ctx.fillStyle = b.decor;
      ctx.fillRect(Math.round(x), base - a.h, 3, a.h);
      ctx.fillRect(Math.round(x) - 3, base - a.h - 3, 9, 5);
      ctx.fillRect(Math.round(x) - 1, base - a.h - 7, 5, 5);
    }

    // sol
    ctx.fillStyle = b.herbe[0];
    ctx.fillRect(0, SOL_Y, W, H - SOL_Y);
    ctx.fillStyle = b.herbe[1];
    ctx.fillRect(0, SOL_Y + 5, W, H - SOL_Y - 5);
    ctx.fillStyle = b.terre;
    ctx.fillRect(0, SOL_Y + 12, W, H - SOL_Y - 12);
    ctx.fillStyle = b.terre2;
    ctx.fillRect(0, SOL_Y + 20, W, H - SOL_Y - 20);
    // bord d'herbe
    ctx.fillStyle = b.herbe[0];
    for (let x = 0; x < W; x++) {
      const d = 1 + Math.round(Math.abs(Math.sin((x + Math.floor(e.camX)) * 0.4)));
      ctx.fillRect(x, SOL_Y - d, 1, d);
    }
    // cailloux qui défilent
    const r2 = alea(99);
    for (let i = 0; i < 26; i++) {
      const gx = (r2() * 400 + e.camX * 1.0) % (W + 40);
      const gyy = SOL_Y + 8 + Math.round(r2() * 22);
      ctx.fillStyle = b.terre2;
      ctx.fillRect(Math.round(W - gx), gyy, 2, 1);
    }

    // trous
    for (const tr of e.trous) {
      const x = Math.round(tr.x - e.camX);
      if (x > W || x + tr.w < 0) continue;
      ctx.fillStyle = "#0a0d12";
      ctx.fillRect(x, SOL_Y, tr.w, H - SOL_Y);
      ctx.fillStyle = "#232833";                     // lèvre éclairée puis gouffre : donne du relief
      ctx.fillRect(x, SOL_Y, tr.w, 3);
      ctx.fillStyle = "#05070a";
      ctx.fillRect(x, SOL_Y + 11, tr.w, H - SOL_Y - 11);
      ctx.fillStyle = b.herbe[1];
      ctx.fillRect(x - 1, SOL_Y, 2, 3);
      ctx.fillRect(x + tr.w - 1, SOL_Y, 2, 3);
    }

    // pics
    for (const p of e.pics) {
      for (let i = 0; i < p.n; i++) {
        const x = Math.round(p.x + i * 8 - e.camX);
        if (x > W || x + 8 < 0) continue;
        ctx.fillStyle = "#3a4450";
        ctx.fillRect(x, SOL_Y - 1, 8, 2);
        for (let k = 0; k < 10; k++) {
          const w2 = Math.max(1, Math.round((10 - k) * 0.8));
          ctx.fillStyle = k < 3 ? "#dbe4f0" : (k < 7 ? "#9aa4b2" : "#6b7280");
          ctx.fillRect(x + 4 - Math.ceil(w2 / 2), SOL_Y - 10 + k, w2, 1);
        }
      }
    }

    // plateformes
    for (const p of e.plates) {
      const x = Math.round(p.x - e.camX);
      if (x > W || x + p.w < 0) continue;
      const y = SOL_Y - p.h;
      ctx.fillStyle = b.terre;
      ctx.fillRect(x, y, p.w, 5);
      ctx.fillStyle = b.herbe[0];
      ctx.fillRect(x, y, p.w, 2);
      ctx.fillStyle = b.terre2;
      ctx.fillRect(x, y + 5, p.w, 2);
    }

    // pièces
    for (const c of e.pieces) {
      const x = Math.round(c.x - e.camX);
      if (c.pris || x < -8 || x > W + 8) continue;
      const cy = Math.round(c.y + Math.sin(t * 3 + c.p) * 1.5);
      const larg = Math.abs(Math.cos(t * 2.2 + c.p)) > 0.35 ? 3 : 1;
      ctx.fillStyle = "#3b2f14";                       // contour : lisibilité sur fond clair
      ctx.fillRect(x - Math.floor(larg / 2) - 1, cy - 3, larg + 2, 7);
      ctx.fillStyle = b.accent;
      ctx.fillRect(x - Math.floor(larg / 2), cy - 2, larg, 5);
      ctx.fillStyle = "#fff6cf";
      ctx.fillRect(x, cy - 1, Math.max(1, larg - 1), 2);
    }

    // particules
    for (const p of e.particules) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.vie * 2.2));
      ctx.fillStyle = b.herbe[0];
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    ctx.globalAlpha = 1;

    // coureur : 2 frames de course, 1 frame de saut
    const h = e.heros;
    const hx = HX, hy = Math.round(h.y);
    const jambe = Math.floor(t * 10) % 2 === 0 ? 0 : 1;
    ctx.fillStyle = "#e8eef7";                     // casque
    ctx.fillRect(hx - 3, hy - 16, 7, 5);
    ctx.fillStyle = "#2f81f7";                     // visière
    ctx.fillRect(hx - 1, hy - 15, 4, 2);
    ctx.fillStyle = "#ff9d3d";                     // bandeau
    ctx.fillRect(hx - 4, hy - 17, 9, 2);
    ctx.fillStyle = "#e8eef7";                     // joue
    ctx.fillRect(hx - 4, hy - 12, 2, 2);
    ctx.fillStyle = "#2f81f7";                     // buste
    ctx.fillRect(hx - 3, hy - 11, 7, 6);
    ctx.fillStyle = "#e8eef7";                     // bras
    ctx.fillRect(hx + 3, hy - 10, 2, 4);
    ctx.fillStyle = "#ff9d3d";                     // écharpe qui flotte
    ctx.fillRect(hx - 5, hy - 12, 2, 6);
    ctx.fillRect(hx - 7, hy - 11, 2, 2);
    ctx.fillStyle = "#1b2838";                     // jambes
    if (!h.auSol) {
      ctx.fillRect(hx - 4, hy - 5, 3, 4);
      ctx.fillRect(hx + 2, hy - 4, 3, 3);
    } else if (jambe === 0) {
      ctx.fillRect(hx - 4, hy - 5, 3, 5);
      ctx.fillRect(hx + 1, hy - 5, 3, 5);
    } else {
      ctx.fillRect(hx - 2, hy - 5, 3, 5);
      ctx.fillRect(hx + 3, hy - 5, 2, 4);
    }
    ctx.fillStyle = "#0f1620";                     // ombre au sol
    ctx.globalAlpha = 0.28;
    ctx.fillRect(hx - 4, Math.round(h.y) + 0, 9, 1);
    ctx.globalAlpha = 1;

    // météo
    if (e.meteoP.length) {
      for (const m of e.meteoP) {
        if (m.t === "pluie") {
          const y = ((m.y + t * m.v) % (SOL_Y + 10)) - 8;
          if (y > SOL_Y - 2) continue;
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = "#cfe8ff";
          ctx.fillRect(Math.round(m.x - t * 20 % 8), Math.round(y), 1, 3);
        } else {
          const y = ((m.y + t * m.v) % (H + 10)) - 5;
          const x = m.x + Math.sin(t * 0.9 + m.p) * 6;
          ctx.globalAlpha = 0.8;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
        }
      }
      ctx.globalAlpha = 1;
    }

    // HUD : score en glyphes 3x5, et compteur de run
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "#ffd166";                     // pièce
    ctx.fillRect(6, 6, 3, 3);
    ctx.fillStyle = "#fff6cf";
    ctx.fillRect(7, 7, 1, 1);
    nombre(ctx, e.score, 12, 5, "#ffffff");
    const lx = W - 5 - String(numRun).length * 4;
    ctx.fillStyle = b.accent;                      // liseré du numéro de run
    ctx.fillRect(lx - 4, 5, 1, 5);
    nombre(ctx, numRun, lx, 5, b.accent);
    ctx.globalAlpha = 1;

    // rideau de fin de run
    if (e.mort) {
      const p = Math.min(1, (t - e.tMort) / 0.5);
      ctx.globalAlpha = p * 0.75;
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }

  // accès en lecture pour vérifier le comportement (utilisé par les tests, sans effet visible)
  window.SCENES["course"] = {
    nom: "Course infinie", init: init, dessiner: dessiner, duree: [120, 180],
    etat: function () {
      return {
        run: numRun, score: e.score, biome: e.biome.nom, mort: e.mort,
        y: Math.round(e.heros.y), auSol: e.heros.auSol, camX: Math.round(e.camX),
        vitesse: Math.round(e.vitesse), trous: e.trous.length, pics: e.pics.length
      };
    }
  };
})();
