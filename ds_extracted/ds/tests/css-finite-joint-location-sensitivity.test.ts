import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareCssFiniteJointLocationSensitivity } from '../src/research/css-finite-joint-location-sensitivity.js';
const distribution = {
  qubits: 3,
  checks: 2,
  locations: ['a', 'b'].map((id) => ({
    id,
    denominator: '1',
    outcomes: [{ data: '111', syndrome: '00', numerator: '1' }],
  })),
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
  maxJointReplayWork: 10000,
  locationIds: ['a', 'b'],
  maxArmEvaluations: 3,
  maxMemoryReplayTransitions: 10000,
  maxTotalReplayReservation: 30000,
};
test('finite location intervention can worsen logical failure by removing exact parity cancellation', () => {
  const p = compareCssFiniteJointLocationSensitivity(r);
  assert.equal(p.status, 'compared-exact-finite');
  assert.deepEqual(p.certificate?.baselineFailure, { numerator: '0', denominator: '1' });
  assert.deepEqual(
    p.certificate?.arms.map((x) => x.baselineMinusFailure.numerator),
    ['-1', '-1'],
  );
  assert.equal(
    compareCssFiniteJointLocationSensitivity({ ...r, maxArmEvaluations: 2 }).status,
    'menu-work-budget-exhausted',
  );
});
