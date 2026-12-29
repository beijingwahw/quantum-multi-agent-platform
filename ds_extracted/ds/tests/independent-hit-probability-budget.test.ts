import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyIndependentHitBudget,
  minimizeIndependentHitBudget,
} from '../src/research/independent-hit-probability-budget.js';
const request = (p: number, q: number, d: number, e: number, maxShots: number) => ({
  singleHitProbability: { numerator: p, denominator: q },
  maxMissProbability: { numerator: d, denominator: e },
  maxShots,
  precisionBits: 128,
  maxRationalBits: 4096,
});
test('exact ties, impossible p=0 and p=1 / zero tolerance are handled', () => {
  const r = request(1, 2, 1, 8, 20),
    got = minimizeIndependentHitBudget(r);
  assert.equal(got.shots, 3);
  assert.equal(got.admitted?.status, 'certified-within-tolerance');
  assert.equal(got.prior?.status, 'certified-exceeds-tolerance');
  assert.equal(minimizeIndependentHitBudget(request(0, 1, 1, 2, 100)).status, 'insufficient-shots');
  assert.equal(minimizeIndependentHitBudget(request(1, 1, 0, 1, 100)).shots, 1);
  assert.equal(minimizeIndependentHitBudget(request(1, 3, 1, 1, 0)).shots, 0);
  assert.equal(
    certifyIndependentHitBudget(request(1, 3, 0, 1, Number.MAX_SAFE_INTEGER)).status,
    'certified-exceeds-tolerance',
  );
});
test('billion-shot rare-event budget uses bounded outward squaring, not a giant exponent', () => {
  const r = request(1, 1_000_000_000, 1, 20, 4_000_000_000);
  const got = minimizeIndependentHitBudget(r);
  assert.equal(got.status, 'minimal-certified');
  assert.equal(got.shots, 2995732273);
  assert.equal(got.admitted?.method, 'outward-dyadic');
  assert.equal(got.prior?.status, 'certified-exceeds-tolerance');
  const poor = minimizeIndependentHitBudget({ ...r, precisionBits: 4 });
  assert.equal(poor.status, 'unresolved-precision');
});
test('outward dyadic intervals enclose exact powers on 48 bounded cases', () => {
  let s = 66;
  const next = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  for (let i = 0; i < 48; i++) {
    const q = 10 + (next() % 90),
      p = 1 + (next() % (q - 1)),
      shots = 20 + (next() % 80);
    const r = { ...request(p, q, 1, 20, shots), maxRationalBits: 32, precisionBits: 32 };
    const got = certifyIndependentHitBudget(r);
    const exact = BigInt(q - p) ** BigInt(shots),
      den = BigInt(q) ** BigInt(shots),
      scale = BigInt(got.denominator);
    assert.ok(BigInt(got.lowerNumerator) * den <= exact * scale);
    assert.ok(BigInt(got.upperNumerator) * den >= exact * scale);
    if (got.status === 'certified-within-tolerance') assert.ok(exact * 20n <= den);
    if (got.status === 'certified-exceeds-tolerance') assert.ok(exact * 20n > den);
  }
});
