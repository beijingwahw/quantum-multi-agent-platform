import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from '../src/research/exact-independent-shot-minimum.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactIndependentShotMinimumRequest = {
  perShotSuccess: f(1, 4),
  desiredAtLeastOneSuccess: f(1, 2),
  maximumShots: 100,
  maxIntegerBits: 1024,
  maxWork: 10000,
};
test('exact minimum independent-shot certificate checks adjacent complement tails and bounded impossibility', () => {
  const e = certifyExactIndependentShotMinimum(r);
  assert.equal(e.status, 'certified-minimum');
  assert.deepEqual(e.certificate?.successAtMinimum, f(37, 64));
  assert.equal(e.certificate?.minimumShots, 3);
  assert.deepEqual(e.certificate?.successAtPrevious, f(7, 16));
  assert.equal(
    certifyExactIndependentShotMinimum({ ...r, maximumShots: 2 }).status,
    'no-finite-sufficient-shots-in-cap',
  );
  assert.equal(
    certifyExactIndependentShotMinimum({ ...r, maxIntegerBits: 4 }).status,
    'integer-budget-exhausted',
  );
  assert.equal(
    certifyExactIndependentShotMinimum({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
  assert.equal(
    certifyExactIndependentShotMinimum({ ...r, perShotSuccess: f(0, 1) }).status,
    'no-finite-sufficient-shots-in-cap',
  );
});
