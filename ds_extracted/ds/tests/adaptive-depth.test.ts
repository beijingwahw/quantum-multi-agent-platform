import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { QuantumStateVector } from '../src/core/quantum-optimizer.js';
import { runAdaptiveDepth, transferLayerAngles } from '../src/core/adaptive-depth.js';

describe('adaptive depth QAOA controller', () => {
  it('transfers layer angles without changing existing layers', () => {
    assert.deepEqual(transferLayerAngles([1, 2, 3, 4], 2), [1, 2, 2, 3, 4, 4]);
  });
  it('stops after convergence and retains the best layer', () => {
    const result = runAdaptiveDepth({ maxLayers: 6, patience: 2 }, (layers, initialAngles) => ({
      score: layers === 2 ? 1 : 0.999999999,
      angles: Array.from({ length: layers * 2 }, (_, i) => initialAngles?.[i] ?? i),
      orbitDimension: 3,
      resources: { twoQubitGates: layers * 4, depth: layers * 2 },
    }));
    assert.equal(result.best.layers, 2);
    assert.equal(result.stopReason, 'converged');
    assert.ok(result.trace.length < 6);
  });
  it('honors the two-qubit resource budget', () => {
    const result = runAdaptiveDepth({ maxLayers: 5, maxTwoQubitGates: 6 }, (layers) => ({
      score: layers,
      angles: Array(layers * 2).fill(0),
      orbitDimension: layers,
      resources: { twoQubitGates: layers * 4, depth: layers },
    }));
    assert.equal(result.stopReason, 'resource-budget');
    assert.equal(result.trace.at(-1)?.layers, 2);
    assert.equal(result.best.layers, 1);
    assert.equal(result.best.resources.twoQubitGates, 4);
  });
});

it('rejects a run with no budget-feasible layer rather than returning a violation', () => {
  assert.throws(
    () =>
      runAdaptiveDepth({ maxLayers: 2, maxTwoQubitGates: 0 }, (layers) => ({
        score: layers,
        angles: Array(layers * 2).fill(0),
        orbitDimension: 1,
        resources: { twoQubitGates: 1, depth: 1 },
      })),
    /no budget-feasible evaluation/,
  );
});
it('validates resource budgets and nonfinite evaluator evidence', () => {
  const evaluate = (layers: number) => ({
    score: 1,
    angles: Array(layers * 2).fill(0) as number[],
    orbitDimension: 1,
    resources: { twoQubitGates: 1, depth: 1 },
  });
  assert.throws(
    () => runAdaptiveDepth({ maxLayers: 2, maxTwoQubitGates: NaN }, evaluate),
    /maxTwoQubitGates/,
  );
  assert.throws(
    () => runAdaptiveDepth({ maxLayers: 2, orbitGrowthTolerance: -1 }, evaluate),
    /orbitGrowthTolerance/,
  );
  assert.throws(
    () => runAdaptiveDepth({ maxLayers: 2 }, (layers) => ({ ...evaluate(layers), score: NaN })),
    /must be finite/,
  );
  assert.throws(
    () =>
      runAdaptiveDepth({ maxLayers: 2 }, (layers) => ({
        ...evaluate(layers),
        resources: { twoQubitGates: -1, depth: 1 },
      })),
    /twoQubitGates/,
  );
});

it('identity append preserves the full parent quantum state, not only its score', () => {
  const parent = [0.41, 0.73, 0.37, 0.91];
  const extended = transferLayerAngles(parent, 2, 'identity-append');
  assert.deepEqual(extended, [0.41, 0.73, 0, 0.37, 0.91, 0]);
  const energies = Float64Array.of(0.11, 0.57, 0.23, 0.99);
  const simulate = (angles: number[], layers: number, basis: number) => {
    const state = new QuantumStateVector(2, basis);
    for (let i = 0; i < layers; i++) {
      state.applyCostPhase(angles[i]!, energies);
      state.applyMixer(angles[i + layers]!);
    }
    return state;
  };
  for (let basis = 0; basis < energies.length; basis++) {
    const a = simulate(parent, 2, basis);
    const b = simulate(extended, 3, basis);
    for (let j = 0; j < energies.length; j++) {
      assert.ok(Math.hypot(a.re[j]! - b.re[j]!, a.im[j]! - b.im[j]!) < 1e-12);
    }
  }
});

