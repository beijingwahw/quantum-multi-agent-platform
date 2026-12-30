import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssFiniteTimeVaryingMitigationPortfolio } from '../src/research/css-finite-time-varying-mitigation-portfolio.js';
const distribution = {
  qubits: 3,
  checks: 2,
  locations: [
    {
      id: 'logical',
      denominator: '1',
      outcomes: [{ data: '111', syndrome: '00', numerator: '1' }],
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
const r = {
  distribution,
  memory,
  maxJointReplayWork: 10000,
  maxDistributionEvaluations: 2,
  maxTotalJointReplayReservation: 20000,
  options: [
    { round: 1, locationId: 'logical', declaredCost: 1 },
    { round: 2, locationId: 'logical', declaredCost: 1 },
  ],
  maximumCost: 2,
  targetFailure: { numerator: '0', denominator: '1' },
  failureCriterion: 'first-passage' as const,
  maxEvaluations: 4,
  maxMemoryReplayTransitions: 10000,
  maxTotalReplayReservation: 40000,
};
test('time-specific mitigation optimum differs under terminal versus latent first-passage target', () => {
  const p = selectCssFiniteTimeVaryingMitigationPortfolio(r);
  assert.equal(p.status, 'certified-minimum-declared-cost');
  assert.equal(p.certificate?.selectedCost, '2');
  assert.equal(p.certificate?.selectedInterventions?.length, 2);
  const terminal = selectCssFiniteTimeVaryingMitigationPortfolio({
    ...r,
    failureCriterion: 'terminal-marginal',
  });
  assert.equal(terminal.certificate?.selectedCost, '0');
  assert.deepEqual(terminal.certificate?.selectedInterventions, []);
  assert.equal(
    selectCssFiniteTimeVaryingMitigationPortfolio({ ...r, maxEvaluations: 3 }).status,
    'portfolio-work-budget-exhausted',
  );
});
