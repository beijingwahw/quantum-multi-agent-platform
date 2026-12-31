import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyBinaryGrsMatrixProductQuantumBound } from '../src/research/binary-grs-matrix-product-quantum-bound.js';
test('GRS quantum compiler rejects non-NSC and withholds an unclosed distance bracket', () => {
  const r = {
    field: { degree: 2, modulus: 0b111 },
    first: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 1 },
    second: { evaluationPoints: [0, 1], multipliers: [1, 1], dimension: 2 },
    definingMatrix: [
      [1, 0],
      [1, 1],
    ],
    maxMinimumSupports: 2,
  };
  // The general product example is not NSC; choose the Eq. (5.1) construction
  // separately for nontrivial exact GRS quantum distance below.
  assert.throws(() => certifyBinaryGrsMatrixProductQuantumBound(r), /not NSC/);
  const mod = {
    ...r,
    definingMatrix: [
      [1, 1],
      [1, 2],
    ],
  };
  const p = certifyBinaryGrsMatrixProductQuantumBound(mod);
  assert.equal(p.status, 'certified-GRS-quantum-distance-lower-bound');
  assert.equal(p.certificate?.exactQuantumDistance, null);
  const zeroLogical = certifyBinaryGrsMatrixProductQuantumBound({
    ...mod,
    second: { ...mod.second, dimension: 1 },
  });
  assert.equal(zeroLogical.status, 'GRS-quantum-code-admission-withheld');
});
