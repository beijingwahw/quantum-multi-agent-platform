import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssFiniteJointFaultDistribution } from '../src/research/css-finite-joint-fault-distribution.js';
import { verifyCssFiniteJointFaultDistribution } from '../src/research/css-finite-joint-fault-distribution-replay.js';
const r = {
  qubits: 1,
  checks: 1,
  locations: [
    {
      id: 'paired',
      denominator: '10',
      outcomes: [
        { data: '0', syndrome: '0', numerator: '9' },
        { data: '1', syndrome: '1', numerator: '1' },
      ],
    },
  ],
  maxIntegerBits: 1024,
  maxStates: 100,
  maxTransitions: 1000,
};
test('exact joint character proof rejects a forged joint law that preserves both marginals', () => {
  const p = compileCssFiniteJointFaultDistribution(r);
  assert.equal(verifyCssFiniteJointFaultDistribution(r, p, 1000).status, 'verified-exact');
  assert.equal(
    verifyCssFiniteJointFaultDistribution(r, p, 1).status,
    'character-replay-work-exhausted',
  );
  const q = structuredClone(p);
  if (q.certificate === null) throw new Error('missing fixture');
  q.certificate.atoms = [
    { data: '0', syndrome: '0', numerator: '8' },
    { data: '0', syndrome: '1', numerator: '1' },
    { data: '1', syndrome: '0', numerator: '1' },
  ];
  assert.equal(verifyCssFiniteJointFaultDistribution(r, q, 1000).status, 'proof-mismatch');
});
