// node rouen/verifie_moteur.mjs [page-avant.html]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chargeMoteur, promenade } from './bench_moteur.mjs';

const creeMoteur = chargeMoteur();
const positions = promenade(creeMoteur);
const reference = process.argv[2] && chargeMoteur(process.argv[2]);

function empreinte(data) {
  return createHash('sha256').update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).digest('hex');
}

function verifieCarreaux(data) {
  for (let i = 0; i < data.length; i += 48) {
    if (data[i + 11] !== 5 || data[i + 27] !== 5 || data[i + 43] !== 5) continue;
    for (const axe of [0, 2]) {
      const a = data[i + axe], b = data[i + axe + 16], c = data[i + axe + 32];
      assert.equal(Math.max(a, b, c) - Math.min(a, b, c), 40, 'Carreau du sol');
    }
  }
}

function releve(moteur, positions, vue) {
  let capacite = 0, allocations = 0;
  const images = positions.map((position, i) => {
    Object.assign(moteur.cam, position, { vue, fige: 1 });
    if (moteur.majMonde) moteur.majMonde();
    else moteur.construitMonde(moteur.cam.x, moteur.cam.z, vue ? 330 : 235);
    const ville = moteur.ville;
    if (moteur.majMonde) {
      assert.ok(ville.capacite >= capacite, 'La capacité du VBO est conservée');
      assert.equal(ville.allocations - allocations, Number(ville.capacite > capacite), 'Allocation du VBO uniquement en cas de croissance');
      ({ capacite, allocations } = ville);
    }
    const sommets = ville.donnees;
    verifieCarreaux(sommets);
    moteur.appels.length = 0;
    moteur.dessine(1234 + i * 16);
    return {
      sommets: sommets.length / 16,
      geometrie: empreinte(sommets),
      indices: empreinte(moteur.indices.donnees),
      appels: [...moteur.appels]
    };
  });
  return images;
}

for (const vue of [0, 1]) {
  const moteur = creeMoteur();
  const images = releve(moteur, positions, vue);
  if (reference) {
    const avant = releve(reference(), positions, vue);
    images.forEach((image, i) => assert.deepEqual(image, avant[i], `Vue ${vue}, position ${i + 1}`));
  }
  const n = images.reduce((total, image) => total + image.sommets, 0);
  assert.equal(moteur.buffers.length, 3, 'Ciel, ville, indices');
  assert.equal(moteur.indices.allocations, 1, 'Allocation unique du tampon des indices');
  const ecritures = moteur.ville.ecritures;
  moteur.cam.x += 1;
  moteur.majMonde();
  assert.equal(moteur.ville.ecritures, ecritures, 'Un mètre ne déclenche aucune reconstruction');
  moteur.cam.vue = 1 - vue;
  moteur.majMonde();
  assert.equal(moteur.ville.ecritures, ecritures + 1, 'Le changement de rayon reconstruit la zone');
  moteur.cam.x += 61;
  moteur.majMonde();
  assert.equal(moteur.ville.ecritures, ecritures + 2, 'Un déplacement de plus de 60 m reconstruit la zone');
  console.log(`${vue ? 'Vue aérienne' : 'Promenade'} · ${images.length} positions, ${n} sommets${reference ? ', géométrie et indices identiques octet pour octet' : ''}`);
}
