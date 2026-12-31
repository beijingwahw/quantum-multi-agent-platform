import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingCompleteCyclePacking } from '../src/research/complex-dephasing-complete-cycle-packing.js';
import { verifyComplexDephasingCompleteCyclePacking } from '../src/research/complex-dephasing-complete-cycle-packing-replay.js';
const z = (n: number, d = 1) => ({
  realNumerator: String(n),
  imaginaryNumerator: '0',
  denominator: String(d),
});
test('complete diamond graph census includes both triangles and their quadrilateral', () => {
  const r = {
    weightedCorrelation: [
      [z(1), z(1, 8), z(-1, 8), z(-1, 4)],
      [z(1, 8), z(1), z(1, 8), z(1, 4)],
      [z(-1, 8), z(1, 8), z(1), z(0)],
      [z(-1, 4), z(1, 4), z(0), z(1)],
    ],
    maxIntegerBits: 128,
    maximumPackingWork: 100,
    maximumSimpleCycles: 10,
    maximumTraversalWork: 1000,
  };
  const p = certifyComplexDephasingCompleteCyclePacking(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.cycles, [
    [0, 1, 2],
    [0, 1, 3],
    [0, 2, 1, 3],
  ]);
  assert.equal(
    verifyComplexDephasingCompleteCyclePacking(r, p).status,
    'verified-optimal-complete-dephasing-cycle-packing',
  );
  assert.equal(
    verifyComplexDephasingCompleteCyclePacking(r, {
      ...p,
      certificate: { ...p.certificate, cycles: p.certificate.cycles.slice(1) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyComplexDephasingCompleteCyclePacking({ ...r, maximumSimpleCycles: 2 }).status,
    'complete-dephasing-cycle-census-withheld',
  );
});
