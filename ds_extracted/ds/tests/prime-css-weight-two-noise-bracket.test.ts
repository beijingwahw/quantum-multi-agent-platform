import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPrimeCssWeightTwoNoiseBracket } from '../src/research/prime-css-weight-two-noise-bracket.js';
import type { PrimeCssLogicalCode } from '../src/research/prime-css-logical-certificate.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const xChecks = [
    [1, 1, 1, 1, 0, 0, 0],
    [1, 1, 0, 0, 1, 1, 0],
    [1, 0, 1, 0, 1, 0, 1],
  ],
  signs = [1, 2, 2, 1, 2, 1, 1];
const code: PrimeCssLogicalCode = {
  contextId: 'qutrit-finite-bracket',
  prime: 3,
  physicalQudits: 7,
  xChecks,
  zChecks: xChecks.map((row) => row.map((a, i) => a * signs[i]!)),
  logicalX: [Array<number>(7).fill(1)],
  logicalZ: [signs],
};
test('exact finite noise bracket adds only the complete higher-weight probability to known weight-two failures', () => {
  const r = { code, maxErrors: 2000, maxRationalBits: 1024, physicalErrorRate: f(1, 100) };
  const e = certifyPrimeCssWeightTwoNoiseBracket(r);
  assert.equal(e.status, 'certified');
  assert.ok(e.certificate);
  const a = e.certificate.failureLower,
    b = e.certificate.failureUpper,
    c = e.certificate.higherWeightMass;
  assert.equal(
    (BigInt(b.numerator) * BigInt(a.denominator) - BigInt(a.numerator) * BigInt(b.denominator)) *
      BigInt(c.denominator),
    BigInt(c.numerator) * BigInt(a.denominator) * BigInt(b.denominator),
  );
  const z = certifyPrimeCssWeightTwoNoiseBracket({ ...r, physicalErrorRate: f(0, 1) });
  assert.deepEqual(z.certificate?.failureLower, f(0, 1));
  assert.deepEqual(z.certificate?.failureUpper, f(0, 1));
  assert.equal(
    certifyPrimeCssWeightTwoNoiseBracket({ ...r, maxErrors: 10 }).status,
    'weight-two-census-withheld',
  );
});
