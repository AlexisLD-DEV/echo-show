// Avatar du robot — transposition fidele du shader de thinky (Unite 01, Chambre de pensee).
// Le visage est une matrice 20x20 ; chaque cellule calcule une intensite a partir des
// memes formules que le shader d'origine (yeux, sourcils, bouche, balayage, clignement).

var ROBOT = (function () {
  "use strict";

  var COLS = 20, PX = 4;                    // 20 cellules, 4 px par cellule
  var NIVEAU = 30;                          // images par seconde, largement suffisant

  // emotion de thinky -> forme du visage (shapeParEmotion) + couleur de la LED (emotionPalette)
  var PAR_ETAT = {
    travail:      { forme: 3, led: "#FFB07A" },   // recherche : balayage concentre
    fini:         { forme: 4, led: "#FFE9C9" },   // veille    : arches + sourire
    attend_agent: { forme: 2, led: "#FFC46B" },   // question  : un oeil leve, sourcil
    pret:         { forme: 0, led: "#FFD98A" },   // constat   : neutre
    erreur:       { forme: 5, led: "#FF9E5E" },   // hypothese : hesitant
    inactif:      { forme: 1, led: "#8892A0" }    // note      : paupieres basses
  };

  function sm(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }
  function eye(p, cx, cy, rx, ry) {
    var dx = (p.x - cx) / rx, dy = (p.y - cy) / ry;
    return 1 - sm(0.90, 1.08, Math.sqrt(dx * dx + dy * dy));
  }
  function rc(p, cx, cy, hx, hy) {
    var dx = Math.abs(p.x - cx) - hx, dy = Math.abs(p.y - cy) - hy;
    return 1 - sm(-0.12, 0.12, Math.max(dx, dy));
  }
  function st(p, ax, ay, bx, by, w) {
    var dx = bx - ax, dy = by - ay;
    var d2 = dx * dx + dy * dy || 1;
    var t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy) / d2));
    var ex = p.x - ax - dx * t, ey = p.y - ay - dy * t;
    return 1 - sm(w - 0.10, w + 0.10, Math.sqrt(ex * ex + ey * ey));
  }

  // les huit visages du shader, a l'identique
  function intensite(forme, p, eyeP, t) {
    var bouche = rc(p, 10, 5.5, 2.5, 0.65);
    var calme = eye(eyeP, 5.5, 12.5, 2.3, 2.6) + eye(eyeP, 14.5, 12.5, 2.3, 2.6);
    var v, demi, so, scan, arches, sourire;

    switch (forme) {
      case 0:  // neutral
        return calme + bouche * 0.65;

      case 1:  // sleep : paupieres mi-closes qui respirent
        demi = 1.35 + 0.18 * Math.sin(t * 1.2);
        return (eye(eyeP, 5.5, 12.5, 2.4, demi) +
                eye(eyeP, 14.5, 12.5, 2.4, demi + 0.12 * Math.sin(t * 0.83))) *
               (0.76 + 0.08 * Math.sin(t * 1.1)) + bouche * 0.28;

      case 2:  // curious : un oeil rond, l'autre grand ouvert, sourcil interroge
        v = eye(eyeP, 5.5, 12, 2.2, 2.0) + eye(eyeP, 14.5, 12.5, 2.5, 3.3);
        v += st(p, 12, 17.5, 17, 18.5, 0.6) + eye(p, 10.5, 5.5, 1.1, 1.4) * 0.7;
        return v;

      case 3:  // focus : yeux en tirets, un balayage lumineux les traverse
        so = (p.x - (3 + 14 * (0.5 + 0.5 * Math.sin(t * 1.8)))) / 1.6;
        scan = 0.67 + 0.33 * Math.exp(-so * so);
        v = (rc(eyeP, 5.5, 12, 2.5, 1.0) + rc(eyeP, 14.5, 12, 2.5, 1.0)) * scan;
        v += st(p, 3.5, 16.5, 7.5, 15.5, 0.55) * 0.65 +
             st(p, 12.5, 15.5, 16.5, 16.5, 0.55) * 0.65 + bouche * 0.6;
        return v;

      case 4:  // happy : yeux en arches et sourire
        arches = st(eyeP, 3, 12, 5.5, 14.5, 0.8) + st(eyeP, 5.5, 14.5, 8, 12, 0.8) +
                 st(eyeP, 12, 12, 14.5, 14.5, 0.8) + st(eyeP, 14.5, 14.5, 17, 12, 0.8);
        sourire = st(p, 7, 6.5, 9, 4.5, 0.6) + st(p, 9, 4.5, 11, 4.5, 0.6) +
                  st(p, 11, 4.5, 13, 6.5, 0.6);
        return Math.min(1, arches) + Math.min(1, sourire) * 0.75;

      case 5:  // hesitant : un oeil rond qui tremble, l'autre en tiret
        v = (eye(eyeP, 5.5, 12.5, 2.2, 2.5) + rc(eyeP, 14.5, 12.5, 2.5, 1.0)) *
            (0.72 + 0.20 * Math.sin(t * 4 + p.x * 0.9));
        v += st(p, 7, 5.5, 12, 6.5, 0.6) * (0.6 + 0.18 * Math.sin(t * 3));
        return v;

      case 6:  // determined : sourcils fronces, bouche ferme
        v = rc(eyeP, 5.5, 12, 2.5, 1.5) + rc(eyeP, 14.5, 12, 2.5, 1.5);
        v += st(p, 3, 17, 8, 15, 0.7) + st(p, 12, 15, 17, 17, 0.7) + rc(p, 10, 5.5, 3.5, 0.7);
        return v;

      case 7:  // speaking : barres audio facon egaliseur
        var h = 0.55 + 1.3 * (1.2 * (0.5 + 0.5 * Math.sin(Math.floor(p.x / 2) * 1.9 + t * 11)));
        return calme + rc(p, 10, 5.5, 4.5, h) * (p.x % 2 >= 0.9 ? 1 : 0);
    }
    return 0;
  }

  var avatars = [], boucle = null, dernier = 0;

  function anime(ts) {
    var t = ts / 1000;
    if (ts - dernier < 1000 / NIVEAU) { requestAnimationFrame(anime); return; }
    dernier = ts;

    for (var i = 0; i < avatars.length; i++) {
      var a = avatars[i];
      if (!a.cv.parentNode) { avatars.splice(i--, 1); continue; }
      dessine(a, t);
    }
    requestAnimationFrame(anime);
  }

  function dessine(a, t) {
    var ctx = a.ctx, led = a.led, forme = a.forme;
    ctx.clearRect(0, 0, COLS * PX, COLS * PX);

    // clignement : paupieres qui tombent puis remontent, toutes les ~4 s
    var cycle = (t + a.phase) % 4.2;
    var ferme = cycle < 0.16 ? Math.sin(cycle / 0.16 * Math.PI) : 0;

    // regard : derive lente
    var gx = Math.sin(t * 0.42 + a.phase) * 0.9;
    var gy = Math.sin(t * 0.31 + a.phase * 1.7) * 0.5;

    ctx.fillStyle = led;
    for (var row = 0; row < COLS; row++) {
      for (var col = 0; col < COLS; col++) {
        var p = { x: col + 0.5, y: COLS - row - 0.5 };
        var eyeP = { x: p.x - 14 * Math.sin(gx * 0.017), y: p.y - 14 * Math.sin(gy * 0.017) };
        var v = intensite(forme, p, eyeP, t);

        // paupiere : n'agit que sur la bande des yeux (y entre 9 et 16)
        if (ferme > 0.01 && p.y > 9 && p.y < 16) {
          var bord = 0.32 + 3.8 * ferme;
          var ouverture = 1 - sm(bord - 0.28, bord + 0.28, Math.abs(eyeP.y - 12.5));
          var clos = (rc(eyeP, 5.5, 12.5, 2.5, 0.35) + rc(eyeP, 14.5, 12.5, 2.5, 0.35)) * 0.48;
          var k = sm(0, 0.28, ferme);
          v = (clos + v * ouverture) * k + v * (1 - k);
        }
        if (v <= 0.08) { continue; }
        ctx.globalAlpha = Math.min(1, Math.pow(Math.min(1, v), 1.35));
        ctx.beginPath();
        ctx.arc(col * PX + PX / 2, row * PX + PX / 2, PX * 0.40, 0, 6.2832);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // cube de verre : trois faces + glyphes qui defilent, en SVG (aucune ressource externe)
  var GLYPHES = "\u30a2\u30ab\u30b5\u30bf\u30ca\u30cf\u30de\u30e4\u30e9\u30ef\u30f3";
  function cube() {
    var g = "", i;
    for (i = 0; i < 10; i++) {
      g += '<text class="glyphe" x="' + (10 + (i % 5) * 12.5) + '" y="' +
           (30 + Math.floor(i / 5) * 30 + (i % 3) * 5) + '">' +
           GLYPHES.charAt(i % GLYPHES.length) + "</text>";
    }
    return '<svg class="cube" viewBox="0 0 100 100" aria-hidden="true">' +
      '<polygon class="dessus" points="4,22 72,13 96,22 28,31"/>' +
      '<polygon class="cote" points="72,13 96,22 96,80 72,88"/>' +
      '<polygon class="avant" points="4,22 72,13 72,88 4,96"/>' + g + "</svg>";
  }

  function creer(etat) {
    var cfg = PAR_ETAT[etat] || PAR_ETAT.pret;
    var boite = document.createElement("div");
    boite.className = "av";
    boite.innerHTML = cube();

    var cv = document.createElement("canvas");
    cv.className = "led";
    cv.width = COLS * PX;
    cv.height = COLS * PX;
    boite.appendChild(cv);

    var a = {
      cv: cv, ctx: cv.getContext("2d"), forme: cfg.forme, led: cfg.led,
      phase: Math.random() * 6.28
    };
    avatars.push(a);
    dessine(a, performance.now() / 1000);
    if (!boucle) { boucle = true; requestAnimationFrame(anime); }
    return boite;
  }

  return { creer: creer, intensite: intensite };
}());


