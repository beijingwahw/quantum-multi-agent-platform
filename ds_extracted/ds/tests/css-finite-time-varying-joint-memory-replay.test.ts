import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory-replay.js';
import { compareCssFiniteJointMarginalMemory } from '../src/research/css-finite-joint-marginal-memory-comparison.js';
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
const r = {
  distribution: flip,
  memory,
  maxJointReplayWork: 10000,
  subsequentDistributions: [identity],
  maxDistributionEvaluations: 2,
  maxTotalJointReplayReservation: 20000,
};
test('independent physical replay binds actual chronological joint laws and rejects stationary substitution', () => {
  const p = evaluateCssFiniteJointFaultMemory(r);
  assert.equal(verifyCssFiniteJointFaultMemory(r, p, 10000).status, 'verified-exact-finite');
  assert.equal(
    verifyCssFiniteJointFaultMemory({ ...r, subsequentDistributions: [flip] }, p, 10000).status,
    'proof-mismatch',
  );
  assert.throws(
    () =>
      compareCssFiniteJointMarginalMemory({
        ...r,
        maxProductAtoms: 100,
        maxMemoryReplayTransitions: 10000,
      }),
    /stationary/,
  );
});
