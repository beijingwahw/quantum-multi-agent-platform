import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteHeterogeneousParityFrameLaw } from '../src/research/finite-heterogeneous-parity-frame-law.js';
import { verifyFiniteHeterogeneousParityFrameLaw } from '../src/research/finite-heterogeneous-parity-frame-law-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent latent replay of heterogeneous conditional-product law, with caps and mutation rejection', () => {
  const r = {
      aliceDataFlip: f(1, 3),
      bobDataFlip: f(2, 5),
      parityReadFlips: [f(0, 1), f(1, 1), f(1, 4), f(2, 7)],
      aliceReadCount: 1,
      maxIntegerBits: 128,
      maxWordEvaluations: 16,
    },
    p = compileFiniteHeterogeneousParityFrameLaw(r),
    a = verifyFiniteHeterogeneousParityFrameLaw(r, p, 64);
  assert.equal(a.status, 'verified-finite-heterogeneous-parity-frame-law');
  assert.equal(a.certificate?.latentFaultPatterns, 64);
  assert.equal(
    verifyFiniteHeterogeneousParityFrameLaw(r, p, 63).status,
    'heterogeneous-parity-replay-budget-exhausted',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing law');
  const atoms = bad.certificate.law.atoms.map((x, i) => (i === 0 ? { ...x, numerator: '999' } : x));
  bad.certificate.law = { ...bad.certificate.law, atoms };
  assert.equal(verifyFiniteHeterogeneousParityFrameLaw(r, bad, 64).status, 'proof-mismatch');
});
