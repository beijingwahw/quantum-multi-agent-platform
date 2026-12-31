import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyNonpauliSyndromeDecomposition } from '../src/research/nonpauli-syndrome-decomposition.js';
const c = (r: number, i = 0) => ({ realNumerator: r, imaginaryNumerator: i, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(j === i ? 1 : 0));
const matrix = (n: number, identity: number, flip: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c(i === j ? identity : 0, (i ^ 1) === j ? flip : 0)),
  );
const r = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  errors: [
    { id: 'I', family: 'existing' as const, matrix: matrix(4, 1, 0) },
    { id: 'I+iX', family: 'new' as const, matrix: matrix(4, 1, 1) },
    { id: 'duplicate-span', family: 'new' as const, matrix: matrix(4, 2, 2) },
  ],
  maxRationalBits: 256,
  maxWork: 100000,
};
test('exact Gram orthogonalization and physical span replay reveal two nonredundant syndrome sectors', () => {
  const e = certifyNonpauliSyndromeDecomposition(r);
  assert.equal(e.status, 'exact-orthogonal-syndrome-span');
  assert.equal(e.decomposition?.rank, 2);
  assert.equal(e.decomposition?.physicalSubspaceDimension, 4);
  assert.deepEqual(e.decomposition?.redundantErrorIds, ['duplicate-span']);
  assert.deepEqual(
    e.decomposition?.syndromes.map((s) => s.commonSquaredNorm),
    [
      { numerator: '1', denominator: '1' },
      { numerator: '1', denominator: '1' },
    ],
  );
  assert.equal(
    certifyNonpauliSyndromeDecomposition({ ...r, maxWork: 200 }).status,
    'combined-error-span-not-certified',
  );
});
test('logical-changing errors cannot be upgraded into a recovery witness', () => {
  const logicalX = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => c((i ^ 2) === j ? 1 : 0)),
  );
  const e = certifyNonpauliSyndromeDecomposition({
    ...r,
    errors: [r.errors[0]!, { id: 'logical', family: 'new', matrix: logicalX }],
  });
  assert.equal(e.status, 'combined-error-span-not-certified');
});
