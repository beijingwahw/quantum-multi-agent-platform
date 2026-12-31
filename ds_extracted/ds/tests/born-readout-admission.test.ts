import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleIndexByProbabilities,
  sampleBestIndexByShots,
  prepareProbabilitySampler,
  ComplexAmplitudes,
} from '../src/core/solver-common.js';
import {
  QuantumStateVector,
  annealSolve,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import {
  SubspaceState,
  buildSubspaceModel,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
} from '../src/core/subspace-optimizer.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 3,
};
test('Born sampling normalizes finite weights and never falls off the positive support at roundoff boundaries', () => {
  assert.equal(
    sampleIndexByProbabilities(new Float64Array([0.5, 0]), () => 0.75),
    0,
  );
  assert.equal(
    sampleIndexByProbabilities(new Float64Array([2, 3]), () => 0.9),
    1,
  );
  assert.equal(
    sampleBestIndexByShots(
      new Float64Array([Number.MIN_VALUE, 0]),
      1,
      () => 0.9,
      (k) => k,
    ),
    0,
  );
  assert.equal(
    sampleIndexByProbabilities(new Float64Array([Number.MIN_VALUE, 0]), () => 0.9),
    0,
  );
  for (const probs of [
    new Float64Array(0),
    new Float64Array([0, 0]),
    new Float64Array([1, NaN]),
    new Float64Array([2, -1]),
  ]) {
    assert.throws(() => sampleIndexByProbabilities(probs, () => 0.2), /Born/);
    assert.throws(
      () =>
        sampleBestIndexByShots(
          probs,
          1,
          () => 0.2,
          (k) => k,
        ),
      /Born/,
    );
  }
});
test('nonunit or nonfinite states cannot return an optimization result from either simulator', async (t) => {
  t.mock.method(QuantumStateVector.prototype, 'probabilities', function (this: QuantumStateVector) {
    return new Float64Array(this.dim).fill(NaN);
  });
  assert.throws(() => annealSolve(p, { anneal: { tau: 1, steps: 3 } }), /Born/);
  t.mock.method(SubspaceState.prototype, 'setUniform', function (this: SubspaceState) {
    this.re.fill(0.01);
    this.im.fill(0);
  });
  const m = buildSubspaceModel(p)!;
  assert.throws(() => annealSolveSubspace(m, { anneal: { tau: 1, steps: 3 } }), /Born/);
  await assert.rejects(annealSolveSubspaceAsync(m, { anneal: { tau: 1, steps: 3 } }), /Born/);
});
test('subspace scheduler reports the measured near-unit state mass rather than replacing it with 1', (t) => {
  t.mock.method(SubspaceState.prototype, 'setUniform', function (this: SubspaceState) {
    ComplexAmplitudes.prototype.setUniform.call(this);
    for (let k = 0; k < this.dim; k++) this.re[k]! *= 0.9999998;
  });
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-annealing',
      quantum: { anneal: { tau: 1, steps: 3 } },
    },
  });
  try {
    for (const id of ['a', 'b'])
      s.registerAgent({
        id,
        name: id,
        type: 'developer',
        capabilities: ['js'],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    s.submitTask({
      name: 't',
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 1);
    assert.equal(r.representation, 'subspace');
    assert.ok(r.validMass < 1 && r.validMass > 0.999999);
    assert.equal(r.validMass, r.solutions[0]!.validMass);
  } finally {
    s.shutdown();
  }
});

test('admitted near-unit norm does not inflate normalized singleton Born probability or physical expectation', (t) => {
  t.mock.method(SubspaceState.prototype, 'setUniform', function (this: SubspaceState) {
    ComplexAmplitudes.prototype.setUniform.call(this);
    this.re[0]! *= 1.0000002;
  });
  const singleton = buildSubspaceModel({
    ...p,
    agentIds: ['a'],
    weights: [[5]],
    ineligible: [[false]],
  })!;
  const s = annealSolveSubspace(singleton, { anneal: { tau: 1, steps: 2 } });
  assert.equal(s.probability, 1);
  assert.equal(s.candidates[0]?.probability, 1);
  assert.ok(s.observedStateNormSquared! > 1);
  assert.equal(s.expectation, -5);
});

test('reusable CDF agrees with an independent integer-threshold census and retains its own frozen weights', () => {
  let seed = 193;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 9) % n;
  };
  for (let c = 0; c < 100; c++) {
    const weights = Array.from({ length: 1 + rnd(16) }, () => rnd(8));
    weights[0]! += 1;
    const probs = Float64Array.from(weights),
      sampler = prepareProbabilitySampler(probs),
      mass = weights.reduce((a, b) => a + b, 0),
      draw = rnd(256);
    let cum = 0;
    const expected = weights.findIndex((w) => {
      cum += w;
      return 256 * cum > draw * mass;
    });
    assert.equal(
      sampleIndexByProbabilities(probs, () => draw / 256),
      expected,
    );
    assert.equal(
      sampleBestIndexByShots(
        probs,
        1,
        () => draw / 256,
        (k) => k,
      ),
      expected,
    );
    probs.fill(0);
    assert.equal(
      sampler.sample(() => draw / 256),
      expected,
    );
  }
});

test('near-unit fullspace readout normalizes both selected probability and legal mass, retaining the raw norm', (t) => {
  const opts = { anneal: { tau: 1, steps: 5 }, seed: 8, select: 'argmax-valid' } as const;
  const baseline = annealSolve(p, opts);
  const initial = QuantumStateVector.prototype.setTransverseGroundState;
  t.mock.method(
    QuantumStateVector.prototype,
    'setTransverseGroundState',
    function (this: QuantumStateVector) {
      initial.call(this);
      for (let k = 0; k < this.dim; k++) this.re[k]! *= 1.0000002;
    },
  );
  const scaled = annealSolve(p, opts);
  assert.ok(scaled.observedStateNormSquared! > 1);
  assert.deepEqual(scaled.assignment, baseline.assignment);
  assert.ok(Math.abs(scaled.probability - baseline.probability) < 1e-12);
  assert.ok(Math.abs(scaled.validMass - baseline.validMass) < 1e-12);
  assert.ok(Math.abs(scaled.expectation - baseline.expectation) < 1e-10);
  assert.throws(() => sampleIndexByProbabilities(new Float64Array([1]), () => 1), /Born random/);
});
