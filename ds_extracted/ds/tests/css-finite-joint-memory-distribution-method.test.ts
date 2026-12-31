import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory-replay.js';
const distribution = {
  qubits: 3,
  checks: 2,
  locations: Array.from({ length: 16 }, (_, i) => ({
    id: String(i),
    denominator: '10',
    outcomes: [
      { data: '000', syndrome: '00', numerator: '9' },
      { data: '100', syndrome: '10', numerator: '1' },
    ],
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
  rounds: 2,
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
const r = { distribution, memory, maxJointReplayWork: 10000 };
test('actual correlated memory can explicitly use grouped power law while retaining exact matched outcomes and provenance', () => {
  const a = evaluateCssFiniteJointFaultMemory(r),
    request = { ...r, distributionAlgorithm: 'grouped-power' as const },
    b = evaluateCssFiniteJointFaultMemory(request);
  assert.equal(b.status, 'evaluated-exact-finite');
  assert.equal(b.certificate?.modelDigest, a.certificate?.modelDigest);
  assert.deepEqual(b.certificate?.rounds, a.certificate?.rounds);
  assert.ok(b.certificate.distributionTransitions < a.certificate!.distributionTransitions);
  assert.equal(verifyCssFiniteJointFaultMemory(request, b, 10000).status, 'verified-exact-finite');
  assert.equal(verifyCssFiniteJointFaultMemory(r, b, 10000).status, 'proof-mismatch');
});
