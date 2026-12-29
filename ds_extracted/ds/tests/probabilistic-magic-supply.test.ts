import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateProbabilisticMagicSupply as evaluate,
  type ProbabilisticMagicSupplyRequest,
} from '../src/research/probabilistic-magic-supply.js';
import { evaluatePeriodicMagicSupply } from '../src/research/periodic-magic-supply.js';
const base: ProbabilisticMagicSupplyRequest = {
  contextId: 'supply',
  factories: 2,
  firstAttemptTick: 0,
  periodTicks: 1,
  acceptanceNumerator: 1,
  acceptanceDenominator: 5,
  bufferCapacity: 0,
  initialStored: 0,
  demands: [{ id: 'x', releaseTick: 0, deadlineTick: 1, states: 2 }],
  minimumSuccessNumerator: 1,
  minimumSuccessDenominator: 2,
  maxIntegerBits: 4096,
  maxDpStates: 10000,
  maxTransitions: 100000,
};
test('attempt mean is not a deadline reliability certificate; early unused outputs can be lost', () => {
  const r = evaluate(base);
  assert.deepEqual(r.probabilityAllDeadlines, { numerator: '113', denominator: '625' });
  assert.equal(r.eligible, false);
  const late = evaluate({ ...base, demands: [{ ...base.demands[0]!, releaseTick: 1 }] });
  assert.deepEqual(late.probabilityAllDeadlines, { numerator: '25', denominator: '625' });
});
test('48 small exact acceptance bitstring censuses agree with the deadline DP', () => {
  for (let k = 0; k < 48; k++) {
    const r = {
      ...base,
      factories: 1 + (k % 2),
      bufferCapacity: k % 3,
      initialStored: k % 2 === 0 ? 0 : k % 3,
      acceptanceNumerator: 1 + (k % 2),
      acceptanceDenominator: 3,
      demands: [
        { id: 'x', releaseTick: 0, deadlineTick: 1 + (k % 2), states: 1 + (k % 2) },
        { id: 'y', releaseTick: 1, deadlineTick: 2, states: 1 + ((k >> 1) % 2) },
      ],
    };
    const a = evaluate(r),
      total = 3 * r.factories;
    let good = 0n;
    for (let mask = 0; mask < 1 << total; mask++) {
      let stock = r.initialStored,
        done = 0,
        weight = 1n,
        ok = true;
      for (let t = 0; t < 3; t++) {
        for (let j = 0; j < r.factories; j++) {
          const bit = (mask >> (t * r.factories + j)) & 1;
          stock += bit;
          weight *= BigInt(
            bit ? r.acceptanceNumerator : r.acceptanceDenominator - r.acceptanceNumerator,
          );
        }
        const released = r.demands
            .filter((d) => d.releaseTick <= t)
            .reduce((s, d) => s + d.states, 0),
          served = Math.min(stock, released - done);
        done += served;
        stock = Math.min(r.bufferCapacity, stock - served);
        let prefix = 0;
        for (const d of r.demands) {
          prefix += d.states;
          if (d.deadlineTick === t && done < prefix) ok = false;
        }
      }
      if (ok) good += weight;
    }
    assert.equal(BigInt(a.probabilityAllDeadlines.numerator), good);
  }
});
test('probability-one mode matches deterministic exact FIFO and budget exhaustion refuses evidence', () => {
  for (let k = 0; k < 12; k++) {
    const r = {
      ...base,
      acceptanceNumerator: 1,
      acceptanceDenominator: 1,
      firstAttemptTick: k % 3,
      bufferCapacity: k % 4,
    };
    const a = evaluate(r),
      b = evaluatePeriodicMagicSupply({
        contextId: r.contextId,
        factories: r.factories,
        firstReleaseTick: r.firstAttemptTick,
        periodTicks: r.periodTicks,
        bufferCapacity: r.bufferCapacity,
        initialStored: r.initialStored,
        physicalQubitsPerFactory: 1,
        demands: r.demands,
      });
    assert.equal(a.eligible, b.eligible);
  }
  assert.throws(() => evaluate({ ...base, maxTransitions: 1 }), /transition budget/);
});
