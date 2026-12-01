/* Espace — nébuleuse tramée, étoiles scintillantes, planète à anneau, étoiles filantes. */
(function () {
  const FOND = ["#05060f", "#070a18", "#0a0f22", "#0d132b"];
  let etoiles = [], filantes = [], vaisseau = null, nebuleuse = [];

  function init(W, H) {
    etoiles = champEtoiles(110, W, H, 77123);
    const r = alea(4242);
    nebuleuse = [];
    for (let i = 0; i < 14; i++) {
      nebuleuse.push({
        x: r() * W, y: r() * H * 0.8, rx: 18 + r() * 44, ry: 10 + r() * 22,
        c: r() > 0.42 ? "#2a1d5e" : "#12314d", d: 0.05 + r() * 0.09
      });
    }
    filantes = [];
    vaisseau = { x: -20, y: 0, v: 0, p: 0 };
  }

  function dessinerNebuleuse(ctx) {
    ctx.globalAlpha = 0.75;
    for (const n of nebuleuse) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(n.x, n.y, n.rx, n.ry, 0, 0, Math.PI * 2);
      ctx.clip();
      trame(ctx, Math.floor(n.x - n.rx), Math.floor(n.y - n.ry),
            Math.ceil(n.rx * 2), Math.ceil(n.ry * 2), n.c, n.d);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function planete(ctx, cx, cy, rayon) {
    // halo atmosphérique
    halo(ctx, cx, cy, rayon + 10, "#3d6cff", 5);
    // corps tramé : moitié éclairée / moitié sombre
    for (let y = -rayon; y <= rayon; y++) {
      const demi = Math.round(Math.sqrt(Math.max(0, rayon * rayon - y * y)));
      for (let x = -demi; x <= demi; x++) {
        const lumiere = (x * 0.8 + y * -0.6) / rayon;
        let c;
        if (lumiere > 0.35) c = "#8fa8ff";
        else if (lumiere > -0.05) c = "#5f74d6";
        else if (lumiere > -0.5) c = "#31407f";
        else c = "#1b2450";
        ctx.fillStyle = c;
        ctx.fillRect(cx + x, cy + y, 1, 1);
      }
    }
    // bandes nuageuses
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#b9c8ff";
    for (let i = -2; i <= 2; i++) {
      const y = cy + i * Math.round(rayon / 3.2);
      const demi = Math.round(Math.sqrt(Math.max(0, rayon * rayon - (y - cy) * (y - cy))));
      ctx.fillRect(cx - demi + 2, y, demi * 2 - 4, 1);
    }
    ctx.globalAlpha = 1;
  }

  function anneau(ctx, cx, cy, rayon) {
    ctx.globalAlpha = 0.75;
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const rx = rayon * 1.85, ry = rayon * 0.42;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      ctx.fillStyle = Math.sin(a) > 0 ? "#c9b7ff" : "#8f7fd0";
      ctx.fillRect(Math.round(x), Math.round(y), 2, 1);
    }
    ctx.globalAlpha = 1;
  }

  function dessiner(t, ctx, W, H) {
    ciel(ctx, W, FOND, 0, H);
    dessinerNebuleuse(ctx);
    dessinerEtoiles(ctx, etoiles, t);

    // planète lointaine, petite, sans anneau
    planete(ctx, 62, 34, 13);
    // grande planète à anneau, en bas à droite
    anneau(ctx, 244, 128, 34);
    planete(ctx, 244, 128, 34);
    anneau(ctx, 244, 128, 34);

    // étoiles filantes : une toutes les ~4 s
    const k = Math.floor(t / 4);
    if (filantes.length <= k) {
      const r = alea(1000 + k);
      filantes.push({ x: 40 + r() * 160, y: 8 + r() * 40, t0: t, v: 150 + r() * 90 });
    }
    for (const f of filantes) {
      const age = t - f.t0;
      if (age < 0 || age > 1.1) continue;
      const d = age * f.v;
      for (let i = 0; i < 12; i++) {
        const p = i / 12;
        ctx.globalAlpha = (1 - p) * (1 - age / 1.1);
        ctx.fillStyle = i < 3 ? "#ffffff" : "#9fd0ff";
        ctx.fillRect(Math.round(f.x + d * p), Math.round(f.y + d * p * 0.45), 1, 1);
      }
      ctx.globalAlpha = 1;
    }
    if (filantes.length > 6) filantes.shift();

    // vaisseau qui traverse lentement, avec réacteur clignotant
    const periode = 26, vx = ((t % periode) / periode) * (W + 60) - 30;
    ctx.fillStyle = "#c8d6f0";
    ctx.fillRect(Math.round(vx), 74, 7, 2);
    ctx.fillRect(Math.round(vx) + 2, 72, 3, 2);
    ctx.fillStyle = "#7f8db0";
    ctx.fillRect(Math.round(vx) + 1, 76, 4, 1);
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 18);
    ctx.fillStyle = "#ffb454";
    ctx.fillRect(Math.round(vx) - 2, 74, 2, 2);
    ctx.globalAlpha = 1;
  }

  window.SCENES["espace"] = { nom: "Espace", init: init, dessiner: dessiner, duree: [45, 80] };
})();
