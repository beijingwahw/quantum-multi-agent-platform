import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeQecAdaptiveAbort as optimize,
  type QecAdaptiveAbortRequest,
} from '../src/research/qec-adaptive-abort-reference.js';
const r: QecAdaptiveAbortRequest = {
  contextId: 'abort',
  modelId: 'synthetic',
  trainingCohortId: 'train',
  heldoutCohortId: 'hold',
  evidenceOrigin: 'synthetic',
  assumption: 'complete-fixed-depth-syndrome-counterfactuals',
  trainingEndEpochMs: 1,
  policyFrozenEpochMs: 2,
  heldoutStartEpochMs: 3,
  setupTicks: 1,
  measurementTicks: [1, 10],
  decodeTicks: 5,
  maxIterations: 100,
  maxWork: 100000,
  training: [
    { syndromePath: ['good', 's'], correct: 60, wrong: 0 },
    { syndromePath: ['bad', 's'], correct: 0, wrong: 40 },
  ],
  heldout: [
    { syndromePath: ['good', 's'], correct: 50, wrong: 10 },
    { syndromePath: ['bad', 's'], correct: 10, wrong: 30 },
  ],
};
test('exact prefix policy saves hopeless continuation cost but reports heldout false aborts', () => {
  const a = optimize(r);
  assert.equal(a.training.correct, '60');
  assert.equal(a.training.aborted, '40');
  assert.equal(a.training.totalTicks, '1100');
  assert.equal(a.trainingFixedDepth.totalTicks, '1700');
  assert.equal(a.heldout.correct, '50');
  assert.equal(a.heldout.aborted, '40');
  assert.equal(a.heldout.wouldHaveBeenCorrectIfFullyDecoded, '10');
  assert.equal(a.heldoutFixedDepth.correct, '60');
  assert.equal(a.hardwareAdvantageOrHeldoutOptimalityProved, false);
  assert.throws(() => optimize({ ...r, maxIterations: 1 }), /iteration budget/);
});

test('40 exact exhaustive seven-prefix policy populations agree with Dinkelbach optimum', () => {
  const paths = [
    ['0', '0'],
    ['0', '1'],
    ['1', '0'],
    ['1', '1'],
  ] as const;
  const keys = ['[]', '["0"]', '["1"]', '["0","0"]', '["0","1"]', '["1","0"]', '["1","1"]'];
  for (let trial = 0; trial < 40; trial++) {
    const leaves = paths.map((syndromePath, i) => ({
      syndromePath,
      correct: (trial * 7 + i * 13) % 17,
      wrong: 1 + ((trial * 3 + i * 5) % 13),
    }));
    const q = {
      ...r,
      training: leaves,
      heldout: leaves,
      setupTicks: 1 + (trial % 7),
      measurementTicks: [1 + (trial % 5), 1 + (trial % 9)],
      decodeTicks: trial % 5,
    };
    let bestN = 0n,
      bestD = 1n;
    for (let mask = 0; mask < 128; mask++) {
      let success = 0n,
        cost = 0n;
      for (const row of leaves) {
        const m = BigInt(row.correct + row.wrong);
        cost += m * BigInt(q.setupTicks);
        for (let d = 0; d <= 2; d++) {
          const key = JSON.stringify(row.syndromePath.slice(0, d)),
            bit = keys.indexOf(key);
          if ((mask & (1 << bit)) === 0) break;
          if (d === 2) {
            cost += m * BigInt(q.decodeTicks);
            success += BigInt(row.correct);
          } else cost += m * BigInt(q.measurementTicks[d]!);
        }
      }
      if (success * bestD > bestN * cost) {
        bestN = success;
        bestD = cost;
      }
    }
    const a = optimize(q),
      f = a.training.correctPerTick!;
    assert.equal(BigInt(f.numerator) * bestD, bestN * BigInt(f.denominator), 'trial ' + trial);
  }
  assert.throws(
    () => optimize({ ...r, heldoutStartEpochMs: r.policyFrozenEpochMs }),
    /populations/,
  );
});
