/* Désert — ambiance western : dunes superposées en parallaxe, soleil bas sur
 * l'horizon avec halo, mesas, cactus et rochers, vautours qui décrivent des
 * cercles, tremblement de chaleur, sable soulevé par le vent.
 * Uniquement des bandes, de la trame et des sprites. Palette de 16 teintes. */
(function () {
  // ---- palette (16 teintes) ----
  const CIEL = ["#2b1b3d", "#4e2547", "#84354a", "#b04d3d", "#d4713a", "#eda04a", "#f7cf80"];
  const DISQUE = "#ffd873";
  const COEUR = "#fff2c4";
  const DUNE_LOIN = "#7a3f4a";
  const DUNE_MILIEU = "#9a4d3f";
  const DUNE_PROCHE = "#b96238";
  const SABLE = "#d18a4c";
  const SABLE_CLAIR = "#efc07a";
  const OMBRE = "#3b2328";
  const NOIR = "#1b1216";

  const HORIZON = 94;
  // Le ciel descend plus bas que l'horizon : la crête de la dune lointaine
  // plonge jusqu'à y = 113, et le moindre interstice laisserait une bande noire.
  const CIEL_BAS = 115;
  const SOLEIL_X = 246;
  const SOLEIL_Y = 86;
  const SOLEIL_R = 11;

  let W = 320, H = 160;
  let grains = [], poussiere = [];

  // ---- sprites ----
  // Saguaro : 'a' corps, 'b' liseré de lumière côté soleil.
  const CACTUS = [
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab...aaa",
    "....aaab...aab",
    "aaa.aaab...aab",
    "aaa.aaab...aab",
    "aaa.aaab...aab",
    "aaa.aaab...aab",
    "aaa.aaabaaaaab",
    "aaa.aaabaaaaab",
    "aaaaaaab......",
    "aaaaaaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......",
    "....aaab......"
  ];
  const CACTUS_PAL = { a: OMBRE, b: DUNE_MILIEU };

  const CACTUS_PETIT = [
    "..aab...",
    "..aab...",
    "..aab...",
    "..aab..a",
    "..aab.aa",
    "..aab.aa",
    "..aabaaa",
    "..aab...",
    "..aab...",
    "..aab...",
    "..aab...",
    "..aab...",
    "..aab..."
  ];

  const ROCHE = [
    "...aaaa...",
    "..aabbaa..",
    ".aabbaaaa.",
    "aaabbaaaaa",
    "aaaaaaaaaa"
  ];
  const ROCHE_PAL = { a: OMBRE, b: SABLE };

  const VAUTOUR_HAUT = [
    ".a...........a.",
    ".aa.........aa.",
    "..aa.......aa..",
    "...aa.aaa.aa...",
    "....aaaaaaaa...",
    ".......aa......"
  ];
  const VAUTOUR_BAS = [
    ".......aa......",
    "....aaaaaaaa...",
    "...aaaaaaaaaa..",
    ".aaaa.....aaaa.",
    ".aa.........aa."
  ];
  const VAUTOUR_PAL = { a: NOIR };

  const BUISSON = [
    ".a.a.a.",
    "aaaaaaa",
    ".aaaaa.",
    "..aaa..",
    "...a..."
  ];
  const BUISSON_PAL = { a: OMBRE };

  // ---- précalcul ----
  function init(largeur, hauteur) {
    W = Math.round(largeur);
    H = Math.round(hauteur);
    const r = alea(19711);
    grains = [];
    for (let i = 0; i < 54; i++) {
      grains.push({
        x0: r() * W,
        y0: 78 + r() * (H - 78),
        v: 16 + r() * 34,
        larg: r() > 0.78 ? 2 : 1,
        ph: r() * 6.283,
        amp: 1 + r() * 2.4
      });
    }
    poussiere = [];
    for (let i = 0; i < 24; i++) {
      poussiere.push({
        x0: r() * W,
        y0: 118 + r() * (H - 118),
        v: 26 + r() * 44,
        l: 2 + Math.floor(r() * 4),
        ph: r() * 6.283
      });
    }
  }

  // ---- primitives ----
  // Hauteur de crête d'une dune : somme de deux sinus, donc jamais de couture.
  function crete(x, base, a1, k1, a2, k2, ph) {
    return base - a1 * Math.sin(x * k1 + ph) - a2 * Math.sin(x * k2 + ph * 1.7 + 1.3);
  }

  // Remplit sous la crête jusqu'en bas de l'écran, en regroupant les colonnes
  // de même hauteur (une centaine de rectangles au lieu de 320).
  function dune(ctx, couleur, fn) {
    ctx.fillStyle = couleur;
    let x = 0;
    while (x < W) {
      const y = Math.round(fn(x));
      let x2 = x + 1;
      while (x2 < W && Math.round(fn(x2)) === y) x2++;
      ctx.fillRect(x, y, x2 - x, H - y);
      x = x2;
    }
  }

  // Liseré lumineux qui souligne la crête.
  function arete(ctx, couleur, fn, epaisseur) {
    ctx.fillStyle = couleur;
    let x = 0;
    while (x < W) {
      const y = Math.round(fn(x));
      let x2 = x + 1;
      while (x2 < W && Math.round(fn(x2)) === y) x2++;
      ctx.fillRect(x, y, x2 - x, epaisseur);
      x = x2;
    }
  }

  // Ondulations de sable : petits traits qui suivent la pente de la dune.
  function rides(ctx, couleur, fn, creux, pas, larg, t) {
    ctx.fillStyle = couleur;
    for (let x = 0; x < W; x += pas) {
      const y = Math.round(fn(x)) + creux;
      const dec = Math.round(Math.sin(t * 0.7 + x * 0.13) * 1);
      ctx.fillRect(x + dec, y, larg, 1);
    }
  }

  function disque(ctx, cx, cy, rayon, couleur) {
    ctx.fillStyle = couleur;
    for (let dy = -rayon; dy <= rayon; dy++) {
      const demi = Math.round(Math.sqrt(Math.max(0, rayon * rayon - dy * dy)));
      if (demi <= 0) continue;
      ctx.fillRect(Math.round(cx - demi), Math.round(cy + dy), demi * 2, 1);
    }
  }

  // Butte à gradins, silhouette posée sur l'horizon.
  function mesa(ctx, x, y, w, h, couleur) {
    ctx.fillStyle = couleur;
    const gradins = [
      [Math.round(w * 0.24), Math.round(h * 0.18), Math.round(w * 0.52), Math.round(h * 0.24)],
      [Math.round(w * 0.12), Math.round(h * 0.40), Math.round(w * 0.76), Math.round(h * 0.26)],
      [0, Math.round(h * 0.64), w, Math.round(h * 0.36) + 1]
    ];
    for (let i = 0; i < gradins.length; i++) {
      const g = gradins[i];
      ctx.fillRect(Math.round(x + g[0]), Math.round(y + g[1]), Math.round(g[2]), Math.round(g[3]));
    }
    ctx.fillRect(Math.round(x + w * 0.24), Math.round(y), Math.round(w * 0.52), 2);
  }

  // ---- couches animées ----
  const TRES_LOIN = { base: 101, a1: 4, k1: 0.013, a2: 1.8, k2: 0.029 };
  const PHARE = { base: 104, a1: 6, k1: 0.021, a2: 3, k2: 0.047 };
  const MOYEN = { base: 118, a1: 7, k1: 0.017, a2: 3.5, k2: 0.039 };
  const PROCHE = { base: 133, a1: 8, k1: 0.014, a2: 4, k2: 0.031 };
  const DEVANT = { base: 150, a1: 5, k1: 0.011, a2: 2.5, k2: 0.027 };

  function duneTresLoin(t) {
    const ph = t * 0.055 + 0.7;
    return function (x) { return crete(x, TRES_LOIN.base, TRES_LOIN.a1, TRES_LOIN.k1, TRES_LOIN.a2, TRES_LOIN.k2, ph); };
  }
  function duneLoin(t) {
    const ph = t * 0.09;
    return function (x) { return crete(x, PHARE.base, PHARE.a1, PHARE.k1, PHARE.a2, PHARE.k2, ph); };
  }
  function duneMilieu(t) {
    const ph = t * 0.17 + 2.1;
    return function (x) { return crete(x, MOYEN.base, MOYEN.a1, MOYEN.k1, MOYEN.a2, MOYEN.k2, ph); };
  }
  function duneProche(t) {
    const ph = t * 0.28 + 4.3;
    return function (x) { return crete(x, PROCHE.base, PROCHE.a1, PROCHE.k1, PROCHE.a2, PROCHE.k2, ph); };
  }
  function duneDevant(t) {
    const ph = t * 0.45 + 1.2;
    return function (x) { return crete(x, DEVANT.base, DEVANT.a1, DEVANT.k1, DEVANT.a2, DEVANT.k2, ph); };
  }

  // L'air chauffe fait trembler des segments juste au-dessus du sol.
  function tremblementChaleur(ctx, t) {
    const haut = HORIZON - 24;
    for (let y = haut; y < HORIZON; y += 2) {
      const force = (y - haut) / 24;
      const dx = Math.round(Math.sin(t * 2.4 + y * 0.7) * (1 + force * 3));
      ctx.globalAlpha = 0.12 + 0.18 * force * (0.5 + 0.5 * Math.sin(t * 1.9 + y * 0.4));
      ctx.fillStyle = force > 0.6 ? "#f7cf80" : "#eda04a";
      for (let x = 0; x < W; x += 22) {
        const larg = 9 + ((x * 5 + y * 7) % 7);
        ctx.fillRect(Math.round(x + dx), y, larg, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  function vautours(ctx, t) {
    const oiseaux = [
      { cx: 150, cy: 44, rx: 112, ry: 15, vit: 0.30, ph: 0.0 },
      { cx: 212, cy: 28, rx: 64, ry: 9, vit: -0.42, ph: 2.1 }
    ];
    for (let i = 0; i < oiseaux.length; i++) {
      const v = oiseaux[i];
      const a = t * v.vit + v.ph;
      const x = Math.round(v.cx + Math.cos(a) * v.rx);
      const y = Math.round(v.cy + Math.sin(a) * v.ry + Math.sin(t * 0.9 + v.ph) * 1.5);
      const art = Math.sin(t * 2.6 + v.ph) > 0.72 ? VAUTOUR_BAS : VAUTOUR_HAUT;
      sprite(ctx, art, VAUTOUR_PAL, x - 7, y, 1, false);
    }
  }

  // Grain de sable : position calculée depuis t, donc reproductible.
  function sableVole(ctx, t) {
    for (let i = 0; i < grains.length; i++) {
      const g = grains[i];
      const x = ((((g.x0 - t * g.v) % (W + 24)) + (W + 24)) % (W + 24)) - 12;
      const y = g.y0 + Math.sin(t * 1.6 + g.ph) * g.amp;
      ctx.globalAlpha = 0.45 + 0.45 * Math.abs(Math.sin(t * 1.1 + g.ph));
      ctx.fillStyle = i % 5 === 0 ? "#f7cf80" : SABLE_CLAIR;
      ctx.fillRect(Math.round(x), Math.round(y), g.larg, 1);
    }
    // poussière rasante, plus rapide et plus longue
    for (let i = 0; i < poussiere.length; i++) {
      const p = poussiere[i];
      const x = ((((p.x0 - t * p.v) % (W + 40)) + (W + 40)) % (W + 40)) - 20;
      const y = p.y0 + Math.sin(t * 2.2 + p.ph) * 1.2;
      ctx.globalAlpha = 0.18 + 0.16 * Math.abs(Math.sin(t * 1.7 + p.ph));
      ctx.fillStyle = SABLE;
      ctx.fillRect(Math.round(x), Math.round(y), p.l, 1);
    }
    ctx.globalAlpha = 1;
  }

  // Panache de sable arraché à une crête.
  function panache(ctx, t, fn, cx) {
    const cy = Math.round(fn(cx));
    for (let i = 0; i < 12; i++) {
      const p = ((t * 0.40 + i / 12) % 1);
      const x = cx + 4 + p * 50;
      const y = cy - p * 17 + Math.sin(p * 9 + t * 2.2) * 2;
      ctx.globalAlpha = 0.55 * (1 - p);
      ctx.fillStyle = i % 3 === 0 ? "#f7cf80" : SABLE_CLAIR;
      ctx.fillRect(Math.round(x), Math.round(y), p > 0.5 ? 1 : 2, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---- rendu ----
  function dessiner(t, ctx, w, h) {
    const largeur = w || W, hauteur = h || H;
    if (largeur !== W || hauteur !== H) init(largeur, hauteur);

    const loin = duneLoin(t), milieu = duneMilieu(t);
    const proche = duneProche(t), devant = duneDevant(t), tresLoin = duneTresLoin(t);

    // ciel en bandes jusqu'à l'horizon
    ciel(ctx, W, CIEL, 0, HORIZON);
    // Tablier de brume sous la ligne d'horizon : la crête de la dune lointaine
    // descend jusqu'à y = 113 et les creux laisseraient sinon des bandes noires.
    ctx.fillStyle = "#eda04a";
    ctx.fillRect(0, HORIZON - 1, W, CIEL_BAS - HORIZON + 1);

    // soleil bas + halo
    halo(ctx, SOLEIL_X, SOLEIL_Y, 42, DISQUE, 5);
    halo(ctx, SOLEIL_X, SOLEIL_Y, 26, COEUR, 3);
    disque(ctx, SOLEIL_X, SOLEIL_Y, SOLEIL_R, DISQUE);
    disque(ctx, SOLEIL_X - 1, SOLEIL_Y - 1, Math.round(SOLEIL_R * 0.55), COEUR);

    // brume chaude posée sur l'horizon : bandes + une seule trame fine
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = "#f7cf80";
    ctx.fillRect(0, HORIZON - 9, W, 9);
    ctx.globalAlpha = 0.10;
    ctx.fillStyle = COEUR;
    ctx.fillRect(0, HORIZON - 5, W, 5);
    ctx.globalAlpha = 0.40;
    trame(ctx, 0, HORIZON - 2, W, 2, "#f7cf80", 0.5);
    ctx.globalAlpha = 1;

    tremblementChaleur(ctx, t);
    vautours(ctx, t);

    // crête la plus lointaine, presque noyée dans la brume
    dune(ctx, "#b04d3d", tresLoin);

    // buttes lointaines, les pieds noyés sous la crête suivante
    mesa(ctx, 22, HORIZON - 13, 56, 19, OMBRE);
    mesa(ctx, 148, HORIZON - 5, 34, 11, OMBRE);
    mesa(ctx, 200, HORIZON + 1, 20, 6, OMBRE);

    // dune lointaine
    dune(ctx, DUNE_LOIN, loin);
    arete(ctx, "#b04d3d", loin, 1);

    // dune intermédiaire + cactus et rochers posés dessus
    dune(ctx, DUNE_MILIEU, milieu);
    arete(ctx, "#d4713a", milieu, 1);
    sprite(ctx, CACTUS_PETIT, CACTUS_PAL, 252, Math.round(milieu(252)) - 12, 1, false);
    sprite(ctx, CACTUS_PETIT, CACTUS_PAL, 288, Math.round(milieu(288)) - 11, 1, true);
    sprite(ctx, ROCHE, ROCHE_PAL, 24, Math.round(milieu(24)) - 4, 1, false);

    // dune proche : gros saguaro, rochers, rides de sable
    dune(ctx, DUNE_PROCHE, proche);
    arete(ctx, SABLE_CLAIR, proche, 1);
    rides(ctx, DUNE_MILIEU, proche, 5, 13, 4, t);
    rides(ctx, DUNE_MILIEU, proche, 11, 17, 3, t + 3);
    sprite(ctx, CACTUS, CACTUS_PAL, 52, Math.round(proche(52)) - 25, 1, false);
    sprite(ctx, CACTUS_PETIT, CACTUS_PAL, 122, Math.round(proche(122)) - 11, 1, true);
    sprite(ctx, ROCHE, ROCHE_PAL, 178, Math.round(proche(178)) - 4, 1, false);
    sprite(ctx, ROCHE, ROCHE_PAL, 196, Math.round(proche(196)) - 3, 1, true);
    sprite(ctx, BUISSON, BUISSON_PAL, 96, Math.round(proche(96)) - 3, 1, true);
    sprite(ctx, BUISSON, BUISSON_PAL, 152, Math.round(proche(152)) - 2, 1, false);
    sprite(ctx, BUISSON, BUISSON_PAL, 268, Math.round(proche(268)) - 3, 1, true);

    // sable soulevé
    panache(ctx, t, proche, 226);
    sableVole(ctx, t);

    // bande de sable au premier plan
    dune(ctx, SABLE, devant);
    arete(ctx, SABLE_CLAIR, devant, 1);
    rides(ctx, DUNE_PROCHE, devant, 4, 11, 5, t);
    rides(ctx, SABLE_CLAIR, devant, 9, 19, 4, t + 1.7);
    sprite(ctx, ROCHE, ROCHE_PAL, 6, Math.round(devant(11)) + 2, 2, false);
    sprite(ctx, BUISSON, BUISSON_PAL, 236, Math.round(devant(236)) - 3, 1, false);
    sprite(ctx, BUISSON, BUISSON_PAL, 300, Math.round(devant(300)) - 2, 1, true);

    // coins assombris par bandes dégressives pour la profondeur
    ctx.fillStyle = "#2b1b3d";
    ctx.globalAlpha = 0.55;
    ctx.fillRect(0, 0, W, 3);
    ctx.globalAlpha = 0.26;
    ctx.fillRect(0, 3, W, 3);
    ctx.fillStyle = OMBRE;
    ctx.globalAlpha = 0.40;
    ctx.fillRect(0, H - 3, W, 3);
    ctx.globalAlpha = 1;
  }

  window.SCENES["desert"] = { nom: "Désert", init: init, dessiner: dessiner, duree: [50, 85] };
})();
