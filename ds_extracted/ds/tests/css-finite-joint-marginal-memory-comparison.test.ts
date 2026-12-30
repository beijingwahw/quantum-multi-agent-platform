import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareCssFiniteJointMarginalMemory } from '../src/research/css-finite-joint-marginal-memory-comparison.js';
const distribution = {
  qubits: 3,
  checks: 2,
  locations: [
    {
      id: 'a',
      denominator: '10',
      outcomes: [
        { data: '000', syndrome: '00', numerator: '9' },
        { data: '100', syndrome: '10', numerator: '1' },
      ],
    },
    {
      id: 'b',
      denominator: '10',
      outcomes: [
        { data: '000', syndrome: '00', numerator: '9' },
        { data: '010', syndrome: '11', numerator: '1' },
      ],
    },
  ],
  maxIntegerBits: 1024,
  maxStates: 100,
  maxTransitions: 1000,
};
const memory = {
  checkRows: ['110', '011'],
  stabilizerRows: [],
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '11', correction: '010' },
    { syndrome: '01', correction: '001' },
  ],
  rounds: 1,
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
const r = {
  distribution,
  memory,
  maxJointReplayWork: 100000,
  maxMemoryReplayTransitions: 10000,
  maxProductAtoms: 100,
};
test('correlated memory negative control preserves exact complete marginals without assuming equal logical failure', () => {
  const p = compareCssFiniteJointMarginalMemory(r);
  assert.equal(p.status, 'compared-exact-finite');
  assert.equal(p.certificate?.exactMarginalsPreserved, true);
  assert.equal(p.certificate?.productAtoms, 16);
  assert.deepEqual(p.certificate?.rounds[0]?.correlatedFailure, {
    numerator: '1',
    denominator: '100',
  });
  assert.notEqual(p.certificate?.rounds[0]?.correlatedMinusProduct.numerator, '0');
  assert.equal(
    compareCssFiniteJointMarginalMemory({ ...r, maxProductAtoms: 15 }).status,
    'product-atom-budget-exhausted',
  );
});
