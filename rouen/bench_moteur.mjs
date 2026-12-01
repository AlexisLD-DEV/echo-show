// Depuis le dépôt : node rouen/bench_moteur.mjs [page.html]
import { readFileSync, readdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const page = new URL('../apps/rouen/index.html', import.meta.url);
const dossier = new URL('tuiles/', page);
const rues = readFileSync(new URL('rues.json', page), 'utf8');
const tuiles = readdirSync(dossier)
  .map(nom => ({ nom, coord: /^t_(\d+)_(\d+)\.json$/.exec(nom) }))
  .filter(t => t.coord)
  .sort((a, b) => a.coord[2] - b.coord[2] || a.coord[1] - b.coord[1])
  .map(({ nom, coord }) => [coord[1] + ',' + coord[2], readFileSync(new URL(nom, dossier), 'utf8')]);

export function chargeMoteur(fichier = page) {
  const script = readFileSync(fichier, 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  const debut = script.indexOf('  taille();\n  majLumiere();');
  if (debut < 0) throw new Error('Point de démarrage du moteur introuvable');
  const lance = new Function('document', 'window', 'location', 'requestAnimationFrame', script
    .slice(0, debut).replace('(function () {', 'return (function () {') + `
    return {
      init(tuiles, rues) { TUILES = tuiles; POLY = rues; },
      cam, demarreSur, avanceCam, construitMonde, dessine,
      majMonde: typeof majMonde === 'function' ? majMonde : null
    };
  }());`);
  return () => {
    const buffers = [];
    const appels = [];
    const lies = new Map();
    const gl = new Proxy({
      ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, TRIANGLES: 4, UNSIGNED_SHORT: 5123,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getAttribLocation: () => 0,
      createBuffer() {
        const buffer = { capacite: 0, allocations: 0, ecritures: 0, donnees: null };
        buffers.push(buffer);
        return buffer;
      },
      bindBuffer(cible, buffer) { lies.set(cible, buffer); },
      bufferData(cible, data) {
        const buffer = lies.get(cible);
        buffer.capacite = typeof data === 'number' ? data : data.byteLength;
        buffer.donnees = typeof data === 'number' ? null : data;
        buffer.allocations++;
        if (buffer.donnees) buffer.ecritures++;
      },
      bufferSubData(cible, offset, data) {
        const buffer = lies.get(cible);
        if (offset !== 0 || data.byteLength > buffer.capacite) throw new Error('Dépassement du tampon WebGL');
        buffer.donnees = data;
        buffer.ecritures++;
      },
      drawElements(...args) { appels.push(args); }
    }, { get: (objet, cle) => objet[cle] ?? (() => {}) });
    const element = {
      getContext: () => gl, width: 960, height: 480,
      addEventListener() {}, classList: { add() {}, remove() {} }
    };
    const moteur = lance({ getElementById: () => element }, { addEventListener() {} },
      { pathname: '/apps/rouen/index.html', search: '' }, () => {});
    moteur.init(Object.fromEntries(tuiles.map(([id, brut]) => [id, JSON.parse(brut)])), JSON.parse(rues).r);
    return {
      ...moteur, buffers, appels,
      get ville() { return lies.get(gl.ARRAY_BUFFER); },
      get indices() { return lies.get(gl.ELEMENT_ARRAY_BUFFER); }
    };
  };
}

export function promenade(creeMoteur) {
  const { cam, demarreSur, avanceCam } = creeMoteur();
  demarreSur('Voie sur Berge Rive Droite', -685.3, -13.9);
  const positions = [{ ...cam }];
  for (let image = 0; positions.length < 30 && image < 30000; image++) {
    avanceCam(1 / 30);
    const precedente = positions.at(-1);
    if (Math.hypot(cam.x - precedente.x, cam.z - precedente.z) > 60) positions.push({ ...cam });
  }
  if (positions.length !== 30) throw new Error('La promenade ne fournit pas 30 positions');
  return positions;
}

export function mesure(creeMoteur, positions) {
  const moteur = creeMoteur();
  return positions.map(({ x, z }) => {
    const debut = performance.now();
    moteur.construitMonde(x, z, 235);
    const ms = performance.now() - debut;
    return { ms, sommets: moteur.ville.donnees.length / 16 };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const creeMoteur = chargeMoteur(process.argv[2]);
  const resultats = mesure(creeMoteur, promenade(creeMoteur));
  let total = 0, maximum = 0, sommets = 0;
  for (const [i, r] of resultats.entries()) {
    console.log(`${String(i + 1).padStart(2)}  ${r.ms.toFixed(3)} ms  ${r.sommets} sommets`);
    total += r.ms;
    maximum = Math.max(maximum, r.ms);
    sommets += r.sommets;
  }
  console.log(`Moyenne ${(total / resultats.length).toFixed(3)} ms, maximum ${maximum.toFixed(3)} ms, ${sommets} sommets cumulés`);
}
