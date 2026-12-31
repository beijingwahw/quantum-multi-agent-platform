import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from '../src/research/css-finite-joint-fault-memory-replay.js';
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
  rounds: 2,
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
const r = { distribution, memory, maxJointReplayWork: 10000 };
test('independent physical correlated memory distribution checks every round and rejects forged cost or first passage', () => {
  const p = evaluateCssFiniteJointFaultMemory(r);
  assert.equal(verifyCssFiniteJointFaultMemory(r, p, 10000).status, 'verified-exact-finite');
  assert.equal(
    verifyCssFiniteJointFaultMemory(r, p, 1).status,
    'joint-memory-replay-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.rounds[1]!.firstPassageTerminalFailure = { numerator: '0', denominator: '1' };
  assert.equal(verifyCssFiniteJointFaultMemory(r, bad, 10000).status, 'proof-mismatch');
});
