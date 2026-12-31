import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCzzdSturmTarskiQuery } from '../src/research/czzd-exact-sturm-tarski-query.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('exact Sturm-Tarski handles positive, negative and zero signs at roots including half-open boundaries', () => {
  const r = {
    squareFreePolynomial: [f(0), f(-1), f(0), f(1)],
    queryPolynomial: [f(0), f(1)],
    interval: { left: f(-2), right: f(-1) },
    maxRationalBits: 1024,
  };
  assert.equal(certifyCzzdSturmTarskiQuery(r).certificate.signAtSingleRoot, 'negative');
  assert.equal(
    certifyCzzdSturmTarskiQuery({ ...r, interval: { left: f(-1), right: f(0) } }).certificate
      .signAtSingleRoot,
    'zero',
  );
  assert.equal(
    certifyCzzdSturmTarskiQuery({ ...r, interval: { left: f(0), right: f(1) } }).certificate
      .signAtSingleRoot,
    'positive',
  );
  assert.equal(
    certifyCzzdSturmTarskiQuery({
      ...r,
      queryPolynomial: [f(0), f(-1)],
      interval: { left: f(0), right: f(1) },
    }).certificate.signAtSingleRoot,
    'negative',
  );
  assert.equal(
    certifyCzzdSturmTarskiQuery({ ...r, interval: { left: f(-2), right: f(2) } }).certificate
      .signSum,
    0,
  );
});
test('Sturm-Tarski sign at an algebraic root is exact without an approximate square root', () => {
  const p = certifyCzzdSturmTarskiQuery({
    squareFreePolynomial: [f(-2), f(0), f(1)],
    queryPolynomial: [f(-7, 5), f(1)],
    interval: { left: f(1), right: f(2) },
    maxRationalBits: 1024,
  });
  assert.equal(p.certificate.distinctRealRoots, 1);
  assert.equal(p.certificate.signAtSingleRoot, 'positive');
});
