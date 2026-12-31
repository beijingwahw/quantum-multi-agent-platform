import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactLogicalGateRestriction } from '../src/research/exact-logical-gate-restriction.js';
const c = (r: number, i = 0, d = 1) => ({
  realNumerator: r,
  imaginaryNumerator: i,
  denominator: d,
});
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (mask: number, phase = 0) =>
  Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => ((i ^ mask) === j ? (phase ? c(0, 1) : c(1)) : c(0))),
  );
const r = { codeVectors: [basis(4, 0), basis(4, 2)], maxRationalBits: 256, maxWork: 100000 };
test('exact logical X restriction verifies Clifford generator images and a declared global phase', () => {
  const e = certifyExactLogicalGateRestriction({
    ...r,
    physicalUnitary: flip(2, 1),
    intendedLogicalUnitary: [
      [c(0), c(1)],
      [c(1), c(0)],
    ],
  });
  assert.equal(e.status, 'exact-code-preserving-logical-gate');
  if (e.status !== 'exact-code-preserving-logical-gate')
    throw new Error('Expected code preserving gate');
  assert.equal(e.certificate.isLogicalClifford, true);
  assert.deepEqual(e.certificate.intendedMatch, {
    matches: true,
    globalPhase: { realNumerator: '0', imaginaryNumerator: '1', denominator: '1' },
  });
  assert.equal(e.certificate.generatorImages[1]?.image?.zMask, 1);
});
test('rational non-Clifford phase and actual leakage are distinguished exactly', () => {
  const phase = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => (i === j ? (i < 2 ? c(1) : c(3, 4, 5)) : c(0))),
  );
  const e = certifyExactLogicalGateRestriction({ ...r, physicalUnitary: phase });
  assert.equal(e.status, 'exact-code-preserving-logical-gate');
  if (e.status !== 'exact-code-preserving-logical-gate')
    throw new Error('Expected code preserving gate');
  assert.equal(e.certificate.isLogicalClifford, false);
  assert.equal(
    certifyExactLogicalGateRestriction({ ...r, physicalUnitary: flip(1) }).status,
    'physical-gate-leaks-outside-code',
  );
  assert.throws(
    () =>
      certifyExactLogicalGateRestriction({
        ...r,
        physicalUnitary: Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => c(0))),
      }),
    /unitary/,
  );
});
