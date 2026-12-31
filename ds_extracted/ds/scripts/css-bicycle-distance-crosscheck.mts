import assert from 'node:assert/strict';
import { buildTwistedBicycleCode } from '../src/research/twisted-bicycle.js';
import { certifyCssDistance } from '../src/research/css-distance.js';
const p = (x: number, y: number) => ({ x, y });
const useDuality = process.argv.includes('--xz-duality');
const cases = [
  {
    name: 'twisted-146',
    periodA: p(8, -3),
    periodB: p(3, 8),
    f: [p(0, 0), p(1, 0), p(3, 0), p(-2, 3), p(-2, -1), p(1, 2), p(2, -3)],
    g: [p(0, 0), p(0, 1), p(1, 0), p(4, 0), p(3, 3), p(5, 2), p(-4, -3)],
  },
  {
    name: 'twisted-254',
    periodA: p(14, -1),
    periodB: p(1, 9),
    f: [p(0, 0), p(1, 0), p(-3, -2), p(-2, -3), p(5, 1)],
    g: [p(0, 0), p(0, 1), p(1, -1), p(1, -3), p(2, 2), p(-2, -1)],
  },
  {
    name: 'gross-144',
    periodA: p(12, 0),
    periodB: p(0, 6),
    f: [p(0, 0), p(1, 0), p(-1, -3)],
    g: [p(0, 0), p(0, 1), p(3, -1)],
  },
];
for (const c of cases) {
  const b = buildTwistedBicycleCode(c);
  const result = certifyCssDistance({
    qubits: b.n,
    xChecks: b.xChecks,
    zChecks: b.zChecks,
    automorphisms: b.translationGenerators,
    ...(useDuality ? { xzDualityPermutation: b.xzDualityPermutation } : {}),
    maxWeight: 7,
    maxCombinationsPerDirection: 8_000_000,
    maxHalfRecords: 600000,
    upperSearch: { trials: 300, seed: 261240289, maxWork: 100000000 },
  });
  let refined = result;
  if (c.name === 'twisted-254')
    for (const seed of [261240289, 42, 12345]) {
      refined = certifyCssDistance({
        qubits: b.n,
        xChecks: b.xChecks,
        zChecks: b.zChecks,
        automorphisms: b.translationGenerators,
        ...(useDuality ? { xzDualityPermutation: b.xzDualityPermutation } : {}),
        maxWeight: 1,
        maxCombinationsPerDirection: 100,
        maxHalfRecords: 100,
        upperWitnessX: refined.x.witness!,
        upperWitnessZ: refined.z.witness!,
        upperSearch: { trials: 2000, seed, maxWork: 100000000 },
      });
      assert.equal(refined.codeDigest, result.codeDigest);
      if (refined.distanceUpper === 18) break;
    }
  console.log(
    JSON.stringify({
      name: c.name,
      n: b.n,
      k: b.logicalQubits,
      lower: result.distanceLower,
      upper: refined.distanceUpper,
      exact: result.distanceLower === refined.distanceUpper ? result.distanceLower : null,
      codeDigest: result.codeDigest,
      refinedUpperWitnessX: refined.x.witness,
      refinedUpperWitnessZ: refined.z.witness,
      orbits: result.orbitCount,
      verifiedXzDuality: result.verifiedXzDuality !== null,
      x: result.x,
      z: result.z,
    }),
  );
}
