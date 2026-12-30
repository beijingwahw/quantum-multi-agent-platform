import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyWeightedTaylorOdeBlockSystem } from '../src/research/weighted-taylor-ode-block-system.js';
import { verifyWeightedTaylorOdeBlockSystem } from '../src/research/weighted-taylor-ode-block-system-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent weighted sparse system and Taylor matrix polynomial replay rejects changed coefficient', () => {
  const r = {
      normalizedMatrix: [[z(1)]],
      initial: [z(1)],
      steps: 9,
      sqrtSteps: 3,
      order: 7,
      normalizedStep: { numerator: '1', denominator: '4' },
      epsilon: { numerator: '1', denominator: '100' },
      maxIntegerBits: 2048,
    },
    p = certifyWeightedTaylorOdeBlockSystem(r),
    v = verifyWeightedTaylorOdeBlockSystem(r, p);
  assert.equal(v.status, 'verified-exact-weighted-Taylor-ODE-block-system');
  assert.equal(v.certificate?.truncationBoundSatisfied, true);
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.normalizedSparseBlocks[1]![0]!.matrix[0]![0] = z(0);
  assert.equal(verifyWeightedTaylorOdeBlockSystem(r, bad).status, 'proof-mismatch');
});
