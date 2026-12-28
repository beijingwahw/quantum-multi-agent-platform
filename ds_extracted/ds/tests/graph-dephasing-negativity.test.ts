import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyGraphDephasingNegativity } from '../src/research/graph-dephasing-negativity.js';
import { certifyGraphCutEntanglement } from '../src/research/graph-cut-entanglement.js';
const base = { adjacency: ['01', '10'], region: [0], maxComponentQubits: 16, maxWork: 1_000_000 };
const rate = (numerator: number, denominator: number) => ({ numerator, denominator });
test('dephased Bell graph has exact rational trace norm and correct PPT boundary', () => {
  const r = certifyGraphDephasingNegativity({ ...base, independentZ: [rate(1, 10), rate(1, 10)] });
  assert.deepEqual(r.traceNorm, { numerator: '81', denominator: '50' });
  assert.equal(r.ppt, false);
  assert.ok(Math.abs(r.logNegativity - Math.log(1.62)) < 1e-12);
  const p = certifyGraphDephasingNegativity({ ...base, independentZ: [rate(3, 10), rate(3, 10)] });
  assert.equal(p.ppt, true);
  assert.equal(p.logNegativity, 0);
  const flipped = certifyGraphDephasingNegativity({
    ...base,
    independentZ: [rate(9, 10), rate(1, 10)],
  });
  assert.deepEqual(flipped.traceNorm, r.traceNorm);
});
test('independent disjoint crossing components multiply trace norms; local edges do not matter', () => {
  const g = ['0110', '1001', '1000', '0100'];
  const n = certifyGraphDephasingNegativity({
    adjacency: g,
    region: [0, 1],
    independentZ: Array.from({ length: 4 }, () => rate(1, 10)),
    maxComponentQubits: 16,
    maxWork: 1_000_000,
  });
  assert.deepEqual(n.componentSizes, [2, 2]);
  assert.deepEqual(n.traceNorm, { numerator: '6561', denominator: '2500' });
});
test('64 zero-noise seeded graphs match independent pure GF2 cut ebit identity', () => {
  let s = 19;
  const rand = (m: number) => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 7) % m;
  for (let t = 0; t < 64; t++) {
    const n = 2 + rand(7),
      g = Array.from({ length: n }, () => Array<number>(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) g[i]![j] = g[j]![i] = rand(2);
    const adjacency = g.map((r) => r.join('')),
      region = Array.from({ length: n }, (_, i) => i).filter(() => rand(2) === 1);
    const exact = certifyGraphCutEntanglement({ adjacency, region });
    const mixed = certifyGraphDephasingNegativity({
      adjacency,
      region,
      independentZ: Array.from({ length: n }, () => rate(0, 1)),
      maxComponentQubits: 16,
      maxWork: 1_000_000,
    });
    assert.deepEqual(mixed.traceNorm, { numerator: exact.schmidtRank, denominator: '1' });
  }
});
test('invalid rates and bounded component refusal do not claim a partial trace norm', () => {
  assert.equal(
    certifyGraphDephasingNegativity({
      ...base,
      independentZ: [rate(0, 1), rate(0, 1)],
      maxComponentQubits: 1,
    }).status,
    'budget-exceeded',
  );
  assert.throws(
    () => certifyGraphDephasingNegativity({ ...base, independentZ: [rate(2, 1), rate(0, 1)] }),
    /rate/,
  );
});
