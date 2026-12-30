import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifySimulatedQutritMagicSupplyReplay } from '../src/research/qutrit-simulated-magic-supply-replay.js';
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
  contextId: 'qutrit-magic-supply-replay',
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
    contextId: 'typed-qutrit-replay',
    profiles: [
      {
        checkId: 'factory',
        populationId: 'fixed-factory',
        trials: 128,
        seed: 42,
        modelProbability: f(9, 10),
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
    contextId: 'typed-qutrit-replay',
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
    minimumSuccessNumerator: 1,
    minimumSuccessDenominator: 2,
    maxIntegerBits: 1024,
    maxDpStates: 1000,
    maxTransitions: 10000,
  },
};
const caps = { maxRandomWords: 10000, maxConfidenceWork: 100000, maxSupplyTransitions: 100000 };
test('whole typed qutrit simulated supply report replay rejects changed counts and digest with bounded work', () => {
  const e = simulateQutritMagicSupply(r);
  assert.ok(e.certificate);
  assert.equal(verifySimulatedQutritMagicSupplyReplay(r, e, caps).status, 'verified');
  const altered = {
    ...e,
    certificate: {
      ...e.certificate,
      simulation: { ...e.certificate.simulation, recordDigest: '0'.repeat(64) },
    },
  };
  assert.equal(
    verifySimulatedQutritMagicSupplyReplay(r, altered, caps).status,
    'simulation-artifact-mismatch',
  );
  assert.equal(
    verifySimulatedQutritMagicSupplyReplay(r, e, { ...caps, maxRandomWords: 1 }).status,
    'replay-budget-insufficient',
  );
});
