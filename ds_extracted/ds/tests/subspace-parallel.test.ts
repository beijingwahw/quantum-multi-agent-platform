/**
 * subspace-parallel —— 多线程确定性并行演化内核的回归测试。
 *
 * 核心不变量：并行路径与串行路径**逐位一致**（同一份内核源码、纤维完整
 * 落在单一 Worker、区间划分不改变任何算术）——不是近似并行，而是同一条
 * 数值轨迹。任何破坏该等式的改动都意味着并行内核与串行内核发生了漂移。
 */
import { strict as assert } from 'node:assert';
import { test, describe } from 'node:test';
import { buildSubspaceModel, serialAnnealEvolve } from '../src/core/subspace-optimizer.js';
import {
  parallelAnnealEvolve,
  workerSource,
  buildWorkerSource,
  verifyWorkerSourceIntegrity,
} from '../src/core/subspace-parallel.js';
import {
  applyFiberRunsKernel,
  advanceCostKernel,
  buildFiberGroupKernel,
} from '../src/core/fiber-kernel.js';
import { makeProblem, largeModelEnergies, STEPS } from './helpers/subspace-parallel-fixtures.js';

describe('subspace-parallel（多线程确定性并行）', () => {
  test('并行构建纤维组与串行逐位一致（order/runs/energies/assignmentAt）', () => {
    // 8×10：dim = 1,814,400 ≥ 构建并行阈值 2^18
    const problem = makeProblem(8, 10, 21, true);
    const parallelModel = buildSubspaceModel(problem);
    assert.ok(parallelModel);

    const prev = process.env.QUANTUM_DISABLE_PARALLEL;
    process.env.QUANTUM_DISABLE_PARALLEL = '1';
    let serialModel: ReturnType<typeof buildSubspaceModel>;
    try {
      serialModel = buildSubspaceModel(problem);
    } finally {
      if (prev === undefined) delete process.env.QUANTUM_DISABLE_PARALLEL;
      else process.env.QUANTUM_DISABLE_PARALLEL = prev;
    }
    assert.ok(serialModel);

    assert.equal(parallelModel.dimension, serialModel.dimension);
    assert.equal(parallelModel.mixers.length, serialModel.mixers.length);
    for (let g = 0; g < serialModel.mixers.length; g++) {
      const a: { label: string; order: Int32Array; runs: Int32Array } = parallelModel.mixers[g]!;
      const b: { label: string; order: Int32Array; runs: Int32Array } = serialModel.mixers[g]!;
      assert.equal(a.label, b.label, `混合器 ${g} 标签一致`);
      assert.equal(a.order.length, b.order.length, `混合器 ${g} order 长度一致`);
      for (let i = 0; i < a.order.length; i++) {
        assert.ok(a.order[i] === b.order[i], `混合器 ${g} order[${i}] 逐位一致`);
      }
      assert.equal(a.runs.length, b.runs.length, `混合器 ${g} runs 长度一致`);
      for (let i = 0; i < a.runs.length; i++) {
        assert.ok(a.runs[i] === b.runs[i], `混合器 ${g} runs[${i}] 逐位一致`);
      }
    }
    for (let s = 0; s < serialModel.dimension; s++) {
      assert.ok(
        parallelModel.energies[s] === serialModel.energies[s],
        `energies[${s}] 逐位一致（展平福利计算不改加法次序）`,
      );
    }
    for (let i = 0; i < serialModel.assignmentAt.length; i++) {
      assert.ok(parallelModel.assignmentAt[i] === serialModel.assignmentAt[i]);
    }
  });

  test('并行演化与串行演化逐位一致（含纠缠耦合）', () => {
    const { model, energies } = largeModelEnergies();
    const tau = 20;

    const serial = serialAnnealEvolve(model!, energies, tau, STEPS);
    const parallel = parallelAnnealEvolve(model!, energies, tau, STEPS);
    assert.ok(parallel, '当前环境应可用并行路径（Node worker_threads + SharedArrayBuffer）');

    for (let k = 0; k < model!.dimension; k++) {
      assert.ok(
        parallel.re[k] === serial.re[k] && parallel.im[k] === serial.im[k],
        `第 ${k} 个振幅并行/串行应逐位一致（并行只在纤维区间上划分，不改任何算术）`,
      );
    }
  });
});

// ----------------------------------------------------------------------------
// 序列化自检（08#33 机制保证）：打包器对 fiber-kernel 的任何改写先在此
// 暴露，而不是等到运行时 10s 握手超时 + 回退串行
// ----------------------------------------------------------------------------
describe('subspace-parallel · 序列化完整性', () => {
  test('演化 Worker 源包含 live 内核的逐字序列化', () => {
    const check = verifyWorkerSourceIntegrity(workerSource(), [
      { name: 'applyFiberRunsKernel', fn: applyFiberRunsKernel },
      { name: 'advanceCostKernel', fn: advanceCostKernel },
    ]);
    assert.ok(check.ok, check.reason ?? 'serialization mismatch');
  });

  test('构建 Worker 源包含 live 内核的逐字序列化', () => {
    const check = verifyWorkerSourceIntegrity(buildWorkerSource(), [
      { name: 'buildFiberGroupKernel', fn: buildFiberGroupKernel },
    ]);
    assert.ok(check.ok, check.reason ?? 'serialization mismatch');
  });

  test('自检对被改写的源必须报失败（防自检自身失效）', () => {
    const check = verifyWorkerSourceIntegrity('const broken = 1;', [
      { name: 'applyFiberRunsKernel', fn: applyFiberRunsKernel },
    ]);
    assert.ok(!check.ok, '被改写的源不得通过自检');
  });
});
