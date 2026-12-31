import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyKlPauliSpan,
  type KlPauliSpanRequest,
  type KlError,
} from '../src/research/knill-laflamme-pauli-span.js';
const term = (word: string, re = 1, im = 0) => ({
  word,
  coefficient: { realNumerator: re, imaginaryNumerator: im, denominator: 1 },
});
const e = (id: string, ...terms: Array<ReturnType<typeof term>>): KlError => ({ id, terms });
const rep3: KlPauliSpanRequest = {
  qubits: 3,
  stabilizers: [
    { word: 'ZZI', sign: 1 },
    { word: 'IZZ', sign: 1 },
  ],
  oldErrors: [e('I', term('III')), e('single', term('XII'))],
  newErrors: [e('double', term('IXX'))],
  maxTerms: 1000,
  maxRationalBits: 128,
};
test('old and new individually correctable can fail a cross term', () => {
  assert.equal(
    certifyKlPauliSpan({ ...rep3, newErrors: [] }).status,
    'correctable-on-declared-span',
  );
  assert.equal(
    certifyKlPauliSpan({ ...rep3, oldErrors: [rep3.oldErrors[0]!] }).status,
    'correctable-on-declared-span',
  );
  const r = certifyKlPauliSpan(rep3);
  assert.equal(r.status, 'not-correctable');
  if (r.status === 'not-correctable')
    assert.deepEqual([r.witness.left, r.witness.right], ['single', 'double']);
  assert.equal(certifyKlPauliSpan({ ...rep3, maxTerms: 1 }).status, 'budget-exhausted');
});
test('coherent cancellation depends on signed stabilizer and cannot be split into incoherent errors', () => {
  const plus: KlPauliSpanRequest = {
    ...rep3,
    qubits: 2,
    stabilizers: [{ word: 'ZZ', sign: 1 }],
    oldErrors: [e('identity', term('II'))],
    newErrors: [e('coherent', term('ZI'), term('IZ', -1))],
  };
  assert.equal(certifyKlPauliSpan(plus).status, 'correctable-on-declared-span');
  assert.equal(
    certifyKlPauliSpan({ ...plus, stabilizers: [{ word: 'ZZ', sign: -1 }] }).status,
    'not-correctable',
  );
  assert.equal(
    certifyKlPauliSpan({ ...plus, newErrors: [e('a', term('ZI')), e('b', term('IZ', -1))] }).status,
    'not-correctable',
  );
  assert.throws(
    () =>
      certifyKlPauliSpan({
        ...plus,
        stabilizers: [
          { word: 'ZZ', sign: 1 },
          { word: 'ZZ', sign: -1 },
        ],
      }),
    /Dependent/,
  );
  assert.throws(
    () =>
      certifyKlPauliSpan({
        ...plus,
        stabilizers: [
          { word: 'ZZ', sign: 1 },
          { word: 'XI', sign: 1 },
        ],
      }),
    /Noncommuting/,
  );
});
test('independent dense integer-complex matrix columns agree for seeded coherent two-qubit error sets', () => {
  let s = 334;
  const draw = (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 16) % n;
  };
  type C = readonly [number, number];
  const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
  const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const conj = (a: C): C => [a[0], -a[1]];
  const dot = (a: readonly C[], b: readonly C[]): C =>
    a.reduce<C>((acc, z, i) => add(acc, mul(conj(z), b[i]!)), [0, 0]);
  function apply(error: KlError, index: number): C[] {
    const result: C[] = Array.from({ length: 4 }, () => [0, 0]);
    for (const t of error.terms) {
      let dest = index;
      let z: C = [Number(t.coefficient.realNumerator), Number(t.coefficient.imaginaryNumerator)];
      for (const [i, p] of [...t.word].entries()) {
        const bit = (index >>> i) & 1;
        if (p === 'Z') z = mul(z, [bit ? -1 : 1, 0]);
        if (p === 'Y') z = mul(z, [0, bit ? -1 : 1]);
        if (p === 'X' || p === 'Y') dest ^= 1 << i;
      }
      result[dest] = add(result[dest]!, z);
    }
    return result;
  }
  const zero = (a: C) => a[0] === 0 && a[1] === 0;
  for (let trial = 0; trial < 80; trial++) {
    const sign = draw(2) === 0 ? 1 : -1;
    const codespace = sign === 1 ? [0, 3] : [1, 2];
    const errors = Array.from({ length: 3 }, (_, i) =>
      e(
        String(i),
        ...Array.from({ length: 3 }, () => {
          const word = Array.from({ length: 2 }, () => 'IXYZ'[draw(4)]!).join('');
          return term(word, draw(3) - 1, draw(3) - 1);
        }),
      ),
    );
    let good = true;
    for (const a of errors)
      for (const b of errors) {
        const [a0, a1] = codespace.map((i) => apply(a, i));
        const [b0, b1] = codespace.map((i) => apply(b, i));
        const m0 = dot(a0!, b0!),
          m1 = dot(a1!, b1!);
        if (!zero(dot(a0!, b1!)) || !zero(dot(a1!, b0!)) || m0[0] !== m1[0] || m0[1] !== m1[1])
          good = false;
      }
    const r = certifyKlPauliSpan({
      qubits: 2,
      stabilizers: [{ word: 'ZZ', sign }],
      oldErrors: errors.slice(0, 1),
      newErrors: errors.slice(1),
      maxTerms: 1000,
      maxRationalBits: 128,
    });
    assert.equal(r.status, good ? 'correctable-on-declared-span' : 'not-correctable');
  }
});
