import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteJointRoundOrderMenu } from '../src/research/css-finite-joint-round-order-menu.js';
import { verifyCssFiniteJointRoundOrderMenu } from '../src/research/css-finite-joint-round-order-menu-replay.js';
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
test('independent full physical order menu verifies selected exact minimum and rejects swapped selection', () => {
  const p = selectCssFiniteJointRoundOrderMenu(r);
  assert.equal(verifyCssFiniteJointRoundOrderMenu(r, p, 2).status, 'verified-complete-menu');
  assert.equal(verifyCssFiniteJointRoundOrderMenu(r, p, 1).status, 'menu-replay-budget-exhausted');
  const forged = structuredClone(p);
  if (forged.certificate === null) throw new Error('missing fixture');
  forged.certificate.selectedOrder = [0, 1];
  assert.equal(verifyCssFiniteJointRoundOrderMenu(r, forged, 2).status, 'proof-mismatch');
});
