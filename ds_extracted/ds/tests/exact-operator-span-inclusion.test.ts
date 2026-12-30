import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactOperatorSpanInclusion } from '../src/research/exact-operator-span-inclusion.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const I = [
    [c(1), c(0)],
    [c(0), c(1)],
  ],
  X = [
    [c(0), c(1)],
    [c(1), c(0)],
  ],
  Z = [
    [c(1), c(0)],
    [c(0), c(-1)],
  ];
const r = {
  generators: [I, X, I],
  targets: [
    [
      [c(1, 0, 2), c(0, 1, 2)],
      [c(0, 1, 2), c(1, 0, 2)],
    ],
  ],
  maxRationalBits: 256,
  maxWork: 10000,
};
test('exact coherent operator inclusion reconstructs original generators and rejects independent directions', () => {
  const e = certifyExactOperatorSpanInclusion(r);
  assert.equal(e.status, 'exact-target-span-included');
  assert.equal(e.certificate?.generatorRank, 2);
  assert.deepEqual(e.certificate?.targets[0]?.coefficients, [
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '2' },
    { realNumerator: '0', imaginaryNumerator: '1', denominator: '2' },
    { realNumerator: '0', imaginaryNumerator: '0', denominator: '1' },
  ]);
  assert.equal(
    certifyExactOperatorSpanInclusion({ ...r, targets: [Z] }).status,
    'target-outside-declared-span',
  );
  assert.equal(
    certifyExactOperatorSpanInclusion({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});
