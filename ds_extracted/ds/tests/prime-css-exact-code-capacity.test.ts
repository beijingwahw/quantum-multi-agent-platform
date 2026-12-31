import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyPrimeCssExactCapacity,
  type PrimeCssExactCapacityRequest,
} from '../src/research/prime-css-exact-code-capacity.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-capacity',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
const r: PrimeCssExactCapacityRequest = {
  code,
  siteWeights: Array.from({ length: 7 }, () => [792, ...Array<number>(8).fill(1)]),
  maxStates: 10000,
  maxTransitions: 500000,
  maxMassBits: 1024,
};
test('exact qutrit CSS code-capacity convolution compares coset MAP with single-site lookup conservative failure', () => {
  const e = certifyPrimeCssExactCapacity(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  assert.equal(e.certificate.stateCount, 6561);
  assert.equal(e.certificate.syndromeCount, 729);
  const a = e.certificate.exactMapLogicalFailure,
    b = e.certificate.singleSiteLookupFailureUpper!;
  assert.ok(
    BigInt(a.numerator) > 0n &&
      BigInt(a.numerator) * BigInt(b.denominator) <= BigInt(b.numerator) * BigInt(a.denominator),
  );
  assert.deepEqual(
    certifyPrimeCssExactCapacity({
      ...r,
      siteWeights: Array.from({ length: 7 }, () => [1, ...Array<number>(8).fill(0)]),
    }).certificate?.exactMapLogicalFailure,
    f(0, 1),
  );
  assert.equal(
    certifyPrimeCssExactCapacity({ ...r, maxStates: 2 }).status,
    'state-budget-exhausted',
  );
  assert.equal(
    certifyPrimeCssExactCapacity({ ...r, maxTransitions: 1 }).status,
    'transition-budget-exhausted',
  );
  assert.equal(
    certifyPrimeCssExactCapacity({ ...r, maxMassBits: 2 }).status,
    'mass-budget-exhausted',
  );
});
test('unencoded uniformly noisy qutrit reports exact one-ninth optimal success with no single-site correction claim', () => {
  const e = certifyPrimeCssExactCapacity({
    ...r,
    code: {
      contextId: 'unencoded',
      prime: 3,
      physicalQudits: 1,
      xChecks: [],
      zChecks: [],
      logicalX: [[1]],
      logicalZ: [[1]],
    },
    siteWeights: [Array<number>(9).fill(1)],
  });
  assert.deepEqual(e.certificate?.exactMapLogicalFailure, f(8, 9));
  assert.equal(e.certificate?.singleSiteLookupFailureUpper, null);
});
test('exact capacity replays the expanded uniform weight-two decoder and preserves original lookup success', () => {
  const e = certifyPrimeCssExactCapacity({ ...r, maxWeightTwoErrors: 2000 });
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  const a = e.certificate.exactMapLogicalFailure,
    b = e.certificate.weightTwoLookupFailureUpper!,
    c = e.certificate.singleSiteLookupFailureUpper!;
  assert.ok(
    BigInt(a.numerator) * BigInt(b.denominator) <= BigInt(b.numerator) * BigInt(a.denominator),
  );
  assert.ok(
    BigInt(b.numerator) * BigInt(c.denominator) < BigInt(c.numerator) * BigInt(b.denominator),
  );
  assert.ok(e.certificate.weightTwoLookupDigest);
  assert.equal(
    certifyPrimeCssExactCapacity({ ...r, maxWeightTwoErrors: 1 }).status,
    'weight-two-lookup-withheld',
  );
});
