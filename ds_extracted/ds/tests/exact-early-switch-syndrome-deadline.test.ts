import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyEarlySwitchSyndromeDeadline,
  type EarlySwitchSyndromeDeadlineRequest,
} from '../src/research/exact-early-switch-syndrome-deadline.js';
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
test('exact early completion switch convolves all successful duration paths within the common deadline', () => {
  const e = certifyEarlySwitchSyndromeDeadline(r);
  assert.equal(e.status, 'certified');
  assert.deepEqual(e.certificate?.completionMass, [
    { slots: 4, probability: f(1, 8) },
    { slots: 5, probability: f(5, 32) },
    { slots: 6, probability: f(19, 128) },
  ]);
  assert.deepEqual(e.certificate?.completeAllByDeadline, f(55, 128));
  assert.equal(e.certificate?.meetsDeclaredTarget, true);
  assert.deepEqual(
    certifyEarlySwitchSyndromeDeadline({ ...r, maximumRoundSlots: 3 }).certificate
      ?.completeAllByDeadline,
    f(0, 1),
  );
  assert.equal(
    certifyEarlySwitchSyndromeDeadline({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
