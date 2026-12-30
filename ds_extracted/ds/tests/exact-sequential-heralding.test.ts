import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactSequentialHeralding,
  type ExactSequentialHeraldingRequest,
} from '../src/research/exact-sequential-heralding.js';
import { sequentialHeraldingCdf } from '../src/research/syndrome-heralding.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: ExactSequentialHeraldingRequest = {
  weight: 3,
  trialProbability: f(1, 2),
  trialSlots: 2,
  maxRationalBits: 1024,
  maxWork: 100000,
};
test('exact independent sequential herald acquisition agrees with hand convolution and bounded float model', () => {
  assert.deepEqual(certifyExactSequentialHeralding(r).certificate?.success, f(1, 4));
  assert.deepEqual(
    certifyExactSequentialHeralding({ ...r, trialSlots: 3 }).certificate?.success,
    f(1, 2),
  );
  assert.deepEqual(
    certifyExactSequentialHeralding({ ...r, weight: 4, trialSlots: 3 }).certificate?.success,
    f(15, 32),
  );
  for (let weight = 1; weight <= 8; weight++)
    for (let t = 0; t <= 8; t++) {
      const q = certifyExactSequentialHeralding({ ...r, weight, trialSlots: t }).certificate
        ?.success;
      assert.ok(q);
      assert.ok(
        Math.abs(
          Number(q.numerator) / Number(q.denominator) - sequentialHeraldingCdf(weight, 0.5, t),
        ) < 1e-12,
      );
    }
  assert.equal(
    certifyExactSequentialHeralding({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
  assert.equal(
    certifyExactSequentialHeralding({ ...r, maxRationalBits: 2 }).status,
    'rational-budget-exhausted',
  );
});
