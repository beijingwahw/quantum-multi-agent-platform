import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  quadratizeCubicBoolean as quad,
  type CubicBooleanQuadratizationRequest,
} from '../src/research/cubic-boolean-quadratization.js';
const r: CubicBooleanQuadratizationRequest = {
  contextId: 'hubo',
  variables: ['a', 'b', 'c', 'd'],
  objectiveSense: 'minimize',
  terms: [
    { variables: [0, 1, 2], coefficient: 5 },
    { variables: [0, 1, 3], coefficient: -7 },
    { variables: [2], coefficient: 2 },
  ],
  maxWork: 100000,
};
function energy(
  terms: ReadonlyArray<{ variables: readonly number[]; coefficient: string }>,
  bits: number,
) {
  return terms.reduce(
    (v, t) => v + (t.variables.every((i) => (bits & (1 << i)) !== 0) ? BigInt(t.coefficient) : 0n),
    0n,
  );
}
test('mixed-sign shared pair requires one auxiliary and exact penalty 8, not sum-absolute 13', () => {
  const a = quad(r);
  assert.equal(a.minimumPairAuxiliaries, 1);
  assert.equal(a.auxiliaries[0]?.penalty, '8');
  for (let x = 0; x < 16; x++) {
    const y = (x & 3) === 3 ? 1 : 0,
      original = energy(a.originalNormalizedTerms, x);
    assert.equal(energy(a.quadraticTerms, x | (y << 4)), original);
    assert.ok(energy(a.quadraticTerms, x | ((1 - y) << 4)) > original);
  }
  assert.equal(a.hardwareProgrammingOrAdvantageProved, false);
});
test('32 independently enumerated small pair-cover and all-auxiliary energy minima agree', () => {
  const triples: number[][] = [];
  for (let a = 0; a < 5; a++)
    for (let b = a + 1; b < 5; b++) for (let c = b + 1; c < 5; c++) triples.push([a, b, c]);
  const pairs: number[][] = [];
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) pairs.push([a, b]);
  for (let trial = 0; trial < 32; trial++) {
    const chosen = triples.filter((_t, i) => (trial * 7 + i * 13 + trial * i) % 5 < 3);
    const q = {
      ...r,
      variables: ['0', '1', '2', '3', '4'],
      terms: chosen.map((variables, i) => ({
        variables,
        coefficient: i % 2 === 0 ? i + 1 : -i - 1,
      })),
      objectiveSense: trial % 2 === 0 ? ('minimize' as const) : ('maximize' as const),
    };
    const a = quad(q);
    let minimum = Infinity;
    for (let mask = 0; mask < 1 << pairs.length; mask++) {
      const selected = pairs.filter((_p, i) => (mask & (1 << i)) !== 0);
      if (chosen.every((t) => selected.some((p) => p.every((x) => t.includes(x)))))
        minimum = Math.min(minimum, selected.length);
    }
    assert.equal(a.minimumPairAuxiliaries, minimum);
    for (let x = 0; x < 32; x++) {
      const original = energy(a.originalNormalizedTerms, x);
      let opt: bigint | null = null;
      for (let y = 0; y < 1 << a.minimumPairAuxiliaries; y++) {
        const v = energy(a.quadraticTerms, x | (y << 5));
        if (opt === null || v < opt) opt = v;
        if (v === original)
          assert.ok(
            a.auxiliaries.every(
              (g) =>
                ((y >> (g.index - 5)) & 1) === Number(g.pair.every((i) => (x & (1 << i)) !== 0)),
            ),
          );
      }
      assert.equal(opt, original);
    }
  }
});
