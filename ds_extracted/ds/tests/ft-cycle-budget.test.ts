import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFaultTolerantCycleBudget } from '../src/research/ft-cycle-budget.js';

const profile = {
  qecCycles: 100,
  quantumCycleMs: 10,
  decoderMs: 3,
  classicalControlMs: 2,
  hostQueueDepth: 2,
};
const budget = { maxClassicalLatencyMs: 8, maxHostQueueDepth: 4, maxTotalRuntimeMs: 1000 };

test('admits a controller that keeps up with QEC cycles', () => {
  const result = evaluateFaultTolerantCycleBudget(profile, budget);
  assert.equal(result.eligible, true);
  assert.equal(result.classicalLatencyMs, 5);
  assert.equal(result.latencySlackMs, 5);
  assert.equal(result.totalRuntimeMs, 1000);
});

test('reports overrun, latency, queue, and runtime failures independently', () => {
  const result = evaluateFaultTolerantCycleBudget(
    { ...profile, decoderMs: 8, classicalControlMs: 4, hostQueueDepth: 5 },
    { maxClassicalLatencyMs: 9, maxHostQueueDepth: 4, maxTotalRuntimeMs: 100 },
  );
  assert.equal(result.eligible, false);
  assert.deepEqual(result.reasons, [
    'classical-cycle-overrun',
    'classical-latency-budget',
    'host-queue-depth',
    'total-runtime',
  ]);
});

test('rejects invalid cycle domains before producing a decision', () => {
  assert.throws(
    () => evaluateFaultTolerantCycleBudget({ ...profile, qecCycles: 0 }, budget),
    /qecCycles must be a positive safe integer/,
  );
  assert.throws(
    () => evaluateFaultTolerantCycleBudget({ ...profile, quantumCycleMs: 0 }, budget),
    /quantumCycleMs must be finite and non-negative/,
  );
  assert.throws(
    () => evaluateFaultTolerantCycleBudget(profile, { ...budget, maxHostQueueDepth: 1.5 }),
    /maxHostQueueDepth must be a safe non-negative integer/,
  );
});

test('rejects overflowed derived latencies rather than returning non-serializable evidence', () => {
  assert.throws(
    () =>
      evaluateFaultTolerantCycleBudget(
        { ...profile, decoderMs: Number.MAX_VALUE, classicalControlMs: Number.MAX_VALUE },
        budget,
      ),
    /finite numeric range/,
  );
  assert.throws(
    () =>
      evaluateFaultTolerantCycleBudget({ ...profile, quantumCycleMs: Number.MAX_VALUE }, budget),
    /finite numeric range/,
  );
});
