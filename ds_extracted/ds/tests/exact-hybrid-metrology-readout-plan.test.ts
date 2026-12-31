import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeExactHybridMetrologyReadoutPlan } from '../src/research/exact-hybrid-metrology-readout-plan.js';
import { verifyExactHybridMetrologyReadoutPlan } from '../src/research/exact-hybrid-metrology-readout-plan-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
test('exact finite resource menu checks all joint counts and matches exhaustive small local/joint enumeration', () => {
  const base = {
    probe: {
      bellWeight: f(1, 3),
      amplitudeSurvival: f(1),
      dephasingFactor: f(1),
      maximumRationalBits: 256,
    },
    localShotTicks: 2,
    jointShotTicks: 3,
    jointShotBellPairs: 1,
    maximumLocalShots: 8,
    maximumJointShots: 8,
    maximumTotalTicks: 15,
    maximumBellPairs: 4,
    maximumJointCandidates: 32,
  };
  for (const ticks of [0, 4, 7, 15, 20])
    for (const pairs of [0, 1, 4])
      for (const jt of [1, 3, 5]) {
        const r = {
            ...base,
            maximumTotalTicks: ticks,
            maximumBellPairs: pairs,
            jointShotTicks: jt,
          },
          p = optimizeExactHybridMetrologyReadoutPlan(r);
        assert.ok(p.certificate);
        assert.equal(
          verifyExactHybridMetrologyReadoutPlan(r, p).status,
          'verified-exact-hybrid-metrology-readout-plan',
        );
        let best = -1;
        for (let i = 0; i <= 8; i++)
          for (let j = 0; j <= 8; j++)
            if (i * 2 + j * jt <= ticks && j <= pairs) best = Math.max(best, 2 * i + 3 * j);
        assert.equal(
          BigInt(p.certificate.selected.totalFisher.numerator) * 18n,
          BigInt(p.certificate.selected.totalFisher.denominator) * BigInt(best),
        );
      }
});
