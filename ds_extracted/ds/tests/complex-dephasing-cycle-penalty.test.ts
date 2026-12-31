import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingCyclePenalty } from '../src/research/complex-dephasing-cycle-penalty.js';
import { verifyComplexDephasingCyclePenalty } from '../src/research/complex-dephasing-cycle-penalty-replay.js';
const z = (n: number, d = 1) => ({
  realNumerator: String(n),
  imaginaryNumerator: '0',
  denominator: String(d),
});
test('frustrated triangle yields an exact strict recovery upper bound and independent cycle replay', () => {
  const r = {
    weightedCorrelation: [
      [z(1), z(1, 4), z(-1, 4), z(0)],
      [z(1, 4), z(1), z(1, 4), z(0)],
      [z(-1, 4), z(1, 4), z(1), z(0)],
      [z(0), z(0), z(0), z(1)],
    ],
    edgeDisjointCycles: [[0, 1, 2]],
    maxIntegerBits: 128,
  };
  const p = certifyComplexDephasingCyclePenalty(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.modulusUpperBound, { numerator: '11', denominator: '32' });
  assert.deepEqual(p.certificate.totalCyclePenalty, { numerator: '1', denominator: '48' });
  assert.deepEqual(p.certificate.cycleRefinedUpperBound, { numerator: '31', denominator: '96' });
  assert.equal(
    verifyComplexDephasingCyclePenalty(r, p).status,
    'verified-complex-dephasing-cycle-upper-bound',
  );
  assert.equal(
    verifyComplexDephasingCyclePenalty(r, {
      ...p,
      certificate: { ...p.certificate, totalCyclePenalty: { numerator: '0', denominator: '1' } },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyComplexDephasingCyclePenalty({
      ...r,
      edgeDisjointCycles: [
        [0, 1, 2],
        [2, 1, 0],
      ],
    }).status,
    'dephasing-cycle-invalid-or-overlapping-edge-withheld',
  );
});
