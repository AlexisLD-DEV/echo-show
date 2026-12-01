/* Utilitaires partagés par toutes les scènes pixel art.
 * Contrat d'une scène :
 *   SCENES["identifiant"] = {
 *     nom: "Nom affiché",
 *     duree: [45, 90],            // optionnel : bornes en secondes avant rotation
 *     init(largeur, hauteur),     // optionnel : précalcul, appelé une fois
 *     dessiner(t, ctx, W, H)      // t = secondes depuis l'entrée dans la scène
 *   }
 * Toutes les positions doivent être des entiers : on dessine en 320x160 puis on agrandit x3.
 */

window.SCENES = window.SCENES || {};

/* Générateur pseudo-aléatoire reproductible : une scène ne scintille pas au hasard
 * à chaque image, mais retrouve le même décor à chaque passage. */
function alea(graine) {
  let s = graine >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Dessine un sprite défini par des chaînes de caractères.
 * art = ["..aa..", ".abba.", ...], pal = { a:"#123", b:"#456" }, '.' et ' ' = transparent. */
function sprite(ctx, art, pal, x, y, ech, miroir) {
  ech = ech || 1;
  x = Math.round(x); y = Math.round(y);
  for (let j = 0; j < art.length; j++) {
    const ligne = art[j];
    for (let i = 0; i < ligne.length; i++) {
      const ch = ligne[i];
      if (ch === "." || ch === " ") continue;
      const c = pal[ch];
      if (!c) continue;
      ctx.fillStyle = c;
      const px = miroir ? x + (ligne.length - 1 - i) * ech : x + i * ech;
      ctx.fillRect(px, y + j * ech, ech, ech);
    }
  }
}

/* Bande de ciel : dégradé par paliers, jamais lisse (le lissage tue le pixel art). */
function ciel(ctx, W, couleurs, y0, y1) {
  const n = couleurs.length;
  const h = (y1 - y0) / n;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = couleurs[i];
    ctx.fillRect(0, Math.round(y0 + i * h), W, Math.ceil(h) + 1);
  }
}

/* Trame de Bayer 4x4 : sert à mélanger deux couleurs sans dégradé lisse (dithering). */
const BAYER = [
  [0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]
];
function trame(ctx, x, y, w, h, couleur, densite /* 0..1 */) {
  ctx.fillStyle = couleur;
  // Les coordonnées peuvent être négatives (nébuleuses qui débordent) : le modulo
  // de JavaScript renvoie un reste négatif, d'où un double modulo pour rester dans la matrice.
  for (let j = 0; j < h; j++) {
    const by = ((((y + j) % 4) + 4) % 4);
    for (let i = 0; i < w; i++) {
      const bx = ((((x + i) % 4) + 4) % 4);
      if (BAYER[by][bx] / 16 < densite) ctx.fillRect(x + i, y + j, 1, 1);
    }
  }
}

/* Halo doux par cercles concentriques (pas d'ombre floue : ça bave). */
function halo(ctx, cx, cy, rayon, couleur, etapes) {
  etapes = etapes || 4;
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = couleur;
  for (let i = etapes; i >= 1; i--) {
    const r = Math.round(rayon * (i / etapes));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* Étoiles fixes avec scintillement : renvoie le tableau à réutiliser chaque image. */
function champEtoiles(nb, W, H, graine) {
  const r = alea(graine), etoiles = [];
  for (let i = 0; i < nb; i++) {
    etoiles.push({
      x: Math.floor(r() * W), y: Math.floor(r() * H * 0.85),
      phase: r() * Math.PI * 2, vitesse: 0.6 + r() * 2.2,
      grosse: r() > 0.9
    });
  }
  return etoiles;
}

function dessinerEtoiles(ctx, etoiles, t, teinte) {
  for (const e of etoiles) {
    const v = 0.45 + 0.55 * Math.abs(Math.sin(t * e.vitesse + e.phase));
    ctx.globalAlpha = v;
    ctx.fillStyle = teinte || "#e8f0ff";
    if (e.grosse) {
      ctx.fillRect(e.x, e.y, 2, 2);
    } else {
      ctx.fillRect(e.x, e.y, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}
