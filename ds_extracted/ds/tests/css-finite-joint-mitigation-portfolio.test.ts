import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteJointMitigationPortfolio } from '../src/research/css-finite-joint-mitigation-portfolio.js';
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
const r = {
  distribution,
  memory,
  maxJointReplayWork: 10000,
  options: [
    { locationId: 'a', declaredCost: 3 },
    { locationId: 'b', declaredCost: 1 },
  ],
  maximumCost: 4,
  targetFailure: { numerator: '0', denominator: '1' },
  failureCriterion: 'first-passage' as const,
  maxEvaluations: 4,
  maxMemoryReplayTransitions: 10000,
  maxTotalReplayReservation: 40000,
};
test('complete affordable intervention menu proves minimum cost among exact finite target-reaching subsets', () => {
  const p = selectCssFiniteJointMitigationPortfolio(r);
  assert.equal(p.status, 'certified-minimum-declared-cost');
  assert.deepEqual(p.certificate?.selectedLocationIds, ['b']);
  assert.equal(p.certificate?.selectedCost, '1');
  assert.equal(p.certificate?.rows.length, 4);
  assert.equal(
    selectCssFiniteJointMitigationPortfolio({ ...r, maximumCost: 0 }).status,
    'no-affordable-subset-under-target',
  );
  assert.equal(
    selectCssFiniteJointMitigationPortfolio({ ...r, maxEvaluations: 3 }).status,
    'portfolio-work-budget-exhausted',
  );
});
