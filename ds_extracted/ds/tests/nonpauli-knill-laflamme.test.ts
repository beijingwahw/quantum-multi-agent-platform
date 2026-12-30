import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyNonpauliKnillLaflamme } from '../src/research/nonpauli-knill-laflamme.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const eye = (n: number) =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0)));
const bitFlip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(j === i ? 1 : 0));
test('arbitrary coherent sum acting on an ancilla is verified without expanding the physical error span', () => {
  const n = 4,
    codeVectors = [basis(n, 0), basis(n, 2)],
    eye4 = eye(4),
    flip = bitFlip(4, 1);
  const coherent = eye4.map((row, i) =>
    row.map((x, j) => c(Number(x.realNumerator), Number(flip[i]![j]!.realNumerator))),
  );
  const e = certifyNonpauliKnillLaflamme({
    codeVectors,
    errors: [
      { id: 'I', family: 'existing', matrix: eye4 },
      { id: 'I+iXancilla', family: 'new', matrix: coherent },
    ],
    maxRationalBits: 256,
    maxWork: 100000,
  });
  assert.equal(e.status, 'exact-correctable-combined-span');
  assert.equal(e.certificate?.pairFailures, 0);
  assert.deepEqual(e.certificate?.normalizedLoss, { numerator: '0', denominator: '1' });
  assert.equal(
    certifyNonpauliKnillLaflamme({
      codeVectors,
      errors: [{ id: 'I', family: 'existing', matrix: eye4 }],
      maxRationalBits: 256,
      maxWork: 1,
    }).status,
    'work-budget-exhausted',
  );
});
test('three-qubit repetition adapts neither union just because each error family separately passes', () => {
  const codeVectors = [basis(8, 0), basis(8, 7)],
    I = { id: 'I', family: 'existing' as const, matrix: eye(8) },
    old = { id: 'X1', family: 'existing' as const, matrix: bitFlip(8, 1) },
    added = { id: 'X2X3', family: 'new' as const, matrix: bitFlip(8, 6) };
  const run = (errors: Array<typeof I> | Array<typeof I | typeof added>) =>
    certifyNonpauliKnillLaflamme({ codeVectors, errors, maxRationalBits: 256, maxWork: 100000 });
  assert.equal(run([I, old]).status, 'exact-correctable-combined-span');
  assert.equal(run([I, added]).status, 'exact-correctable-combined-span');
  const combined = run([I, old, added]);
  assert.equal(combined.status, 'combined-span-not-correctable');
  assert.equal(combined.certificate?.crossPairFailures, 2);
  assert.deepEqual(combined.certificate?.normalizedLoss, { numerator: '2', denominator: '9' });
  assert.equal(combined.certificate?.firstFailure?.leftErrorId, 'X1');
  assert.equal(combined.certificate?.firstFailure?.rightErrorId, 'X2X3');
});
