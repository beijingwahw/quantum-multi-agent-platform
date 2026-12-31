import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareExactSyndromeSwitchPolicies } from '../src/research/exact-syndrome-switch-comparison.js';
import type { EarlySwitchSyndromeDeadlineRequest } from '../src/research/exact-early-switch-syndrome-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: EarlySwitchSyndromeDeadlineRequest = {
  assumption: 'independent-check-acquisition-and-subset-durations',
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
  targetAllAcquired: f(2, 5),
  maxRationalBits: 128,
  maxWork: 100000,
};
test('exact shared model early-switch acquisition event contains the optimal static fixed cutoffs', () => {
  const e = compareExactSyndromeSwitchPolicies(r);
  assert.equal(e.status, 'certified-comparison');
  assert.deepEqual(e.certificate?.staticPlan.allAcquiredProbability, f(21, 64));
  assert.deepEqual(e.certificate?.earlySwitch.completeAllByDeadline, f(55, 128));
  assert.deepEqual(e.certificate?.absoluteCompleteAcquisitionGain, f(13, 128));
  assert.equal(e.certificate?.staticPlan.meetsDeclaredTarget, false);
  assert.equal(e.certificate?.earlySwitch.meetsDeclaredTarget, true);
  assert.equal(
    compareExactSyndromeSwitchPolicies({ ...r, maxWork: 1 }).status,
    'early-switch-proof-withheld',
  );
});
