import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactSyndromeBlockDeadline,
  type ExactSyndromeBlockDeadlineRequest,
} from '../src/research/exact-syndrome-block-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactSyndromeBlockDeadlineRequest = {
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
  profiles: [
    { checkId: 'a', trialProbability: f(1, 2), bufferSlots: 1 },
    { checkId: 'b', trialProbability: f(1, 4), bufferSlots: 1 },
  ],
  maximumRoundSlots: 6,
  cutoffRanges: [
    { minimumSlots: 2, maximumSlots: 5 },
    { minimumSlots: 2, maximumSlots: 5 },
  ],
  targetAllAcquired: f(1, 5),
  maxRationalBits: 128,
  maxWork: 100000,
  blocks: [{ id: 'pair', subsetIndices: [0, 1] }],
};
test('declared syndrome dependence block partition distinguishes pair robustness from independent subset acquisition', () => {
  const e = certifyExactSyndromeBlockDeadline(r);
  assert.equal(e.status, 'certified-conservative-deadline-lower-bound');
  assert.deepEqual(e.certificate?.blockBound.completeAllByDeadlineLower, f(3, 16));
  assert.equal(e.certificate?.meetsDeclaredTarget, false);
  const independent = certifyExactSyndromeBlockDeadline({
    ...r,
    blocks: [
      { id: 'a', subsetIndices: [0] },
      { id: 'b', subsetIndices: [1] },
    ],
  });
  assert.deepEqual(independent.certificate?.blockBound.completeAllByDeadlineLower, f(55, 128));
  assert.equal(independent.certificate?.meetsDeclaredTarget, true);
  assert.throws(
    () =>
      certifyExactSyndromeBlockDeadline({ ...r, blocks: [{ id: 'bad', subsetIndices: [0, 0] }] }),
    /reused/,
  );
  assert.throws(
    () =>
      certifyExactSyndromeBlockDeadline({ ...r, blocks: [{ id: 'partial', subsetIndices: [0] }] }),
    /Incomplete/,
  );
});
