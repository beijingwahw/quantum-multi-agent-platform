import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileCssFiniteJointFaultDistribution,
  compileCssFiniteJointFaultDistributionGrouped,
} from '../src/research/css-finite-joint-fault-distribution.js';
import { verifyCssFiniteJointFaultDistribution } from '../src/research/css-finite-joint-fault-distribution-replay.js';
const r = {
  qubits: 1,
  checks: 1,
  locations: Array.from({ length: 16 }, (_, i) => ({
    id: String(i),
    denominator: '10',
    outcomes: [
      { data: '0', syndrome: '0', numerator: '9' },
      { data: '1', syndrome: '1', numerator: '1' },
    ],
  })),
  maxIntegerBits: 1024,
  maxStates: 100,
  maxTransitions: 1000,
};
test('exact grouped XOR power preserves repeated categorical joint law and original provenance', () => {
  const a = compileCssFiniteJointFaultDistribution(r),
    b = compileCssFiniteJointFaultDistributionGrouped(r);
  assert.equal(b.status, 'compiled-exact');
  assert.equal(b.certificate?.modelDigest, a.certificate?.modelDigest);
  assert.deepEqual(b.certificate?.atoms, a.certificate?.atoms);
  assert.equal(b.certificate?.denominator, a.certificate?.denominator);
  assert.equal(b.certificate?.distinctDistributionGroups, 1);
  assert.ok(b.certificate.transitions < a.certificate!.transitions);
  assert.equal(verifyCssFiniteJointFaultDistribution(r, b, 1000).status, 'verified-exact');
  assert.equal(
    compileCssFiniteJointFaultDistributionGrouped({ ...r, maxTransitions: 1 }).status,
    'joint-distribution-budget-exhausted',
  );
});
