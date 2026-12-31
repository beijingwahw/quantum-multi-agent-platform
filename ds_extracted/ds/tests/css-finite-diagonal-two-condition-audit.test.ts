import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditCssFiniteDiagonalTwoConditions } from '../src/research/css-finite-diagonal-two-condition-audit.js';
const diagonal = {
  law: {
    qubits: 2,
    checks: 1,
    locations: [
      {
        id: 'fault',
        denominator: '2',
        outcomes: [
          { data: '00', syndrome: '0', numerator: '1' },
          { data: '10', syndrome: '0', numerator: '1' },
        ],
      },
    ],
    maxIntegerBits: 100,
    maxStates: 10,
    maxTransitions: 100,
  },
  checkRows: ['11'],
  dataGraph: {
    vertices: 2,
    edges: [{ u: 0, v: 1 }],
    scale: 2,
    maxConnectedSubsets: 10,
    maxGraphWork: 100,
  },
  decoder: [
    { syndrome: '0', correction: '00' },
    { syndrome: '1', correction: '10' },
  ],
  propagatedLocationEnvelopes: [{ id: 'fault', propagatedSupport: '10' }],
  retainedRepresentativeClosenessCap: 0,
  minimumLargeComponentSize: 1,
  requiredDensity: { numerator: 1, denominator: 1 },
  maxFamilyWork: 100,
  maxBlockTrials: 100,
  maxBlocks: 100,
  maxRepresentativeWork: 100,
};
const r = {
  diagonal,
  contraction: {
    checkGraph: { vertices: 1, edges: [], scale: 1, maxConnectedSubsets: 10, maxGraphWork: 100 },
    inputClosenessCap: 1,
    measurementClosenessCap: 0,
    residualClosenessCap: 0,
    maxCensusWork: 100,
  },
  populationReplayBudget: {
    maxLawReplayWork: 100,
    maxClosenessReplayWork: 100,
    maxRepresentativeTransitions: 100,
    maxBlockTrials: 100,
  },
  maxContractionReplayWork: 100,
  maxDensityReplayFamilies: 100,
};
test('one declared diagonal law produces its blocks and both exact finite condition results', () => {
  const a = auditCssFiniteDiagonalTwoConditions(r);
  assert.equal(a.status, 'both-declared-diagonal-finite-conditions-passed');
  assert.equal(a.certificate?.population.certificate?.blocks, 2);
  assert.equal(a.certificate?.fullCoherentCircuitBlockCoverageEstablished, false);
  assert.equal(a.certificate?.independentPopulationReplayEstablished, true);
  assert.equal(
    auditCssFiniteDiagonalTwoConditions({
      ...r,
      populationReplayBudget: { ...r.populationReplayBudget, maxBlockTrials: 1 },
    }).status,
    'diagonal-population-replay-withheld',
  );
  assert.equal(
    auditCssFiniteDiagonalTwoConditions({
      ...r,
      contraction: { ...r.contraction, measurementClosenessCap: 1 },
    }).status,
    'finite-diagonal-condition-violation',
  );
  assert.throws(
    () =>
      auditCssFiniteDiagonalTwoConditions({
        ...r,
        contraction: { ...r.contraction, residualClosenessCap: 1 },
      }),
    /radii/,
  );
});
