import assert from 'node:assert/strict';
import {
  isValidAssignment,
  welfareOf,
  type AssignmentProblem,
  type SolverSolution,
} from '../../src/core/quantum-optimizer.js';
import { qaoaSolveSubspace, buildSubspaceModel } from '../../src/core/subspace-optimizer.js';
import { mulberry32 } from '../../src/utils/rng.js';

export function coupledProblem(
  rng: () => number,
  m: number,
  n: number,
  density: number,
): AssignmentProblem {
  // 05#28：权重取 U[−0.4, 1.6) 含负值——部分 (任务,agent) 格主动降低福利，
  // 最优分配须在 agent 间权衡摊薄负格，实例族不退化为全正权重下贪心友好
  const weights = Array.from({ length: m }, () => Array.from({ length: n }, () => rng() * 2 - 0.4));
  const ineligible = Array.from({ length: m }, () => Array.from({ length: n }, () => rng() < 0.15));
  // 恒可行保证：清除恒等匹配上的格（否则 ~1% 实例无可行分配，
  // bruteForceOptimum 的 0 值是占位符而非上界，福利比较失去意义）
  for (let t = 0; t < Math.min(m, n); t++) ineligible[t]![t] = false;
  const nq = m * n;
  const couplings = new Map<number, number>();
  for (let t1 = 0; t1 < m; t1++) {
    for (let t2 = t1 + 1; t2 < m; t2++) {
      for (let a1 = 0; a1 < n; a1++) {
        for (let a2 = 0; a2 < n; a2++) {
          if (a1 === a2) continue;
          if (rng() < density) couplings.set((t1 * n + a1) * nq + (t2 * n + a2), rng() * 1.6 - 0.8);
        }
      }
    }
  }
  return {
    taskIds: Array.from({ length: m }, (_, i) => `t${i}`),
    agentIds: Array.from({ length: n }, (_, i) => `a${i}`),
    weights,
    ineligible,
    couplings,
    penaltyOneHot: 10,
    penaltyCapacity: 10,
  };
}

/** Never convert an infeasible witness or a contradiction with the exact optimum into a hit. */
export function checkedBenchmarkGap(
  problem: AssignmentProblem,
  solution: Pick<SolverSolution, 'assignment' | 'welfare'>,
  optimal: number,
): number {
  assert.ok(
    isValidAssignment(problem, solution.assignment),
    'benchmark candidate must be a valid assignment',
  );
  const actual = welfareOf(problem, solution.assignment);
  assert.ok(
    [solution.welfare, actual, optimal].every(Number.isFinite),
    'benchmark objectives must be finite',
  );
  const tolerance = 1e-9 * Math.max(1, Math.abs(actual), Math.abs(optimal));
  assert.ok(
    Math.abs(solution.welfare - actual) <= tolerance,
    'reported welfare differs from recomputed witness',
  );
  assert.ok(actual <= optimal + tolerance, 'verified witness exceeds claimed exact optimum');
  return Math.max(0, (optimal - actual) / (Math.abs(optimal) + 1e-9));
}

export function subspaceBattery(m: number, n: number, layers: number, seeds: number) {
  let layerGap = 0;
  let multiGap = 0;
  let layerHits = 0;
  let multiHits = 0;
  let multiWins = 0;
  let layerWins = 0;
  // 05#26：逐种子配对记录——聚合断言失败时给出最差种子的明细
  const perSeed: Array<{ seed: number; layerGap: number; multiGap: number }> = [];
  for (let i = 0; i < seeds; i++) {
    const rng = mulberry32(7000 + i * 13);
    const problem = coupledProblem(rng, m, n, 0.15);
    const model = buildSubspaceModel(problem);
    assert.ok(model, `${m}×${n} 实例应有子空间模型`);
    const optimal = model.optimalWelfare;
    const gapOf = (mode: 'layer' | 'multi'): number => {
      const sol = qaoaSolveSubspace(model, {
        layers,
        seed: 42,
        angleMode: mode,
        select: 'shots-best',
        shots: 256,
      });
      return checkedBenchmarkGap(problem, sol, optimal);
    };
    const gl = gapOf('layer');
    const gm = gapOf('multi');
    layerGap += gl;
    multiGap += gm;
    if (gl < 1e-9) layerHits++;
    if (gm < 1e-9) multiHits++;
    if (gm < gl - 1e-12) multiWins++;
    else if (gm > gl + 1e-12) layerWins++;
    perSeed.push({ seed: 7000 + i * 13, layerGap: gl, multiGap: gm });
  }
  return {
    layerGap: layerGap / seeds,
    multiGap: multiGap / seeds,
    layerHits,
    multiHits,
    multiWins,
    layerWins,
    perSeed,
  };
}

/** 05#26：失败诊断——multi 相对 layer 退化最严重的 10 个种子 */
export function worstGaps(r: {
  perSeed: Array<{ seed: number; layerGap: number; multiGap: number }>;
}): string {
  return r.perSeed
    .slice()
    .sort((x, y) => y.multiGap - y.layerGap - (x.multiGap - x.layerGap))
    .slice(0, 10)
    .map((p) => `seed${p.seed}: layer=${p.layerGap.toFixed(4)} multi=${p.multiGap.toFixed(4)}`)
    .join('; ');
}
