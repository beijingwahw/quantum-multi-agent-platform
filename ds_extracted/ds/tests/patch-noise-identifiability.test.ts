import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluatePatchNoiseIdentifiability,
  type PatchNoiseIdentifiabilityRequest,
} from '../src/research/patch-noise-identifiability.js';
const fixture: PatchNoiseIdentifiabilityRequest = {
  detectorIds: ['a', 'b', 'c'],
  mechanisms: [
    { id: 'ab', parameterId: 'ab', detectorIds: ['a', 'b'] },
    { id: 'ac', parameterId: 'ac', detectorIds: ['a', 'c'] },
    { id: 'bc', parameterId: 'bc', detectorIds: ['b', 'c'] },
  ],
  patches: ['a', 'b', 'c'].map((id) => ({ id, detectorIds: [id] })),
  assumption: 'independent-below-half',
  maxWork: 100000,
  maxExactColumns: 128,
  maxIntegerBits: 128,
};
test('patch incidence matrix with determinant -2 is full rational rank despite singular GF(2)', () => {
  const r = evaluatePatchNoiseIdentifiability(fixture);
  assert.equal(r.status, 'identifiable');
  assert.equal(r.modularRank, 3);
  assert.equal(r.exactRank, 3);
});
test('deficient patches yield a verified integer kernel, while modular-only never overclaims deficiency', () => {
  const req = { ...fixture, patches: fixture.patches.slice(0, 2) };
  const r = evaluatePatchNoiseIdentifiability(req);
  assert.equal(r.status, 'nonidentifiable');
  assert.equal(r.exactRank, 2);
  const w = r.integerKernelWitness!.map(BigInt);
  assert.ok(w.some((v) => v !== 0n));
  assert.equal(w[0]! + w[1]!, 0n);
  assert.equal(w[0]! + w[2]!, 0n);
  const modular = evaluatePatchNoiseIdentifiability({ ...req, maxExactColumns: 0 });
  assert.equal(modular.status, 'undetermined');
  assert.equal(modular.modularRank, 2);
  assert.equal(modular.integerKernelWitness, null);
  assert.equal(
    evaluatePatchNoiseIdentifiability({ ...fixture, maxWork: 1 }).status,
    'undetermined',
  );
});
test('time-tied parameters count multiplicity and zero detector support is unidentifiable', () => {
  const tied = evaluatePatchNoiseIdentifiability({
    ...fixture,
    mechanisms: fixture.mechanisms.map((m) => ({ ...m, parameterId: 'one' })),
    patches: fixture.patches.slice(0, 1),
  });
  assert.equal(tied.status, 'identifiable');
  assert.deepEqual(tied.parameterOrder, ['one']);
  const hidden = evaluatePatchNoiseIdentifiability({
    ...fixture,
    mechanisms: [...fixture.mechanisms, { id: 'hidden', parameterId: 'hidden', detectorIds: [] }],
  });
  assert.equal(hidden.status, 'nonidentifiable');
  assert.equal(hidden.exactRank, 3);
  assert.notEqual(hidden.integerKernelWitness![hidden.parameterOrder.indexOf('hidden')], '0');
});

test('canonical patch row order is invariant to caller ordering and tied multiplicity is not binary parity', () => {
  const a = evaluatePatchNoiseIdentifiability(fixture);
  const b = evaluatePatchNoiseIdentifiability({
    ...fixture,
    mechanisms: [...fixture.mechanisms].reverse(),
    patches: [...fixture.patches].reverse(),
    detectorIds: [...fixture.detectorIds].reverse(),
  });
  assert.deepEqual(a, b);
  const tiedTwo = evaluatePatchNoiseIdentifiability({
    ...fixture,
    mechanisms: [
      { id: 'a1', parameterId: 'a', detectorIds: ['a'] },
      { id: 'a2', parameterId: 'a', detectorIds: ['a'] },
    ],
    patches: [fixture.patches[0]!],
  });
  assert.equal(tiedTwo.status, 'identifiable');
});

test('exact structural rank and null witness agree with independent integer minors on small random layouts', () => {
  const combinations = (n: number, k: number): number[][] => {
    const out: number[][] = [];
    function visit(start: number, a: number[]) {
      if (a.length === k) {
        out.push(a);
        return;
      }
      for (let j = start; j < n; j++) visit(j + 1, [...a, j]);
    }
    visit(0, []);
    return out;
  };
  const det = (matrix: ReadonlyArray<readonly bigint[]>): bigint => {
    if (matrix.length === 0) return 1n;
    return matrix[0]!.reduce(
      (s, v, i) =>
        s +
        (i % 2 ? -1n : 1n) * v * det(matrix.slice(1).map((row) => row.filter((_, j) => j !== i))),
      0n,
    );
  };
  let seed = 52;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let trial = 0; trial < 40; trial++) {
    const n = 1 + random(5),
      m = 1 + random(5),
      matrix = Array.from({ length: m }, () => Array.from({ length: n }, () => BigInt(random(2))));
    const detectorIds = Array.from({ length: m }, (_, i) => String(i)),
      mechanisms = Array.from({ length: n }, (_, j) => ({
        id: String(j),
        parameterId: String(j),
        detectorIds: detectorIds.filter((_, i) => matrix[i]![j] === 1n),
      }));
    const r = evaluatePatchNoiseIdentifiability({
      ...fixture,
      detectorIds,
      mechanisms,
      patches: detectorIds.map((id) => ({ id, detectorIds: [id] })),
    });
    let rank = 0;
    for (let k = 1; k <= Math.min(m, n); k++)
      if (
        combinations(m, k).some((rows) =>
          combinations(n, k).some(
            (cols) => det(rows.map((i) => cols.map((j) => matrix[i]![j]!))) !== 0n,
          ),
        )
      )
        rank = k;
    assert.equal(r.exactRank, rank);
    assert.equal(r.status, rank === n ? 'identifiable' : 'nonidentifiable');
    if (r.integerKernelWitness) {
      const w = r.integerKernelWitness.map(BigInt);
      assert.ok(matrix.every((row) => row.reduce((sum, v, i) => sum + v * w[i]!, 0n) === 0n));
    }
  }
});
