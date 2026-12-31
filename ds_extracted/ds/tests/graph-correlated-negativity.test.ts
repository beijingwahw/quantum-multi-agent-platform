import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyGraphCorrelatedNegativity } from '../src/research/graph-correlated-negativity.js';
import { certifyGraphDephasingNegativity } from '../src/research/graph-dephasing-negativity.js';
const base = { adjacency: ['01', '10'], region: [0], denominator: '100', maxWork: 1_000_000 };
test('same individual 10 percent Z error rates can have different exact entanglement', () => {
  const shared = certifyGraphCorrelatedNegativity({
    ...base,
    categories: [
      { mask: '00', weight: '90' },
      { mask: '11', weight: '10' },
    ],
  });
  const independent = certifyGraphCorrelatedNegativity({
    ...base,
    categories: [
      { mask: '00', weight: '81' },
      { mask: '01', weight: '9' },
      { mask: '10', weight: '9' },
      { mask: '11', weight: '1' },
    ],
  });
  const exclusive = certifyGraphCorrelatedNegativity({
    ...base,
    categories: [
      { mask: '00', weight: '80' },
      { mask: '01', weight: '10' },
      { mask: '10', weight: '10' },
    ],
  });
  assert.deepEqual(shared.siteMarginals, independent.siteMarginals);
  assert.deepEqual(shared.siteMarginals, exclusive.siteMarginals);
  assert.deepEqual(shared.traceNorm, { numerator: '9', denominator: '5' });
  assert.deepEqual(independent.traceNorm, { numerator: '81', denominator: '50' });
  assert.deepEqual(exclusive.traceNorm, { numerator: '8', denominator: '5' });
});
test('24 independently factorized categorical distributions match exact separate-component implementation', () => {
  let seed = 16;
  const rand = (m: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 7) % m;
  for (let t = 0; t < 24; t++) {
    const n = 2 + rand(5),
      g = Array.from({ length: n }, () => Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) g[i]![j] = g[j]![i] = rand(2);
    const adjacency = g.map((v) => v.join('')),
      region = Array.from({ length: n }, (_, i) => i).filter(() => rand(2) === 1);
    const p = Array.from({ length: n }, () => rand(5)),
      denominator = 5n ** BigInt(n);
    const categories = Array.from({ length: 1 << n }, (_, x) => ({
      mask: Array.from({ length: n }, (_, i) => String((x >> i) & 1)).join(''),
      weight: String(p.reduce((s, v, i) => s * BigInt((x & (1 << i)) !== 0 ? v : 5 - v), 1n)),
    }));
    const exact = certifyGraphCorrelatedNegativity({
      adjacency,
      region,
      denominator: String(denominator),
      categories,
      maxWork: 1_000_000,
    });
    const independent = certifyGraphDephasingNegativity({
      adjacency,
      region,
      independentZ: p.map((numerator) => ({ numerator, denominator: 5 })),
      maxComponentQubits: 16,
      maxWork: 1_000_000,
    });
    assert.deepEqual(exact.traceNorm, independent.traceNorm);
  }
});
test('unnormalized, duplicate and over-budget evidence fail closed', () => {
  assert.throws(
    () => certifyGraphCorrelatedNegativity({ ...base, categories: [{ mask: '00', weight: '99' }] }),
    /normalize/,
  );
  assert.throws(
    () =>
      certifyGraphCorrelatedNegativity({
        ...base,
        categories: [
          { mask: '00', weight: '50' },
          { mask: '00', weight: '50' },
        ],
      }),
    /Duplicate/,
  );
  assert.equal(
    certifyGraphCorrelatedNegativity({
      ...base,
      categories: [{ mask: '00', weight: '100' }],
      maxWork: 1,
    }).status,
    'budget-exceeded',
  );
});
test('graph stabilizer Pauli errors merge in the effective Z basis rather than falsely adding entropy', async () => {
  const { certifyGraphPauliNegativity } =
    await import('../src/research/graph-correlated-negativity.js');
  const r = certifyGraphPauliNegativity({
    ...base,
    pauliCategories: [
      { x: '00', z: '00', weight: '50' },
      { x: '10', z: '01', weight: '50' },
    ],
  });
  assert.equal(r.effectiveCategories, 1);
  assert.deepEqual(r.certificate.traceNorm, { numerator: '2', denominator: '1' });
  const merged = certifyGraphPauliNegativity({
    ...base,
    pauliCategories: [
      { x: '10', z: '00', weight: '60' },
      { x: '00', z: '01', weight: '40' },
    ],
  });
  assert.equal(merged.effectiveCategories, 1);
  assert.deepEqual(merged.certificate.traceNorm, { numerator: '2', denominator: '1' });
});
