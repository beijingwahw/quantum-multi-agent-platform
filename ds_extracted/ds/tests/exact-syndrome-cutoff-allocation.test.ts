import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeExactSyndromeCutoffs,
  type ExactSyndromeCutoffAllocationRequest,
} from '../src/research/exact-syndrome-cutoff-allocation.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactSyndromeCutoffAllocationRequest = {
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
  targetAllAcquired: f(1, 3),
  maxRationalBits: 128,
  maxWork: 100000,
};
test('exact bounded static subset cutoffs maximize complete declared independent acquisition under round budget', () => {
  const e = optimizeExactSyndromeCutoffs(r);
  assert.equal(e.status, 'certified-optimal-fixed-cutoffs');
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.cutoffs, [3, 3]);
  assert.deepEqual(e.certificate.allAcquiredProbability, f(21, 64));
  assert.equal(e.certificate.meetsDeclaredTarget, false);
  assert.equal(
    optimizeExactSyndromeCutoffs({ ...r, targetAllAcquired: f(3, 10) }).certificate
      ?.meetsDeclaredTarget,
    true,
  );
  assert.equal(
    optimizeExactSyndromeCutoffs({ ...r, maximumRoundSlots: 3 }).status,
    'no-declared-feasible-cutoff',
  );
  assert.equal(optimizeExactSyndromeCutoffs({ ...r, maxWork: 1 }).status, 'work-budget-exhausted');
});

test('marginal-only static optimum maximizes Frechet union lower bound without asserting across-check independence', () => {
  const e = optimizeExactSyndromeCutoffs({
    ...r,
    crossCheckAssumption: 'marginal-only-union-bound',
    targetAllAcquired: f(1, 5),
  });
  assert.equal(e.status, 'certified-optimal-fixed-cutoffs');
  assert.deepEqual(e.certificate?.cutoffs, [3, 3]);
  assert.equal(e.certificate?.allAcquiredProbability, null);
  assert.deepEqual(e.certificate?.allAcquiredLowerBound, f(3, 16));
  assert.deepEqual(e.certificate?.subsetAcquisitionLowerBounds, [f(3, 4), f(7, 16)]);
  assert.equal(e.certificate?.crossCheckAssumption, 'marginal-only-union-bound');
  assert.equal(e.certificate?.meetsDeclaredTarget, false);
  assert.equal(
    optimizeExactSyndromeCutoffs({
      ...r,
      crossCheckAssumption: 'marginal-only-union-bound',
      targetAllAcquired: f(1, 8),
    }).certificate?.meetsDeclaredTarget,
    true,
  );
});
