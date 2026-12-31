import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateQutritMagicSupply,
  type SimulatedQutritMagicSupplyRequest,
} from '../src/research/simulated-qutrit-magic-supply.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'simulated-qutrit-magic-supply',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: SimulatedQutritMagicSupplyRequest = {
  factoryAcceptanceProfileId: 'factory',
  calibration: {
    contextId: 'typed-qutrit-sim-confidence',
    profiles: [
      {
        checkId: 'factory',
        populationId: 'fixed-factory',
        trials: 128,
        seed: 42,
        modelProbability: f(1, 1),
        alpha: f(1, 20),
      },
    ],
    maximumFamilyAlpha: f(1, 20),
    gridBits: 12,
    maxIntegerBits: 4096,
    maxWork: 100000,
    maxModelRationalBits: 128,
    maxRandomWords: 10000,
  },
  supply: {
    contextId: 'typed-qutrit-sim-confidence',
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
    bufferCapacity: 0,
    initialStored: 0,
    demands: ['a', 'b', 'c'].map((id) => ({ id, releaseTick: 0, deadlineTick: 0 })),
    minimumSuccessNumerator: 4,
    minimumSuccessDenominator: 5,
    maxIntegerBits: 1024,
    maxDpStates: 1000,
    maxTransitions: 10000,
  },
};
test('actual simulated factory calibration passes the complete typed qutrit magic state admission', () => {
  const e = simulateQutritMagicSupply(r);
  assert.equal(e.status, 'certified-minimum-cohort');
  assert.equal(e.certificate?.supply.supply.selected?.factories, 3);
  assert.equal(e.certificate?.simulation.confidenceRequest.profiles[0]?.successes, 128);
  assert.deepEqual(simulateQutritMagicSupply(r), e);
  const weak = simulateQutritMagicSupply({
    ...r,
    calibration: {
      ...r.calibration,
      profiles: [{ ...r.calibration.profiles[0]!, modelProbability: f(0, 1) }],
    },
  });
  assert.equal(weak.status, 'no-feasible-declared-cohort');
  assert.equal(
    simulateQutritMagicSupply({ ...r, calibration: { ...r.calibration, maxWork: 1 } }).status,
    'calibration-withheld',
  );
});
