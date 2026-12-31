import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCssFiniteJointRoundOrder } from '../src/research/css-finite-joint-round-order-exhaustive.js';
const hidden = {
  qubits: 3,
  checks: 2,
  locations: [
    {
      id: 'hidden-first-site',
      denominator: '1',
      outcomes: [{ data: '100', syndrome: '10', numerator: '1' }],
    },
  ],
  maxIntegerBits: 1024,
  maxStates: 100,
  maxTransitions: 1000,
};
const visible = {
  ...hidden,
  locations: [
    {
      id: 'visible-second-site',
      denominator: '1',
      outcomes: [{ data: '010', syndrome: '00', numerator: '1' }],
    },
  ],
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
  rounds: 2,
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
const r = {
  laws: [hidden, visible],
  memory,
  maxJointReplayWork: 10000,
  maxDistributionEvaluations: 2,
  maxTotalJointReplayReservation: 20000,
  maxMemoryReplayTransitions: 10000,
  maxOrderEvaluations: 2,
  maxTotalMemoryReplayReservation: 20000,
  failureCriterion: 'terminal-marginal' as const,
};
test('bounded complete chronological permutation optimizer finds the exact noncommuting recovery order', () => {
  const p = optimizeCssFiniteJointRoundOrder(r);
  assert.equal(p.status, 'certified-optimal-permutation');
  assert.equal(p.certificate?.permutations, 2);
  assert.deepEqual(p.certificate?.selection.selectedOrder, [1, 0]);
  assert.deepEqual(p.certificate?.selection.selectedFailure, { numerator: '0', denominator: '1' });
  assert.equal(
    optimizeCssFiniteJointRoundOrder({ ...r, maxOrderEvaluations: 1 }).status,
    'permutation-budget-exhausted',
  );
});
