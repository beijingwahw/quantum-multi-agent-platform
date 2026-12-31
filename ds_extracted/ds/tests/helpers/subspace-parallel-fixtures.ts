import { strict as assert } from 'node:assert';
import { buildSubspaceModel } from '../../src/core/subspace-optimizer.js';
import { couplingKey, type AssignmentProblem } from '../../src/core/quantum-optimizer.js';
import { mulberry32 } from '../../src/utils/rng.js';

export function makeProblem(
  m: number,
  n: number,
  seed: number,
  coupled: boolean,
): AssignmentProblem {
  const rng = mulberry32(seed);
  const weights = Array.from({ length: m }, () =>
    Array.from({ length: n }, () => +(0.15 + 0.7 * rng()).toFixed(3)),
  );
  const problem: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => `t${i}`),
    agentIds: Array.from({ length: n }, (_, i) => `a${i}`),
    weights,
    ineligible: weights.map((row) => row.map(() => false)),
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  if (coupled) {
    for (let t1 = 0; t1 + 1 < m; t1 += 2) {
      problem.couplings.set(couplingKey(t1 * n, (t1 + 1) * n + 1, m * n), 0.35);
    }
  }
  return problem;
}

/** 7 任务 × 10 agent：dim = P(10,7) = 604800 ≥ 并行阈值 2^19 */
const LARGE_M = 7;
const LARGE_N = 10;
export const STEPS = 40; // 短退火：回归只验证等价性，不重复跑完整基准

export function largeModelEnergies(): {
  model: ReturnType<typeof buildSubspaceModel>;
  energies: Float64Array;
} {
  const model = buildSubspaceModel(makeProblem(LARGE_M, LARGE_N, 7, true));
  assert.ok(model, '7×10 模型应构建成功');
  const spectral =
    model.n > model.m ? model.m * (model.n - model.m) : (model.m * (model.m - 1)) / 2;
  let min = Infinity;
  let max = -Infinity;
  for (const e of model.energies) {
    if (e < min) min = e;
    if (e > max) max = e;
  }
  const span = max - min;
  const energies = new Float64Array(model.energies.length);
  for (let k = 0; k < energies.length; k++) {
    energies[k] = ((model.energies[k]! - min) / span) * 2 * spectral;
  }
  return { model, energies };
}
