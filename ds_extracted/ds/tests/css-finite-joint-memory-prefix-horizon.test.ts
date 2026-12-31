import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteJointMemoryPrefixHorizon } from '../src/research/css-finite-joint-memory-prefix-horizon.js';
const flip = {
  qubits: 3,
  checks: 2,
  locations: [
    {
      id: 'logical',
      denominator: '1',
      outcomes: [{ data: '111', syndrome: '00', numerator: '1' }],
    },
  ],
  maxIntegerBits: 1024,
  maxStates: 100,
  maxTransitions: 1000,
};
const identity = {
  ...flip,
  locations: [
    {
      id: 'identity',
      denominator: '1',
      outcomes: [{ data: '000', syndrome: '00', numerator: '1' }],
    },
  ],
};
const memory = {
  distribution: identity,
  subsequentDistributions: [flip],
  maxDistributionEvaluations: 2,
  maxTotalJointReplayReservation: 20000,
  maxJointReplayWork: 10000,
  memory: {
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
  },
};
test('finite joint memory horizon binds explicit law chronology and first failing round', () => {
  const p = certifyCssFiniteJointMemoryPrefixHorizon({
    memory,
    targetFailure: { numerator: '0', denominator: '1' },
    maxReplayTransitions: 10000,
  });
  assert.equal(p.certificate?.maximumAdmittedPrefix, 1);
  assert.deepEqual(p.certificate?.firstFailure, {
    round: 2,
    probability: { numerator: '1', denominator: '1' },
  });
  assert.equal(p.certificate?.roundDistributionDigests.length, 2);
});
