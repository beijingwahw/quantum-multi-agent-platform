import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingCyclePacking } from '../src/research/complex-dephasing-cycle-packing.js';
import { verifyComplexDephasingCyclePacking } from '../src/research/complex-dephasing-cycle-packing-replay.js';
const z = (n: number, d = 1) => ({
  realNumerator: String(n),
  imaginaryNumerator: '0',
  denominator: String(d),
});
test('exact edge-disjoint packing chooses stronger overlapping cycle and adds separate triangle', () => {
  // 8 basis states, strict diagonal dominance ensures PSD. Two triangles
  // share edge 0--1; second triangle has higher edge weights.
  const edges = new Map([
    ['0:1', z(1, 8)],
    ['1:2', z(1, 16)],
    ['0:2', z(-1, 16)],
    ['1:3', z(1, 4)],
    ['0:3', z(-1, 4)],
    ['4:5', z(1, 4)],
    ['5:6', z(1, 4)],
    ['4:6', z(-1, 4)],
  ]);
  const r = {
    weightedCorrelation: Array.from({ length: 8 }, (_, i) =>
      Array.from({ length: 8 }, (_, j) =>
        i === j ? z(1) : (edges.get([Math.min(i, j), Math.max(i, j)].join(':')) ?? z(0)),
      ),
    ),
    maxIntegerBits: 128,
    candidateCycles: [
      [0, 1, 2],
      [0, 1, 3],
      [4, 5, 6],
    ],
    maximumPackingWork: 100,
  };
  const p = certifyComplexDephasingCyclePacking(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.selectedCandidateIndices, [1, 2]);
  assert.equal(
    verifyComplexDephasingCyclePacking(r, p).status,
    'verified-optimal-declared-dephasing-cycle-packing',
  );
  assert.equal(
    verifyComplexDephasingCyclePacking(r, {
      ...p,
      certificate: { ...p.certificate, selectedCandidateIndices: [0, 2] },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyComplexDephasingCyclePacking({ ...r, maximumPackingWork: 1 }).status,
    'dephasing-cycle-packing-work-withheld',
  );
});
