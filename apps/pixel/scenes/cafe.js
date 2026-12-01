/* Café — intérieur cosy sous la pluie.
 * Pluie qui ruisselle sur la vitre, lumières de rue floutées en trames,
 * vapeur en volutes au-dessus d'une tasse, plante verte, lampe chaude,
 * reflets sur le plateau. Ambiance hygge, tout en bandes et en dithering. */
(function () {
  "use strict";

  // Palette : 16 tons. Dehors le bleu de nuit, dedans le bois et l'ambre.
  const P = {
    noir: "#140f1c",
    mur: "#291c2b",
    boisNoir: "#2b1c15",
    boisSombre: "#452d1e",
    bois: "#6b4728",
    boisClair: "#8d6238",
    rideauSombre: "#63383a",
    rideau: "#8e5049",
    nuitSombre: "#0c1424",
    nuit: "#182740",
    lumiere: "#ffe7a6",
    ambre: "#ffb75e",
    creme: "#fff5dd",
    feuilleSombre: "#2c6636",
    feuille: "#57a05a",
    pluie: "#a8cdea"
  };

  const L = 320;                                  // largeur logique
  const VITRE = { x: 65, y: 21, w: 124, h: 84 };  // intérieur de la fenêtre
  const CX_LAMPE = 168;
  const CX_TASSE = 140;
  const TABLE_Y = 120;

  let gouttes = [], perles = [], averses = [], immeubles = [], lumieresRue = [],
      poussiere = [], feuilles = [], grain = [];

  function init(W, H) {
    const r = alea(20260829);

    // pluie qui ruisselle sur la vitre
    gouttes = [];
    for (let i = 0; i < 42; i++) {
      gouttes.push({
        x: VITRE.x + 2 + Math.floor(r() * (VITRE.w - 4)),
        y0: r() * VITRE.h,
        v: 4 + r() * 16,
        len: 2 + Math.floor(r() * 6),
        ep: 1 + Math.floor(r() * 2),
        ph: r() * 6.283,
        gl: r() * 0.5
      });
    }

    // buée : perles immobiles qui scintillent
    perles = [];
    for (let i = 0; i < 64; i++) {
      perles.push({
        x: VITRE.x + Math.floor(r() * VITRE.w),
        y: VITRE.y + Math.floor(r() * VITRE.h),
        v: 0.5 + r() * 1.8,
        ph: r() * 6.283
      });
    }

    // averses dans l'air, derrière la vitre
    averses = [];
    for (let i = 0; i < 44; i++) {
      averses.push({
        x: VITRE.x - 6 + r() * (VITRE.w + 12),
        y0: r() * (VITRE.h + 16),
        v: 38 + r() * 54,
        len: 2 + Math.floor(r() * 5)
      });
    }

    // façades d'en face, avec leurs fenêtres allumées
    immeubles = [
      { x: 56, w: 30, h: 30 }, { x: 84, w: 24, h: 20 }, { x: 106, w: 26, h: 38 },
      { x: 130, w: 22, h: 24 }, { x: 150, w: 30, h: 34 }, { x: 178, w: 26, h: 26 }
    ];
    for (const b of immeubles) {
      b.f = [];
      const haut = VITRE.y + VITRE.h - b.h;
      for (let wy = haut + 5; wy < VITRE.y + VITRE.h - 6; wy += 7) {
        for (let wx = b.x + 4; wx < b.x + b.w - 5; wx += 7) {
          b.f.push({ x: wx, y: wy, on: r() > 0.4, v: 0.3 + r() * 1.3, ph: r() * 6.283 });
        }
      }
    }

    // lumières de rue, floutées par la pluie
    lumieresRue = [
      { x: 82, y: 72, r: 15, c: P.ambre, ph: 0.4 },
      { x: 152, y: 64, r: 12, c: P.lumiere, ph: 2.1 },
      { x: 114, y: 88, r: 10, c: P.ambre, ph: 3.6 }
    ];

    // poussière en suspension dans la lumière
    poussiere = [];
    for (let i = 0; i < 20; i++) {
      poussiere.push({
        x: CX_LAMPE - 42 + r() * 92,
        y: 52 + r() * 60,
        v: 2 + r() * 5,
        ph: r() * 6.283,
        a: 0.16 + r() * 0.28
      });
    }

    // feuillage de la plante
    feuilles = [];
    for (let i = 0; i < 12; i++) {
      const u = i / 11;
      feuilles.push({
        bx: 266 + Math.round((r() - 0.5) * 10),
        by: 104 - Math.floor(r() * 5),
        a: -Math.PI + 0.22 + u * (Math.PI - 0.44),
        len: 11 + Math.floor(r() * 24),
        ep: 1 + Math.floor(r() * 2),
        ph: r() * 6.283
      });
    }

    // veinage du plateau
    grain = [];
    for (let i = 0; i < 34; i++) {
      grain.push({
        x: Math.floor(r() * W),
        y: TABLE_Y + 2 + Math.floor(r() * 12),
        w: 6 + Math.floor(r() * 26),
        clair: r() > 0.5
      });
    }
  }

  // lueur diffuse : disque tramé dont la densité s'éteint vers le bord (aucun bord net)
  function lueurDouce(ctx, cx, cy, rx, ry, coul, dmax) {
    for (let j = -ry; j <= ry; j++) {
      const v = j / ry;
      const k = 1 - v * v;
      if (k <= 0.02) continue;
      const demi = Math.round(Math.sqrt(k) * rx);
      if (demi < 1) continue;
      trame(ctx, cx - demi, cy + j, demi * 2, 1, coul, dmax * k);
    }
  }

  /* ---------- dehors, vu à travers la vitre ---------- */

  // lueur de rue : disque flou obtenu par trame ligne à ligne (jamais de flou lissé)
  function lueur(ctx, l, t) {
    const bat = 0.9 + 0.1 * Math.sin(t * 1.6 + l.ph);
    const cx = Math.round(l.x), cy = Math.round(l.y), rad = l.r;
    for (let j = -rad; j <= rad; j++) {
      const dy = j / rad;
      const demi = Math.round(Math.sqrt(Math.max(0, 1 - dy * dy)) * rad);
      if (demi < 1) continue;
      trame(ctx, cx - demi, cy + j, demi * 2, 1, l.c, 0.20 * bat * (1 - Math.abs(dy) * 0.45));
    }
    const ri = Math.round(rad * 0.45);
    for (let j = -ri; j <= ri; j++) {
      const dy = j / Math.max(1, ri);
      const demi = Math.round(Math.sqrt(Math.max(0, 1 - dy * dy)) * ri);
      if (demi < 1) continue;
      trame(ctx, cx - demi, cy + j, demi * 2, 1, l.c, 0.5 * bat);
    }
    ctx.globalAlpha = 0.85 * bat;
    ctx.fillStyle = l.c;
    ctx.fillRect(cx - 1, cy - 1, 3, 3);
    ctx.globalAlpha = 1;
  }

  function dehors(ctx, t) {
    // ciel de nuit en bandes franches
    ciel(ctx, L, [P.nuitSombre, P.nuit], VITRE.y, VITRE.y + VITRE.h);

    // façades
    for (const b of immeubles) {
      ctx.fillStyle = P.noir;
      ctx.fillRect(b.x, VITRE.y + VITRE.h - b.h, b.w, b.h);
      for (const f of b.f) {
        if (f.on) {
          ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(t * f.v + f.ph));
          ctx.fillStyle = P.ambre;
          ctx.fillRect(f.x, f.y, 3, 2);
          ctx.fillStyle = P.lumiere;
          ctx.fillRect(f.x, f.y, 2, 1);
        } else {
          ctx.globalAlpha = 1;
          ctx.fillStyle = P.nuit;
          ctx.fillRect(f.x, f.y, 3, 2);
        }
      }
      ctx.globalAlpha = 1;
    }

    // chaussée mouillée
    ctx.fillStyle = P.nuitSombre;
    ctx.fillRect(VITRE.x, 98, VITRE.w, 7);
    trame(ctx, VITRE.x, 98, VITRE.w, 7, P.ambre, 0.09);

    // mâts des lampadaires
    for (const l of lumieresRue) {
      const px = Math.round(l.x), py = Math.round(l.y) + 3;
      ctx.fillStyle = P.noir;
      ctx.fillRect(px - 1, py, 2, 105 - py);
    }

    // les lueurs, floutées
    for (const l of lumieresRue) lueur(ctx, l, t);

    // traînées des lueurs sur la chaussée mouillée
    for (const l of lumieresRue) {
      const px = Math.round(l.x);
      for (let j = 0; j < 7; j++) {
        const d = 0.2 - j * 0.026;
        if (d <= 0) break;
        trame(ctx, px - 4 + (j % 2), 98 + j, 8 - (j % 3), 1, P.ambre, d);
      }
    }

    // averses dans l'air
    ctx.fillStyle = P.pluie;
    ctx.globalAlpha = 0.42;
    for (const a of averses) {
      const y = VITRE.y - 8 + ((a.y0 + t * a.v) % (VITRE.h + 16));
      for (let i = 0; i < a.len; i++) {
        ctx.fillRect(Math.round(a.x - i * 0.4), Math.round(y - i), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- pluie collée à la vitre ---------- */

  function pluieVitre(ctx, t) {
    for (const g of gouttes) {
      const y = VITRE.y + ((g.y0 + t * g.v) % VITRE.h);
      const x = Math.round(g.x + Math.sin(t * 0.55 + g.ph) * 1.4);
      ctx.fillStyle = P.pluie;
      for (let i = 1; i <= g.len; i++) {
        ctx.globalAlpha = 0.42 * (1 - i / (g.len + 1));
        ctx.fillRect(x, Math.round(y) - i, 1, 1);
      }
      ctx.globalAlpha = 0.85 + g.gl * 0.15;
      ctx.fillRect(x, Math.round(y), g.ep, 2);
      if (g.ep > 1) ctx.fillRect(x, Math.round(y) - 2, 1, 1);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = P.pluie;
    for (const p of perles) {
      ctx.globalAlpha = 0.1 + 0.3 * Math.abs(Math.sin(t * p.v + p.ph));
      ctx.fillRect(p.x, p.y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  function fenetre(ctx, t) {
    // cadre
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(58, 14, 138, 98);
    ctx.fillStyle = P.bois;
    ctx.fillRect(58, 14, 138, 2);
    ctx.fillRect(58, 14, 2, 98);

    // la vue, bornée à la surface vitrée
    ctx.save();
    ctx.beginPath();
    ctx.rect(VITRE.x, VITRE.y, VITRE.w, VITRE.h);
    ctx.clip();
    dehors(ctx, t);
    pluieVitre(ctx, t);
    // reflet chaud du café sur la vitre : bandes obliques, pas de dégradé
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = P.lumiere;
    for (let i = 0; i < 5; i++) ctx.fillRect(VITRE.x + 16 + i * 26, VITRE.y, 7 + i, VITRE.h);
    ctx.globalAlpha = 1;
    ctx.restore();

    // montants
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(VITRE.x + 61, VITRE.y, 3, VITRE.h);
    ctx.fillRect(VITRE.x, VITRE.y + 40, VITRE.w, 3);
    ctx.fillStyle = P.bois;
    ctx.fillRect(VITRE.x + 61, VITRE.y, 1, VITRE.h);
    ctx.fillRect(VITRE.x, VITRE.y + 40, VITRE.w, 1);

    // appui de fenêtre
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(52, 110, 150, 6);
    ctx.fillStyle = P.bois;
    ctx.fillRect(52, 110, 150, 3);
    ctx.fillStyle = P.boisClair;
    ctx.fillRect(52, 110, 150, 1);
  }

  /* ---------- rideaux ---------- */

  function rideaux(ctx, t) {
    // tringle
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(48, 8, 158, 3);
    ctx.fillStyle = P.boisClair;
    ctx.fillRect(48, 8, 158, 1);

    for (let cote = 0; cote < 2; cote++) {
      const x0 = cote === 0 ? 50 : 184;
      for (let i = 0; i < 20; i++) {
        const x = x0 + i;
        const pli = Math.sin(i * 0.85 + t * 0.4 + cote * 1.7);
        const bas = 106 + Math.round(Math.sin(i * 0.5 + t * 0.8) * 2);
        ctx.fillStyle = pli > 0 ? P.rideau : P.rideauSombre;
        ctx.fillRect(x, 11, 1, bas - 11);
        if (pli > 0.82) trame(ctx, x, 11, 1, bas - 11, P.ambre, 0.35);
      }
    }
  }

  /* ---------- mur de gauche : étagère, livres, cadre ---------- */

  function etagere(ctx) {
    // planche et équerres
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(4, 62, 46, 3);
    ctx.fillStyle = P.boisClair;
    ctx.fillRect(4, 62, 46, 1);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(8, 65, 2, 5);
    ctx.fillRect(44, 65, 2, 5);

    // livres
    const livres = [
      { x: 6, w: 5, h: 15, c: P.rideau },
      { x: 11, w: 4, h: 17, c: P.feuilleSombre },
      { x: 15, w: 6, h: 13, c: P.ambre },
      { x: 21, w: 4, h: 16, c: P.rideauSombre },
      { x: 25, w: 5, h: 14, c: P.boisClair },
      { x: 31, w: 4, h: 18, c: P.rideau }
    ];
    for (const b of livres) {
      ctx.fillStyle = b.c;
      ctx.fillRect(b.x, 62 - b.h, b.w, b.h);
      ctx.fillStyle = P.lumiere;
      ctx.fillRect(b.x, 62 - b.h, b.w, 1);
      ctx.fillStyle = P.noir;
      ctx.globalAlpha = 0.3;
      ctx.fillRect(b.x, 62 - b.h, 1, b.h);
      ctx.globalAlpha = 1;
    }

    // petite tasse sur l'étagère
    ctx.fillStyle = P.creme;
    ctx.fillRect(38, 56, 6, 6);
    ctx.fillStyle = P.pluie;
    ctx.fillRect(42, 57, 2, 4);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(38, 56, 6, 1);

    // cadre au mur
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(12, 22, 30, 26);
    ctx.fillStyle = P.bois;
    ctx.fillRect(13, 23, 28, 24);
    ctx.fillStyle = P.nuitSombre;
    ctx.fillRect(15, 25, 24, 20);
    ctx.fillStyle = P.rideau;
    ctx.fillRect(15, 37, 24, 8);
    ctx.fillStyle = P.ambre;
    ctx.fillRect(28, 28, 4, 4);
    trame(ctx, 15, 25, 24, 20, P.ambre, 0.12);
  }

  /* ---------- lampe pendante ---------- */

  function lampe(ctx, t) {
    const cx = CX_LAMPE;
    // câble
    ctx.fillStyle = P.noir;
    ctx.fillRect(cx - 1, 0, 2, 24);

    // abat-jour : bandes empilées, plus clair vers le bas
    for (let j = 0; j < 13; j++) {
      const demi = 5 + j;
      ctx.fillStyle = j < 7 ? P.rideauSombre : P.boisSombre;
      ctx.fillRect(cx - demi, 24 + j, demi * 2, 1);
      if (j > 8) trame(ctx, cx - demi, 24 + j, demi * 2, 1, P.ambre, 0.12 + (j - 8) * 0.12);
    }
    // lèvre de l'abat-jour, allumée par l'ampoule
    ctx.fillStyle = P.ambre;
    ctx.fillRect(cx - 17, 36, 34, 2);
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx - 17, 37, 34, 1);

    // ampoule
    ctx.fillStyle = P.creme;
    ctx.fillRect(cx - 3, 38, 6, 3);
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx - 5, 40, 10, 2);
    trame(ctx, cx - 11, 42, 22, 7, P.ambre, 0.22);

    // cône de lumière jusqu'au plateau, en deux passes très légères
    ctx.fillStyle = P.lumiere;
    ctx.globalAlpha = 0.055;
    ctx.beginPath();
    ctx.moveTo(cx - 15, 40);
    ctx.lineTo(cx + 15, 40);
    ctx.lineTo(cx + 74, TABLE_Y);
    ctx.lineTo(cx - 74, TABLE_Y);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.04;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /* ---------- poussière dans la lumière ---------- */

  function poussiereDessin(ctx, t) {
    ctx.fillStyle = P.lumiere;
    for (const p of poussiere) {
      const y = 120 - ((120 - p.y + t * p.v) % 66);
      const x = p.x + Math.sin(t * 0.7 + p.ph) * 3;
      ctx.globalAlpha = p.a * (0.5 + 0.5 * Math.sin(t * 1.3 + p.ph));
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- plateau et reflets ---------- */

  function plateau(ctx) {
    ctx.fillStyle = P.bois;
    ctx.fillRect(0, TABLE_Y, L, 16);

    ctx.globalAlpha = 0.5;
    for (const g of grain) {
      ctx.fillStyle = g.clair ? P.boisClair : P.boisSombre;
      ctx.fillRect(g.x, g.y, g.w, 1);
    }
    ctx.globalAlpha = 1;

    // arête avant, tranche, panneau sombre
    ctx.fillStyle = P.boisClair;
    ctx.fillRect(0, TABLE_Y, L, 1);
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(0, TABLE_Y + 16, L, 3);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(0, TABLE_Y + 19, L, 160 - (TABLE_Y + 19));
    trame(ctx, 0, TABLE_Y + 19, L, 4, P.ambre, 0.05);
  }

  function reflets(ctx, t) {
    // reflet froid de la vitre sur le plateau ciré
    for (let j = 0; j < 7; j++) {
      trame(ctx, 62, TABLE_Y + 2 + j, 124, 1, P.pluie, 0.07 - j * 0.009);
    }
    // flaque de lumière de la lampe
    for (let j = 0; j < 13; j++) {
      const demi = 26 + j * 3;
      trame(ctx, CX_LAMPE - demi, TABLE_Y + j, demi * 2, 1, P.ambre, 0.17 - j * 0.009);
    }
    // reflet de la tasse, à peine diffusé
    for (let j = 0; j < 7; j++) {
      const demi = Math.round(12 - j * 1.2);
      ctx.fillStyle = P.boisSombre;
      ctx.globalAlpha = 0.7 - j * 0.08;
      ctx.fillRect(CX_TASSE - demi, 123 + j, demi * 2, 1);
    }
    ctx.globalAlpha = 1;
    trame(ctx, CX_TASSE - 12, 123, 24, 7, P.ambre, 0.16);
  }

  /* ---------- plante ---------- */

  function feuille(ctx, f, t) {
    const a = f.a + Math.sin(t * 0.8 + f.ph) * 0.09;
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i < f.len; i++) {
      const u = i / f.len;
      const x = Math.round(f.bx + ca * i);
      const y = Math.round(f.by + sa * i);
      const demi = Math.round(Math.sin(u * Math.PI) * f.ep);
      ctx.fillStyle = u < 0.4 ? P.feuilleSombre : P.feuille;
      ctx.fillRect(x - demi, y, demi * 2 + 1, 1);
    }
  }

  function plante(ctx, t) {
    // pot en terre cuite, accordé aux rideaux
    ctx.fillStyle = P.rideau;
    ctx.fillRect(250, 102, 32, 3);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(254, 102, 24, 1);
    for (let j = 0; j < 15; j++) {
      const demi = 13 - Math.round(j * 0.12);
      ctx.fillStyle = P.rideauSombre;
      ctx.fillRect(266 - demi, 105 + j, demi * 2, 1);
    }
    ctx.fillStyle = P.rideau;
    ctx.fillRect(255, 105, 3, 13);

    // tiges
    ctx.fillStyle = P.feuilleSombre;
    ctx.fillRect(265, 94, 2, 10);
    ctx.fillRect(258, 97, 1, 7);
    ctx.fillRect(272, 98, 1, 6);

    for (const f of feuilles) feuille(ctx, f, t);
  }

  /* ---------- tasse, soucoupe, vapeur ---------- */

  function tasse(ctx, t) {
    const cx = CX_TASSE;

    // anse
    ctx.fillStyle = P.creme;
    ctx.fillRect(cx + 9, 109, 4, 2);
    ctx.fillRect(cx + 12, 110, 3, 5);
    ctx.fillRect(cx + 9, 114, 4, 2);
    ctx.fillStyle = P.pluie;
    ctx.fillRect(cx + 13, 111, 1, 3);
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx + 12, 110, 1, 1);

    // corps : céramique crème, ombre fraîche du côté de la vitre
    for (let j = 0; j < 11; j++) {
      const demi = Math.round(10 - j * 0.45);
      const y = 108 + j;
      ctx.fillStyle = P.creme;
      ctx.fillRect(cx - demi, y, demi * 2, 1);
      ctx.fillStyle = P.pluie;
      ctx.fillRect(cx + demi - 2, y, 2, 1);
      trame(ctx, cx + demi - 4, y, 1, 1, P.pluie, 0.5);
    }
    // filet de lumière de la lampe sur le flanc gauche
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx - 9, 108, 1, 9);

    // bord et café
    ctx.fillStyle = P.creme;
    ctx.fillRect(cx - 12, 103, 24, 2);
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx - 12, 103, 24, 1);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(cx - 9, 105, 18, 1);
    ctx.fillRect(cx - 8, 106, 16, 1);
    ctx.fillRect(cx - 7, 107, 14, 1);
    trame(ctx, cx - 9, 105, 18, 3, P.ambre, 0.26);

    // soucoupe
    const soucoupe = [
      { y: 118, demi: 15 }, { y: 119, demi: 17 }, { y: 120, demi: 17 },
      { y: 121, demi: 14 }, { y: 122, demi: 10 }
    ];
    for (const s of soucoupe) {
      ctx.fillStyle = s.y < 121 ? P.creme : P.pluie;
      ctx.fillRect(cx - s.demi, s.y, s.demi * 2, 1);
    }
    ctx.fillStyle = P.lumiere;
    ctx.fillRect(cx - 15, 118, 12, 1);
  }

  function vapeur(ctx, t) {
    const cx = CX_TASSE;
    for (let v = 0; v < 3; v++) {
      const ph = v * 2.1;
      for (let i = 0; i < 34; i++) {
        const u = i / 34;
        const y = Math.round(101 - i * 1.35);
        const amp = 1.2 + u * 6.5;
        const x = Math.round(
          cx + Math.sin(t * 0.9 + ph + u * 3.4) * amp +
          Math.sin(t * 1.7 + ph * 2 + u * 7) * (1 + u * 2) +
          (v - 1) * 2.8
        );
        const fondu = 1 - u * 0.85;
        // aura froide, très légère
        ctx.fillStyle = P.pluie;
        ctx.globalAlpha = 0.09 * fondu;
        ctx.fillRect(x - 2, y, 5, 1);
        // cœur de la volute
        ctx.fillStyle = P.creme;
        ctx.globalAlpha = Math.min(0.8, 0.56 * fondu * (0.78 + 0.22 * Math.sin(t * 1.7 + ph * 1.3 + u * 5)));
        ctx.fillRect(x, y, u < 0.3 ? 3 : 2, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- vignettage ---------- */

  function vignette(ctx) {
    ctx.fillStyle = P.noir;
    ctx.globalAlpha = 0.2;
    ctx.fillRect(0, 0, L, 5);
    ctx.fillRect(0, 155, L, 5);
    ctx.globalAlpha = 0.12;
    ctx.fillRect(0, 5, 14, 150);
    ctx.fillRect(L - 14, 5, 14, 150);
    ctx.globalAlpha = 1;
    trame(ctx, 0, 150, L, 10, P.noir, 0.2);
  }

  /* ---------- rendu ---------- */

  function dessiner(t, ctx, W, H) {
    // 1. fond : chaque pixel de l'écran est couvert, jamais de bande noire
    ctx.fillStyle = P.mur;
    ctx.fillRect(0, 0, W, H);

    // papier peint : rayures verticales tramées
    for (let x = 2; x < W; x += 17) trame(ctx, x, 8, 3, TABLE_Y - 8, P.noir, 0.16);

    // plafond
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(0, 0, W, 8);
    trame(ctx, 0, 0, W, 8, P.noir, 0.4);

    // moulure et soubassement
    ctx.fillStyle = P.boisSombre;
    ctx.fillRect(0, 96, W, 6);
    ctx.fillStyle = P.boisClair;
    ctx.fillRect(0, 96, W, 1);
    ctx.fillStyle = P.boisNoir;
    ctx.fillRect(0, 102, W, TABLE_Y - 102);

    etagere(ctx);
    // lumière de la lampe posée en bandes sur le mur, à droite
    ctx.fillStyle = P.ambre;
    ctx.globalAlpha = 0.05;
    ctx.fillRect(202, 18, 118, 102);
    ctx.fillRect(202, 28, 92, 92);
    ctx.fillRect(202, 40, 60, 80);
    ctx.globalAlpha = 1;
    fenetre(ctx, t);
    rideaux(ctx, t);

    // fleur de lumière autour de l'ampoule, sans bord net
    lueurDouce(ctx, CX_LAMPE, 42, 20, 16, P.lumiere, 0.11);
    lampe(ctx, t);

    poussiereDessin(ctx, t);
    plateau(ctx);
    reflets(ctx, t);
    plante(ctx, t);
    tasse(ctx, t);
    vapeur(ctx, t);
    vignette(ctx);
  }

  window.SCENES["cafe"] = { nom: "Café sous la pluie", init: init, dessiner: dessiner, duree: [70, 120] };
})();
