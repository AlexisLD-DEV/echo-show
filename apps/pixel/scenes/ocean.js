/* Océan — rais de lumière animés, bulles, méduses qui pulsent, algues, banc de poissons. */
(function () {
  const EAU = ["#2fb6c9", "#1f92b8", "#166fa0", "#0e4f7d", "#083a5e"];
  let bulles = [], meduses = [], algues = [], banc = null, sable = [];

  function init(W, H) {
    const r = alea(90210);
    bulles = [];
    for (let i = 0; i < 34; i++) {
      bulles.push({ x: r() * W, y: r() * H, v: 6 + r() * 14, d: r() * 6, r: r() > 0.8 ? 2 : 1 });
    }
    meduses = [
      { x: 70, y: 54, p: r() * 6, vx: 3.4, e: 1 },
      { x: 236, y: 38, p: r() * 6, vx: -2.6, e: 1 },
      { x: 168, y: 92, p: r() * 6, vx: 1.8, e: 0.75 }
    ];
    algues = [];
    for (let i = 0; i < 16; i++) {
      algues.push({ x: 4 + i * 20 + Math.floor(r() * 8), h: 14 + Math.floor(r() * 26), p: r() * 6, c: r() > 0.5 ? "#1f7a4d" : "#166b42" });
    }
    sable = [];
    for (let i = 0; i < 60; i++) sable.push({ x: Math.floor(r() * W), y: 146 + Math.floor(r() * 14) });
    banc = { x: -30, y: 70, n: 7 };
  }

  function rais(ctx, t, W, H) {
    ctx.globalAlpha = 0.10;
    ctx.fillStyle = "#c9fbff";
    for (let i = 0; i < 6; i++) {
      const base = 20 + i * 56;
      const bal = Math.sin(t * 0.35 + i) * 12;
      ctx.beginPath();
      ctx.moveTo(base + bal, 0);
      ctx.lineTo(base + bal + 16, 0);
      ctx.lineTo(base + bal - 34, H);
      ctx.lineTo(base + bal - 62, H);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function meduse(ctx, m, t) {
    const puls = 1 + 0.16 * Math.sin(t * 2.4 + m.p);
    const x = Math.round(m.x), y = Math.round(m.y);
    const rx = Math.round(9 * m.e * puls), ry = Math.round(6 * m.e * puls);
    ctx.globalAlpha = 0.9;
    // cloche
    for (let dy = -ry; dy <= ry; dy++) {
      const demi = Math.round(Math.sqrt(Math.max(0, 1 - (dy / ry) * (dy / ry))) * rx);
      ctx.fillStyle = dy < 0 ? "#ffd9f2" : "#f79ede";
      ctx.fillRect(x - demi, y + dy, demi * 2, 1);
    }
    // filaments
    ctx.fillStyle = "#f7b8e6";
    for (let f = -2; f <= 2; f++) {
      const ox = Math.round(f * rx * 0.42);
      const len = 7 + Math.round(3 * Math.sin(t * 3 + m.p + f));
      for (let i = 0; i < len; i++) {
        ctx.fillRect(x + ox + Math.round(Math.sin(t * 2.6 + i * 0.7 + f) * 1.6), y + ry + i, 1, 1);
      }
    }
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#ffd9f2";
    ctx.fillRect(x - rx, y - ry - 1, rx * 2, 1);
    ctx.globalAlpha = 1;
  }

  function dessiner(t, ctx, W, H) {
    ciel(ctx, W, EAU, 0, H);
    rais(ctx, t, W, H);

    // sable
    ctx.fillStyle = "#c9a86a";
    ctx.fillRect(0, 150, W, 10);
    ctx.fillStyle = "#b08f52";
    for (const s of sable) ctx.fillRect(s.x, s.y, 2, 1);

    // algues ondulantes
    for (const a of algues) {
      for (let i = 0; i < a.h; i++) {
        const dx = Math.round(Math.sin(t * 1.4 + a.p + i * 0.22) * (i / a.h) * 3);
        ctx.fillStyle = a.c;
        ctx.fillRect(a.x + dx, 150 - i, 2, 1);
      }
    }

    // bulles
    for (const b of bulles) {
      const y = 150 - (((150 - b.y) + t * b.v) % 150);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = "#e6feff";
      ctx.fillRect(Math.round(b.x + Math.sin(t + b.d) * 2), Math.round(y), b.r, b.r);
      ctx.globalAlpha = 1;
    }

    // méduses
    meduses.forEach((m, i) => {
      m.x += m.vx * 0.016;
      if (m.x < 14) m.vx = Math.abs(m.vx);
      if (m.x > W - 14) m.vx = -Math.abs(m.vx);
      m.y += Math.sin(t * 0.8 + i) * 0.06;
      meduse(ctx, m, t);
    });

    // banc de poissons qui traverse
    banc.x += 0.55;
    if (banc.x > W + 40) banc.x = -40;
    for (let i = 0; i < banc.n; i++) {
      const px = Math.round(banc.x - i * 9);
      const py = Math.round(banc.y + Math.sin(t * 2 + i * 0.6) * 4 + (i % 2) * 5);
      ctx.fillStyle = "#ffe08a";
      ctx.fillRect(px, py, 5, 2);
      ctx.fillRect(px + 5, py, 1, 2);
      ctx.fillStyle = "#d9a94a";
      ctx.fillRect(px - 1, py, 1, 2);
      ctx.fillStyle = "#101820";
      ctx.fillRect(px + 3, py, 1, 1);
    }

    // vignettage léger par trames pour donner de la profondeur
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = "#03202f";
    ctx.fillRect(0, 0, W, 6);
    ctx.fillRect(0, H - 4, W, 4);
    ctx.globalAlpha = 1;
  }

  window.SCENES["ocean"] = { nom: "Océan", init: init, dessiner: dessiner, duree: [45, 85] };
})();
