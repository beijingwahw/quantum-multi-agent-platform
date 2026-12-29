import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAsynchronousBellRenewal,
  optimizeAsynchronousBellWindows,
  type AsynchronousBellRenewalRequest,
} from '../src/research/asynchronous-bell-renewal.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const f = (numerator: string, denominator: string) => ({ numerator, denominator });
const n = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
const node = { herald: p(1, 5), photonInteraction: p(1, 5), memoryRetentionPerAttempt: p(4, 5) };
const base: AsynchronousBellRenewalRequest = {
  contextId: 'conditional-delay',
  nodeA: node,
  nodeB: node,
  maxWaitAfterAFirst: 3,
  maxWaitAfterBFirst: 3,
  readoutSuccess: p(1),
  delayConditionedMinimumMemoryFidelity: p(3, 4),
  waitLossConvention: 'paper-exponent-j',
  attemptTicks: 1,
  readoutTicks: 0,
  resetTicks: 0,
  maxIntegerBits: 4096,
};
test('conditional wait of four raises heralds and still meets average fidelity, but adds no qualified pair mass', () => {
  const three = evaluateAsynchronousBellRenewal(base),
    four = evaluateAsynchronousBellRenewal({
      ...base,
      maxWaitAfterAFirst: 4,
      maxWaitAfterBFirst: 4,
    });
  assert.deepEqual(three.aFirst.completionGivenFirst, f('61', '125'));
  assert.deepEqual(four.aFirst.completionGivenFirst, f('369', '625'));
  assert.deepEqual(four.aFirst.qualifiedCompletionGivenFirst, f('61', '125'));
  assert.deepEqual(four.aFirst.delayBuckets[3]?.memoryFidelity, f('881', '1250'));
  assert.ok(n(four.aFirst.meanMemoryFidelityGivenCompleted!) > 0.75);
  assert.equal(four.averageMemoryMeetsThreshold, true);
  assert.equal(four.allCompletedDelayClassesMeetThreshold, false);
  assert.equal(three.allCompletedDelayClassesMeetThreshold, true);
  assert.ok(
    n(four.qualityQualifiedAcceptedRatePerTick) < n(three.qualityQualifiedAcceptedRatePerTick),
  );
  assert.deepEqual(three.completionPerCycle, f('613', '3125'));
  assert.deepEqual(three.expectedAttemptsPerCycle, f('1113', '625'));
  assert.deepEqual(three.acceptedRatePerTick, f('613', '5565'));
});
test('unheralded interaction convention is explicit rather than conflating a successful final herald with a failed attempt', () => {
  const r = {
    ...base,
    nodeB: { ...node, photonInteraction: p(2, 5) },
    maxWaitAfterAFirst: 1,
    maxWaitAfterBFirst: 1,
  };
  const paper = evaluateAsynchronousBellRenewal(r),
    failed = evaluateAsynchronousBellRenewal({ ...r, waitLossConvention: 'failed-attempts-only' });
  assert.deepEqual(paper.aFirst.conditionalNoInteractionOnFailedAttempt, f('3', '4'));
  assert.deepEqual(paper.aFirst.delayBuckets[0]?.memoryFidelity, f('4', '5'));
  assert.deepEqual(failed.aFirst.delayBuckets[0]?.memoryFidelity, f('9', '10'));
  assert.deepEqual(paper.completionPerCycle, failed.completionPerCycle);
});
test('same-attempt certainty, zero-delivery and readout overhead preserve distinct renewal measures', () => {
  const sure = { herald: p(1), photonInteraction: p(1), memoryRetentionPerAttempt: p(1) };
  const x = evaluateAsynchronousBellRenewal({
    ...base,
    nodeA: sure,
    nodeB: sure,
    readoutSuccess: p(1, 2),
    attemptTicks: 4,
    readoutTicks: 2,
    resetTicks: 1,
  });
  assert.equal(x.aFirst.reachable, false);
  assert.equal(x.aFirst.completionGivenFirst, null);
  assert.deepEqual(x.expectedAttemptsPerCycle, f('1', '1'));
  assert.deepEqual(x.completionPerCycle, f('1', '1'));
  assert.deepEqual(x.expectedTicksPerCycle, f('7', '1'));
  assert.deepEqual(x.acceptedRatePerTick, f('1', '14'));
  const never = { herald: p(0), photonInteraction: p(0), memoryRetentionPerAttempt: p(1) };
  const z = evaluateAsynchronousBellRenewal({ ...base, nodeA: sure, nodeB: never });
  assert.deepEqual(z.completionPerCycle, f('0', '1'));
  assert.deepEqual(z.expectedAttemptsPerCycle, f('4', '1'));
  assert.equal(z.meanMemoryFidelityGivenCompleted, null);
  assert.equal(z.individualObservedFidelityCertified, false);
  assert.throws(
    () => evaluateAsynchronousBellRenewal({ ...base, nodeA: { ...node, photonInteraction: p(0) } }),
    /exceeds/,
  );
});

