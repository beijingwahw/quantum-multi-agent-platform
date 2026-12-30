import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedOdeInitialRowScaling } from '../src/research/projected-ode-initial-row-scaling.js';
import { verifyProjectedOdeInitialRowScaling } from '../src/research/projected-ode-initial-row-scaling-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent normalized RHS first-row scaling replay rejects fabricated sensitivity', () => {
  const r = {
      transitionMatrices: Array.from({ length: 4 }, () => [[z(1)]]),
      initial: [z(1)],
      terminalAmplification: { numerator: '1', denominator: '1' },
      maxIntegerBits: 128,
    },
    scale = { numerator: '2', denominator: '1' },
    p = certifyProjectedOdeInitialRowScaling(r, scale),
    a = verifyProjectedOdeInitialRowScaling(r, scale, p);
  assert.equal(a.status, 'verified-projected-ODE-initial-row-scaling');
  assert.deepEqual(a.certificate?.scaledSensitivitySquaredUpper, {
    numerator: '2',
    denominator: '1',
  });
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.scaledSensitivitySquaredUpper = { numerator: '1', denominator: '1' };
  assert.equal(verifyProjectedOdeInitialRowScaling(r, scale, bad).status, 'proof-mismatch');
});
