import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
} from '../src/research/projective-qpe-cost-ledger.js';
import { verifyProjectiveQpeCost } from '../src/research/projective-qpe-cost-ledger-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('64 seeded projective QPE diagonal models independently match expected per-eigenlevel path volume, qualification and peak', () => {
  for (let k = 0; k < 64; k++) {
    const r: ProjectiveQpeRequest = {
      contextId: 'seed-' + k,
      modelDigest: 'declared',
      assumptions: 'diagonal-commuting-filters-iid-restarts',
      levels: [
        { id: 'a', initialMass: f(k % 5, 5), target: true, qpeTargetReadout: f((k + 1) % 4, 3) },
        { id: 'b', initialMass: f(5 - (k % 5), 5), target: false, qpeTargetReadout: f(1, 1) },
      ],
      preparation: { ticks: 1 + (k % 7), physicalQubits: 2 },
      phaseEstimation: { ticks: 30, physicalQubits: 8 },
      filters: Array.from({ length: k % 4 }, (_, i) => ({
        id: String(i),
        resources: { ticks: 1 + i, physicalQubits: 3 + i },
        survival: [
          { levelId: 'a', probability: f((k + i) % 4, 3) },
          { levelId: 'b', probability: f((k + 2 * i + 1) % 4, 3) },
        ],
      })),
      maxRationalBits: 256,
    };
    const e = evaluateProjectiveQpeCost(r),
      v = verifyProjectiveQpeCost(r, e);
    assert.equal(v.valid, true, 'case ' + k + ': ' + (v.error ?? 'unknown'));
    assert.equal(
      verifyProjectiveQpeCost(r, {
        ...e,
        projected: { ...e.projected, peakPhysicalQubits: e.projected.peakPhysicalQubits + 1 },
      }).valid,
      false,
    );
  }
});