test('exact prefix cutoff optimizer selects a different window for qualified yield than for average-only admission', () => {
  const request = { ...base, maxWaitAfterAFirst: 4, maxWaitAfterBFirst: 4 };
  const quality = optimizeAsynchronousBellWindows(request, 'qualified-rate'),
    average = optimizeAsynchronousBellWindows(request, 'average-fidelity-admission');
  assert.equal(quality.candidatePairs, 25);
  assert.equal(quality.selected?.maxWaitAfterAFirst, 3);
  assert.equal(quality.selected?.maxWaitAfterBFirst, 3);
  assert.equal(average.selected?.maxWaitAfterAFirst, 4);
  assert.equal(average.selected?.maxWaitAfterBFirst, 4);
  assert.equal(average.selected?.replay.allCompletedDelayClassesMeetThreshold, false);
  assert.throws(() => optimizeAsynchronousBellWindows(request, 'qualified-rate', 24), /budget/);
});
test('prefix optimization agrees with brute-force full renewal replay across asymmetric small windows and overheads', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const request = {
      ...base,
      nodeA: {
        herald: p((seed % 3) + 1, 5),
        photonInteraction: p((seed % 3) + 1, 5),
        memoryRetentionPerAttempt: p((seed % 4) + 2, 5),
      },
      nodeB: {
        herald: p((seed % 4) + 1, 5),
        photonInteraction: p((seed % 4) + 1, 5),
        memoryRetentionPerAttempt: p((seed % 3) + 2, 5),
      },
      maxWaitAfterAFirst: 3,
      maxWaitAfterBFirst: 4,
      readoutTicks: seed % 4,
      resetTicks: seed % 3,
    };
    for (const criterion of ['qualified-rate', 'average-fidelity-admission'] as const) {
      let best = -1;
      let at: number[] | null = null;
      for (let a = 0; a <= 3; a++)
        for (let b = 0; b <= 4; b++) {
          const r = evaluateAsynchronousBellRenewal({
            ...request,
            maxWaitAfterAFirst: a,
            maxWaitAfterBFirst: b,
          });
          if (criterion === 'average-fidelity-admission' && !r.averageMemoryMeetsThreshold)
            continue;
          const score = n(
            criterion === 'qualified-rate'
              ? r.qualityQualifiedAcceptedRatePerTick
              : r.acceptedRatePerTick,
          );
          if (score > best + 1e-12) {
            best = score;
            at = [a, b];
          }
        }
      const actual = optimizeAsynchronousBellWindows(request, criterion).selected;
      assert.ok(actual);
      assert.deepEqual([actual.maxWaitAfterAFirst, actual.maxWaitAfterBFirst], at);
      assert.ok(Math.abs(n(actual.objectiveRatePerTick) - best) < 1e-12);
    }
  }
});
