import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory.js';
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
test('correlated data and syndrome fault can hide both data flips and exact terminal error is one percent', () => {
  const p = evaluateCssFiniteJointFaultMemory({ distribution, memory, maxJointReplayWork: 10000 });
  assert.equal(p.status, 'evaluated-exact-finite');
  assert.deepEqual(p.certificate?.rounds[0]?.logicalFailure, {
    numerator: '1',
    denominator: '100',
  });
  assert.deepEqual(p.certificate?.rounds[0]?.expectedCorrectionWeight, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    evaluateCssFiniteJointFaultMemory({
      distribution,
      memory: { ...memory, maxTransitions: 1 },
      maxJointReplayWork: 10000,
    }).status,
    'joint-memory-arithmetic-or-transition-budget-exhausted',
  );
});
