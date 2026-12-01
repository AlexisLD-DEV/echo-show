// Depuis la racine du dépôt : node rouen/verifie_toits.mjs [apps/rouen/index.html]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(process.argv[2] || new URL('../apps/rouen/index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
// Exécuter les mêmes constructeurs que WebGL, sans DOM ni copie de l'algorithme.
const code = js.slice(js.indexOf('  var FACADES'), js.indexOf('  function construitMonde'));
const { empreinte, construitBatiment, BRIQUE } = Function(
  code + '\nreturn { empreinte, construitBatiment, BRIQUE };'
)();

function verifier(nom, points, hauteur, type, area, plat = false) {
  const b = empreinte(points.flat(), hauteur, type);
  assert.ok(b);
  const triangles = [];
  construitBatiment(b, (a, d, e, n, couleur, mur) => {
    const u = d.map((v, k) => v - a[k]), v = e.map((w, k) => w - a[k]);
    const croix = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const norme = Math.hypot(...croix);
    assert.ok(norme > 1e-7, nom + ' : triangle dégénéré');
    assert.ok(Math.abs(Math.hypot(...n)-1) < 1e-7, nom + ' : normale invalide');
    assert.ok(Math.abs(Math.abs(croix.reduce((s, x, i) => s+x*n[i], 0))/norme-1) < 1e-6);
    triangles.push({ a, d, e, n, couleur, mur, surface: Math.abs(croix[1])/2 });
  });
  const toit = triangles.filter(t => !t.mur && t.couleur !== BRIQUE);
  assert.ok(Math.abs(toit.reduce((s,t) => s+t.surface,0)-area) < 1e-5, 'couverture du toit');
  assert.equal(b.pente === 0, plat);
  const angle = Math.atan(b.pente)*180/Math.PI;
  assert.ok(plat || (angle >= 32 && angle <= 38));
  const briques = triangles.filter(t => t.couleur === BRIQUE);
  const nb = briques.length/10;
  assert.ok(plat ? nb === 0 : nb === 2 || nb === 3);
  for (let i=0; i<briques.length; i+=10) {
    const p = briques.slice(i,i+10).flatMap(t => [t.a,t.d,t.e]);
    const axes = [p.map(q => q[0]*b.ux+q[2]*b.uz),p.map(q => q[1]),p.map(q => -q[0]*b.uz+q[2]*b.ux)];
    axes.forEach((v,k) => assert.ok(Math.abs(Math.max(...v)-Math.min(...v)-[0.8,1.4,0.8][k])<1e-6));
  }
  const compte = triangles.length*3;
  assert.ok(compte <= 210, nom + ' : budget du bâtiment type');
  console.log(nom + ' — ' + compte + ' sommets, ' + nb + ' cheminées');
}

const rect = [[0,0],[16,0],[16,8],[0,8],[0,0]];
const tourne = rect.map(([x,z]) => [45+x*0.8-z*0.6,-95+x*0.6+z*0.8]);
verifier('Maison', rect, 11, 0, 128);
verifier('Maison tournée, ordre inverse', tourne.reverse(), 11, 0, 128);
verifier('Maison en L', [[0,0],[16,0],[16,5],[8,5],[8,10],[0,10]], 12, 1, 120);
verifier('Petit faîtage', [[0,0],[5,0],[5,3],[0,3]], 9, 0, 15);
verifier('Garage', rect, 3, 5, 128, true);
verifier('Monument', rect, 28, 3, 128, true);
