import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyConfidenceBoundSyndromeDeadline,
  type ConfidenceBoundSyndromeDeadlineRequest,
} from '../src/research/confidence-bound-syndrome-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ConfidenceBoundSyndromeDeadlineRequest = {
  confidence: {
    contextId: 'confidence-bound-heg',
    evidenceOrigin: 'simulated',
    samplingModel: 'fixed-n-iid-bernoulli-per-declared-profile',
    profiles: [
      { checkId: 'a', populationId: 'a-cohort', trials: 100, successes: 100, alpha: f(1, 40) },
      { checkId: 'b', populationId: 'b-cohort', trials: 100, successes: 100, alpha: f(1, 40) },
    ],
    maximumFamilyAlpha: f(1, 20),
    gridBits: 12,
    maxIntegerBits: 4096,
    maxWork: 100000,
  },
  buffers: [
    { checkId: 'a', bufferSlots: 1 },
    { checkId: 'b', bufferSlots: 1 },
  ],
  schedule: {
    assumption: 'independent-declared-subset-blocks',
    moduleCount: 3,
    checks: [
      { id: 'a', phase: 'X', modules: [0, 1] },
      { id: 'b', phase: 'X', modules: [1, 2] },
    ],
    groups: [
      { phase: 'X', checkIds: ['a'] },
      { phase: 'X', checkIds: ['b'] },
    ],
    maximumRoundSlots: 6,
    cutoffRanges: [
      { minimumSlots: 2, maximumSlots: 5 },
      { minimumSlots: 2, maximumSlots: 5 },
    ],
    targetAllAcquired: f(9, 10),
    maxRationalBits: 4096,
    maxWork: 200000,
    blocks: [{ id: 'pair', subsetIndices: [0, 1] }],
  },
};
test('exact simultaneous lower-rate profiles drive a declared monotone robust network deadline target', () => {
  const e = certifyConfidenceBoundSyndromeDeadline(r);
  assert.equal(e.status, 'certified-conditional-deadline-lower-bound');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.simultaneousConfidenceLower, f(19, 20));
  assert.equal(e.certificate.meetsDeclaredTarget, true);
  assert.equal(e.certificate.empiricalHardwareClaimAllowed, false);
  const weak = certifyConfidenceBoundSyndromeDeadline({
    ...r,
    confidence: {
      ...r.confidence,
      profiles: [r.confidence.profiles[0]!, { ...r.confidence.profiles[1]!, successes: 0 }],
    },
  });
  assert.equal(weak.certificate?.meetsDeclaredTarget, false);
  assert.deepEqual(weak.certificate?.deadline.blockBound.completeAllByDeadlineLower, f(0, 1));
  assert.equal(
    certifyConfidenceBoundSyndromeDeadline({ ...r, confidence: { ...r.confidence, maxWork: 1 } })
      .status,
    'rate-confidence-withheld',
  );
  assert.throws(
    () => certifyConfidenceBoundSyndromeDeadline({ ...r, buffers: r.buffers.slice(1) }),
    /Incomplete/,
  );
});
