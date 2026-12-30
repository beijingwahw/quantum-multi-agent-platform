import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectQutritStochasticMagicSupply,
  type QutritStochasticMagicSupplyRequest,
} from '../src/research/qutrit-stochastic-magic-supply.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-stochastic-magic',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: QutritStochasticMagicSupplyRequest = {
  contextId: 'typed-qutrit-stochastic',
  injection: {
    dataCode: code,
    resourceCode: code,
    dataPhaseSitePowers: signs,
    resourcePhaseExponents: [0, 1, 8],
    targetPhaseExponents: [0, 8, 1],
  },
  factoryResourceCode: code,
  factoryPhaseExponents: [0, 1, 8],
  physicalQutritsPerFactory: 10,
  maximumFactories: 4,
  maxTotalTransitions: 100000,
  firstAttemptTick: 0,
  periodTicks: 3,
  acceptanceNumerator: 1,
  acceptanceDenominator: 2,
  bufferCapacity: 0,
  initialStored: 0,
  demands: ['a', 'b', 'c'].map((id) => ({ id, releaseTick: 0, deadlineTick: 0 })),
  minimumSuccessNumerator: 1,
  minimumSuccessDenominator: 8,
  maxIntegerBits: 1024,
  maxDpStates: 1000,
  maxTransitions: 10000,
};
test('exact typed qutrit stochastic supply chooses first complete independent acceptance cohort meeting all deadlines', () => {
  const e = selectQutritStochasticMagicSupply(r);
  assert.equal(e.status, 'certified-minimum-cohort');
  assert.equal(e.certificate?.selected?.factories, 3);
  assert.deepEqual(e.certificate?.selected?.probabilityAllDeadlines, {
    numerator: '1',
    denominator: '8',
  });
  assert.equal(e.certificate?.selected?.physicalQutrits, '30');
  assert.equal(
    selectQutritStochasticMagicSupply({
      ...r,
      minimumSuccessNumerator: 1,
      minimumSuccessDenominator: 2,
    }).status,
    'no-feasible-declared-cohort',
  );
  assert.equal(
    selectQutritStochasticMagicSupply({ ...r, factoryPhaseExponents: [0, 0, 0] }).status,
    'resource-type-mismatch',
  );
});
