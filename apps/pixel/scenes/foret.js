/* Forêt de nuit — sous-bois sombre, lucioles qui dérivent et pulsent, champignons
 * lumineux, brume tramée entre les troncs, feuilles qui tombent. Calme et mystérieux.
 * Palette de 16 teintes froides + deux accents lumineux. Aucun dégradé lisse. */
(function () {
  const C = {
    n1: "#040a0d", n2: "#071417", n3: "#0a1e21", n4: "#0e2a2c", n5: "#123634", n6: "#163f3b",
    trL: "#0a1a1c", trLB: "#12332f",
    trP: "#050e10", trPB: "#173c37",
    sol: "#0d2620", mousse: "#1b4630",
    brume: "#7fd3c8", lune: "#cfece2",
    champi: "#5cf0c0", luciole: "#dcffa4"
  };
  const NUIT = [C.n1, C.n2, C.n3, C.n4, C.n5, C.n6];
  const BAS = [C.n5, C.n3, C.n1];

  // Chapeau lumineux, liseré sombre sous le chapeau pour que la silhouette se lise.
  const CHAMPI_GRAND = ["..ccc..", ".ccccd.", "ccdcccc", ".rrrrr.", "...pp..", "...pp.."];
  const CHAMPI_PETIT = ["..cc..", ".cddc.", "ccdccc", ".rrrr.", "..pp..", "..pp.."];
  const PAL_CHAMPI = { c: C.champi, d: C.lune, p: C.brume, r: C.n1 };

  let etoiles = [], lointains = [], moyens = [], proches = [], branches = [];
  let canopeeFond = [], canopeeDevant = [], suspensions = [], lianes = [];
  let brumeHaute = [], brumeBasse = [], feuilles = [], lucioles = [], champis = [];
  let mottes = [], touffes = [], fougeres = [], cailloux = [], taillis = [];

  function init(W, H) {
    const r = alea(748209);

    etoiles = champEtoiles(26, W, 72, 4417);

    // Troncs lointains : délaves par la brume, plus clairs que les proches.
    lointains = [];
    for (let i = 0; i < 13; i++) {
      lointains.push({
        x: Math.floor(r() * (W + 24)) - 12,
        w: 2 + Math.floor(r() * 4),
        top: -6, bot: 118 + Math.floor(r() * 18),
        slope: (r() - 0.5) * 0.05,
        ph: r() * 9, pas: 10,
        col: C.n3, bord: C.n4, texture: false
      });
    }

    // Troncs intermédiaires : silhouettes franches.
    moyens = [];
    [-6, 56, 126, 194, 266, 318].forEach(function (x) {
      moyens.push({
        x: x, w: 8 + Math.floor(r() * 7),
        top: -6, bot: 140 + Math.floor(r() * 12),
        slope: (r() - 0.5) * 0.035,
        ph: r() * 9, pas: 6,
        col: C.n2, bord: C.trLB, texture: true
      });
    });

    // Deux troncs très proches qui cadrent l'image.
    proches = [
      { x: -14, w: 30, top: -6, bot: H + 6, slope: 0.03, ph: 1.7, pas: 6, col: C.trP, bord: C.trPB, texture: true },
      { x: W - 16, w: 34, top: -6, bot: H + 6, slope: -0.03, ph: 4.2, pas: 6, col: C.trP, bord: C.trPB, texture: true }
    ];

    // Branches maîtresses qui traversent le haut du cadre.
    branches = [
      { x: 14, y: 14, len: 108, dir: 1, pente: 0.19, ph: 0.6 },
      { x: 306, y: 22, len: 96, dir: -1, pente: 0.22, ph: 2.1 },
      { x: 150, y: 6, len: 74, dir: 1, pente: -0.12, ph: 4.4 }
    ];

    // Canopée : deux couches (fond plus clair, devant presque noir) + grappes basses.
    canopeeFond = [];
    for (let i = 0; i < 14; i++) {
      canopeeFond.push({
        x: Math.floor(i * (W / 14)) - 10 + Math.floor(r() * 12),
        y: -14 + Math.floor(r() * 18),
        w: 17 + Math.floor(r() * 16),
        h: 8 + Math.floor(r() * 11)
      });
    }
    canopeeDevant = [];
    for (let i = 0; i < 15; i++) {
      canopeeDevant.push({
        x: Math.floor(i * (W / 15)) - 12 + Math.floor(r() * 14),
        y: -10 + Math.floor(r() * 20),
        w: 15 + Math.floor(r() * 18),
        h: 6 + Math.floor(r() * 12)
      });
    }
    suspensions = [];
    for (let i = 0; i < 7; i++) {
      suspensions.push({
        x: 16 + i * 34 + Math.floor(r() * 16),
        y: 16 + Math.floor(r() * 18),
        w: 11 + Math.floor(r() * 11),
        h: 5 + Math.floor(r() * 8)
      });
    }

    lianes = [];
    for (let i = 0; i < 7; i++) {
      lianes.push({ x: 14 + i * 44 + Math.floor(r() * 20), len: 16 + Math.floor(r() * 40), ph: r() * 6 });
    }

    // Taillis lointains : cassent la ligne d'horizon du sous-bois.
    taillis = [];
    for (let i = 0; i < 17; i++) {
      taillis.push({
        x: Math.floor(r() * (W + 30)) - 15,
        w: 10 + Math.floor(r() * 20),
        h: 4 + Math.floor(r() * 9),
        ph: r() * 6
      });
    }

    // Brume en train de dériver entre les troncs.
    brumeHaute = [];
    for (let i = 0; i < 38; i++) {
      brumeHaute.push({
        x: r() * W, y: 60 + r() * 54, w: 4 + Math.floor(r() * 15),
        v: 2.5 + r() * 6, ph: r() * 6
      });
    }
    brumeBasse = [];
    for (let i = 0; i < 22; i++) {
      brumeBasse.push({
        x: r() * W, y: 114 + r() * 22, w: 5 + Math.floor(r() * 16),
        v: 4 + r() * 8, ph: r() * 6
      });
    }

    feuilles = [];
    for (let i = 0; i < 26; i++) {
      feuilles.push({
        x: Math.floor(r() * W), y: Math.floor(r() * H),
        v: 5 + r() * 8, amp: 2 + r() * 5, ph: r() * 6,
        grande: r() > 0.68,
        c: [C.trPB, C.mousse, C.trPB, C.brume][Math.floor(r() * 4)]
      });
    }

    lucioles = [];
    for (let i = 0; i < 28; i++) {
      lucioles.push({
        x0: 14 + r() * (W - 28), y0: 44 + r() * 86,
        rx: 5 + r() * 15, ry: 4 + r() * 11,
        a: 0.25 + r() * 0.45, b: 0.4 + r() * 0.6,
        ph: r() * 6.28, pulse: 0.7 + r() * 1.6, grosse: r() > 0.8
      });
    }

    champis = [];
    [[36, 150, 2], [76, 156, 1], [104, 147, 1], [188, 152, 2], [232, 157, 1], [262, 149, 1]]
      .forEach(function (p) {
        champis.push({ x: p[0], y: p[1], e: p[2], ph: r() * 6.28, miroir: r() > 0.5 });
      });

    mottes = [];
    for (let i = 0; i < 44; i++) {
      mottes.push({
        x: Math.floor(r() * W), y: 134 + Math.floor(r() * 23),
        w: 2 + Math.floor(r() * 6), h: 1 + Math.floor(r() * 2)
      });
    }

    touffes = [];
    for (let i = 0; i < 22; i++) {
      touffes.push({ x: Math.floor(r() * W), h: 3 + Math.floor(r() * 6), ph: r() * 6, c: r() > 0.5 ? C.mousse : C.trLB });
    }

    fougeres = [];
    [8, 54, 118, 168, 208, 250, 292, 316].forEach(function (x) {
      fougeres.push({ x: x, y: 161 + Math.floor(r() * 3), h: 10 + Math.floor(r() * 9), ph: r() * 6, c: r() > 0.5 ? C.mousse : C.trL });
    });

    cailloux = [];
    for (let i = 0; i < 12; i++) {
      cailloux.push({ x: Math.floor(r() * W), y: 138 + Math.floor(r() * 20), w: 2 + Math.floor(r() * 4) });
    }
  }

  // Halo en trame : cercles de points, jamais de dégradé lisse ni de disque pâteux.
  function lueur(ctx, cx, cy, R, col, dMax) {
    for (let dy = -R; dy <= R; dy++) {
      const hw = Math.round(Math.sqrt(Math.max(0, R * R - dy * dy)));
      if (hw <= 0) continue;
      const k = Math.abs(dy) / R;
      trame(ctx, cx - hw, cy + dy, hw * 2, 1, col, Math.max(0.04, dMax * (1 - k) * (1 - k)));
    }
  }

  function tronc(ctx, tr) {
    for (let y = tr.top; y < tr.bot; y += tr.pas) {
      const yy = Math.round(y);
      const hh = Math.min(tr.pas, Math.round(tr.bot) - yy);
      if (hh <= 0) break;
      const cx = Math.round(tr.x + (yy - tr.top) * tr.slope);
      const a = Math.round(1.1 * Math.sin(yy * 0.19 + tr.ph) + 0.7 * Math.sin(yy * 0.061 + tr.ph * 1.7));
      const b = Math.round(0.9 * Math.sin(yy * 0.23 + tr.ph * 2.3) + 0.6 * Math.cos(yy * 0.05 + tr.ph));
      const xl = cx + a;
      const w = Math.max(1, tr.w - a + b);
      ctx.fillStyle = tr.col;
      ctx.fillRect(xl, yy, w, hh);
      ctx.fillStyle = tr.bord;
      ctx.fillRect(xl + w - 1, yy, 1, hh);
      if (tr.texture) {
        ctx.fillStyle = C.n1;
        ctx.fillRect(xl, yy, 1, hh);
        if (((yy / tr.pas) | 0) % 3 === 0) {
          ctx.fillStyle = tr.bord;
          ctx.fillRect(xl + Math.max(1, Math.round(w * 0.45)), yy + 1, 1, Math.max(1, hh - 2));
        }
      }
    }
  }

  function branche(ctx, b) {
    for (let i = 0; i < b.len; i++) {
      const x = b.x + b.dir * i;
      const y = Math.round(b.y + i * b.pente + Math.sin(i * 0.06 + b.ph) * 1.6);
      ctx.fillStyle = C.trP;
      ctx.fillRect(x, y, 1, i < b.len * 0.45 ? 2 : 1);
      if (i % 9 === 4) {
        ctx.fillStyle = C.n1;
        ctx.fillRect(x, y - 1, 2, 2);
      }
    }
  }

  // Grappe de feuilles : profil ligne par ligne, jamais un rectangle plein.
  function feuillage(ctx, b, col, bord) {
    const x = Math.round(b.x), y = Math.round(b.y), h = b.h;
    ctx.fillStyle = col;
    for (let j = 0; j < h; j++) {
      const q = (j + 0.7) / h;
      const profil = Math.sin(Math.min(1, q) * Math.PI * 0.92);
      const w2 = Math.max(3, Math.round(b.w * (0.4 + 0.6 * profil)));
      const off = Math.round(Math.sin(j * 0.9 + b.x * 0.31) * 2);
      const x0 = x + off + Math.round((b.w - w2) / 2);
      if (j % 4 === 2 && w2 > 6) {
        // trouée : deux lobes au lieu d'une barre
        const sep = Math.round(w2 * 0.45);
        ctx.fillRect(x0, y + j, sep, 1);
        ctx.fillRect(x0 + sep + 2, y + j, w2 - sep - 2, 1);
      } else {
        ctx.fillRect(x0, y + j, w2, 1);
      }
    }
    // franges basses irrégulières
    const xb = x + Math.round(b.w * 0.2);
    for (let i = 0; i < Math.round(b.w * 0.6); i += 3) {
      ctx.fillRect(xb + i, y + h, 2, (i * 7) % 3 === 0 ? 2 : 1);
    }
    if (bord) {
      ctx.fillStyle = bord;
      ctx.fillRect(x + Math.round(b.w * 0.25), y + 1, Math.max(2, Math.round(b.w * 0.4)), 1);
    }
  }

  // Taillis lointain : petites masses basses qui cassent la ligne d'horizon.
  function taillisDessin(ctx, b, col) {
    const x = Math.round(b.x), y = 130 - b.h;
    ctx.fillStyle = col;
    for (let j = 0; j < b.h; j++) {
      const q = (j + 1) / b.h;
      const w2 = Math.max(2, Math.round(b.w * (0.35 + 0.65 * Math.sqrt(q))));
      const off = Math.round(Math.sin(j * 1.3 + b.ph) * 1.5);
      ctx.fillRect(x + off + Math.round((b.w - w2) / 2), y + j, w2, 1);
    }
  }

  function liane(ctx, v, t) {
    for (let i = 0; i < v.len; i++) {
      const dx = Math.round(Math.sin(t * 0.45 + v.ph + i * 0.1) * (i / v.len) * 4);
      ctx.fillStyle = C.trP;
      ctx.fillRect(Math.round(v.x + dx), i + 24, 1, 1);
      if (i % 7 === 5) {
        ctx.fillStyle = C.trLB;
        ctx.fillRect(Math.round(v.x + dx) + 1, i + 24, 2, 1);
      }
    }
  }

  // Rais de lune : colonnes tramées, jamais en dégradé.
  function rais(ctx, i, t) {
    const baseX = 250 - i * 46;
    const bal = Math.sin(t * 0.24 + i * 1.9) * 5;
    const fade = 0.55 + 0.45 * Math.sin(t * 0.35 + i * 2.1);
    for (let y = 12; y < 114; y += 2) {
      const k = (y - 12) / 102;
      const hw = 1 + Math.round(1 + k * 5);
      const cx = Math.round(baseX + bal - k * 20);
      ctx.globalAlpha = 0.05 + 0.07 * fade * (1 - k);
      trame(ctx, cx - hw, y, hw * 2, 2, C.lune, Math.max(0.08, 0.3 - k * 0.2));
    }
    ctx.globalAlpha = 1;
  }

  function brume(ctx, t, liste, alpha, W) {
    const span = W + 80;
    ctx.fillStyle = C.brume;
    for (const s of liste) {
      const x = Math.round((((s.x + t * s.v) % span) + span) % span - 40);
      const y = Math.round(s.y + Math.sin(t * 0.22 + s.ph) * 3);
      const a = alpha * (0.5 + 0.5 * Math.abs(Math.sin(s.ph * 2.3)));
      ctx.globalAlpha = a;
      ctx.fillRect(x, y, s.w, 1);
      ctx.globalAlpha = a * 0.7;
      ctx.fillRect(x + 2, y + 1, Math.max(1, s.w - 5), 1);
      if (s.w > 12) {
        ctx.globalAlpha = a * 0.45;
        ctx.fillRect(x + 4, y - 1, Math.max(1, s.w - 10), 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  function champignon(ctx, c, t) {
    const respire = 0.7 + 0.3 * Math.sin(t * 1.15 + c.ph);
    const art = c.e > 1 ? CHAMPI_GRAND : CHAMPI_PETIT;
    const h = art.length * c.e;
    const cx = Math.round(c.x + 3 * c.e);
    const cy = Math.round(c.y - h * 0.5);
    lueur(ctx, cx, cy, Math.round((c.e > 1 ? 10 : 7) * respire), C.champi, 0.32 * respire);
    sprite(ctx, art, PAL_CHAMPI, c.x, c.y - h, c.e, c.miroir);
    // flaque de lumière au pied du champignon
    trame(ctx, Math.round(c.x - 5 * c.e), Math.round(c.y + 1), 10 * c.e + 1, 2, C.champi, 0.26 * respire);
  }

  function luciole(ctx, l, t) {
    const x = Math.round(l.x0 + Math.sin(t * l.a + l.ph) * l.rx);
    const y = Math.round(l.y0 + Math.sin(t * l.b + l.ph * 1.7) * l.ry);
    const p = Math.abs(Math.sin(t * l.pulse + l.ph));
    const a = 0.22 + 0.78 * p;
    ctx.globalAlpha = a * 0.45;
    ctx.fillStyle = C.brume;
    ctx.fillRect(x - 1, y, 3, 1);
    ctx.fillRect(x, y - 1, 1, 3);
    ctx.globalAlpha = a;
    ctx.fillStyle = p > 0.72 ? C.lune : C.luciole;
    ctx.fillRect(x, y, 1, 1);
    if (l.grosse && p > 0.55) {
      ctx.globalAlpha = 0.45 * p;
      trame(ctx, x - 3, y - 3, 7, 7, C.luciole, 0.3);
    }
    ctx.globalAlpha = 1;
  }

  function feuille(ctx, f, t, H) {
    const span = H + 26;
    const y = Math.round((((f.y + t * f.v) % span) + span) % span - 13);
    const x = Math.round(f.x + Math.sin(t * 0.85 + f.ph) * f.amp);
    ctx.fillStyle = f.c;
    if (f.grande) {
      ctx.fillRect(x, y, 2, 1);
      ctx.fillRect(x + Math.round(Math.sin(t * 1.6 + f.ph)), y + 1, 1, 1);
    } else {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  function fougere(ctx, f, t) {
    ctx.fillStyle = f.c;
    for (let i = 0; i < f.h; i++) {
      const dx = Math.round(Math.sin(t * 0.5 + f.ph + i * 0.16) * (i / f.h) * 3);
      const x = Math.round(f.x + dx), y = f.y - i;
      ctx.fillRect(x, y, 1, 1);
      if (i > 2 && i % 3 === 0) {
        const larg = Math.max(1, Math.round((f.h - i) * 0.45));
        ctx.fillRect(x - larg, y - 1, larg, 1);
        ctx.fillRect(x + 1, y - 1, larg, 1);
      }
    }
  }

  function sol(ctx, t, W, H) {
    ctx.fillStyle = C.n2;
    ctx.fillRect(0, 130, W, H - 130);
    ctx.fillStyle = C.sol;
    ctx.fillRect(0, 138, W, H - 138);
    // bord de sol irrégulier : sinon la limite est un trait de règle
    ctx.fillStyle = C.n2;
    for (let x = 0; x < W; x += 2) {
      const h = Math.round(1.5 + 1.5 * Math.sin(x * 0.19) + 1.2 * Math.sin(x * 0.061 + 1.3));
      if (h > 0) ctx.fillRect(x, 130 - h, 2, h);
    }
    // buttes de mousse derrière, en trame pour rester sombres
    for (let i = 0; i < 5; i++) {
      const mx = Math.round(14 + i * 64 + 8 * Math.sin(i * 2.1));
      const mw = 24 + ((i * 13) % 22);
      trame(ctx, mx, 132, mw, 3, C.mousse, 0.55);
      trame(ctx, mx + 4, 130, Math.max(4, mw - 9), 2, C.mousse, 0.45);
    }
    ctx.fillStyle = C.mousse;
    for (const m of mottes) ctx.fillRect(m.x, m.y, m.w, m.h);
    for (const g of touffes) {
      ctx.fillStyle = g.c;
      for (let i = 0; i < g.h; i++) {
        const dx = Math.round(Math.sin(t * 0.7 + g.ph + i * 0.55) * (i / g.h) * 2);
        ctx.fillRect(g.x + dx, 131 - i, 1, 1);
      }
    }
    // cailloux
    for (const c of cailloux) {
      ctx.fillStyle = C.n3;
      ctx.fillRect(c.x, c.y, c.w, 2);
      ctx.fillStyle = C.n4;
      ctx.fillRect(c.x + 1, c.y - 1, Math.max(1, c.w - 2), 1);
    }
    // fond du sous-bois assombri par trames (pas de dégradé)
    ctx.globalAlpha = 0.55;
    trame(ctx, 0, 149, W, 2, C.n1, 0.34);
    trame(ctx, 0, 156, W, 3, C.n1, 0.4);
    ctx.globalAlpha = 1;
  }

  function dessiner(t, ctx, W, H) {
    ciel(ctx, W, NUIT, 0, 120);
    ciel(ctx, W, BAS, 120, H);

    // lune en croissant dans une trouée, lueur tramée
    lueur(ctx, 258, 20, 21, C.lune, 0.34);
    for (let dy = -6; dy <= 6; dy++) {
      const demi = Math.round(Math.sqrt(Math.max(0, 1 - (dy / 6.4) * (dy / 6.4))) * 6);
      if (demi > 0) {
        ctx.fillStyle = C.lune;
        ctx.fillRect(258 - demi, 20 + dy, demi * 2, 1);
      }
    }
    // partie à l'ombre : la lune n'est pas un rond plein
    ctx.fillStyle = C.n4;
    for (let dy = -5; dy <= 6; dy++) {
      const demi = Math.round(Math.sqrt(Math.max(0, 1 - (dy / 6.4) * (dy / 6.4))) * 6);
      const k = Math.max(0, Math.round(demi * 0.9 - Math.abs(dy) * 0.35));
      if (k > 0) ctx.fillRect(254 - k, 20 + dy, k, 1);
    }

    dessinerEtoiles(ctx, etoiles, t, C.lune);

    for (const tr of lointains) tronc(ctx, tr);
    for (const b of taillis) taillisDessin(ctx, b, C.n2);
    brume(ctx, t, brumeHaute, 0.13, W);
    for (const tr of moyens) tronc(ctx, tr);
    for (let i = 0; i < 3; i++) rais(ctx, i, t);

    // haut du cadre : branches puis deux couches de feuillage, puis grappes basses
    for (const b of branches) branche(ctx, b);
    for (const b of canopeeFond) feuillage(ctx, b, C.n2, C.n3);
    for (const b of canopeeDevant) feuillage(ctx, b, C.n1, null);
    for (const b of suspensions) feuillage(ctx, b, C.n1, null);
    for (const v of lianes) liane(ctx, v, t);

    sol(ctx, t, W, H);
    for (const c of champis) champignon(ctx, c, t);
    brume(ctx, t, brumeBasse, 0.09, W);
    for (const tr of proches) tronc(ctx, tr);
    for (const f of fougeres) fougere(ctx, f, t);

    for (const l of lucioles) luciole(ctx, l, t);
    for (const f of feuilles) feuille(ctx, f, t, H);

    // bords assombris par bandes franches
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = C.n1;
    ctx.fillRect(0, 0, W, 3);
    ctx.fillRect(0, H - 3, W, 3);
    ctx.globalAlpha = 1;
  }

  window.SCENES["foret"] = { nom: "Forêt de nuit", init: init, dessiner: dessiner, duree: [55, 100] };
})();
