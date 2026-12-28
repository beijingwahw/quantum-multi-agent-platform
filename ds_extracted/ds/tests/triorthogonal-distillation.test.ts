import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTriorthogonalDistillation } from '../src/research/triorthogonal-distillation.js';
const coords = Array.from({ length: 14 }, (_, i) => i + 2);
const bh = [
  ...Array.from({ length: 3 }, (_, j) => coords.map((x) => (x >> (j + 1)) & 1).join('')),
  coords.map((x) => x & 1).join(''),
  coords.map((x) => 1 - (x & 1)).join(''),
];
const rm = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 15 }, (_, j) => (((j + 1) >> i) & 1 ? '1' : '0')).join(''),
).concat(['1'.repeat(15)]);
const input = (rows: string[], numerator: number, denominator: number) => ({
  code: {
    qubits: rows[0]!.length,
    rows,
    maxWeight: 3,
    maxDistanceCombinations: 100000,
    pairingTrials: 0,
    pairingSeed: 1,
    maxPairingWork: 1000,
  },
  inputZError: { numerator, denominator },
  maxStates: 10000,
  maxTransitions: 100000,
});
const val = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
test('ideal 15-to-1 and 14-to-2 postselection match exhaustive independent error patterns exactly', () => {
  for (const rows of [rm, bh]) {
    const n = rows[0]!.length,
      k = rows === rm ? 1 : 2,
      h = rows.length - k;
    const a = evaluateTriorthogonalDistillation(input(rows, 1, 100));
    let accept = 0n,
      any = 0n;
    const logicalMarg = new Array<bigint>(k).fill(0n);
    let joint = 0n;
    for (let mask = 0; mask < 1 << n; mask++) {
      const response = rows.map((row) =>
        [...row].reduce((v, x, i) => v ^ (((mask >>> i) & 1) * Number(x)), 0),
      );
      if (response.slice(0, h).some(Boolean)) continue;
      const w = mask.toString(2).split('1').length - 1,
        prob = 99n ** BigInt(n - w);
      accept += prob;
      const L = response.slice(h);
      if (L.some(Boolean)) any += prob;
      for (let j = 0; j < k; j++) if (L[j]) logicalMarg[j]! += prob;
      if (k === 2 && L.every(Boolean)) joint += prob;
    }
    const eq = (v: { numerator: string; denominator: string }, num: bigint, den: bigint) =>
      assert.equal(BigInt(v.numerator) * den, num * BigInt(v.denominator));
    eq(a.acceptance, accept, 100n ** BigInt(n));
    eq(a.conditionalAnyLogicalError, any, accept);
    a.conditionalLogicalMarginals.forEach((v, i) => eq(v, logicalMarg[i]!, accept));
    if (k === 2) {
      eq(a.conditionalPairs[0]!.jointError, joint, accept);
      assert.ok(val(a.conditionalPairs[0]!.covariance) > 0);
    }
  }
});
test('no input error yields perfect ideal outputs; work exhaustion is fail closed', () => {
  const a = evaluateTriorthogonalDistillation(input(bh, 0, 1));
  assert.equal(val(a.acceptance), 1);
  assert.equal(val(a.conditionalAnyLogicalError), 0);
  assert.equal(val(a.expectedRawPerAcceptedOutput), 7);
  assert.throws(
    () => evaluateTriorthogonalDistillation({ ...input(bh, 1, 100), maxTransitions: 1 }),
    /work budget/,
  );
});
