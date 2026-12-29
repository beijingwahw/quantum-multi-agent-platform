import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateIqpProductEnergy } from '../src/research/iqp-product-energy.js';
import { optimizeIqpOrthogonalGibbs } from '../src/research/iqp-orthogonal-gibbs.js';
const zero = { rx: 0, ry: 0, rz: 0 },
  budget = { maxTerms: 20000, maxOperations: 1_000_000 };
test('sparse Heisenberg energy agrees with full Schrödinger statevectors over all basis inputs', () => {
  let seed = 51;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
  for (let t = 0; t < 24; t++) {
    const n = 2 + (t % 5),
      rot = () => ({ rx: 2 * rand(), ry: 2 * rand(), rz: 2 * rand() }),
      edges: Array<{ left: number; right: number }> = [];
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) if (rand() > -0.15) edges.push({ left: i, right: j });
    const config = {
      qubits: n,
      before: Array.from({ length: n }, rot),
      after: Array.from({ length: n }, rot),
      iqp: edges.map((e) => ({ ...e, angle: 2 * rand() })),
      zz: edges.map((e) => ({ ...e, coefficient: 2 * rand() })),
      xCoefficients: Array.from({ length: n }, rand),
    };
    const dense = optimizeIqpOrthogonalGibbs({ ...config, beta: 1 });
    for (let w = 0; w < 1 << n; w++) {
      const basisBits = Array.from({ length: n }, (_, q) => String((w >> q) & 1)).join('');
      const sparse = evaluateIqpProductEnergy({ ...config, basisBits, ...budget });
      assert.equal(sparse.status, 'evaluated');
      assert.ok(Math.abs(sparse.energy - dense.basisEnergies[w]!) < 1e-10);
    }
  }
});
test('96-qubit chain is evaluated without statevector allocation and matches analytic product contrast', () => {
  const n = 96,
    phi = 0.3,
    edges = Array.from({ length: n - 1 }, (_, i) => ({ left: i, right: i + 1 }));
  const result = evaluateIqpProductEnergy({
    qubits: n,
    basisBits: '0'.repeat(n),
    before: Array.from({ length: n }, () => ({ ...zero, ry: Math.PI / 2 })),
    after: Array.from({ length: n }, () => zero),
    iqp: edges.map((e) => ({ ...e, angle: phi })),
    zz: edges.map((e) => ({ ...e, coefficient: 1 })),
    xCoefficients: Array<number>(n).fill(-1),
    ...budget,
  });
  const expected = -2 * Math.cos(phi) - (n - 2) * Math.cos(phi) ** 2;
  assert.equal(result.status, 'evaluated');
  assert.equal(result.allocatedStatevector, false);
  assert.ok(Math.abs(result.energy - expected) < 1e-10);
});
test('sparse branch work exhaustion never returns a partial energy', () => {
  const r = evaluateIqpProductEnergy({
    qubits: 2,
    basisBits: '00',
    before: [zero, zero],
    after: [zero, zero],
    iqp: [{ left: 0, right: 1, angle: 0.3 }],
    zz: [],
    xCoefficients: [1, 1],
    maxTerms: 1,
    maxOperations: 1,
  });
  assert.equal(r.status, 'budget-exceeded');
  assert.equal(r.energy, null);
});
