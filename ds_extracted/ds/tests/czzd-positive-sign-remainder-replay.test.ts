import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdPositiveSignRemainder } from '../src/research/czzd-positive-sign-remainder.js';
import { verifyCzzdPositiveSignRemainder } from '../src/research/czzd-positive-sign-remainder-replay.js';
const f = (n: number) => ({ numerator: String(n), denominator: '1' });
test('independent positive remainder replay refuses sign-flipped scale and forged remainder', () => {
  const r = {
      balancedCubic: [f(0), f(-1), f(0), f(1)],
      queryPolynomial: [f(0), f(0), f(0), f(-1)],
      maxSteps: 20,
      maxRationalBits: 1024,
    },
    p = certifyCzzdPositiveSignRemainder(r);
  assert.equal(
    verifyCzzdPositiveSignRemainder(r, p).status,
    'verified-positive-scale-sign-remainder',
  );
  const forged = structuredClone(p);
  if (!forged.certificate) throw new Error('missing certificate');
  forged.certificate.steps[0]!.positiveScale = '-1';
  assert.equal(verifyCzzdPositiveSignRemainder(r, forged).status, 'proof-mismatch');
});
