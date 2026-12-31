import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateMagicCanonicalizationBudget,
  type MagicCanonicalizationRequest,
} from '../src/research/magic-canonicalization-budget.js';
const q: MagicCanonicalizationRequest = {
  factoryPeriodCycles: 100,
  baselineMeasurementCycles: 132,
  candidateMeasurementCycles: 132,
  cliffordLayerCycles: 8,
  cliffordDepth: 4,
  finalBatch: false,
};
test('multi-period final occupied supply window matches exact symmetric Clifford slack', () => {
  const r = evaluateMagicCanonicalizationBudget(q);
  assert.equal(r.baselineSupplyPeriods, 2);
  assert.equal(r.idleFactoryCycles, 68);
  assert.equal(r.symmetricDepthBudget, 4);
  assert.equal(r.candidateBasisChangeCycles, 64);
  assert.equal(r.candidateTotalCycles, 196);
  assert.equal(r.noElapsedExtension, true);
  const tooDeep = evaluateMagicCanonicalizationBudget({ ...q, cliffordDepth: 5 });
  assert.equal(tooDeep.factoryOverrunCycles, 12);
  assert.equal(tooDeep.noElapsedExtension, false);
});
test('exact period boundary has no phantom extra idle window and final batch distinguishes elapsed time', () => {
  const exact = evaluateMagicCanonicalizationBudget({
    ...q,
    baselineMeasurementCycles: 200,
    candidateMeasurementCycles: 200,
    cliffordDepth: 1,
  });
  assert.equal(exact.idleFactoryCycles, 0);
  assert.equal(exact.symmetricDepthBudget, 0);
  assert.equal(exact.withinFactoryWindow, false);
  const last = evaluateMagicCanonicalizationBudget({ ...q, finalBatch: true });
  assert.equal(last.withinFactoryWindow, true);
  assert.equal(last.noElapsedExtension, false);
  assert.equal(last.elapsedOverrunCycles, 64);
  const shorter = evaluateMagicCanonicalizationBudget({
    ...q,
    finalBatch: true,
    candidateMeasurementCycles: 60,
  });
  assert.equal(shorter.noElapsedExtension, true);
  assert.equal(shorter.symmetricDepthBudget, 4);
});
test('safe integer cycle arithmetic and independent enumeration over candidate depths', () => {
  assert.throws(
    () =>
      evaluateMagicCanonicalizationBudget({
        ...q,
        baselineMeasurementCycles: Number.MAX_SAFE_INTEGER,
      }),
    /safe integer/,
  );
  assert.throws(
    () => evaluateMagicCanonicalizationBudget({ ...q, cliffordDepth: Number.MAX_SAFE_INTEGER }),
    /safe integer/,
  );
  assert.throws(() => evaluateMagicCanonicalizationBudget({ ...q, cliffordDepth: 0.5 }), /Invalid/);
  for (let period = 1; period < 9; period++)
    for (let base = 1; base < 17; base++)
      for (const finalBatch of [false, true]) {
        const candidate = Math.max(1, base - 2),
          layer = 2,
          limit = finalBatch ? base : Math.ceil(base / period) * period;
        const r = evaluateMagicCanonicalizationBudget({
          ...q,
          factoryPeriodCycles: period,
          baselineMeasurementCycles: base,
          candidateMeasurementCycles: candidate,
          cliffordLayerCycles: layer,
          cliffordDepth: 0,
          finalBatch,
        });
        let best = 0;
        for (let depth = 0; depth < 20; depth++)
          if (candidate + depth * 2 * layer <= limit) best = depth;
        assert.equal(r.symmetricDepthBudget, best);
      }
});
