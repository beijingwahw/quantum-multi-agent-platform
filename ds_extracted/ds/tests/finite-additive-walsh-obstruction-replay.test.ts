import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteAdditiveWalshObstruction } from '../src/research/finite-additive-walsh-obstruction.js';
import { verifyFiniteAdditiveWalshObstruction } from '../src/research/finite-additive-walsh-obstruction-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('inverse Walsh replay verifies a missing three-bit parity and rejects forged projection or coefficient', () => {
  const r = {
    inputBits: 3,
    maximumPreparationDegree: 2,
    maxWords: 8,
    maxIntegerBits: 128,
    targetResponses: Array.from({ length: 8 }, (_, k) => [
      z(k.toString(2).split('1').length % 2 === 0 ? 1 : -1),
    ]),
  };
  const p = certifyFiniteAdditiveWalshObstruction(r),
    v = verifyFiniteAdditiveWalshObstruction(r, p);
  assert.equal(v.status, 'verified-finite-additive-Walsh-response-obstruction');
  assert.deepEqual(v.certificate?.missingMasks, [7]);
  assert.deepEqual(v.certificate?.minimumUniformSquaredEuclideanError, {
    numerator: '1',
    denominator: '1',
  });
  const bad = structuredClone(p);
  bad.certificate!.missingMasks = [];
  assert.equal(verifyFiniteAdditiveWalshObstruction(r, bad).status, 'proof-mismatch');
});
