import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quadratizeCubicBoolean as quad,
  type CubicBooleanQuadratizationRequest,
} from '../src/research/cubic-boolean-quadratization.js';
import { expandCubicDiagonalPauli as expand } from '../src/research/cubic-diagonal-pauli-expansion.js';
const r: CubicBooleanQuadratizationRequest = {
  contextId: 'pauli',
  variables: ['a', 'b', 'c', 'd'],
  objectiveSense: 'minimize',
  terms: [
    { variables: [0, 1, 2], coefficient: 5 },
    { variables: [0, 1, 3], coefficient: -7 },
    { variables: [], coefficient: 3 },
  ],
  maxWork: 10000,
};
const q = quad(r);
function energy(a: ReturnType<typeof expand>, bits: number) {
  return (
    BigInt(a.globalEnergyOffset.numerator) +
    a.rotations.reduce(
      (v, t) =>
        v +
        BigInt(t.pauliCoefficientNumerator) *
          (t.support.filter((s) => (bits & (1 << Number(s.slice(1)))) !== 0).length % 2 ? -1n : 1n),
      0n,
    )
  );
}
test('native cubic and reduced diagonal Pauli expansion match every exact Boolean basis energy', () => {
  for (const encoding of ['native-cubic', 'pair-auxiliary-quadratic'] as const) {
    const a = expand({ reduction: r, reductionDigest: q.contextDigest, encoding }),
      terms = encoding === 'native-cubic' ? q.originalNormalizedTerms : q.quadraticTerms;
    for (let bits = 0; bits < 1 << a.qubits.length; bits++) {
      const e = terms.reduce(
        (v, t) =>
          v + (t.variables.every((i) => (bits & (1 << i)) !== 0) ? BigInt(t.coefficient) : 0n),
        0n,
      );
      assert.equal(energy(a, bits), 8n * e);
    }
    assert.equal(a.fullEncodingUnitaryEquivalenceClaimAllowed, false);
  }
  const a = expand({ reduction: r, reductionDigest: q.contextDigest, encoding: 'native-cubic' });
  assert.equal(a.maximumPhaseSupport, 3);
  const b = expand({
    reduction: r,
    reductionDigest: q.contextDigest,
    encoding: 'pair-auxiliary-quadratic',
  });
  assert.equal(b.maximumPhaseSupport, 2);
  assert.throws(
    () => expand({ reduction: r, reductionDigest: 'bad', encoding: 'native-cubic' }),
    /provenance/,
  );
});
