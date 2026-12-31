import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteMemoryPrefixHorizon } from '../src/research/css-finite-memory-prefix-horizon.js';
const memory = {
  qubits: 3,
  checkRows: ['110', '011'],
  stabilizerRows: [],
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '11', correction: '010' },
    { syndrome: '01', correction: '001' },
  ],
  rounds: 2,
  dataFlip: { numerator: '1', denominator: '10' },
  syndromeFlip: { numerator: '0', denominator: '1' },
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
test('exact finite first-passage memory horizon reports first failing round and never extrapolates', () => {
  const p = certifyCssFiniteMemoryPrefixHorizon({
    memory,
    targetFailure: { numerator: '1', denominator: '20' },
    maxReplayTransitions: 10000,
  });
  assert.equal(p.certificate?.maximumAdmittedPrefix, 1);
  assert.deepEqual(p.certificate?.firstViolation, {
    round: 2,
    probability: { numerator: '3451', denominator: '62500' },
  });
  const relaxed = certifyCssFiniteMemoryPrefixHorizon({
    memory,
    targetFailure: { numerator: '1', denominator: '10' },
    maxReplayTransitions: 10000,
  });
  assert.equal(relaxed.certificate?.maximumAdmittedPrefix, 2);
  assert.equal(relaxed.certificate?.boundaryObserved, false);
});
