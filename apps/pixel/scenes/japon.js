/* Japon — montagnes en silhouette, cerisiers en fleurs, pétales qui tournoient,
   lanterne de papier qui se balance, maison en bois, eau calme et reflets.
   Ambiance crépusculaire paisible. Palette de 16 teintes, tout en bandes/trames. */
(function () {
  "use strict";

  const P = {
    nuit: "#141428",
    indigo: "#22274a",
    brume: "#39406b",
    mauve: "#565083",
    mauveClr: "#77689b",
    roseGris: "#a082a4",
    rose: "#c69aae",
    creme: "#f2cdb8",
    bois: "#6b4a35",
    boisNuit: "#3a2a20",
    toit: "#2a2438",
    petaleClr: "#ffc8dc",
    petale: "#ec93b8",
    petaleSomb: "#b56a92",
    lanterne: "#ffd79a",
    lueur: "#ff9c5a"
  };

  const CIEL = [P.mauve, P.mauveClr, P.roseGris, P.rose, P.creme];
  const EAU = [P.brume, P.indigo, P.nuit];
  const Y_RIVE = 104;   // haut de la rive
  const Y_EAU = 116;    // ligne d'eau
  const SOL = 160;
  const GRAINE = 72831;
  const PIC = 146;      // sommet du volcan

  let etoiles = [];
  let petales = [];
  let flottaison = [];
  let lucioles = [];
  let oiseaux = [];
  let creteLoin = [];
  let cretePres = [];
  let refletCrete = [];
  let arbreGros = [];
  let arbrePetit = [];

  /* ---------- décor fixe ---------- */

  /* Ligne de crête : somme de dents de scie de fréquences différentes.
     Purement déterministe, aucun hasard non seedé. */
  function profil(x, base, amp, o1, o2, o3) {
    const a = Math.abs(Math.sin(x * 0.0121 + o1));
    const b = Math.abs(Math.sin(x * 0.0293 + o2));
    const c = Math.abs(Math.sin(x * 0.0710 + o3));
    const d = 0.5 + 0.5 * Math.sin(x * 0.0035 + o1 * 2);
    return Math.round(base - amp * (0.50 * a + 0.27 * b + 0.13 * c + 0.10 * d));
  }

  /* Nuage de fleurs : points tirés dans une ellipse, teintés selon la hauteur
     (haut = lumière, bas = ombre), puis triés pour que le clair passe devant. */
  const RANG = {};
  RANG[P.petaleSomb] = 0;
  RANG[P.petale] = 1;
  RANG[P.petaleClr] = 2;

  function feuillage(cx, cy, rx, ry, graine, nb) {
    const r = alea(graine);
    const pts = [];
    for (let i = 0; i < nb; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r());
      const x = Math.round(cx + Math.cos(a) * d * rx);
      const y = Math.round(cy + Math.sin(a) * d * ry * 0.86);
      const haut = (cy - y) / ry;
      let c = P.petale;
      if (haut > 0.22) c = P.petaleClr;
      else if (haut < -0.28) c = P.petaleSomb;
      pts.push({ x: x, y: y, c: c, s: r() > 0.35 ? 2 : 1 });
    }
    pts.sort(function (a, b) { return RANG[a.c] - RANG[b.c]; });
    return pts;
  }

  /* Lueur pixel : halo radial tramé (aucun arc lissé, aucune ombre floue).
     La densité décroît du centre vers le bord, seuil sur une matrice de Bayer 4x4. */
  const BAY = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  function lueur(ctx, cx, cy, rayon, couleur, force) {
    cx = Math.round(cx); cy = Math.round(cy);
    const r2 = rayon * rayon;
    ctx.fillStyle = couleur;
    for (let dy = -rayon; dy <= rayon; dy++) {
      for (let dx = -rayon; dx <= rayon; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const d = Math.sqrt(d2) / rayon;
        const dens = force * (1 - d) * (1 - d);
        const seuil = (BAY[(((cy + dy) % 4) + 4) % 4][(((cx + dx) % 4) + 4) % 4] + 0.5) / 16;
        if (dens > seuil) ctx.fillRect(cx + dx, cy + dy, 1, 1);
      }
    }
  }

  function init(W, H) {
    const r = alea(GRAINE);

    etoiles = champEtoiles(34, W, 100, 5150);

    creteLoin = [];
    cretePres = [];
    refletCrete = [];
    for (let x = 0; x < W; x++) {
      /* massif lointain : crêtes dentelées, silhouette claire */
      const lo = profil(x, 100, 32, 0.9, 2.4, 4.7);
      /* colline proche : basse et douce, silhouette sombre */
      const pr = profil(x, Y_RIVE + 4, 20, 4.4, 1.2, 5.9);
      /* volcan central : flancs concaves, sommet net au milieu du cadre */
      const dx = Math.abs(x - PIC);
      const cone = 60 + Math.round(46 * Math.pow(dx / 96, 0.72));
      creteLoin.push(Math.min(lo, cone));
      cretePres.push(pr);
      refletCrete.push(Math.max(1, Math.round((Y_EAU - Math.min(lo, cone)) * 0.12)));
    }

    arbreGros = feuillage(34, 62, 48, 25, 1001, 1000);
    arbrePetit = feuillage(291, 79, 33, 17, 2002, 460);

    petales = [];
    for (let i = 0; i < 54; i++) {
      const tri = r();
      petales.push({
        x: r() * W,
        y0: r() * (H + 10),
        v: 5 + r() * 11,
        amp: 4 + r() * 15,
        f: 0.45 + r() * 1.25,
        ph: r() * 6.283,
        taille: r() > 0.68 ? 2 : 1,
        c: tri > 0.66 ? P.petaleClr : (tri > 0.33 ? P.petale : P.petaleSomb),
        prof: 0.55 + r() * 0.75
      });
    }

    flottaison = [];
    for (let i = 0; i < 10; i++) {
      flottaison.push({
        x: 16 + Math.floor(r() * 288),
        y: Y_EAU + 3 + Math.floor(r() * 36),
        ph: r() * 6.283,
        c: r() > 0.5 ? P.petaleClr : P.petale
      });
    }

    lucioles = [];
    for (let i = 0; i < 16; i++) {
      lucioles.push({
        x: 140 + r() * 130,
        y: 92 + r() * 44,
        vx: (r() - 0.5) * 2.4,
        vy: -1 - r() * 2,
        ph: r() * 6.283
      });
    }

    oiseaux = [
      { x0: 40, y: 40, v: 5.2, ph: 0 },
      { x0: 68, y: 33, v: 4.6, ph: 1.7 },
      { x0: 22, y: 47, v: 5.8, ph: 3.1 }
    ];
  }

  /* ---------- ciel et montagnes ---------- */

  function dessinerCiel(ctx, t, W) {
    ciel(ctx, W, CIEL, 0, Y_RIVE);
    // on casse les frontières de bandes par trame, jamais de dégradé lisse
    for (let i = 1; i < CIEL.length; i++) {
      const yb = Math.round((i * Y_RIVE) / CIEL.length);
      trame(ctx, 0, yb - 2, W, 4, CIEL[i - 1], 0.45);
    }

    dessinerEtoiles(ctx, etoiles, t, P.petaleClr);

    // lune en croissant + lueur tramée
    const mx = 258, my = 27, mr = 8;
    lueur(ctx, mx, my, 15, P.rose, 0.42);
    lueur(ctx, mx, my, 11, P.creme, 0.30);
    ctx.fillStyle = P.creme;
    for (let dy = -mr; dy <= mr; dy++) {
      const demi = Math.round(Math.sqrt(Math.max(0, mr * mr - dy * dy)));
      for (let dx = -demi; dx <= demi; dx++) {
        if (dx * dx + dy * dy > mr * mr) continue;
        const ox = dx - 5, oy = dy + 2;
        if (ox * ox + oy * oy <= (mr - 2) * (mr - 2)) continue;
        ctx.fillRect(mx + dx, my + dy, 1, 1);
      }
    }

    // oiseaux lointains
    for (let i = 0; i < oiseaux.length; i++) {
      const o = oiseaux[i];
      const x = ((o.x0 + t * o.v) % (W + 30)) - 15;
      const y = Math.round(o.y + Math.sin(t * 0.9 + o.ph) * 2);
      const px = Math.round(x);
      const aile = Math.sin(t * 5 + o.ph) > 0;
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = P.nuit;
      if (aile) {
        ctx.fillRect(px, y, 1, 1);
        ctx.fillRect(px + 1, y - 1, 1, 1);
        ctx.fillRect(px + 2, y, 1, 1);
      } else {
        ctx.fillRect(px, y + 1, 1, 1);
        ctx.fillRect(px + 1, y, 1, 1);
        ctx.fillRect(px + 2, y + 1, 1, 1);
      }
      ctx.globalAlpha = 1;
    }
  }

  function dessinerMontagnes(ctx, W) {
    // massif lointain, plus clair (brume)
    ctx.fillStyle = P.brume;
    for (let x = 0; x < W; x++) {
      const y = creteLoin[x];
      ctx.fillRect(x, y, 1, Y_RIVE + 4 - y);
    }

    // frange de brume sur la crête lointaine, plutôt qu'un placage de neige
    for (let x = 0; x < W; x++) {
      const y = creteLoin[x];
      trame(ctx, x, y, 1, 3, P.mauveClr, 0.30);
      trame(ctx, x, y + 3, 1, 3, P.mauveClr, 0.14);
    }
    // calotte claire du sommet, posée sur le cône et non sur les crêtes voisines
    ctx.fillStyle = P.creme;
    for (let x = PIC - 26; x <= PIC + 26; x++) {
      if (x < 0 || x >= W) continue;
      const dx = Math.abs(x - PIC);
      const cone = 60 + Math.round(46 * Math.pow(dx / 96, 0.72));
      if (creteLoin[x] !== cone) continue;
      const ep = Math.min(6, Math.max(1, Math.round(8 - dx * 0.28)));
      ctx.fillRect(x, cone, 1, ep);
      trame(ctx, x, cone + ep, 1, 4, P.creme, 0.30);
    }

    // colline proche, sombre, qui ferme l'horizon
    ctx.fillStyle = P.indigo;
    for (let x = 0; x < W; x++) {
      const y = cretePres[x];
      ctx.fillRect(x, y, 1, Y_RIVE + 6 - y);
    }
    trame(ctx, 0, Y_RIVE - 6, W, 10, P.brume, 0.22);
  }

  /* ---------- rive et eau ---------- */

  function dessinerEau(ctx, t, W, lanX) {
    ciel(ctx, W, EAU, Y_EAU, SOL);

    // reflet des montagnes juste sous la ligne d'eau
    for (let x = 0; x < W; x++) {
      trame(ctx, x, Y_EAU, 1, refletCrete[x], P.indigo, 0.34);
    }
    // ligne d'eau
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = P.creme;
    ctx.fillRect(0, Y_EAU, W, 1);
    ctx.globalAlpha = 1;
    // la clarté du couchant se répand sur les premiers mètres d'eau
    trame(ctx, 0, Y_EAU + 1, W, 4, P.creme, 0.05);

    // rides horizontales lentes
    for (let k = 0; k < 14; k++) {
      const y = Y_EAU + 3 + k * 3;
      if (y > SOL - 2) break;
      const vit = 4 + k * 1.2;
      const larg = 4 + ((k * 5) % 9);
      for (let s = 0; s < 3; s++) {
        const x = ((k * 71 + s * 113 + t * vit) % (W + 60)) - 30;
        ctx.globalAlpha = 0.09 + 0.05 * ((k + s) % 3);
        ctx.fillStyle = (k + s) % 4 === 0 ? P.creme : P.brume;
        ctx.fillRect(Math.round(x), y, larg, 1);
      }
    }
    ctx.globalAlpha = 1;

    // colonne de reflet chaud sous la lanterne
    for (let y = Y_EAU + 1; y < SOL - 1; y++) {
      const prof = (y - Y_EAU) / (SOL - Y_EAU);
      const demi = Math.round(2 + prof * 7 + Math.sin(y * 0.85 + t * 2.1) * 2);
      const cx = lanX + Math.round(Math.sin(y * 0.42 + t * 1.7) * (1 + prof * 4));
      ctx.globalAlpha = 0.30 * (1 - prof * 0.72);
      ctx.fillStyle = prof < 0.28 ? P.lanterne : P.lueur;
      ctx.fillRect(cx - demi, y, demi * 2, 1);
    }
    ctx.globalAlpha = 1;

    // pétales posés sur l'eau
    for (let i = 0; i < flottaison.length; i++) {
      const f = flottaison[i];
      const x = Math.round(f.x + Math.sin(t * 0.35 + f.ph) * 4);
      const y = Math.round(f.y + Math.sin(t * 0.9 + f.ph * 2) * 1);
      ctx.fillStyle = f.c;
      ctx.globalAlpha = 0.85;
      ctx.fillRect(x, y, 2, 1);
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = P.nuit;
      ctx.fillRect(x, y + 1, 3, 1);
      ctx.globalAlpha = 1;
    }
  }

  function dessinerRive(ctx, W) {
    ctx.fillStyle = P.nuit;
    ctx.fillRect(0, Y_RIVE, W, Y_EAU - Y_RIVE);
    ctx.fillStyle = P.indigo;
    ctx.fillRect(0, Y_RIVE, W, 2);
    trame(ctx, 0, Y_RIVE - 3, W, 6, P.brume, 0.3);
    // touffes d'herbe sombres
    for (let x = 4; x < W; x += 7) {
      const y = Y_RIVE + 3 + ((x * 13) % 5);
      ctx.fillStyle = P.indigo;
      ctx.fillRect(x, y, 1, 3);
      ctx.fillRect(x + 2, y, 1, 2);
    }
  }

  /* ---------- maison en bois ---------- */

  function dessinerMaison(ctx, t) {
    const CX = 154;              // centre de la maison
    const x0 = CX - 22, x1 = CX + 22, base = Y_EAU;

    // murs
    ctx.fillStyle = P.bois;
    ctx.fillRect(x0, 100, x1 - x0, base - 100);
    ctx.fillStyle = P.boisNuit;
    for (let y = 103; y < base; y += 4) ctx.fillRect(x0, y, x1 - x0, 1);
    ctx.fillRect(x0, 100, 2, base - 100);
    ctx.fillRect(x1 - 2, 100, 2, base - 100);
    ctx.fillRect(x0, 99, x1 - x0, 2);

    // fenêtre éclairée
    const fx = x0 + 6;
    ctx.fillStyle = P.lanterne;
    ctx.fillRect(fx, 103, 12, 9);
    ctx.fillStyle = P.creme;
    ctx.fillRect(fx + 1, 104, 4, 3);
    ctx.fillStyle = P.boisNuit;
    ctx.fillRect(fx + 5, 103, 1, 9);
    ctx.fillRect(fx, 107, 12, 1);
    ctx.fillRect(fx - 1, 102, 14, 1);
    ctx.fillRect(fx - 1, 112, 14, 1);
    ctx.fillRect(fx - 1, 102, 1, 11);
    ctx.fillRect(fx + 12, 102, 1, 11);

    // porte coulissante
    const dx0 = x0 + 26;
    ctx.fillStyle = P.boisNuit;
    ctx.fillRect(dx0, 104, 13, 12);
    ctx.fillStyle = P.indigo;
    ctx.fillRect(dx0 + 1, 105, 5, 11);
    ctx.fillRect(dx0 + 8, 105, 4, 11);
    ctx.fillStyle = P.bois;
    ctx.fillRect(dx0 + 7, 110, 1, 1);

    // toit à larges avant-toits
    for (let y = 92; y <= 101; y++) {
      const p = (y - 92) / 9;
      const demi = Math.round(16 + p * 14);
      ctx.fillStyle = P.toit;
      ctx.fillRect(CX - demi, y, demi * 2, 1);
    }
    ctx.fillStyle = P.brume;
    ctx.fillRect(CX - 16, 92, 32, 1);
    ctx.fillStyle = P.mauve;
    ctx.fillRect(CX - 14, 93, 28, 1);
    ctx.fillStyle = P.nuit;
    ctx.fillRect(CX - 30, 101, 60, 1);
    trame(ctx, CX - 30, 99, 60, 3, P.boisNuit, 0.35);

    // reflet de la fenêtre sur l'eau
    for (let y = Y_EAU + 1; y < Y_EAU + 9; y++) {
      const prof = (y - Y_EAU) / 9;
      ctx.globalAlpha = 0.22 * (1 - prof);
      ctx.fillStyle = P.lanterne;
      ctx.fillRect(fx - 1 + Math.round(Math.sin(y * 1.3 + t * 1.4) * 2), y, 14, 1);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- lanterne de papier ---------- */

  function positionLanterne(t) {
    const px = 250, py = 79, L = 12;
    const ang = Math.sin(t * 0.55) * 0.30;
    return {
      px: px,
      py: py,
      ang: ang,
      L: L,
      x: Math.round(px + Math.sin(ang) * L),
      y: Math.round(py + Math.cos(ang) * L)
    };
  }

  function dessinerLanterne(ctx, t, lan) {
    // corde
    ctx.fillStyle = P.boisNuit;
    for (let i = 0; i <= lan.L; i++) {
      ctx.fillRect(
        Math.round(lan.px + Math.sin(lan.ang) * i),
        Math.round(lan.py + Math.cos(lan.ang) * i),
        1, 1
      );
    }

    const lx = lan.x;
    const ly = lan.y;
    const battement = 0.86 + 0.14 * Math.sin(t * 2.3);

    // lueur chaude tramée, qui respire doucement
    lueur(ctx, lx, ly + 6, Math.round(27 * battement), P.lueur, 0.75);
    lueur(ctx, lx, ly + 6, Math.round(17 * battement), P.lanterne, 0.72);
    lueur(ctx, lx, ly + 6, Math.round(10 * battement), P.creme, 0.55);

    // chapeau
    ctx.fillStyle = P.boisNuit;
    ctx.fillRect(lx - 4, ly, 9, 2);
    ctx.fillRect(lx - 2, ly - 2, 5, 2);
    // corps
    ctx.fillStyle = P.lanterne;
    ctx.fillRect(lx - 3, ly + 2, 7, 10);
    ctx.fillStyle = P.lueur;
    ctx.fillRect(lx - 3, ly + 2, 2, 10);
    ctx.fillStyle = P.creme;
    ctx.fillRect(lx, ly + 3, 2, 8);
    // nervures
    ctx.fillStyle = P.lueur;
    ctx.fillRect(lx - 3, ly + 5, 7, 1);
    ctx.fillRect(lx - 3, ly + 9, 7, 1);
    // base et pompon
    ctx.fillStyle = P.boisNuit;
    ctx.fillRect(lx - 4, ly + 12, 9, 2);
    ctx.fillRect(lx, ly + 14, 1, 2);
  }

  /* ---------- arbres ---------- */

  function branche(ctx, x0, y0, x1, y1, ep, c) {
    const dx = x1 - x0, dy = y1 - y0;
    const n = Math.max(1, Math.max(Math.abs(dx), Math.abs(dy)));
    ctx.fillStyle = c;
    for (let i = 0; i <= n; i++) {
      const p = i / n;
      const x = Math.round(x0 + dx * p);
      const y = Math.round(y0 + dy * p + Math.sin(p * Math.PI) * 2);
      ctx.fillRect(x, y, ep, ep);
    }
  }

  function dessinerTronc(ctx, xb, yb, yhaut, demi0, demi1, c) {
    for (let y = yb; y >= yhaut; y--) {
      const p = (yb - y) / Math.max(1, yb - yhaut);
      const demi = Math.round(demi0 + (demi1 - demi0) * p);
      ctx.fillStyle = c;
      ctx.fillRect(xb - demi, y, demi * 2, 1);
      if (demi > 1) {
        ctx.fillStyle = P.bois;
        ctx.fillRect(xb - demi, y, 1, 1);
      }
    }
  }

  function dessinerFeuillage(ctx, pts, t, phase) {
    const bal = Math.round(Math.sin(t * 0.45 + phase) * 1);
    let courant = "";
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.c !== courant) {
        ctx.fillStyle = p.c;
        courant = p.c;
      }
      ctx.fillRect(p.x + bal, p.y, p.s, p.s);
    }
  }

  function dessinerCerisiers(ctx, t, H) {
    /* --- cerisier du fond, sur la rive droite --- */
    branche(ctx, 291, 118, 291, 90, 3, P.boisNuit);
    branche(ctx, 291, 100, 266, 88, 2, P.boisNuit);
    branche(ctx, 291, 96, 314, 85, 2, P.boisNuit);
    branche(ctx, 291, 91, 250, 79, 2, P.boisNuit);
    branche(ctx, 289, 94, 279, 78, 1, P.boisNuit);
    dessinerFeuillage(ctx, arbrePetit, t, 1.3);

    /* --- cerisier au premier plan, à gauche --- */
    // talus
    for (let x = 0; x < 78; x++) {
      const q = x / 78;
      const y = Math.round(140 + q * q * 23 + Math.sin(x * 0.21) * 1.5);
      ctx.fillStyle = P.nuit;
      ctx.fillRect(x, y, 1, H - y);
      ctx.fillStyle = P.indigo;
      ctx.fillRect(x, y, 1, 1);
    }
    trame(ctx, 0, 138, 78, 6, P.brume, 0.22);

    // tronc et branches
    dessinerTronc(ctx, 28, 146, 72, 4, 2, P.boisNuit);
    branche(ctx, 29, 96, 6, 76, 2, P.boisNuit);
    branche(ctx, 29, 88, 58, 70, 2, P.boisNuit);
    branche(ctx, 28, 80, 16, 58, 2, P.boisNuit);
    branche(ctx, 30, 104, 50, 88, 2, P.boisNuit);
    dessinerFeuillage(ctx, arbreGros, t, 0.4);

    // roseaux du talus
    for (let i = 0; i < 9; i++) {
      const x = 4 + i * 7;
      const q = x / 78;
      const y = Math.round(140 + q * q * 23);
      const hh = 9 + ((i * 7) % 8);
      for (let j = 0; j < hh; j++) {
        const dx = Math.round(Math.sin(t * 1.1 + i * 0.7 + j * 0.25) * (j / hh) * 2);
        ctx.fillStyle = j > hh - 3 ? P.petaleSomb : P.nuit;
        ctx.fillRect(x + dx, y - j, 1, 1);
      }
    }
  }

  /* ---------- pétales ---------- */

  function dessinerPetales(ctx, t, W, H) {
    const periode = H + 8;
    for (let i = 0; i < petales.length; i++) {
      const p = petales[i];
      const y = ((p.y0 + t * p.v * p.prof) % periode) - 4;
      const brut = p.x + Math.sin(t * p.f + p.ph) * p.amp + t * 2.1 * p.prof;
      const x = ((brut % (W + 8)) + (W + 8)) % (W + 8) - 4;
      const px = Math.round(x);
      const py = Math.round(y);
      const bascule = Math.sin(t * p.f * 1.7 + p.ph);

      ctx.globalAlpha = 0.9;
      ctx.fillStyle = p.c;
      ctx.fillRect(px, py, p.taille, 1);
      if (p.taille > 1) {
        if (bascule > 0) ctx.fillRect(px + 1, py + 1, 1, 1);
        else ctx.fillRect(px, py - 1, 1, 1);
      }
      ctx.globalAlpha = 1;
    }
  }

  function dessinerLucioles(ctx, t) {
    for (let i = 0; i < lucioles.length; i++) {
      const l = lucioles[i];
      const y = l.y + ((t * l.vy) % 60) - 10;
      const x = l.x + Math.sin(t * 0.6 + l.ph) * 7;
      const v = 0.20 + 0.40 * Math.abs(Math.sin(t * 1.6 + l.ph));
      ctx.globalAlpha = v;
      ctx.fillStyle = P.lanterne;
      ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- image ---------- */

  function dessiner(t, ctx, W, H) {
    const lan = positionLanterne(t);

    dessinerCiel(ctx, t, W);
    dessinerMontagnes(ctx, W);
    dessinerRive(ctx, W);
    dessinerEau(ctx, t, W, lan.x);
    dessinerMaison(ctx, t);
    dessinerCerisiers(ctx, t, H);
    dessinerLanterne(ctx, t, lan);
    dessinerLucioles(ctx, t);
    dessinerPetales(ctx, t, W, H);

    // léger vignettage par bandes
    ctx.globalAlpha = 0.20;
    ctx.fillStyle = P.nuit;
    ctx.fillRect(0, 0, W, 4);
    ctx.fillRect(0, H - 3, W, 3);
    ctx.globalAlpha = 1;

    trame(ctx, 0, H - 16, W, 16, P.nuit, 0.10);
  }

  window.SCENES["japon"] = {
    nom: "Japon",
    init: init,
    dessiner: dessiner,
    duree: [55, 95]
  };
})();
