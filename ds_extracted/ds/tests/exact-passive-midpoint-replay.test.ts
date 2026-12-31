import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactPassiveMidpoint } from '../src/research/exact-passive-midpoint.js';
import { verifyExactPassiveMidpoint } from '../src/research/exact-passive-midpoint-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
test('independent exact Cayley residual, physical loss map and passivity Gram replay rejects forged matrices', () => {
  const r = {
    transport: [
      [c(0), c(1, 1)],
      [c(1, -1), c(0)],
    ],
    dissipationFactor: [[c(1), c(0)]],
    stepNumerator: 1,
    stepDenominator: 2,
    maxRationalBits: 256,
    maxWork: 10000,
  };
  for (const model of [r, { ...r, dissipationFactor: [] }]) {
    const e = certifyExactPassiveMidpoint(model);
    assert.equal(verifyExactPassiveMidpoint(model, e).status, 'verified-exact-passive-midpoint');
    assert.ok(e.certificate);
    const forged = structuredClone(e);
    forged.certificate.propagator[0]![0] = c(1);
    assert.equal(verifyExactPassiveMidpoint(model, forged).status, 'proof-mismatch');
  }
  const limited = { ...r, maxWork: 1 };
  assert.equal(
    verifyExactPassiveMidpoint(limited, certifyExactPassiveMidpoint(limited)).status,
    'verified-midpoint-work-withheld',
  );
});
