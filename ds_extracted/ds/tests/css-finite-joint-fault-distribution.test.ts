import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssFiniteJointFaultDistribution } from '../src/research/css-finite-joint-fault-distribution.js';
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
test('joint categorical fault law retains correlation rather than inventing separate marginal outcomes', () => {
  const p = compileCssFiniteJointFaultDistribution(r);
  assert.equal(p.status, 'compiled-exact');
  assert.deepEqual(p.certificate?.atoms, [
    { data: '0', syndrome: '0', numerator: '9' },
    { data: '1', syndrome: '1', numerator: '1' },
  ]);
  const twice = compileCssFiniteJointFaultDistribution({
    ...r,
    locations: [r.locations[0]!, { ...r.locations[0]!, id: 'paired2' }],
  });
  assert.equal(twice.certificate?.denominator, '100');
  assert.deepEqual(
    twice.certificate?.atoms.map((x) => x.numerator),
    ['82', '18'],
  );
  assert.equal(
    compileCssFiniteJointFaultDistribution({ ...r, maxStates: 1 }).status,
    'joint-distribution-budget-exhausted',
  );
  assert.throws(
    () =>
      compileCssFiniteJointFaultDistribution({
        ...r,
        locations: [{ ...r.locations[0]!, denominator: '11' }],
      }),
    /normalized/,
  );
});
