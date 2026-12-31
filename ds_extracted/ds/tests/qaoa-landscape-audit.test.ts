import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezeQaoaLandscape,
  auditQaoaMatchedLandscape,
  type QaoaLandscapePlan,
  type QaoaLandscapeCohort,
} from '../src/research/qaoa-landscape-audit.js';

const plan: QaoaLandscapePlan = {
  variables: 2,
  objective: { constant: 0, linear: [0, 2], couplings: [] },
  penalty: { constant: 10, linear: [-10, -10], couplings: [{ i: 0, j: 1, coefficient: 20 }] },
  grid: [
    { id: 'g0', gamma: 0, beta: 0 },
    { id: 'g1', gamma: 0.1, beta: 0.2 },
  ],
  maxWork: 10000,
};
function cohort(id: string, rows: ReadonlyArray<readonly number[]>): QaoaLandscapeCohort {
  const f = freezeQaoaLandscape(plan);
  return {
    planDigest: f.digest,
    cohortId: id,
    costLayer: f.expectedCostLayer,
    points: rows.map((counts, i) => ({
      id: 'g' + i,
      counts: counts.flatMap((count, state) => (count > 0 ? [{ state, count }] : [])),
    })),
  };
}
test('synthetic matched grids separate feasibility compression from within-feasible quality', () => {
  const ideal = cohort('ideal', [
    [0, 50, 50, 0],
    [50, 0, 0, 50],
  ]);
  const condition = cohort('declared-mixture', [
    [25, 75, 75, 25],
    [75, 25, 25, 75],
  ]);
  const r = auditQaoaMatchedLandscape(plan, ideal, condition);
  assert.deepEqual(r.compression, {
    total: { numerator: '1', denominator: '2' },
    penalty: { numerator: '1', denominator: '2' },
    objective: null,
  });
  assert.deepEqual(r.condition[0]!.feasible, { numerator: '3', denominator: '4' });
  assert.deepEqual(r.condition[0]!.conditionalObjective, { numerator: '1', denominator: '1' });
  assert.deepEqual(r.condition[0]!.conditionalOptimal, { numerator: '1', denominator: '2' });
  assert.equal(r.ideal[1]!.conditionalObjective, null);
  assert.equal(r.bestFeasibleObjective, '0');
  assert.deepEqual(r.idealBestIds, ['g0']);
  assert.deepEqual(r.conditionBestIds, ['g0']);
});
test('within-feasible objective landscape can change while violation span remains unidentifiable', () => {
  const ideal = cohort('ideal', [
    [0, 100, 0, 0],
    [0, 0, 100, 0],
  ]);
  const observed = cohort('obs', [
    [0, 75, 25, 0],
    [0, 25, 75, 0],
  ]);
  const r = auditQaoaMatchedLandscape(plan, ideal, observed);
  assert.deepEqual(r.compression.total, { numerator: '1', denominator: '2' });
  assert.deepEqual(r.compression.objective, r.compression.total);
  assert.equal(r.compression.penalty, null);
  assert.deepEqual(r.condition[0]!.feasible, { numerator: '1', denominator: '1' });
});
test('wrong sign or factor of the declared cost layer is rejected before landscape metrics', () => {
  const a = cohort('a', [
      [0, 2, 1, 0],
      [1, 0, 0, 1],
    ]),
    b = { ...a, cohortId: 'b' };
  assert.throws(
    () =>
      auditQaoaMatchedLandscape(plan, a, {
        ...b,
        costLayer: { ...b.costLayer, fields4: b.costLayer.fields4.map((x) => -x) },
      }),
    /cost layer/,
  );
  assert.throws(
    () =>
      auditQaoaMatchedLandscape(plan, a, {
        ...b,
        costLayer: {
          ...b.costLayer,
          couplings4: b.costLayer.couplings4.map((x) => ({ ...x, coefficient: x.coefficient / 2 })),
        },
      }),
    /cost layer/,
  );
  assert.throws(() => auditQaoaMatchedLandscape(plan, a, { ...b, planDigest: 'wrong' }), /frozen/);
  assert.throws(
    () => auditQaoaMatchedLandscape(plan, a, { ...b, points: [b.points[0]!] }),
    /Incomplete/,
  );
  assert.throws(
    () =>
      auditQaoaMatchedLandscape(plan, a, {
        ...b,
        points: [
          ...b.points.slice(0, 1),
          {
            id: 'g1',
            counts: [
              { state: 0, count: 1 },
              { state: 0, count: 1 },
            ],
          },
        ],
      }),
    /Invalid/,
  );
});
test('64 independent computational-basis checks validate quarter-scaled Ising coefficients up to one global phase', () => {
  let seed = 197;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const n = 1 + draw(5);
    const q = () => ({
      constant: draw(9) - 4,
      linear: Array.from({ length: n }, () => draw(21) - 10),
      couplings: Array.from({ length: n }, (_, i) =>
        Array.from({ length: n - i - 1 }, (_, j) => ({
          i,
          j: i + j + 1,
          coefficient: draw(11) - 5,
        })),
      ).flat(),
    });
    const a = { ...plan, variables: n, objective: q(), penalty: q() };
    const compiled = freezeQaoaLandscape(a).expectedCostLayer;
    let shift: number | undefined;
    for (let x = 0; x < 1 << n; x++) {
      const evalQ = (q: QaoaLandscapePlan['objective']) =>
        q.constant +
        q.linear.reduce((s, v, i) => s + v * ((x >> i) & 1), 0) +
        q.couplings.reduce((s, e) => s + e.coefficient * ((x >> e.i) & 1) * ((x >> e.j) & 1), 0);
      const z = (i: number) => 1 - 2 * ((x >> i) & 1);
      const E4 =
        compiled.fields4.reduce((s, v, i) => s + v * z(i), 0) +
        compiled.couplings4.reduce((s, e) => s + e.coefficient * z(e.i) * z(e.j), 0);
      const d = 4 * (evalQ(a.objective) + evalQ(a.penalty)) - E4;
      shift ??= d;
      assert.equal(d, shift);
    }
  }
});
