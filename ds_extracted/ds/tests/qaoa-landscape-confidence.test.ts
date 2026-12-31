import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezeQaoaLandscape,
  type QaoaLandscapeCohort,
  type QaoaLandscapePlan,
} from '../src/research/qaoa-landscape-audit.js';
import {
  boundQaoaLandscapeShotConfidence,
  type QaoaShotConfidenceRequest,
} from '../src/research/qaoa-landscape-confidence.js';
const p: QaoaLandscapePlan = {
  variables: 2,
  objective: { constant: 0, linear: [0, 2], couplings: [] },
  penalty: { constant: 10, linear: [-10, -10], couplings: [{ i: 0, j: 1, coefficient: 20 }] },
  grid: [
    { id: 'g0', gamma: 0, beta: 0 },
    { id: 'g1', gamma: 0.1, beta: 0.2 },
  ],
  maxWork: 10000,
};
function cohort(
  id: string,
  scale: number,
  rows: ReadonlyArray<readonly number[]>,
): QaoaLandscapeCohort {
  const f = freezeQaoaLandscape(p);
  return {
    planDigest: f.digest,
    cohortId: id,
    costLayer: f.expectedCostLayer,
    points: rows.map((c, i) => ({
      id: 'g' + i,
      counts: c.flatMap((count, state) => (count > 0 ? [{ state, count: count * scale }] : [])),
    })),
  };
}
const fixture = (scale: number): QaoaShotConfidenceRequest => ({
  plan: p,
  errorProbability: 0.05,
  independentShotsDeclared: true,
  ideal: cohort('ideal', scale, [
    [0, 50, 50, 0],
    [50, 0, 0, 50],
  ]),
  condition: cohort('obs', scale, [
    [25, 75, 75, 25],
    [75, 25, 25, 75],
  ]),
});
test('shot uncertainty intervals contain known synthetic target spans and infer no objective compression with zero reference span', () => {
  const r = boundQaoaLandscapeShotConfidence(fixture(1000));
  assert.equal(r.simultaneousComparisons, 16);
  const total = r.compressionBounds.total!;
  assert.ok(total.lower < 0.5 && total.upper > 0.5);
  assert.equal(r.compressionBounds.objective, null);
  assert.deepEqual(r.idealBestCandidates, ['g0']);
  assert.deepEqual(r.conditionBestCandidates, ['g0']);
  assert.ok(r.condition[0]!.feasible.lower < 0.75 && r.condition[0]!.feasible.upper > 0.75);
});
test('small shots do not certify a finite span ratio or unique optimum', () => {
  const r = boundQaoaLandscapeShotConfidence(fixture(1));
  assert.ok(r.idealBestCandidates.length >= 1);
  const tiny = {
    ...fixture(1),
    ideal: cohort('ideal', 1, [
      [0, 1, 1, 0],
      [1, 0, 0, 1],
    ]),
    condition: cohort('obs', 1, [
      [1, 1, 1, 1],
      [1, 2, 2, 1],
    ]),
  };
  const t = boundQaoaLandscapeShotConfidence(tiny);
  assert.equal(t.compressionBounds.total, null);
  assert.deepEqual(t.idealBestCandidates, ['g0', 'g1']);
});
test('non-IID records cannot be labeled with iid confidence; invalid alpha rejected', () => {
  assert.throws(
    () =>
      boundQaoaLandscapeShotConfidence({
        ...fixture(1),
        independentShotsDeclared: false as unknown as true,
      }),
    /IID/,
  );
  assert.throws(
    () => boundQaoaLandscapeShotConfidence({ ...fixture(1), errorProbability: 0 }),
    /IID/,
  );
});
