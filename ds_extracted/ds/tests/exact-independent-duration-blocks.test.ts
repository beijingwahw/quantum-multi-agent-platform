import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyIndependentDurationBlocks,
  type IndependentDurationBlocksRequest,
} from '../src/research/exact-independent-duration-blocks.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const marginal = [
  { slots: 1, probability: f(3, 4) },
  { slots: 3, probability: f(1, 4) },
];
const r: IndependentDurationBlocksRequest = {
  assumption: 'independent-blocks-arbitrary-dependence-within-two-member-blocks',
  blocks: [
    { id: 'a', marginals: [marginal, marginal] },
    { id: 'b', marginals: [marginal, marginal] },
  ],
  deadline: 6,
  maxRationalBits: 128,
  maxWork: 200000,
};
test('independent blocks convolve arbitrary-within-pair lower CDFs without claiming simultaneous sharpness', () => {
  const e = certifyIndependentDurationBlocks(r);
  assert.equal(e.status, 'certified-conservative-lower-bound');
  assert.deepEqual(e.certificate?.completeAllByDeadlineLower, f(1, 2));
  assert.deepEqual(e.certificate?.blockEvidence[0]?.conservativeDurationMass, [
    { slots: 2, probability: f(1, 2) },
    { slots: 4, probability: f(1, 4) },
    { slots: 6, probability: f(1, 4) },
  ]);
  assert.equal(e.certificate?.globalSharpnessClaimAllowed, false);
  assert.deepEqual(
    certifyIndependentDurationBlocks({ ...r, deadline: 4 }).certificate?.completeAllByDeadlineLower,
    f(1, 4),
  );
  assert.equal(
    certifyIndependentDurationBlocks({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
