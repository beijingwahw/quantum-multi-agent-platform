import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssFiniteSyndromeRepresentativeContraction } from '../src/research/css-finite-syndrome-representative-contraction.js';
const r = {
  checkRows: ['11'],
  dataGraph: {
    vertices: 2,
    edges: [{ u: 0, v: 1 }],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  checkGraph: { vertices: 1, edges: [], scale: 1, maxConnectedSubsets: 10, maxGraphWork: 100 },
  decoder: [
    { syndrome: '0', correction: '00' },
    { syndrome: '1', correction: '10' },
  ],
  inputClosenessCap: 1,
  measurementClosenessCap: 0,
  residualClosenessCap: 0,
  maxCensusWork: 100,
};
test('finite same-syndrome representative contraction checks every feasible pair, not the stabilizer quotient', () => {
  const ideal = certifyCssFiniteSyndromeRepresentativeContraction(r);
  assert.equal(ideal.status, 'certified-finite-syndrome-contraction');
  assert.equal(ideal.certificate?.eligiblePairs, 2);
  assert.equal(ideal.certificate?.maxResidualCloseness, 0);
  const noisy = certifyCssFiniteSyndromeRepresentativeContraction({
    ...r,
    measurementClosenessCap: 1,
  });
  assert.equal(noisy.status, 'finite-syndrome-contraction-violated');
  assert.equal(noisy.certificate?.violations, 2);
  assert.equal(noisy.certificate?.firstViolation?.residualRepresentative, '10');
  assert.equal(noisy.certificate?.familyThresholdClaimAllowed, false);
  assert.equal(
    certifyCssFiniteSyndromeRepresentativeContraction({ ...r, maxCensusWork: 1 }).status,
    'census-budget-exhausted',
  );
});
