import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdSturmTarskiQuery } from '../src/research/czzd-exact-sturm-tarski-query.js';
import { verifyCzzdSingleRootTarskiQuery } from '../src/research/czzd-single-root-sign-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('independent root segregation verifies exact shared zero and nonzero algebraic sign, rejects forged claim', () => {
  const r = {
      squareFreePolynomial: [f(-2), f(0), f(1)],
      queryPolynomial: [f(-7, 5), f(1)],
      interval: { left: f(1), right: f(2) },
      maxRationalBits: 1024,
    },
    p = certifyCzzdSturmTarskiQuery(r);
  assert.equal(
    verifyCzzdSingleRootTarskiQuery(r, p, 100).status,
    'verified-single-algebraic-root-query-sign',
  );
  const z = { ...r, queryPolynomial: r.squareFreePolynomial },
    q = certifyCzzdSturmTarskiQuery(z);
  assert.equal(verifyCzzdSingleRootTarskiQuery(z, q, 100).certificate?.sign, 'zero');
  assert.equal(
    verifyCzzdSingleRootTarskiQuery(r, p, 1).status,
    'root-segregation-budget-exhausted',
  );
  const forged = structuredClone(p);
  forged.certificate.signAtSingleRoot = 'negative';
  assert.equal(verifyCzzdSingleRootTarskiQuery(r, forged, 100).status, 'proof-mismatch');
});

test('explicit primitive-integer encoding permits bounded sign-only coefficients without raising the rational input cap', () => {
  const big = (1n << 5000n).toString(),
    r = {
      squareFreePolynomial: [f(-2), f(0), f(1)],
      queryPolynomial: [
        { numerator: '-' + big, denominator: '1' },
        { numerator: big, denominator: '1' },
      ],
      queryEncoding: 'primitive-integer' as const,
      interval: { left: f(1), right: f(2) },
      maxRationalBits: 2048,
    },
    p = certifyCzzdSturmTarskiQuery(r);
  assert.equal(p.certificate.signAtSingleRoot, 'positive');
  assert.equal(
    verifyCzzdSingleRootTarskiQuery(r, p, 100).status,
    'verified-single-algebraic-root-query-sign',
  );
});
