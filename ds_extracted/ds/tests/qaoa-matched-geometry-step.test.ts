import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareQaoaMatchedGeometrySteps } from '../src/research/qaoa-matched-geometry-step.js';
import { evaluateQaoaTangentQfim } from '../src/research/qaoa-tangent-qfim.js';

const model = {
  geometry: { fields: [1], couplings: [], angles: [0.27, -0.32], maxWork: 100000 },
  candidateFactor: [
    [2, 0],
    [1, 1],
  ],
  ridge: 0.03,
  stepLength: 0.11,
  minEnergyDecrease: 1e-12,
  maxTotalWork: 100000,
};
const near = (a: number, b: number, tolerance = 1e-11) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test('all directions get identical displacement norms and one independent evaluation each', () => {
  const r = compareQaoaMatchedGeometrySteps(model);
  assert.equal(r.status, 'compared');
  assert.equal(r.evaluations, 4);
  assert.equal(r.trials.length, 3);
  // Independent closed form for one qubit: E = sin(2 gamma) sin(2 beta).
  near(
    r.baselineEnergy,
    Math.sin(2 * model.geometry.angles[0]!) * Math.sin(2 * model.geometry.angles[1]!),
  );
  for (const t of r.trials) {
    near(Math.hypot(...t.delta), model.stepLength);
    assert.ok(t.firstOrderChange < 0);
    const [g, b] = model.geometry.angles.map((v, i) => v + t.delta[i]!);
    near(t.energy, Math.sin(2 * g!) * Math.sin(2 * b!));
    assert.equal(t.accepted, t.decrease > model.minEnergyDecrease);
  }
  const candidate = r.trials.find((t) => t.method === 'supplied-psd')!;
  // L L^T = [[4,2],[2,2]], trace 6; use inverse of 2x2 ridge system.
  const [x, y] = r.gradient;
  const a = 4 / 3 + model.ridge,
    b = 2 / 3,
    d = 2 / 3 + model.ridge;
  const u = -d * x! + b * y!,
    v = b * x! - a * y!;
  near(candidate.delta[0]!, (model.stepLength * u) / Math.hypot(u, v));
  near(candidate.delta[1]!, (model.stepLength * v) / Math.hypot(u, v));
  assert.equal(
    r.bestObserved,
    [...r.trials].filter((t) => t.accepted).sort((a, b) => b.decrease - a.decrease)[0]?.method ??
      null,
  );
});

test('matching metric cannot guarantee descent at finite step; gate rejects actual uphill trials', () => {
  const r = compareQaoaMatchedGeometrySteps({
    ...model,
    geometry: { ...model.geometry, angles: [Math.PI / 4 - 0.001, -Math.PI / 4 + 0.001] },
    stepLength: 1,
  });
  assert.equal(r.evaluations, 4);
  assert.ok(r.trials.every((t) => t.firstOrderChange < 0 && t.decrease < 0 && !t.accepted));
  assert.equal(r.bestObserved, null);
});

test('stationary baseline and malformed or exhausted trial budgets are explicit', () => {
  const r = compareQaoaMatchedGeometrySteps({
    ...model,
    geometry: { ...model.geometry, angles: [0, 0] },
  });
  assert.equal(r.status, 'degenerate-baseline');
  assert.equal(r.evaluations, 1);
  assert.deepEqual(r.trials, []);
  assert.throws(
    () =>
      compareQaoaMatchedGeometrySteps({
        ...model,
        candidateFactor: [
          [0, 0],
          [0, 0],
        ],
      }),
    /zero trace/,
  );
  assert.throws(() => compareQaoaMatchedGeometrySteps({ ...model, ridge: 0 }), /bounds/);
  assert.throws(
    () =>
      compareQaoaMatchedGeometrySteps({
        ...model,
        candidateFactor: [
          [1, 0],
          [1, Infinity],
        ],
      }),
    /factor/,
  );
  const work = evaluateQaoaTangentQfim(model.geometry).work;
  assert.throws(
    () => compareQaoaMatchedGeometrySteps({ ...model, maxTotalWork: 3 * work }),
    /work/,
  );
});

test('trace normalization makes positive factor rescaling invariant; seeded trials match direct energy calculations', () => {
  let state = 209;
  const draw = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return ((state >>> 16) % 101) / 50 - 1;
  };
  for (let q = 0; q < 32; q++) {
    const r = {
      ...model,
      geometry: { ...model.geometry, angles: [draw(), draw()] },
      candidateFactor: [
        [1 + draw(), draw()],
        [draw(), 1 + draw()],
      ],
    };
    const a = compareQaoaMatchedGeometrySteps(r);
    const b = compareQaoaMatchedGeometrySteps({
      ...r,
      candidateFactor: r.candidateFactor.map((row) => row.map((v) => 7 * v)),
    });
    assert.equal(a.status, 'compared');
    assert.equal(a.evaluations, 4);
    for (const [i, t] of a.trials.entries()) {
      near(t.energy, b.trials[i]!.energy);
      near(Math.hypot(...t.delta), r.stepLength);
      const [g, h] = r.geometry.angles.map((v, k) => v + t.delta[k]!);
      near(t.energy, Math.sin(2 * g!) * Math.sin(2 * h!));
    }
  }
});
