/* Donjon — salle voûtée en pierre : torches dont les flammes dansent et projettent
 * un halo orange, arches de pierre, chaînes qui pendent, chauves-souris qui
 * traversent, flaque qui reflète la lumière, poussière en suspension.
 * Style original, 15 teintes, aucune image, aucun réseau. */
(function () {
  // ---------------------------------------------------------------- palette
  const MORTIER = "#241f19";
  const PIERRES = ["#5c5347", "#4f473c", "#57503f", "#484136"];
  const CLAIR = "#6d6455", SOMBRE = "#332c24";
  const VOUSSURE = ["#6a6152", "#585040"];
  const RECOIN = "#0d0b09", NOIR = "#080606", CREUX = "#141110", PASSE = "#1e1a15";
  const FEU = "#ff9b3d", FEU2 = "#ffb257";
  const FLAMME = ["#8f2f0a", "#d9660f", "#ffa72b", "#ffe9a3"];
  const FER = "#3b3733", FER2 = "#5a544c", BOIS = "#4a3524", BOIS2 = "#5e422b";
  const EAU = ["#20383f", "#111d23"], REFLET = ["#e88f36", "#ffc980"], ONDE = "#6ea6b5";
  const AILES = "#251c2c", POUSSIERE = "#e4d3a6";

  const TORCHES = [{ x: 104, p: 0.9 }, { x: 216, p: 3.7 }];
  const BAT_A = ["bb.....bb", "bbb...bbb", ".bbbbbbb.", "..bb.bb.."];
  const BAT_B = ["bb.....bb", ".bb...bb.", "..bbbbb..", "..b...b.."];

  // ---------------------------------------------------------------- état
  let blocs = [], poussieres = [], chauves = [], chaines = [];
  let W0 = 0, H0 = 0, SOL = 132, pret = false;

  function init(W, H) {
    W0 = W; H0 = H;
    SOL = H - 28; // ligne du sol : le mur occupe 0..SOL, le dallage SOL..H
    const r = alea(70707);

    // Appareil de pierre généré une seule fois : le décor ne scintille pas.
    blocs = [];
    let y = 0;
    while (y < SOL) {
      const h = 11 + Math.floor(r() * 3);
      let x = -Math.floor(r() * 18);
      while (x < W) {
        const w = 15 + Math.floor(r() * 13);
        blocs.push({
          x: x, y: y, w: w, h: h,
          teinte: PIERRES[Math.floor(r() * PIERRES.length)],
          tache: r() > 0.84 ? 2 + Math.floor(r() * 4) : -1
        });
        x += w;
      }
      y += h;
    }

    // Poussière en suspension.
    poussieres = [];
    for (let i = 0; i < 46; i++) {
      poussieres.push({
        x: r() * W,
        y: r() * (SOL + 18),
        v: 1.1 + r() * 3.6,
        p: r() * 6.283,
        a: 0.14 + r() * 0.32,
        d: (r() - 0.5) * 3
      });
    }

    // Chauves-souris : traversées régulières, jamais de hasard non seedé.
    chauves = [
      { y: 28, v: 27, p: 0.4, x0: 0 },
      { y: 50, v: -19, p: 2.1, x0: 120 },
      { y: 40, v: 34, p: 4.4, x0: 240 }
    ];

    // Chaînes qui pendent de la voûte.
    chaines = [
      { x: 20, len: 54, p: 0.3 },
      { x: 66, len: 32, p: 1.9 },
      { x: 254, len: 60, p: 3.1 },
      { x: 300, len: 30, p: 4.6 }
    ];

    pret = true;
  }

  // ---------------------------------------------------------------- helpers
  function vacille(t, p) {
    // scintillement de flamme : trois sinusoïdes désaccordées, déterministe
    return Math.sin(t * 9.1 + p) * 0.5 + Math.sin(t * 14.7 + p * 1.7) * 0.3 + Math.sin(t * 3.3 + p) * 0.2;
  }

  function mur(ctx, W) {
    ctx.fillStyle = MORTIER;
    ctx.fillRect(0, 0, W, SOL + 2);
    for (let i = 0; i < blocs.length; i++) {
      const b = blocs[i];
      ctx.fillStyle = b.teinte;
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
      ctx.fillStyle = CLAIR;
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 2, 1);
      ctx.fillStyle = SOMBRE;
      ctx.fillRect(b.x + 1, b.y + b.h - 2, b.w - 2, 1);
      if (b.tache >= 0) {
        ctx.fillStyle = SOMBRE;
        ctx.fillRect(b.x + b.tache, b.y + 4, 2, 1);
      }
    }
    // Voûte : berceau de pierres sombres appareillé en arc (pas d'aplat noir
    // pleine largeur, qui se lit comme une bande de letterbox).
    for (let x = 0; x < W; x++) {
      const e = 9 + Math.round(8 * Math.sin(Math.PI * (x / W)));
      ctx.fillStyle = (Math.floor(x / 9) % 2) ? "#453d33" : "#3b342c";
      ctx.fillRect(x, 3, 1, e - 3);
      if (x % 9 === 0) {
        ctx.fillStyle = "#2a241e";
        ctx.fillRect(x, 3, 1, e - 3);
      }
      ctx.fillStyle = "#4a4136";
      ctx.fillRect(x, e - 1, 1, 1);
    }
    ctx.fillStyle = "#0a0806";
    ctx.fillRect(0, 0, W, 3);
  }

  // Arche / niche : ouverture cintrée, bandeau de voussures et piédroits.
  function voute(ctx, o) {
    const cx = o.cx, r = o.r, ep = o.ep, print = o.print;
    // ouverture (ou fond de niche) : arc en plein cintre + piédroits jusqu'au sol
    for (let dx = -r; dx <= r; dx++) {
      const dy = Math.round(Math.sqrt(Math.max(0, r * r - dx * dx)));
      const haut = print - dy;
      ctx.fillStyle = o.fond;
      ctx.fillRect(cx + dx, haut, 1, SOL - haut);
    }
    if (o.creux) {
      // renfoncement plus sombre : donne la profondeur du passage
      const r2 = r - 7;
      for (let dx = -r2; dx <= r2; dx++) {
        const dy = Math.round(Math.sqrt(Math.max(0, r2 * r2 - dx * dx)));
        const haut = print - dy + 4;
        ctx.fillStyle = o.creux;
        ctx.fillRect(cx + dx, haut, 1, SOL - haut);
      }
      // troisième plan : fond du couloir, presque noir (profondeur)
      const r3 = r - 13;
      if (r3 > 3) {
        for (let dx = -r3; dx <= r3; dx++) {
          const dy = Math.round(Math.sqrt(Math.max(0, r3 * r3 - dx * dx)));
          const haut = print - dy + 7;
          ctx.fillStyle = "#040303";
          ctx.fillRect(cx + dx, haut, 1, SOL - haut);
        }
      }
      // sol du couloir, un peu plus clair que le fond
      ctx.fillStyle = PASSE;
      ctx.fillRect(cx - r + 2, SOL - 5, r * 2 - 4, 5);
      ctx.fillStyle = CREUX;
      ctx.fillRect(cx - r + 2, SOL - 6, r * 2 - 4, 1);
    }
    // bandeau de voussures (au-dessus de l'ouverture) + piédroits
    for (let dx = -(r + ep); dx <= r + ep; dx++) {
      const d = Math.abs(dx), x = cx + dx;
      const yOut = print - Math.round(Math.sqrt(Math.max(0, (r + ep) * (r + ep) - dx * dx)));
      if (d <= r) {
        const yIn = print - Math.round(Math.sqrt(Math.max(0, r * r - dx * dx)));
        ctx.fillStyle = VOUSSURE[Math.abs(Math.floor((dx + r + ep) / 6)) % 2];
        ctx.fillRect(x, yOut, 1, Math.max(1, yIn - yOut));
        ctx.fillStyle = CLAIR;
        ctx.fillRect(x, yOut, 1, 1);
        ctx.fillStyle = SOMBRE;
        ctx.fillRect(x, yIn - 1, 1, 1);
      } else {
        ctx.fillStyle = VOUSSURE[Math.abs(Math.floor(dx / 5)) % 2];
        ctx.fillRect(x, yOut, 1, SOL - yOut);
        ctx.fillStyle = CLAIR;
        ctx.fillRect(x, yOut, 1, 1);
        ctx.fillStyle = SOMBRE;
        ctx.fillRect(x, yOut + 3, 1, 1);
      }
    }
  }

  function sol(ctx, W, H) {
    ctx.fillStyle = "#1a1611";
    ctx.fillRect(0, SOL, W, H - SOL);
    const rangs = [
      { y: SOL, h: 8, w: 22, c: "#332c22", d: 0 },
      { y: SOL + 8, h: 10, w: 30, c: "#2b251d", d: 9 },
      { y: SOL + 18, h: H - SOL - 18, w: 40, c: "#221d17", d: 4 }
    ];
    // ombre portée du mur sur le dallage : détache nettement les deux plans
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "#0d0b08";
    ctx.fillRect(0, SOL, W, 3);
    ctx.globalAlpha = 1;
    for (let i = 0; i < rangs.length; i++) {
      const g = rangs[i];
      for (let x = -g.d; x < W; x += g.w) {
        ctx.fillStyle = g.c;
        ctx.fillRect(x + 1, g.y + 1, g.w - 2, g.h - 1);
        ctx.fillStyle = "#3f3829";
        ctx.fillRect(x + 1, g.y + 1, g.w - 2, 1);
      }
    }
  }

  function chaine(ctx, t, ch) {
    for (let i = 0; i < ch.len; i += 4) {
      const p = i / ch.len;
      const x = Math.round(ch.x + Math.sin(t * 0.7 + ch.p + p * 1.8) * p * 3);
      const y = i;
      ctx.fillStyle = (Math.floor(i / 4) % 2) ? FER : FER2;
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x - 1, y + 2, 3, 1);
      ctx.fillRect(x - 1, y + 1, 1, 1);
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
    ctx.fillStyle = FER2;
    ctx.fillRect(ch.x - 2, 0, 5, 2);
    ctx.fillStyle = FER;
    ctx.fillRect(ch.x - 2, 2, 5, 1);
  }

  function flamme(ctx, t, cx, base, phase) {
    const f = vacille(t, phase);
    for (let l = 0; l < FLAMME.length; l++) {
      const hh = Math.round((11 - l * 2.1) * (1 + 0.12 * f));
      const wBase = 3.6 - l * 0.85;
      ctx.fillStyle = FLAMME[l];
      for (let dy = 0; dy < hh; dy++) {
        const p = dy / Math.max(1, hh - 1);
        const w = Math.round(wBase * (1 - p * p));
        if (w < 1) {
          if (dy > hh - 3 && l > 0) {
            // pointe de flamme d'un seul pixel
            const ox = Math.round(Math.sin(t * 6.4 + dy * 0.55 + phase) * p * 2.2);
            ctx.fillRect(Math.round(cx + ox), Math.round(base - dy), 1, 1);
          }
          continue;
        }
        const ox = Math.round(Math.sin(t * 6.4 + dy * 0.55 + phase) * p * 2.2);
        ctx.fillRect(Math.round(cx + ox - w), Math.round(base - dy), w * 2, 1);
      }
    }
    // braises qui montent
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = "#ffd27a";
    for (let i = 0; i < 4; i++) {
      const ph = ((t * 0.9 + i * 0.27 + phase * 0.1) % 1);
      const ey = Math.round(base - 10 - ph * 20);
      const ex = Math.round(cx + Math.sin(t * 2.3 + i * 2.1 + phase) * (2 + ph * 4));
      if (ph < 0.85) ctx.fillRect(ex, ey, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  function torche(ctx, t, tc) {
    const x = tc.x, fl = vacille(t, tc.p);
    // halo de flamme (cercles concentriques, pas d'ombre floue)
    halo(ctx, x, 74, Math.round(24 + fl * 4), FEU, 5);
    // tache chaude échelonnée sur la pierre
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = FEU;
    ctx.fillRect(x - 19, 54, 38, 36);
    ctx.globalAlpha = 0.17;
    ctx.fillStyle = FEU2;
    ctx.fillRect(x - 11, 60, 22, 26);
    ctx.globalAlpha = 1;
    // support en fer
    ctx.fillStyle = FER;
    ctx.fillRect(x - 2, 96, 4, 7);
    ctx.fillRect(x - 1, 88, 3, 9);
    ctx.fillRect(x - 4, 92, 3, 2);
    ctx.fillStyle = FER2;
    ctx.fillRect(x - 2, 96, 1, 7);
    ctx.fillRect(x - 1, 88, 1, 9);
    // manche en bois
    ctx.fillStyle = BOIS;
    ctx.fillRect(x - 1, 80, 3, 9);
    ctx.fillStyle = BOIS2;
    ctx.fillRect(x - 1, 80, 1, 9);
    // braises au sommet du manche
    ctx.fillStyle = "#ff7a1f";
    ctx.fillRect(x - 1, 79, 3, 1);
    flamme(ctx, t, x, 80, tc.p);
  }

  function flaque(ctx, t, cx, cy, w, h) {
    // corps : ellipse irrégulière, appareillée en bandes horizontales
    for (let dx = -w; dx <= w; dx++) {
      const q = dx / w;
      const irr = 1 + 0.14 * Math.sin(dx * 0.55 + cy * 0.7);
      const hh = Math.round(h * Math.sqrt(Math.max(0, 1 - q * q)) * irr);
      if (hh < 1) continue;
      const haut = cy - hh;
      ctx.fillStyle = EAU[0];
      ctx.fillRect(cx + dx, haut, 1, hh);
      ctx.fillStyle = EAU[1];
      ctx.fillRect(cx + dx, cy, 1, hh);
      // rive claire discontinue (pas un ovale cerclé d'un trait plein)
      if (((dx + w) % 5) < 2) {
        ctx.fillStyle = "#2f5b68";
        ctx.fillRect(cx + dx, haut, 1, 1);
      }
    }
    // reflets des torches : trames verticales qui frémissent
    for (let k = 0; k < 2; k++) {
      const ox = k ? 9 : -3;
      const va = Math.round(Math.sin(t * 1.7 + k * 2.1) * 1.5);
      const hh = Math.min(2 * h - 1, (k ? 2 : 4) + Math.round(2 + 2 * Math.sin(t * 2.6 + k)));
      for (let i = 0; i < hh; i++) {
        const demi = Math.max(1, (k ? 2 : 4) - i);
        ctx.globalAlpha = (k ? 0.4 : 0.62) - i * 0.12;
        ctx.fillStyle = k ? REFLET[0] : REFLET[1];
        ctx.fillRect(Math.round(cx + ox + va - demi), cy - h + i, demi * 2, 1);
      }
      ctx.globalAlpha = 1;
    }
    // ondes concentriques, bornées à l'intérieur de la flaque
    for (let k = 0; k < 2; k++) {
      const ph = ((t * 0.55 + k / 2) % 1);
      const dy = Math.round(-h + ph * h * 2);
      const q = dy / h;
      const dispo = Math.round(w * Math.sqrt(Math.max(0, 1 - q * q))) - 2;
      const demi = Math.round(dispo * Math.sin(Math.PI * ph));
      if (demi < 3) continue;
      ctx.globalAlpha = 0.32 * (1 - ph);
      ctx.fillStyle = ONDE;
      ctx.fillRect(cx - demi, cy + dy, demi * 2, 1);
      ctx.globalAlpha = 1;
    }
  }

  function chauveSouris(ctx, t, c, W) {
    const span = W + 80;
    const x = ((c.x0 + t * c.v) % span + span) % span - 40;
    const y = c.y + Math.sin(t * 2.1 + c.p) * 9 + Math.sin(t * 5.3 + c.p) * 2;
    const art = (Math.sin(t * 11 + c.p) > 0) ? BAT_A : BAT_B;
    // ombre portée légère pour détacher la silhouette du mur
    ctx.globalAlpha = 0.25;
    sprite(ctx, art, { b: "#0b080d" }, x + 1, y + 1, 1, c.v < 0);
    ctx.globalAlpha = 1;
    sprite(ctx, art, { b: AILES }, x, y, 1, c.v < 0);
  }

  // ---------------------------------------------------------------- rendu
  function dessiner(t, ctx, W, H) {
    if (!pret || W0 !== W || H0 !== H) init(W, H);

    // 1. murs de pierre + voûte : couvre 0..SOL sur toute la largeur
    mur(ctx, W);

    // 2. arche centrale (passage) et niches latérales
    voute(ctx, { cx: 44, r: 13, ep: 5, print: 74, fond: "#2d2720", creux: "#191410" });
    voute(ctx, { cx: 276, r: 13, ep: 5, print: 74, fond: "#2d2720", creux: "#191410" });
    voute(ctx, { cx: 160, r: 27, ep: 8, print: 86, fond: "#151110", creux: "#0a0808" });
    // clef de voûte
    ctx.fillStyle = "#7b7263";
    ctx.fillRect(156, 47, 8, 6);
    ctx.fillStyle = "#8d8371";
    ctx.fillRect(157, 48, 6, 1);
    ctx.fillStyle = SOMBRE;
    ctx.fillRect(156, 52, 8, 1);

    // 3. dallage : couvre SOL..H
    sol(ctx, W, H);

    // 4. flaques de lumière des torches sur le dallage
    for (let i = 0; i < TORCHES.length; i++) {
      const tc = TORCHES[i], fl = vacille(t, tc.p);
      // flaque de lumière elliptique, échelonnée : pas de bandes rectilignes
      for (let k = 0; k < 8; k++) {
        const p = k / 7;
        const e = Math.sin(Math.PI * (0.18 + p * 0.72));
        const demi = Math.round((6 + 26 * e) * (1 + 0.07 * fl));
        ctx.globalAlpha = 0.3 * e;
        ctx.fillStyle = p < 0.4 ? "#ff8f2e" : "#e8721f";
        ctx.fillRect(tc.x - demi, SOL + k * 2, demi * 2, 2);
      }
      ctx.globalAlpha = 1;
    }

    // 5. chaînes
    for (let i = 0; i < chaines.length; i++) chaine(ctx, t, chaines[i]);

    // 6. torches
    for (let i = 0; i < TORCHES.length; i++) torche(ctx, t, TORCHES[i]);

    // 7. flaque reflétant la lumière (devant la torche de droite)
    flaque(ctx, t, 218, SOL + 13, 28, 4);

    // 8. chauves-souris
    for (let i = 0; i < chauves.length; i++) chauveSouris(ctx, t, chauves[i], W);

    // 8bis. vignettage par paliers : assombrit les bords, donne de la profondeur
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = "#0a0805";
      const wv = 26 - i * 4;
      ctx.fillRect(0, 0, wv, H);
      ctx.fillRect(W - wv, 0, wv, H);
    }
    ctx.globalAlpha = 1;

    // 9. poussière en suspension
    const plage = SOL + 18;
    for (let i = 0; i < poussieres.length; i++) {
      const p = poussieres[i];
      const y = ((p.y + t * p.v) % plage + plage) % plage;
      const x = ((p.x + Math.sin(t * 0.9 + p.p) * 5 + p.d * t) % W + W) % W;
      ctx.globalAlpha = p.a * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.6 + p.p)));
      ctx.fillStyle = POUSSIERE;
      ctx.fillRect(Math.round(x), Math.round(y), Math.abs(p.d) > 1 ? 2 : 1, 1);
      ctx.globalAlpha = 1;
    }

    // 10. vignettage par aplats (jamais d'ombre floue)
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#08060a";
    ctx.fillRect(0, 0, 5, H);
    ctx.fillRect(W - 5, 0, 5, H);
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, H - 4, W, 4);
    ctx.globalAlpha = 1;
  }

  window.SCENES["donjon"] = { nom: "Donjon", init: init, dessiner: dessiner, duree: [50, 95] };
})();
