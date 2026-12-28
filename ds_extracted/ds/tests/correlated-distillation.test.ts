import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateCorrelatedDistillation,
  type CorrelatedDistillationRequest,
} from '../src/research/correlated-distillation.js';
const coords = Array.from({ length: 14 }, (_, i) => i + 2);
const rows = [
  ...Array.from({ length: 3 }, (_, j) => coords.map((x) => (x >> (j + 1)) & 1).join('')),
  coords.map((x) => x & 1).join(''),
  coords.map((x) => 1 - (x & 1)).join(''),
];
const code = {
  qubits: 14,
  rows,
  maxWeight: 2,
  maxDistanceCombinations: 10000,
  pairingTrials: 0,
  pairingSeed: 1,
  maxPairingWork: 1000,
};
const val = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
function fixed(pos: number) {
  return { id: 'fixed' + pos, positions: [pos], outcomes: [{ mask: '0', weight: '1' }] };
}
// First two positions are affine labels 2 and 3: identical even syndrome,
// different logical response; the double error is accepted and nontrivial.
const others = Array.from({ length: 12 }, (_, i) => fixed(i + 2));
const correlated: CorrelatedDistillationRequest = {
  code,
  groups: [
    {
      id: 'pair',
      positions: [0, 1],
      outcomes: [
        { mask: '00', weight: '99' },
        { mask: '11', weight: '1' },
      ],
    },
    ...others,
  ],
  maxStates: 10000,
  maxTransitions: 100000,
};
test('identical single-input marginals can differ by 98x conditional output risk', () => {
  const a = evaluateCorrelatedDistillation(correlated);
  const independent = {
    ...correlated,
    groups: [0, 1]
      .map((i) => ({
        id: 'one' + i,
        positions: [i],
        outcomes: [
          { mask: '0', weight: '99' },
          { mask: '1', weight: '1' },
        ],
      }))
      .concat(others),
  };
  const b = evaluateCorrelatedDistillation(independent);
  assert.equal(val(a.acceptance), 1);
  assert.equal(val(a.conditionalAnyLogicalError), 0.01);
  assert.equal(val(b.conditionalAnyLogicalError), 1 / 9802);
  assert.ok(val(a.conditionalAnyLogicalError) / val(b.conditionalAnyLogicalError) > 98);
});
test('disjoint complete grouping and exact categorical weights are hard evidence requirements', () => {
  assert.throws(
    () => evaluateCorrelatedDistillation({ ...correlated, groups: correlated.groups.slice(0, -1) }),
    /omits/,
  );
  assert.throws(
    () =>
      evaluateCorrelatedDistillation({ ...correlated, groups: [...correlated.groups, fixed(1)] }),
    /partition/,
  );
  assert.throws(
    () => evaluateCorrelatedDistillation({ ...correlated, maxTransitions: 1 }),
    /work exceeded/,
  );
});

import { evaluateTriorthogonalDistillation } from '../src/research/triorthogonal-distillation.js';
test('singleton groups reproduce the independent distillation reference at six exact rates', () => {
  for (const a of [0, 1, 2, 7, 10, 25]) {
    const q = 100;
    const c = evaluateCorrelatedDistillation({
      ...correlated,
      groups: Array.from({ length: 14 }, (_, i) => ({
        id: 'single-' + i,
        positions: [i],
        outcomes: [
          { mask: '0', weight: String(q - a) },
          { mask: '1', weight: String(a) },
        ],
      })),
    });
    const d = evaluateTriorthogonalDistillation({
      code,
      inputZError: { numerator: a, denominator: q },
      maxStates: 10000,
      maxTransitions: 100000,
    });
    assert.deepEqual(c.acceptance, d.acceptance);
    assert.deepEqual(c.conditionalAnyLogicalError, d.conditionalAnyLogicalError);
    assert.deepEqual(c.acceptedLogicalDistribution, d.acceptedLogicalDistribution);
  }
});
