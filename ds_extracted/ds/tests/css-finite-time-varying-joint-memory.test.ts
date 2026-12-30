import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory.js';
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
const r = { distribution: flip, memory, maxJointReplayWork: 10000 };
test('time-varying joint law remains chronologically distinct from the stationary memory model', () => {
  const stationary = evaluateCssFiniteJointFaultMemory(r);
  assert.deepEqual(
    stationary.certificate?.rounds.map((x) => x.logicalFailure.numerator),
    ['1', '0'],
  );
  const varying = evaluateCssFiniteJointFaultMemory({
    ...r,
    subsequentDistributions: [identity],
    maxDistributionEvaluations: 2,
    maxTotalJointReplayReservation: 20000,
  });
  assert.equal(varying.status, 'evaluated-exact-finite');
  assert.deepEqual(
    varying.certificate?.rounds.map((x) => x.logicalFailure.numerator),
    ['1', '1'],
  );
  assert.equal(varying.certificate?.distributionEvaluations, 2);
  assert.notEqual(varying.certificate?.modelDigest, stationary.certificate?.modelDigest);
  assert.equal(
    evaluateCssFiniteJointFaultMemory({ ...r, subsequentDistributions: [identity] }).status,
    'joint-distribution-withheld',
  );
});
