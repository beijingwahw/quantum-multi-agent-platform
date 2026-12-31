import assert from 'node:assert/strict';
import { test } from 'node:test';
import { censusCzzdBalancedInputLines } from '../src/research/czzd-balanced-root-census.js';
import { projectCzzdModularSignedCayleyToSU8 } from '../src/research/czzd-modular-signed-cayley-projection.js';
const identity = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => ({
      realNumerator: i === j ? '1' : '0',
      imaginaryNumerator: '0',
      denominator: '1',
    })),
  ),
  outputBasis = {
    u: { numerator: '1', denominator: '1' },
    v: { numerator: '0', denominator: '1' },
  };
test('balanced input line census isolates all real lines of a concrete nondegenerate SU8 target without claiming output symmetry', () => {
  const p = projectCzzdModularSignedCayleyToSU8({
      approximation: identity,
      fractionalGridBits: 8,
      maxRationalBits: 4096,
    }),
    r = {
      cubic: {
        exactUnitary: p.certificate.projection.certificate.matrix,
        outputBasis,
        maxRationalBits: 4096,
      },
      intervalPrecisionBits: 4,
      maxBisections: 1000,
      maxRootRationalBits: 4096,
    };
  const q = censusCzzdBalancedInputLines(r);
  assert.equal(q.status, 'certified-balanced-real-input-line-census');
  assert.ok((q.certificate?.rootIsolation.certificate?.projectiveDistinctRealRoots ?? 0) >= 1);
  assert.equal(q.certificate?.outputSymmetryEstablished, false);
  assert.equal(
    censusCzzdBalancedInputLines({ ...r, cubic: { ...r.cubic, exactUnitary: identity } }).status,
    'balanced-cubic-reference-withheld-or-degenerate',
  );
});
