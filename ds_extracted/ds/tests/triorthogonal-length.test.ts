import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lowerBoundTriorthogonalLength,
  certifyTriorthogonalMatrix,
} from '../src/research/triorthogonal-length.js';
test('classical redundancy bounds specialize correctly and stronger distance bound cannot be confused with construction', () => {
  const d2 = lowerBoundTriorthogonalLength({
    logicalQubits: 2,
    zDistanceLower: 2,
    maxHammingCandidates: 100,
  });
  assert.equal(d2.redundancyLower, 1);
  assert.equal(d2.newLengthLower, 12);
  assert.equal(d2.combinedLengthLower, 14);
  const d5 = lowerBoundTriorthogonalLength({
    logicalQubits: 8,
    zDistanceLower: 5,
    maxHammingCandidates: 100,
  });
  assert.ok(d5.redundancyLower >= 7);
  assert.ok(d5.newLengthLower >= 50);
  const t = lowerBoundTriorthogonalLength({
    logicalQubits: 4096,
    zDistanceLower: 3,
    maxHammingCandidates: 1,
  });
  assert.equal(t.necessaryHammingPass, false);
});
const rm = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 15 }, (_, j) => (((j + 1) >> i) & 1 ? '1' : '0')).join(''),
).concat(['1'.repeat(15)]);
const request = {
  qubits: 15,
  rows: rm,
  maxWeight: 4,
  maxDistanceCombinations: 100000,
  pairingTrials: 32,
  pairingSeed: 42,
  maxPairingWork: 1000000,
};
test('15-qubit triorthogonal Reed-Muller verifies exact Z distance three and rational pairing lower bound', () => {
  const c = certifyTriorthogonalMatrix(request);
  assert.equal(c.logicalQubits, 1);
  assert.equal(c.independentEvenChecks, 4);
  assert.equal(c.distanceZ.exactDistance, 3);
  assert.equal(c.combinedVerifiedLengthLower, 15);
  assert.ok(c.pairing.validSpecializations > 0);
  assert.ok(c.pairing.genericSigmaLower > 0);
  const exhausted = certifyTriorthogonalMatrix({
    ...request,
    maxDistanceCombinations: 1,
    pairingTrials: 0,
  });
  assert.equal(exhausted.distanceZ.exactDistance, null);
  assert.equal(exhausted.distanceZ.lowerBound, 1);
  assert.equal(exhausted.lengthBound, null);
});
test('reject pair/triple violations and distance-one matrix cannot receive theorem bound', () => {
  assert.throws(
    () => certifyTriorthogonalMatrix({ ...request, qubits: 3, rows: ['110', '101'], maxWeight: 3 }),
    /pair/,
  );
  // pair intersections even, triple overlap odd
  assert.throws(
    () =>
      certifyTriorthogonalMatrix({
        ...request,
        qubits: 7,
        rows: ['1111000', '1100110', '1010101'],
        maxWeight: 3,
      }),
    /triple/,
  );
  const c = certifyTriorthogonalMatrix({
    ...request,
    qubits: 1,
    rows: ['1'],
    maxWeight: 1,
    pairingTrials: 0,
  });
  assert.equal(c.distanceZ.exactDistance, 1);
  assert.equal(c.lengthBound, null);
});

test('14-to-2 Bravyi-Haah punctured affine-space construction saturates older length bound', () => {
  const coords = Array.from({ length: 14 }, (_, i) => i + 2);
  const rows = [
    ...Array.from({ length: 3 }, (_, j) => coords.map((x) => (x >> (j + 1)) & 1).join('')),
    coords.map((x) => x & 1).join(''),
    coords.map((x) => 1 - (x & 1)).join(''),
  ];
  const a = certifyTriorthogonalMatrix({ ...request, qubits: 14, rows });
  assert.equal(a.logicalQubits, 2);
  assert.equal(a.independentEvenChecks, 3);
  assert.equal(a.distanceZ.exactDistance, 2);
  assert.equal(a.combinedVerifiedLengthLower, 14);
  assert.ok(a.pairing.genericSigmaLower >= 1);
});
