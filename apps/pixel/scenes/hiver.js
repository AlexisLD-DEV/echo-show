/* Hiver — aurores boréales qui ondulent dans un ciel étoilé, montagnes enneigées
 * en silhouettes, petit chalet à la fenêtre jaune et sa fumée, pins givrés,
 * neige qui tombe doucement et lac gelé qui renvoie les aurores.
 * Uniquement des bandes, de la trame et des sprites : aucun dégradé lisse.
 *
 * Note de performance : trame() dessine pixel par pixel. L'appeler sur toute la
 * largeur de l'écran coûtait ~3000 fillRect par image (l'Echo Show n'est pas un
 * PC) ; les fonds larges sont donc tramés par bandes de 2 px tous les 4 px, ce
 * qui donne le même rendu pour un quart du travail. */
(function () {
  // 16 teintes : quatre bleus de nuit, cinq verts d'aurore + un violet,
  // deux blancs de neige, un vert de sapin, un bois et deux accents chauds.
  const C = {
    nuit: "#060a1a", ciel1: "#0b1230", ciel2: "#142047", ciel3: "#20315e",
    glace: "#2b4a7d", aur1: "#8affd0", aur2: "#35e8a6", aur3: "#12a37f",
    aur4: "#0a6b57", violet: "#a97cff", neige: "#eef5ff", neigeOm: "#b9cbea",
    sapin: "#0d3b2f", bois: "#4a3626", fenetre: "#ffd24a", braise: "#ff9a3c"
  };
  const CIEL = [C.nuit, C.ciel1, C.ciel1, C.ciel2, C.ciel2, C.ciel3];

  /* Un rideau d'aurore : un ruban ondulant (y = hauteur moyenne, ep = épaisseur)
   * d'où montent des rais verticaux. */
  const RIDEAUX = [
    { y: 20, ep: 6, amp: 3.5, per: 0.024, dep: 0.45, ph: 0.0, seuil: 0.10, viol: true, c: [C.violet, C.aur2, C.aur3] },
    { y: 36, ep: 8, amp: 4.2, per: 0.019, dep: 0.32, ph: 2.4, seuil: 0.04, viol: false, c: [C.aur1, C.aur2, C.aur3] },
    { y: 56, ep: 7, amp: 6.0, per: 0.033, dep: 0.62, ph: 4.2, seuil: 0.46, viol: false, c: [C.aur1, C.aur3, C.aur4] }
  ];

  let HOR = 104, LAC = 56;
  let etoiles = [], flocons = [], loin = null, pres = null, fissures = [], pinsRive = [];
  let bufTop = [], bufFin = [], bufY0 = [], bufRai = [];

  /* Trame horizontale économique : des traits de 2 px tous les 4 px. */
  function bande(ctx, x0, y, w, coul, densite) {
    ctx.fillStyle = coul;
    const pas = densite > 0.6 ? 2 : (densite > 0.3 ? 3 : 4);
    for (let x = x0; x < x0 + w; x += pas) {
      ctx.fillRect(x, y, Math.min(2, x0 + w - x), 1);
    }
  }

  /* Crête de montagne : on empile des pics triangulaires (max), donc la ligne reste
   * continue. Les pics sont répartis sur toute la largeur : avec un tirage purement
   * aléatoire, une aile de l'écran se retrouvait sans sommet et la crête devenait
   * un mur horizontal. */
  function crete(W, nb, graine, hMin, hMax, net) {
    const r = alea(graine);
    const h = new Float32Array(W);
    const pas = W / nb;
    for (let p = 0; p < nb; p++) {
      const cx = (p + 0.5) * pas + (r() - 0.5) * pas * 0.85;
      const som = hMin + r() * (hMax - hMin);
      const larg = 12 + r() * 28;
      for (let x = 0; x < W; x++) {
        const d = Math.abs(x - cx) / larg;
        if (d >= 1) continue;
        const v = som * Math.pow(1 - d, net) * (0.86 + 0.14 * Math.sin(x * 0.55));
        if (v > h[x]) h[x] = v;
      }
    }
    const out = new Int16Array(W);
    for (let x = 0; x < W; x++) {
      const base = 5 + 3 * Math.sin(x * 0.031 + 1) + 2 * Math.sin(x * 0.11 + 0.4);
      out[x] = Math.max(3, Math.round(h[x] + base));
    }
    return out;
  }

  /* Altitude du sol de la berge (rive droite) : le lac occupe la gauche de l'écran.
   * Tracé ondulé, sinon la rive se lit comme une règle posée en travers du cadre. */
  function solY(x, W, H) {
    const x0 = Math.round(W * 0.695), plat = Math.round(H * 0.755);
    if (x < x0) return H;
    const q = Math.min(1, (x - x0) / (W * 0.095));
    const base = H - (H - plat) * Math.pow(q, 0.62);
    const ond = Math.round(1.8 * Math.sin(x * 0.19) + 1.2 * Math.sin(x * 0.53 + 1.7)) * (0.4 + q);
    return Math.round(base + ond);
  }

  function init(W, H) {
    HOR = Math.round(H * 0.65);
    LAC = H - HOR;
    const r = alea(19870104);

    etoiles = champEtoiles(150, W, Math.round(HOR * 0.94), 70707);
    loin = crete(W, 11, 3311, 30, 48, 1.05);
    pres = crete(W, 13, 9911, 9, 24, 0.90);

    bufTop = []; bufFin = []; bufY0 = []; bufRai = [];
    for (let k = 0; k < RIDEAUX.length; k++) {
      bufTop.push(new Int16Array(W));
      bufFin.push(new Int16Array(W));
      bufY0.push(new Int16Array(W));
      bufRai.push(new Int16Array(W));
    }

    flocons = [];
    for (let i = 0; i < 110; i++) {
      flocons.push({
        x: r() * W, y: r() * H, v: 5 + r() * 13, amp: 1 + r() * 5,
        ph: r() * 6.28, taille: r() > 0.86 ? 2 : 1, a: 0.45 + r() * 0.5
      });
    }

    fissures = [];
    for (let i = 0; i < 46; i++) {
      fissures.push({
        x: Math.floor(r() * W), y: HOR + 4 + Math.floor(r() * Math.max(4, LAC - 8)),
        l: 2 + Math.floor(r() * 9), c: r() > 0.55 ? C.glace : C.neigeOm, ph: r() * 6.28
      });
    }

    // petits pins de la rive d'en face, posés sur la ligne d'horizon
    pinsRive = [];
    for (let i = 0; i < 7; i++) {
      pinsRive.push({ x: Math.round(W * (0.03 + i * 0.082) + r() * 8), h: 7 + Math.round(r() * 8) });
    }
  }

  /* ---- aurores : colonnes calculées une fois par image, relues par le reflet ---- */
  function majAurores(t, W) {
    for (let k = 0; k < RIDEAUX.length; k++) {
      const R = RIDEAUX[k];
      const bT = bufTop[k], bF = bufFin[k], bY = bufY0[k], bR = bufRai[k];
      for (let x = 0; x < W; x++) {
        const u = x * R.per + t * R.dep + R.ph;
        const ondu = Math.sin(u) * R.amp +
          Math.sin(u * 2.3 + 1.3) * R.amp * 0.45 +
          Math.sin(u * 0.6 - t * 0.2) * R.amp * 0.35;
        const fen = Math.sin(x * 0.013 + t * 0.18 + R.ph * 1.7);
        const vis = Math.max(0, Math.min(1, (fen - R.seuil) / (1 - R.seuil)));
        const yc = Math.round(R.y + ondu);
        if (vis <= 0.04) {           // nappe absente : longueur nulle, rien à dessiner
          bY[x] = yc; bR[x] = 0; bT[x] = yc; bF[x] = yc - 1;
          continue;
        }
        const ep = Math.max(3, Math.round(R.ep * (0.42 + 0.72 * vis) * (0.92 + 0.14 * Math.sin(u * 1.9 + t * 0.7))));
        const y0 = yc - Math.round(ep * 0.5);
        // rais : hauteur continue d'une colonne à l'autre, sinon la nappe se découpe
        // en marches d'escalier (effet « skyline » très visible sur 320 px de large).
        const grappe = Math.sin(x * 0.105 + t * 2.1 + R.ph) + Math.sin(x * 0.045 - t * 1.3);
        const rai = Math.round(Math.max(0, grappe + 0.15) * 8 * vis);
        bY[x] = y0; bR[x] = rai;
        bT[x] = y0 - rai; bF[x] = y0 + ep;
      }
    }
  }

  function aurores(ctx, t, W) {
    for (let k = 0; k < RIDEAUX.length; k++) {
      const R = RIDEAUX[k], bY = bufY0[k], bR = bufRai[k], bF = bufFin[k];

      // Ruban : les colonnes voisines ont presque toujours la même géométrie, on les
      // regroupe en un rectangle (3 appels par groupe au lieu de 3 par colonne).
      // Le rendu est identique au pixel près, pour un tiers du coût.
      let x = 0;
      while (x < W) {
        const y0 = bY[x], ep = bF[x] - y0;
        if (ep < 3) { x++; continue; }
        let fin = x + 1;
        while (fin < W && bY[fin] === y0 && bF[fin] - bY[fin] === ep) fin++;
        const w = fin - x;
        const b1 = Math.max(1, Math.round(ep * 0.34));
        ctx.fillStyle = R.viol ? C.violet : C.aur4;
        ctx.fillRect(x, y0, w, b1);
        ctx.fillStyle = R.viol ? C.violet : C.aur3;
        ctx.fillRect(x, y0 + b1, w, Math.max(1, ep - b1 - 1));
        ctx.fillStyle = C.aur2;
        ctx.fillRect(x, y0 + ep - 1, w, 1);
        x = fin;
      }

      // Rais montants, regroupés de la même façon
      x = 0;
      while (x < W) {
        const rai = bR[x];
        if (rai <= 1) { x++; continue; }
        const haut = bY[x] - rai;
        let fin = x + 1;
        while (fin < W && bR[fin] === rai && bY[fin] - bR[fin] === haut) fin++;
        ctx.fillStyle = R.viol ? C.aur3 : C.aur4;
        ctx.fillRect(x, haut, fin - x, rai);
        x = fin;
      }

      // éclats du bord bas : une colonne sur quatre
      ctx.fillStyle = C.aur1;
      const ph = Math.floor(t * 3);
      for (let i = 0; i < W; i += 4) {
        const xi = (i + ph) % W;
        if (bF[xi] - bY[xi] >= 3) ctx.fillRect(xi, bF[xi] - 1, 1, 1);
      }

      // halo au-dessus du ruban principal : c'est lui qui fait « rideau »
      if (k === 1) {
        ctx.fillStyle = C.aur4;
        const ph5 = Math.floor(t * 5), ph7 = Math.floor(t * 7);
        for (let i = 0; i < W; i += 2) {
          const xi = (i + ph5) % W;
          if (bF[xi] - bY[xi] >= 3) ctx.fillRect(xi, bY[xi] - 1, 1, 1);
        }
        for (let i = 0; i < W; i += 3) {
          const xi = (i + ph7) % W;
          if (bF[xi] - bY[xi] >= 4) ctx.fillRect(xi, bY[xi] - 2, 1, 1);
        }
      }
    }
  }

  function montagnes(ctx, W, h, baseY, coul, seuil, casse) {
    ctx.fillStyle = coul;
    for (let x = 0; x < W; x++) ctx.fillRect(x, baseY - h[x], 1, h[x] + 2);
    // neige des sommets : épaisseur liée à la hauteur, jamais une bande de largeur fixe
    for (let x = 0; x < W; x++) {
      const hh = h[x];
      if (hh < seuil) continue;
      let ep = Math.min(6, Math.round((hh - seuil) * 0.30) + 1);
      if (casse) {
        if (hh < seuil + 5) continue;   // les crêtes sombres ne sont enneigées qu'en pointe
        ep = 1;
      }
      ctx.fillStyle = C.neigeOm;
      ctx.fillRect(x, baseY - hh, 1, ep);
      ctx.fillStyle = C.neige;
      ctx.fillRect(x, baseY - hh, 1, 1);
    }
    // quelques plaques de neige plus bas sur les pentes (seulement sur les crêtes claires)
    if (!casse) {
      for (let x = 2; x < W; x += 5) {
        if ((x * 13) % 7 > 2) continue;
        ctx.fillStyle = C.neigeOm;
        ctx.fillRect(x, baseY - h[x] + Math.min(9, Math.max(2, h[x] - 2)), 1, 1);
      }
    }
  }

  function pin(ctx, x, baseY, h, clair) {
    const cx = Math.round(x);
    const w = Math.max(4, Math.round(h * 0.46));
    ctx.fillStyle = C.nuit;
    ctx.fillRect(cx - 1, baseY - Math.round(h * 0.14), 2, Math.round(h * 0.16) + 1);
    for (let e = 0; e < 3; e++) {
      const yTop = Math.round(baseY - h + e * h * 0.30);
      const hh = Math.max(3, Math.round(h * 0.34));
      const ww = Math.round(w * (0.40 + 0.32 * e));
      for (let j = 0; j < hh; j++) {
        const demi = Math.max(1, Math.round(ww * (j + 1) / hh));
        ctx.fillStyle = clair ? C.sapin : C.nuit;
        ctx.fillRect(cx - demi, yTop + j, demi * 2, 1);
        if (j < 2) {
          // les grands pins gardent deux rangs de neige, les silhouettes un seul :
          // à 8 px de haut, deux rangs blancs les transformaient en fanions.
          if (j === 0 || clair) {
            ctx.fillStyle = j === 0 ? C.neige : C.neigeOm;
            ctx.fillRect(cx - demi, yTop + j, demi * 2, 1);
          }
        }
      }
    }
  }

  /* Reflet des crêtes : une crête inversée en traits horizontaux discontinus.
   * Dessinée en colonnes, elle donnait un peigne vertical ; c'est le découpage
   * en lignes qui fait lire un reflet sur l'eau. */
  function refletMontagnes(ctx, W) {
    const prof = 14;
    ctx.globalAlpha = 0.4;
    for (let i = 0; i < prof; i++) {
      let run = 0;
      for (let x = 0; x <= W; x++) {
        const on = x < W && Math.round(loin[x] * 0.28) > i;
        if (on) run++;
        else if (run > 0) {
          ctx.fillStyle = i < 5 ? C.ciel2 : C.nuit;
          const coupe = (i % 3 === 2) ? Math.max(1, run - 2 - (x % 5)) : run;
          ctx.fillRect(x - run, HOR + 2 + i, coupe, 1);
          run = 0;
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /* Reflet des aurores : on rejoue la forme du ruban, écrasée vers le bas et
   * cassée par une trame une colonne sur deux. Un vrai miroir ligne par ligne
   * donnait des tirets réguliers qui se lisaient comme du texte sur l'eau. */
  function reflet(ctx, t, W) {
    for (let k = 0; k < 2; k++) {
      const R = RIDEAUX[k], bY = bufY0[k], bF = bufFin[k];
      for (let x = 0; x < W; x++) {
        const ep = bF[x] - bY[x];
        if (ep < 3) continue;
        // nappe haute dans le ciel = reflet loin de la rive
        const d = Math.round((HOR - bY[x]) * 0.28) + 3;
        const y = HOR + d + Math.round(Math.sin(t * 1.4 + x * 0.13 + k) * 2);
        if (y > HOR + LAC - 8) continue;
        const epr = Math.max(2, Math.round(ep * 0.55));
        if ((x * 13 + Math.floor(t * 4)) % 9 < 2) continue;   // trous : l'eau casse le reflet
        ctx.globalAlpha = 0.46 * (1 - d / (LAC * 1.5)) + 0.10;
        if ((x + Math.floor(t * 2)) % 3 !== 0) {
          ctx.fillStyle = R.c[1];
          ctx.fillRect(x, y, 1, epr);
        } else {
          ctx.fillStyle = R.c[2];
          ctx.fillRect(x, y, 1, Math.max(1, epr - 1));
        }
        if ((x * 7 + Math.floor(t * 6)) % 11 === 0) {
          ctx.fillStyle = R.c[0];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  function lac(ctx, t, W, H) {
    const b1 = Math.round(LAC * 0.18), b2 = Math.round(LAC * 0.38);
    ctx.fillStyle = C.ciel2; ctx.fillRect(0, HOR, W, b1 + 1);
    ctx.fillStyle = C.ciel1; ctx.fillRect(0, HOR + b1, W, b2 + 1);
    ctx.fillStyle = C.nuit; ctx.fillRect(0, HOR + b1 + b2, W, H - (HOR + b1 + b2));
    // transitions par bandes : pas de dégradé, mais pas de trait de règle non plus
    bande(ctx, 0, HOR + b1 - 2, W, C.ciel1, 0.5);
    bande(ctx, 0, HOR + b1 - 1, W, C.ciel2, 0.3);
    bande(ctx, 0, HOR + b1 + b2 - 2, W, C.nuit, 0.5);
    bande(ctx, 0, HOR + b1 + b2 - 1, W, C.ciel1, 0.3);
    // liseré de glace sous la rive d'en face
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = C.glace;
    ctx.fillRect(0, HOR, W, 1);
    ctx.globalAlpha = 1;
  }

  function glace(ctx, t) {
    ctx.globalAlpha = 0.5;
    for (const f of fissures) {
      const dx = Math.round(Math.sin(t * 0.5 + f.ph) * 1.5);
      ctx.fillStyle = f.c;
      ctx.fillRect(f.x + dx, f.y, f.l, 1);
    }
    ctx.globalAlpha = 1;
  }

  function berge(ctx, W, H) {
    const x0 = Math.round(W * 0.695);
    for (let x = x0; x < W; x++) {
      const haut = solY(x, W, H);
      if (haut >= H) continue;
      const prof = H - haut;
      // neige pleine puis ombre portée : un tramage sur toute la surface donnait
      // une bouillie de points qui sautait aux yeux.
      ctx.fillStyle = C.neige;
      ctx.fillRect(x, haut, 1, Math.min(2, prof));
      ctx.fillStyle = C.neigeOm;
      ctx.fillRect(x, haut + 2, 1, Math.max(0, prof - 2));
      if (prof > 12 && (x * 5) % 6 < 2) {
        ctx.fillStyle = C.glace;
        ctx.fillRect(x, haut + prof - 2, 1, 1);
      }
      // congères : une ligne souple qui donne du relief à la neige
      const c1 = haut + 3 + Math.round(2.2 * Math.sin(x * 0.13 + 1.2));
      if (c1 < H - 1 && (x * 3) % 4 !== 0) {
        ctx.fillStyle = C.neige;
        ctx.fillRect(x, c1, 1, 1);
      }
      // ombres bleutées du talus : sans elles la neige est un grand aplat blanc
      if (prof > 9) {
        // bruit déterministe : un semis périodique se lisait comme des coutures
        const hb = ((x * 2654435761) >>> 0) % 100;
        const c2 = haut + Math.round(prof * 0.55);
        if (hb < 38) {
          ctx.fillStyle = C.glace;
          ctx.fillRect(x, c2, 1, hb < 12 ? 2 : 1);
        } else if (hb > 88) {
          ctx.fillStyle = C.ciel3;
          ctx.fillRect(x, c2 + 2, 1, 1);
        }
      }
    }
    // cailloux et éclats de glace affleurant la neige
    for (let x = x0 + 3; x < W; x += 11) {
      const haut = solY(x, W, H);
      if (haut < H - 6) {
        ctx.fillStyle = C.glace;
        ctx.fillRect(x, haut + 4, 1, 2);
      }
    }
  }

  function fumee(ctx, x, y, t) {
    const cyc = 40;
    for (let i = 0; i < 12; i++) {
      const p = ((t * 5.5 + i * (cyc / 12)) % cyc) / cyc;
      const yy = y - p * 34;
      const xx = x + Math.sin(p * 4.4 + i) * (1.5 + p * 3) + p * 6;
      // le panache s'élargit et se dissout en montant
      const taille = p < 0.45 ? 1 : (p < 0.8 ? 2 : 3);
      ctx.globalAlpha = 0.9 - 0.6 * p;
      ctx.fillStyle = p < 0.3 ? C.neige : C.neigeOm;
      ctx.fillRect(Math.round(xx), Math.round(yy), taille, taille);
      if (taille > 1 && p > 0.45) {
        ctx.fillStyle = C.glace;
        ctx.fillRect(Math.round(xx) - 1, Math.round(yy) + 1, 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  function chalet(ctx, x, baseY, t) {
    const BW = 22, BH = 14, AY = baseY - BH - 11;   // AY = pointe du toit
    const cx = x + 11;

    // congère devant la façade
    ctx.fillStyle = C.neige;
    ctx.fillRect(x - 5, baseY - 2, BW + 10, 3);
    ctx.fillStyle = C.neigeOm;
    ctx.fillRect(x - 5, baseY + 1, BW + 10, 1);

    // murs en madriers
    ctx.fillStyle = C.bois;
    ctx.fillRect(x, baseY - BH, BW, BH);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = C.nuit;
    for (let j = 3; j < BH; j += 3) ctx.fillRect(x, baseY - BH + j, BW, 1);
    ctx.globalAlpha = 1;
    // pan d'ombre à droite (une bande sur deux, moins coûteux qu'une trame)
    ctx.fillStyle = C.nuit;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x + BW - 6, baseY - BH, 3, BH);
    ctx.fillRect(x + BW - 2, baseY - BH, 2, BH);
    ctx.globalAlpha = 1;

    // porte
    ctx.fillStyle = C.nuit;
    ctx.fillRect(x + 3, baseY - 8, 6, 8);
    ctx.fillStyle = C.bois;
    ctx.fillRect(x + 3, baseY - 8, 1, 8);

    // fenêtre : vacillement doux, jamais aléatoire
    const vit = 0.5 + 0.5 * Math.sin(t * 2.7) * Math.sin(t * 1.1 + 0.6);
    ctx.globalAlpha = 0.16 + 0.12 * vit;
    ctx.fillStyle = C.fenetre;
    ctx.fillRect(x + 8, baseY - 12, 14, 2);          // halo sur la façade
    ctx.fillRect(x + 7, baseY - 1, 15, 2);           // halo sur la neige
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.nuit;
    ctx.fillRect(x + 11, baseY - 11, 9, 7);          // encadrement
    ctx.fillStyle = C.fenetre;
    ctx.fillRect(x + 12, baseY - 10, 7, 5);
    ctx.fillStyle = C.braise;
    ctx.fillRect(x + 13, baseY - 10, 5, 4);
    if (vit > 0.55) {
      ctx.fillStyle = C.neige;
      ctx.fillRect(x + 13, baseY - 9, 2, 1);
    }
    ctx.fillStyle = C.nuit;                          // croisillons
    ctx.fillRect(x + 15, baseY - 10, 1, 5);
    ctx.fillRect(x + 12, baseY - 8, 7, 1);

    // cheminée (dessinée avant le toit : elle émerge de l'arrière)
    ctx.fillStyle = C.bois;
    ctx.fillRect(x + 16, AY - 1, 3, 9);
    ctx.fillStyle = C.nuit;
    ctx.fillRect(x + 17, AY - 1, 1, 7);

    // toit enneigé
    for (let j = 0; j < 11; j++) {
      const demi = 2 + Math.round(j * 1.15);
      ctx.fillStyle = j < 5 ? C.neige : C.neigeOm;
      ctx.fillRect(cx - demi, AY + j, demi * 2 + 1, 1);
    }
    ctx.fillStyle = C.nuit;
    ctx.fillRect(cx - 14, AY + 10, 29, 1);           // ombre de l'avant-toit
    ctx.fillStyle = C.neige;
    ctx.fillRect(x + 15, AY - 2, 5, 1);              // capuchon de neige de la cheminée

    fumee(ctx, x + 17, AY - 3, t);
  }

  function neigeTombe(ctx, t, W, H) {
    for (const f of flocons) {
      const y = ((f.y + t * f.v) % (H + 8)) - 4;
      const x = ((f.x + Math.sin(t * 0.7 + f.ph) * f.amp) % (W + 8) + W + 8) % (W + 8) - 4;
      ctx.globalAlpha = f.a * (0.6 + 0.4 * Math.sin(t * 1.3 + f.ph));
      ctx.fillStyle = C.neige;
      ctx.fillRect(Math.round(x), Math.round(y), f.taille, f.taille);
    }
    ctx.globalAlpha = 1;
  }

  function dessiner(t, ctx, W, H) {
    // ciel de nuit, en bandes franches
    ciel(ctx, W, CIEL, 0, HOR);
    // frontières de bandes légèrement fondues : sinon le ciel se lit en rayures
    const bh = HOR / CIEL.length;
    for (let i = 1; i < CIEL.length; i++) {
      bande(ctx, 0, Math.round(i * bh) - 1, W, CIEL[i - 1], 0.35);
    }
    dessinerEtoiles(ctx, etoiles, t, C.neige);

    // aurores
    majAurores(t, W);
    aurores(ctx, t, W);

    // montagnes : lointaines (bleu ardoise) puis proches (presque noires)
    montagnes(ctx, W, loin, HOR, C.glace, 28, false);
    montagnes(ctx, W, pres, HOR, C.nuit, 14, true);

    // pins de la rive d'en face, en silhouette
    for (const p of pinsRive) pin(ctx, p.x, HOR + 1, p.h, true);

    // lac gelé, reflets, givre, glace
    lac(ctx, t, W, H);
    refletMontagnes(ctx, W);
    reflet(ctx, t, W);
    glace(ctx, t);

    // berge enneigée, chalet, pins
    berge(ctx, W, H);
    const xc = Math.round(W * 0.795);
    chalet(ctx, xc, solY(xc + 11, W, H), t);
    const p1 = Math.round(W * 0.90), p2 = Math.round(W * 0.962);
    pin(ctx, p1, solY(p1, W, H) + 1, Math.round(H * 0.17), true);
    pin(ctx, p2, solY(p2, W, H) + 1, Math.round(H * 0.20), true);

    // neige qui tombe, par-dessus tout
    neigeTombe(ctx, t, W, H);
  }

  window.SCENES["hiver"] = { nom: "Hiver", init: init, dessiner: dessiner, duree: [60, 110] };
})();