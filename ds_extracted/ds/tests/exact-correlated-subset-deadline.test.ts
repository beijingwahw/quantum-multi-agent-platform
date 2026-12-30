import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactCorrelatedSubsetDeadline,
  type ExactCorrelatedSubsetDeadlineRequest,
} from '../src/research/exact-correlated-subset-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactCorrelatedSubsetDeadlineRequest = {
  assumption: 'independent-within-each-subset-only',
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
};
test('derive capped subset duration marginals from exact HEG and certify sharp dependence-robust deadline bound', () => {
  const e = certifyExactCorrelatedSubsetDeadline(r);
  assert.equal(e.status, 'certified-sharp-deadline-lower-bound');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.coupling.minimumCompleteByDeadline, f(3, 16));
  assert.deepEqual([e.certificate.coupling.firstCut, e.certificate.coupling.secondCut], [3, 3]);
  assert.deepEqual(e.certificate.marginals[0]?.at(-1), { slots: null, probability: f(1, 16) });
  assert.deepEqual(e.certificate.marginals[1]?.at(-1), { slots: null, probability: f(81, 256) });
  assert.equal(e.certificate.meetsDeclaredTarget, false);
  assert.equal(
    certifyExactCorrelatedSubsetDeadline({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
