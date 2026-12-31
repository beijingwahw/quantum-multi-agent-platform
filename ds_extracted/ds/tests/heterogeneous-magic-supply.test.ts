import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateHeterogeneousProbabilisticMagicSupply,
  evaluateProbabilisticMagicSupply,
  type HeterogeneousProbabilisticMagicSupplyRequest,
} from '../src/research/probabilistic-magic-supply.js';
const r: HeterogeneousProbabilisticMagicSupplyRequest = {
  contextId: 'heterogeneous',
  factoryAcceptances: [
    { numerator: '1', denominator: '2' },
    { numerator: '1', denominator: '4' },
  ],
  firstAttemptTick: 0,
  periodTicks: 1,
  bufferCapacity: 2,
  initialStored: 0,
  demands: [
    { id: 'd0', releaseTick: 0, deadlineTick: 0, states: 1 },
    { id: 'd1', releaseTick: 1, deadlineTick: 1, states: 1 },
  ],
  minimumSuccessNumerator: 1,
  minimumSuccessDenominator: 2,
  maxIntegerBits: 128,
  maxDpStates: 100,
  maxTransitions: 1000,
};
test('heterogeneous Bernoulli cohort matches independent exact four-attempt weighted enumeration and FIFO deadline accounting', () => {
  const e = evaluateHeterogeneousProbabilisticMagicSupply(r);
  let success = 0n;
  for (let mask = 0; mask < 16; mask++) {
    const bits = Array.from({ length: 4 }, (_, i) => (mask >> i) & 1);
    const weight = BigInt((bits[1] === 1 ? 1 : 3) * (bits[3] === 1 ? 1 : 3));
    if (bits[0]! + bits[1]! >= 1 && bits.reduce((s, x) => s + x, 0) >= 2) success += weight;
  }
  assert.equal(
    BigInt(e.probabilityAllDeadlines.numerator) * 64n,
    success * BigInt(e.probabilityAllDeadlines.denominator),
  );
  assert.equal(e.totalFactoryAttempts, '4');
  const equal = {
    ...r,
    factoryAcceptances: [
      { numerator: '1', denominator: '2' },
      { numerator: '1', denominator: '2' },
    ],
  };
  const hetero = evaluateHeterogeneousProbabilisticMagicSupply(equal);
  const legacy = evaluateProbabilisticMagicSupply({
    ...r,
    factories: 2,
    acceptanceNumerator: 1,
    acceptanceDenominator: 2,
  });
  assert.equal(
    BigInt(hetero.probabilityAllDeadlines.numerator) *
      BigInt(legacy.probabilityAllDeadlines.denominator),
    BigInt(legacy.probabilityAllDeadlines.numerator) *
      BigInt(hetero.probabilityAllDeadlines.denominator),
  );
  assert.notEqual(e.modelDigest, legacy.modelDigest);
  assert.throws(
    () => evaluateHeterogeneousProbabilisticMagicSupply({ ...r, maxIntegerBits: 2 }),
    /integer bound/,
  );
  assert.throws(
    () => evaluateHeterogeneousProbabilisticMagicSupply({ ...r, maxIntegerBits: 4 }),
    /budget/,
  );
});
