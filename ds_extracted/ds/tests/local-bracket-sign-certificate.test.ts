import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyLocalBracketSigns } from '../src/research/local-bracket-sign-certificate.js';
const density = (values: Record<string, number>, denominator: number) => ({
  contextId: 'two-spin',
  factors: ['A', 'B'] as const,
  denominator,
  coefficients: Object.entries(values).map(([pauli, numerator]) => ({ pauli, numerator })),
});
test('a Bell state allows only common orientation reversal, not an independent local transpose', () => {
  const r = certifyLocalBracketSigns(density({ II: 1, XX: 1, YY: -1, ZZ: 1 }, 1));
  assert.equal(r.admissibleCount, 2);
  assert.deepEqual(
    r.cases.map((c) => c.inertia.negative),
    [0, 1, 1, 0],
  );
  assert.deepEqual(r.cases[0]!.inertia, { negative: 0, zero: 3, positive: 1 });
  assert.ok(r.cases.every((c) => c.characteristicEqualityForTransposedLocalGenerators));
});
test('product and noisy boundary admit all four choices, with exact equality at PPT transition', () => {
  const product = certifyLocalBracketSigns(density({ II: 1, YI: 1, IY: 1, YY: 1 }, 1));
  assert.equal(product.admissibleCount, 4);
  assert.equal(
    product.densityDigest,
    certifyLocalBracketSigns(density({ YY: 2, IY: 2, II: 2, YI: 2, XX: 0 }, 2)).densityDigest,
  );
  const threshold = certifyLocalBracketSigns(density({ II: 3, XX: 1, YY: -1, ZZ: 1 }, 3));
  assert.equal(threshold.admissibleCount, 4);
  assert.equal(threshold.cases[1]!.inertia.zero, 1);
  const above = certifyLocalBracketSigns(density({ II: 100, XX: 34, YY: -34, ZZ: 34 }, 100));
  assert.equal(above.admissibleCount, 2);
});
test('unit trace and physical original density are mandatory, not a posterior fit choice', () => {
  assert.throws(
    () => certifyLocalBracketSigns(density({ II: 1, XX: 1, YY: 1, ZZ: 1 }, 1)),
    /positive semidefinite/,
  );
  assert.throws(() => certifyLocalBracketSigns(density({ II: 1 }, 2)), /trace/);
  assert.throws(() => certifyLocalBracketSigns(density({ II: 1, ZZ: 2 }, 1)), /coefficient/);
});
