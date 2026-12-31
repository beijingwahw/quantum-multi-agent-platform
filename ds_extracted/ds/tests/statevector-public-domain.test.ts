import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  QuantumStateVector,
  annealSolve,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import {
  buildSubspaceModel,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
} from '../src/core/subspace-optimizer.js';
import { ComplexAmplitudes } from '../src/core/solver-common.js';
const p: AssignmentProblem = {
  taskIds: ['x'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 3,
  penaltyCapacity: 3,
};
test('invalid dimensions and basis indices fail before bitshift wrap or a zero-norm allocation', () => {
  for (const n of [32, -1, 1.5, NaN, Infinity])
    assert.throws(() => new QuantumStateVector(n), /qubit count/);
  for (const k of [-1, 4, 1.5, NaN])
    assert.throws(() => new QuantumStateVector(2, k), /basis index/);
  for (const d of [0, -1, NaN, 1.5, 2 ** 31])
    assert.throws(() => new ComplexAmplitudes(d), /dimension/);
  assert.equal(new QuantumStateVector(0).norm(), 1);
  assert.equal(new QuantumStateVector(2, 3).re[3], 1);
});
test('invalid public cost and mixer phases leave the previous well-formed state unmodified', () => {
  const s = new QuantumStateVector(2);
  s.setUniformSuperposition();
  const initial = s.clone();
  for (const [gamma, energies] of [
    [1, new Float64Array([0])],
    [1, new Float64Array([0, 0, NaN, 0])],
    [Number.MAX_VALUE, new Float64Array([0, 0, 2, 0])],
    [NaN, new Float64Array(4)],
  ] as const) {
    assert.throws(() => s.applyCostPhase(gamma, energies), /phase/);
    assert.deepEqual(s.re, initial.re);
    assert.deepEqual(s.im, initial.im);
  }
  assert.throws(() => s.applyMixer(Infinity), /angle/);
  assert.throws(() => s.applyMixerAngles([0.2]), /count/);
  assert.throws(() => s.applyMixerAngles([0.2, NaN]), /angle/);
  assert.throws(() => s.applyMixerAngles(new Array<number>(2)), /angle/);
  assert.deepEqual(s.re, initial.re);
  assert.deepEqual(s.im, initial.im);
  assert.throws(() => s.probabilitiesInto(new Float64Array(2)), /output dimension/);
});
test('finite tau can still produce zero timestep or overflowing phase; both annealers reject rather than publish NaN', async () => {
  assert.throws(() => annealSolve(p, { anneal: { tau: Number.MIN_VALUE, steps: 2 } }), /underflow/);
  assert.throws(() => annealSolve(p, { anneal: { tau: Number.MAX_VALUE, steps: 1 } }), /overflow/);
  const s = buildSubspaceModel(p)!;
  assert.throws(
    () => annealSolveSubspace(s, { anneal: { tau: Number.MAX_VALUE, steps: 1 } }),
    /phase range/,
  );
  await assert.rejects(
    annealSolveSubspaceAsync(s, { anneal: { tau: Number.MIN_VALUE, steps: 2 } }),
    /underflow/,
  );
});
