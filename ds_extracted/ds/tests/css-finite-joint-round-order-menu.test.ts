import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteJointRoundOrderMenu } from '../src/research/css-finite-joint-round-order-menu.js';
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
  orders: [
    [0, 1],
    [1, 0],
  ],
  memory,
  maxJointReplayWork: 10000,
  maxDistributionEvaluations: 2,
  maxTotalJointReplayReservation: 20000,
  maxMemoryReplayTransitions: 10000,
  maxOrderEvaluations: 2,
  maxTotalMemoryReplayReservation: 20000,
  failureCriterion: 'terminal-marginal' as const,
};
test('identical round laws in different chronology can have different exact logical memory failure', () => {
  const p = selectCssFiniteJointRoundOrderMenu(r);
  assert.equal(p.status, 'selected-complete-menu');
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.terminalFailure.numerator),
    ['1', '0'],
  );
  assert.deepEqual(p.certificate?.selectedOrder, [1, 0]);
  assert.notEqual(p.certificate?.rows[0]?.modelDigest, p.certificate?.rows[1]?.modelDigest);
  assert.equal(
    selectCssFiniteJointRoundOrderMenu({ ...r, maxOrderEvaluations: 1 }).status,
    'menu-work-budget-exhausted',
  );
});
