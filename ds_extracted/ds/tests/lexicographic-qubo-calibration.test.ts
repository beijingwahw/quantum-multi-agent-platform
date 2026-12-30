import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calibrateLexicographicQubo,
  type LexicographicQuboRequest,
} from '../src/research/lexicographic-qubo-calibration.js';
const base: LexicographicQuboRequest = {
  variables: 1,
  criteria: [
    { id: 'violation', constant: 0, linear: [1], couplings: [] },
    { id: 'cost', constant: 0, linear: [-5], couplings: [] },
  ],
  additiveTolerance: 2,
  maxStates: 2,
  maxWork: 10000,
  maxWeightedSolves: 10,
};
test('critical equality is unsafe under tie breaking; strict robust integer weight is exact', () => {
  const r = calibrateLexicographicQubo(base);
  assert.deepEqual(r.weights, ['8', '1']);
  assert.deepEqual(r.lexicographicMinimum, ['0', '0']);
  assert.deepEqual(r.stages[0]!.robustCriticalWeight, { numerator: '7', denominator: '1' });
  assert.equal(r.stages[0]!.minimumEarlierPriorityViolationGap, '3');
  assert.equal(r.stages[0]!.exactBreakpointTraceStatus, 'complete');
  assert.deepEqual(
    r.stages[0]!.exactBreakpointTrace.map((t) => [t.weight.numerator, t.primaryGap]),
    [
      ['1', '1'],
      ['5', '1'],
      ['6', '0'],
    ],
  );
  const noReplay = calibrateLexicographicQubo({ ...base, maxWeightedSolves: 0 });
  assert.equal(noReplay.stages[0]!.exactBreakpointTraceStatus, 'budget-exhausted');
  assert.deepEqual(noReplay.weights, r.weights);
});
test('same-prefix objective loss is reported separately from guaranteed earlier priorities', () => {
  const r = calibrateLexicographicQubo({
    ...base,
    variables: 2,
    maxStates: 4,
    criteria: [
      { id: 'violation', constant: 0, linear: [1, 0], couplings: [] },
      { id: 'cost', constant: 0, linear: [-5, 1], couplings: [] },
    ],
  });
  assert.equal(r.stages[0]!.everyToleranceResponseLexOptimal, false);
  assert.equal(r.stages[0]!.minimumSamePrefixCostGap, '1');
  assert.equal(r.nearOptimalStates, 2);
  assert.deepEqual(r.weights, ['8', '1']);
});
test('64 independent exhaustive integer QUBO tables verify lex optimum, strict lower-priority margin and reconstructed scalar', () => {
  let seed = 63;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const n = 4,
      L = 2 + draw(3),
      epsilon = draw(5);
    const criteria = Array.from({ length: L }, (_, k) => ({
      id: 'f' + k,
      constant: draw(9) - 4,
      linear: Array.from({ length: n }, () => draw(19) - 9),
      couplings: Array.from({ length: n }, (_, i) =>
        Array.from({ length: n - i - 1 }, (_, z) => ({
          i,
          j: i + z + 1,
          coefficient: draw(11) - 5,
        })),
      ).flat(),
    }));
    const raw = Array.from({ length: 1 << n }, (_, mask) =>
      criteria.map(
        (c) =>
          c.constant +
          c.linear.reduce((s, v, i) => s + v * ((mask >> i) & 1), 0) +
          c.couplings.reduce(
            (s, e) => s + e.coefficient * ((mask >> e.i) & 1) * ((mask >> e.j) & 1),
            0,
          ),
      ),
    );
    const expected = [...raw].sort((a, b) => {
      for (const [i, v] of a.entries()) if (v !== b[i]) return v - b[i]!;
      return 0;
    })[0]!;
    const r = calibrateLexicographicQubo({
      variables: n,
      criteria,
      additiveTolerance: epsilon,
      maxStates: 16,
      maxWork: 100000,
      maxWeightedSolves: 128,
    });
    assert.deepEqual(r.lexicographicMinimum, expected.map(String));
    const scalar = raw.map((row) =>
      row.reduce((sum, v, i) => sum + BigInt(v) * BigInt(r.weights[i]!), 0n),
    );
    const min = scalar.reduce((a, b) => (a < b ? a : b));
    const q = r.weightedQubo;
    const actual = raw.map(
      (_, mask) =>
        BigInt(q.constant) +
        q.linear.reduce((s, v, i) => s + BigInt(v) * BigInt((mask >> i) & 1), 0n) +
        q.couplings.reduce(
          (s, e) => s + BigInt(e.coefficient) * BigInt(((mask >> e.i) & 1) * ((mask >> e.j) & 1)),
          0n,
        ),
    );
    assert.ok(actual.every((v, i) => v - actual[0]! === scalar[i]! - scalar[0]!));
    for (const [mask, v] of scalar.entries()) {
      if (v - min <= BigInt(epsilon))
        assert.deepEqual(raw[mask]!.slice(0, -1), expected.slice(0, -1));
      if (v === min) assert.deepEqual(raw[mask], expected);
    }
    // Independently replay each multiplier's minimality on that prior aggregate.
    let G = raw.map((a) => a[0]!);
    for (const [k, stage] of r.stages.entries()) {
      const gmin = Math.min(...G),
        f = raw.map((a) => a[k + 1]!);
      const bstar = Math.min(...f.filter((_, x) => G[x] === gmin));
      const w = Number(stage.strictIntegerMultiplier);
      const bad = G.map((g, x) => (g > gmin ? w * (g - gmin) + f[x]! - bstar : Infinity));
      assert.ok(Math.min(...bad) > epsilon);
      if (w > 1)
        assert.ok(
          Math.min(
            ...G.map((g, x) => (g > gmin ? (w - 1) * (g - gmin) + f[x]! - bstar : Infinity)),
          ) <= epsilon,
        );
      G = G.map((g, x) => w * (g - gmin) + f[x]!);
    }
  }
});
test('state, work and malformed coefficient budgets fail closed', () => {
  assert.throws(() => calibrateLexicographicQubo({ ...base, maxStates: 1 }), /state budget/);
  assert.throws(() => calibrateLexicographicQubo({ ...base, maxWork: 1 }), /work budget/);
  assert.throws(
    () =>
      calibrateLexicographicQubo({
        ...base,
        criteria: [...base.criteria, { id: 'cost', constant: 1, linear: [1], couplings: [] }],
      }),
    /Invalid/,
  );
});
