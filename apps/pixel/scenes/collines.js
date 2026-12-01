/* Collines — plateforme rétro : parallaxe, dino qui saute, tuyaux, oiseaux.
 * Hommage au genre, sprites originaux (pas d'assets Nintendo). */
(function () {
  const CIEL = ["#5c94fc", "#6ba3fd", "#7db2fe", "#8fc1ff"];
  const HERBE = ["#3aa03a", "#2f8a2f"];
  const TERRE = "#8b5a2b", TERRE2 = "#6f4520";
  const LOIN = "#2b6f5e", LOIN2 = "#245c50";

  const DINO_A = [
    ".....oooo...",
    "....oooooo..",
    "..vvvvvvvv..",
    ".vvvvvvvvvv.",
    ".vvwwvvvvvv.",
    ".vvwbvvvvvv.",
    ".vvvvvvvvvv.",
    "..vvvvvvvv..",
    "..vvvv.vvv..",
    "..vvv..vvv..",
    ".vvvv..vvvv.",
    ".vv.....vv..",
  ];
  const DINO_B = [
    ".....oooo...",
    "....oooooo..",
    "..vvvvvvvv..",
    ".vvvvvvvvvv.",
    ".vvwwvvvvvv.",
    ".vvwbvvvvvv.",
    ".vvvvvvvvvv.",
    "..vvvvvvvv..",
    "..vvv..vvv..",
    "..vvv..vvv..",
    "..vvv...vv..",
    "..vvv...vv..",
  ];
  const PAL_DINO = { o: "#ff9d3d", v: "#4ec24e", w: "#ffffff", b: "#101820" };

  let nuages = [], mottes = [], oiseaux = [], graine = 0;

  function init(W, H) {
    const r = alea(20261129);
    graine = 0;
    nuages = [];
    for (let i = 0; i < 5; i++) {
      nuages.push({
        x: r() * W, y: 10 + r() * 46, e: 0.25 + r() * 0.5, n: 2 + Math.floor(r() * 3),
        large: 10 + Math.floor(r() * 14)
      });
    }
    mottes = [];
    for (let i = 0; i < 26; i++) mottes.push({ x: Math.floor(r() * W), y: 138 + Math.floor(r() * 18) });
    oiseaux = [];
    for (let i = 0; i < 3; i++) {
      oiseaux.push({ x: r() * W, y: 18 + r() * 26, v: 2 + r() * 3, p: r() * 6 });
    }
  }

  function nuage(ctx, x, y, large, n) {
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < n; i++) {
      const l = large - i * 2;
      ctx.fillRect(Math.round(x + i * 4), Math.round(y - i * 2), l, 6 + i * 2);
    }
    ctx.fillStyle = "#dbe7ff";
    ctx.fillRect(Math.round(x + 1), Math.round(y + 6), large - 2, 2);
  }

  function dessiner(t, ctx, W, H) {
    ciel(ctx, W, CIEL, 0, 124);

    // soleil + halo
    halo(ctx, 262, 38, 26, "#fff2a8", 4);
    ctx.fillStyle = "#fff2a8";
    ctx.beginPath(); ctx.arc(262, 38, 11, 0, Math.PI * 2); ctx.fill();

    // nuages en parallaxe
    for (const n of nuages) {
      const x = ((n.x - t * n.e * 3) % (W + 60) + W + 60) % (W + 60) - 30;
      nuage(ctx, x, n.y, n.large, n.n);
    }

    // oiseaux
    for (const o of oiseaux) {
      const x = ((o.x + t * o.v) % (W + 40)) - 20;
      const aile = Math.sin(t * 6 + o.p) > 0 ? 1 : -1;
      ctx.fillStyle = "#1d2b3a";
      ctx.fillRect(Math.round(x), Math.round(o.y), 3, 1);
      ctx.fillRect(Math.round(x - 1), Math.round(o.y + aile), 1, 1);
      ctx.fillRect(Math.round(x + 3), Math.round(o.y + aile), 1, 1);
    }

    // montagnes lointaines
    ctx.fillStyle = LOIN2;
    for (let x = 0; x < W; x++) {
      const h = 24 + Math.round(10 * Math.sin((x + 30) * 0.03) + 6 * Math.sin(x * 0.07));
      ctx.fillRect(x, 112 - h, 1, h);
    }
    // plaine lointaine : sans elle, les creux entre les collines laissent voir le ciel
    // le plus clair et ça se lit comme de l'eau.
    ctx.fillStyle = "#5fa84a";
    for (let x = 0; x < W; x++) {
      // la plaine doit monter jusqu'à la base des montagnes (112), sinon le ciel le plus
      // clair reste visible dans les creux et se lit comme une flaque ou de l'eau.
      const h = 15 + Math.round(3 * Math.sin(x * 0.02));
      ctx.fillRect(x, 124 - h, 1, h + 40);
    }
    // collines plus proches
    ctx.fillStyle = LOIN;
    for (let x = 0; x < W; x++) {
      const h = 14 + Math.round(9 * Math.sin((x - 60) * 0.045) + 4 * Math.sin(x * 0.11));
      ctx.fillRect(x, 124 - h, 1, h + 2);
    }

    // sol
    ctx.fillStyle = HERBE[0]; ctx.fillRect(0, 124, W, 36);
    ctx.fillStyle = HERBE[1]; ctx.fillRect(0, 129, W, 31);
    ctx.fillStyle = TERRE; ctx.fillRect(0, 136, W, 24);
    ctx.fillStyle = TERRE2; ctx.fillRect(0, 145, W, 15);
    // bord herbe/terre irregulier, sinon la limite est un trait de regle
    for (let x = 0; x < W; x++) {
      const d = Math.round(2 * Math.abs(Math.sin(x * 0.31) + Math.sin(x * 0.11)));
      ctx.fillStyle = HERBE[1];
      ctx.fillRect(x, 136 - d, 1, d);
    }
    for (const m of mottes) {
      ctx.fillStyle = (m.y % 7 === 0) ? "#a06a34" : TERRE2;
      ctx.fillRect(m.x, m.y, 2, 1);
    }
    // bord d'herbe irrégulier
    ctx.fillStyle = "#57c94f";
    for (let x = 0; x < W; x++) {
      const d = Math.round(1 + 1.6 * Math.abs(Math.sin(x * 0.5)));
      ctx.fillRect(x, 123 - d, 1, d);
    }

    // tuyaux
    [58, 214].forEach((tx, k) => {
      const haut = k ? 104 : 108;
      ctx.fillStyle = "#2f9e2f"; ctx.fillRect(tx, haut, 16, 124 - haut);
      ctx.fillStyle = "#57c94f"; ctx.fillRect(tx + 2, haut, 4, 124 - haut);
      ctx.fillStyle = "#1d6b1d"; ctx.fillRect(tx + 13, haut, 3, 124 - haut);
      ctx.fillStyle = "#2f9e2f"; ctx.fillRect(tx - 2, haut, 20, 8);
      ctx.fillStyle = "#57c94f"; ctx.fillRect(tx, haut + 1, 4, 6);
      ctx.fillStyle = "#1d6b1d"; ctx.fillRect(tx - 2, haut + 7, 20, 1);
    });

    // buissons
    [128, 176, 286].forEach(bx => {
      ctx.fillStyle = "#2f8a2f";
      ctx.fillRect(bx, 117, 14, 7);
      ctx.fillRect(bx + 3, 114, 8, 4);
      ctx.fillStyle = "#3aa03a";
      ctx.fillRect(bx + 2, 118, 5, 3);
      ctx.fillRect(bx + 9, 119, 4, 2);
    });

    // dino : saut périodique avec petit squash avant l'envol
    const cycle = 3.6, ph = t % cycle;
    let saut = 0, frame = DINO_A;
    if (ph > 2.2 && ph < 3.2) {
      const p = (ph - 2.2) / 1.0;
      saut = Math.round(-58 * Math.sin(p * Math.PI));
      frame = p > 0.4 && p < 0.7 ? DINO_B : DINO_A;
    } else if (ph >= 3.2) {
      saut = 0;
    } else {
      frame = (Math.floor(t * 6) % 2) ? DINO_B : DINO_A;
    }
    // ombre au sol
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = "#101820";
    ctx.fillRect(148, 123, 14, 2);
    ctx.globalAlpha = 1;
    sprite(ctx, frame, PAL_DINO, 150, 112 + saut, 1, false);

    // fleurs
    [[96, 126], [190, 127], [262, 126], [40, 127]].forEach(([fx, fy], i) => {
      ctx.fillStyle = (i % 2) ? "#ff6b8b" : "#ffd166";
      ctx.fillRect(fx, fy, 2, 2);
      ctx.fillStyle = "#2f8a2f";
      ctx.fillRect(fx, fy + 2, 1, 2);
    });
  }

  window.SCENES["collines"] = { nom: "Collines", init: init, dessiner: dessiner, duree: [40, 70] };
})();
