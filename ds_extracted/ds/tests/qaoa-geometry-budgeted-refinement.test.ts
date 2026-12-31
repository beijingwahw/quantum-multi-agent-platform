import test from 'node:test';
import assert from 'node:assert/strict';
import { refineQaoaGeometryWithinBudget as refine } from '../src/research/qaoa-geometry-budgeted-refinement.js';
import { evaluateQaoaTangentQfim } from '../src/research/qaoa-tangent-qfim.js';
const geometry = {
  fields: [1, -0.3],
  couplings: [{ left: 0, right: 1, coefficient: 0.7 }],
  angles: [0.2, 0.1, 0.4, 0.3],
  maxWork: 100000,
};
const factor = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 4 }, (_, j) => Number(i === j)),
);
const base = {
  geometry,
  candidateFactor: factor,
  maximumStepLength: 0.5,
  minimumStepLength: 0.001,
  ridge: 0.01,
  minimumDecrease: 1e-10,
  maxEvaluationsPerArm: 12,
  maxAcceptedIterations: 4,
  maxTotalWork: 1000000,
};
test('each geometry arm starts from one baseline and accepts only strictly improving evaluated statevector steps', () => {
  const result = refine(base);
  assert.ok(result.arms.some((a) => a.acceptedIterations > 0));
  for (const arm of result.arms) {
    let energy = result.baselineEnergy;
    for (const trial of arm.trials) {
      if (trial.accepted) {
        assert.ok(trial.energy < energy);
        energy = trial.energy;
      }
    }
    assert.equal(arm.finalEnergy, energy);
    assert.ok(arm.evaluations <= result.equalEvaluationCapPerArm);
    assert.equal(arm.evaluations, arm.trials.length);
    assert.ok(
      Math.abs(
        evaluateQaoaTangentQfim({ ...geometry, angles: arm.finalAngles }).energy - arm.finalEnergy,
      ) < 1e-12,
    );
  }
  assert.ok(Math.abs(result.arms[0]!.finalEnergy - result.arms[2]!.finalEnergy) < 1e-12);
  assert.equal(result.totalWork, result.baselineWork + result.arms.reduce((s, a) => s + a.work, 0));
});
test('global work budget admits equal caps rather than silently giving a favorite arm more trials', () => {
  const work = evaluateQaoaTangentQfim(geometry).work;
  const result = refine({ ...base, maxTotalWork: work * 7 });
  assert.equal(result.equalEvaluationCapPerArm, 2);
  assert.ok(result.totalWork <= work * 7);
  const noTrials = refine({ ...base, maxTotalWork: work });
  assert.equal(noTrials.equalEvaluationCapPerArm, 0);
  assert.ok(
    noTrials.arms.every((a) => a.trials.length === 0 && a.finalEnergy === noTrials.baselineEnergy),
  );
  assert.throws(
    () => refine({ ...base, candidateFactor: factor.map((x) => x.map(() => 0)) }),
    /zero trace/,
  );
});