it('preflights resource bounds before evaluation and records rejected proposals distinctly', () => {
  const preflightLayers: number[] = [];
  const evaluatedLayers: number[] = [];
  const result = runAdaptiveDepth(
    {
      maxLayers: 4,
      maxTwoQubitGates: 8,
      transferMode: 'identity-append',
      preflightResources: (layers, seed) => {
        preflightLayers.push(layers);
        if (layers === 2) {
          assert.deepEqual(seed, [0.2, 0, 0.3, 0]);
          // Malicious or accidentally mutable estimator must not alter evaluator input.
          seed[0] = 100;
        }
        return { twoQubitGates: layers * 4, depth: layers * 2 };
      },
    },
    (layers, seed) => {
      evaluatedLayers.push(layers);
      if (layers === 2) assert.deepEqual(seed, [0.2, 0, 0.3, 0]);
      return {
        score: layers,
        angles: seed ?? [0.2, 0.3],
        orbitDimension: layers,
        resources: { twoQubitGates: layers * 3, depth: layers },
      };
    },
  );
  assert.deepEqual(preflightLayers, [1, 2, 3]);
  assert.deepEqual(evaluatedLayers, [1, 2]);
  assert.equal(result.best.layers, 2);
  assert.equal(result.stopReason, 'resource-budget');
  assert.equal(result.trace.length, 2);
  assert.deepEqual(result.trace[1]?.preflightResources, { twoQubitGates: 8, depth: 4 });
  assert.deepEqual(result.preflightRejected, {
    layers: 3,
    upperResources: { twoQubitGates: 12, depth: 6 },
  });
});

it('does not execute even the first layer if its upper bound is above budget', () => {
  assert.throws(
    () =>
      runAdaptiveDepth(
        {
          maxLayers: 2,
          maxTwoQubitGates: 0,
          preflightResources: () => ({ twoQubitGates: 1, depth: 1 }),
        },
        () => {
          assert.fail('evaluated rejected circuit');
        },
      ),
    /no budget-feasible evaluation/,
  );
});

it('does not accept resource evidence that exceeds a preflight bound', () => {
  const evaluation = {
    score: 1,
    angles: [0.2, 0.3],
    orbitDimension: 1,
    resources: { twoQubitGates: 3, depth: 2, estimatedCost: 1.5 },
  };
  for (const upper of [
    { twoQubitGates: 2, depth: 2 },
    { twoQubitGates: 3, depth: 1 },
    { twoQubitGates: 3, depth: 2, estimatedCost: 1 },
  ]) {
    assert.throws(
      () => runAdaptiveDepth({ maxLayers: 1, preflightResources: () => upper }, () => evaluation),
      /contradicted preflight/,
    );
  }
  assert.throws(
    () =>
      runAdaptiveDepth(
        {
          maxLayers: 1,
          preflightResources: () => ({ twoQubitGates: 3, depth: 2, estimatedCost: 2 }),
        },
        () => ({ ...evaluation, resources: { twoQubitGates: 3, depth: 2 } }),
      ),
    /contradicted preflight/,
  );
  assert.throws(
    () =>
      runAdaptiveDepth(
        { maxLayers: 1, preflightResources: () => ({ twoQubitGates: -1, depth: 1 }) },
        () => evaluation,
      ),
    /twoQubitGates/,
  );
});

it('rejects sparse angle vectors and invalid transfer modes', () => {
  assert.throws(() => transferLayerAngles(Array(2), 1), /finite/);
  assert.throws(() => transferLayerAngles([1, 1], 1, 'wrong' as never), /transferMode/);
  assert.throws(
    () =>
      runAdaptiveDepth({ maxLayers: 1 }, () => ({
        score: 1,
        angles: Array(2),
        orbitDimension: 1,
        resources: { twoQubitGates: 1, depth: 1 },
      })),
    /finite/,
  );
});
