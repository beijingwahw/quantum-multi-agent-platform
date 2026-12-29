import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyPauliChannelDiamond } from '../src/research/pauli-channel-diamond.js';
const model = (orderedQubits: string[], p: Record<string, number>, denominator: number) => ({
  contextId: 'frozen-register',
  orderedQubits,
  outcomes: Object.entries(p).map(([pauli, numerator]) => ({ pauli, numerator, denominator })),
});
const f = (numerator: number, denominator: number) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
test('Bell witness distinguishes identity and completely depolarizing qubit more strongly than unassisted input', () => {
  const r = certifyPauliChannelDiamond({
    reference: model(['q'], { I: 1 }, 1),
    candidate: model(['q'], { I: 1, X: 1, Y: 1, Z: 1 }, 4),
    maxRationalBits: 32,
  });
  assert.deepEqual(r.diamondNorm, f(3, 2));
  assert.deepEqual(r.diamondDistance, f(3, 4));
  assert.deepEqual(r.unassistedSingleQubit!.outputTraceNorm, f(1, 1));
  assert.deepEqual(
    r.normalizedChoiDifference.map((e) => [e.sign, e.absoluteEigenvalue]),
    [
      [-1, f(3, 4)],
      [1, f(1, 4)],
      [1, f(1, 4)],
      [1, f(1, 4)],
    ],
  );
  assert.equal(r.implicitZeroEigenvalues, '0');
});
test('same single-site marginal errors do not certify matched joint Pauli channels', () => {
  const reference = model(['q0', 'q1'], { II: 9, XX: 1 }, 10),
    candidate = model(['q0', 'q1'], { II: 8, XI: 1, IX: 1 }, 10);
  const r = certifyPauliChannelDiamond({ reference, candidate, maxRationalBits: 32 });
  assert.deepEqual(r.diamondDistance, f(1, 5));
  assert.equal(r.implicitZeroEigenvalues, '12');
  assert.equal(r.unassistedSingleQubit, null);
  const reversed = certifyPauliChannelDiamond({
    reference: candidate,
    candidate: reference,
    maxRationalBits: 32,
  });
  assert.deepEqual(reversed.diamondNorm, r.diamondNorm);
});
test('canonical distribution digest, exact validation and sparse 128-qubit comparison', () => {
  const q = Array.from({ length: 128 }, (_, i) => String(i)),
    I = 'I'.repeat(128),
    X = 'X' + I.slice(1);
  const a = model(q, { [I]: 3, [X]: 1 }, 4),
    b = model(q, { [X]: 2, [I]: 6 }, 8);
  const r = certifyPauliChannelDiamond({ reference: a, candidate: b, maxRationalBits: 32 });
  assert.deepEqual(r.diamondNorm, f(0, 1));
  assert.equal(r.referenceDigest, r.candidateDigest);
  assert.equal(r.implicitZeroEigenvalues, (1n << 256n).toString());
  assert.throws(
    () =>
      certifyPauliChannelDiamond({
        reference: a,
        candidate: { ...b, orderedQubits: q.slice().reverse() },
        maxRationalBits: 32,
      }),
    /context/,
  );
  assert.throws(
    () =>
      certifyPauliChannelDiamond({
        reference: a,
        candidate: model(q, { [I]: 1 }, 2),
        maxRationalBits: 32,
      }),
    /normalized/,
  );
  assert.throws(
    () =>
      certifyPauliChannelDiamond({
        reference: a,
        candidate: { ...b, outcomes: [...b.outcomes, b.outcomes[0]!] },
        maxRationalBits: 32,
      }),
    /duplicate/,
  );
});
