/**
 * qpu-real-hardware — offline demonstration by default.
 * Actual structured SAPI execution requires an explicit --live option, user
 * credentials and a JSON file describing the real solver's ordered working
 * graph and a declared direct placement. Use --link-smoke for a distinct
 * two-variable working-edge fixture (offline unless --live is also given).
 * No token-only
 * auto-submission, no legacy adapter masquerading as provider wire format.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import {
  defaultPenalties,
  couplingKey,
  bruteForceOptimum,
  qaoaSolve,
} from '../src/core/quantum-optimizer.js';
import {
  LocalQuantumBackend,
  DWaveBackend,
  type DWaveStructuredTarget,
  getBackend,
  listBackends,
  solveAssignmentOnBackend,
  toQiskitProgramFromSolution,
} from '../src/core/qpu/index.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { encodeSapiQpIsing } from '../src/core/qpu/sapi-qp-codec.js';
import { certifyDirectCliqueObstruction } from '../src/core/qpu/direct-embedding-obstruction.js';
import {
  createStructuredLinkSmokeProblem,
  prepareStructuredLinkSmoke,
} from '../src/core/qpu/structured-link-smoke.js';

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeProblem(m: number, n: number, seed: number, entangle = true): AssignmentProblem {
  const r = rng(seed);
  const weights = Array.from({ length: m }, () =>
    Array.from({ length: n }, () => +(0.15 + 0.7 * r()).toFixed(3)),
  );
  const p: AssignmentProblem = {
    taskIds: Array.from({ length: m }, (_, i) => `t${i}`),
    agentIds: Array.from({ length: n }, (_, i) => `a${i}`),
    weights,
    ineligible: weights.map((row) => row.map(() => false)),
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  if (entangle) {
    for (let t1 = 0; t1 < m; t1++) {
      for (let t2 = t1 + 1; t2 < m; t2++) {
        p.couplings.set(couplingKey(t1 * n, t2 * n + 1, m * n), 0.35);
        p.couplings.set(couplingKey(t1 * n + 1, t2 * n, m * n), 0.35);
      }
    }
  }
  const pen = defaultPenalties(p);
  p.penaltyOneHot = pen.oneHot;
  p.penaltyCapacity = pen.capacity;
  return p;
}

async function main(): Promise<void> {
  console.log('='.repeat(86));
  console.log('真 QPU 执行入口 | Real QPU Execution Entry');
  console.log('='.repeat(86));

  const live = process.argv.includes('--live');
  const linkSmoke = process.argv.includes('--link-smoke');
  const checkDirect = process.argv.includes('--check-direct');
  if (checkDirect && (live || linkSmoke))
    throw new Error('--check-direct is an independent offline 3×5 preflight');
  const problem = linkSmoke ? createStructuredLinkSmokeProblem() : makeProblem(3, 5, 42);
  const brute = bruteForceOptimum(problem);
  console.log(
    linkSmoke
      ? `\n独立链路烟测: 1任务 × 2agent, 穷举最优福利 = ${brute.welfare.toFixed(3)} (不是 3×5 基准)`
      : `\n问题: 3任务 × 5agent（纠缠对[a0,a1]，QAP型），穷举最优福利 = ${brute.welfare.toFixed(3)}`,
  );
  console.log(`后端注册表: ${JSON.stringify(listBackends())}`);
  if (checkDirect) {
    const targetFile = process.env.DWAVE_STRUCTURED_TARGET_FILE;
    if (!targetFile)
      throw new Error('--check-direct requires declared DWAVE_STRUCTURED_TARGET_FILE');
    const target = JSON.parse(readFileSync(targetFile, 'utf8')) as DWaveStructuredTarget;
    const report = certifyDirectCliqueObstruction(
      problem,
      target.topology,
      [0, 1, 2, 3, 4],
      5_000_000,
    );
    console.log(JSON.stringify(report));
    console.log('无网络请求；存在物理 K5 仅为必要条件，不证明整个 3×5 映射。');
    if (report.status === 'direct-placement-impossible') process.exitCode = 1;
    else if (report.status === 'budget-exhausted') process.exitCode = 2;
    return;
  }

  if (linkSmoke && !live) {
    const targetFile = process.env.DWAVE_STRUCTURED_TARGET_FILE;
    const target: DWaveStructuredTarget = targetFile
      ? (JSON.parse(readFileSync(targetFile, 'utf8')) as DWaveStructuredTarget)
      : {
          topology: {
            solverName: 'offline-fixture',
            graphId: 'link-smoke-demo',
            numVariables: 3,
            orderedQubits: [0, 1, 2],
            orderedCouplers: [
              [0, 1],
              [1, 2],
            ],
          },
          logicalToPhysical: [0, 1],
        };
    const dry = prepareStructuredLinkSmoke(target);
    console.log(`独立 1×2 SAPI 编码通过：graphDigest=${dry.wire.topologyDigest}，无网络请求。`);
    return;
  }

  if (live) {
    const token = process.env.DWAVE_API_TOKEN ?? process.env.D_WAVE_API_TOKEN;
    const targetFile = process.env.DWAVE_STRUCTURED_TARGET_FILE;
    if (!token || !targetFile)
      throw new Error('--live requires DWAVE_API_TOKEN and DWAVE_STRUCTURED_TARGET_FILE');
    const target = JSON.parse(readFileSync(targetFile, 'utf8')) as DWaveStructuredTarget;
    if (linkSmoke) prepareStructuredLinkSmoke(target);
    const backend = new DWaveBackend({ token, structuredTarget: target });
    if (!backend.realHardware)
      throw new Error('--live requires an official HTTPS structured SAPI backend');
    console.log('\n[形态1] 显式 --live → 提交已匹配工作图的 D-Wave SAPI v3 Ising');
    try {
      const result = await solveAssignmentOnBackend(problem, backend, {
        numReads: 200,
        timeoutMs: 120_000,
      });
      console.log(`  solver        : ${result.solver}`);
      console.log(`  assignment    : [${result.assignment}]`);
      console.log(
        `  welfare       : ${result.welfare.toFixed(3)} / 最优 ${result.optimality?.optimal.toFixed(3)}`,
      );
      console.log(
        `  optimality    : ${(result.optimality ? result.optimality.ratio * 100 : 0).toFixed(1)}%`,
      );
      console.log(
        `  采样频率      : ${(result.sampleFrequency * 100).toFixed(2)}% (${result.totalReads} reads)`,
      );
      console.log(
        `  非法样本      : ${result.invalidSamples}/${result.totalReads}（真QPU噪声，已被闸门过滤）`,
      );
      console.log('  → 提交与样本身份验证通过；非量子优势声明。');
    } catch (error) {
      console.error(`  真 QPU 调用失败（不静默回退）: ${(error as Error).message}`);
      console.error('  请检查 token / 工作图 / 网络 / 求解器配额。');
      if (!linkSmoke)
        console.error(
          '  3×5 one-hot 包含 K5；没有 K5 的工作图不可能直嵌。先用 --check-direct 离线检查，链路烟测需显式 --live --link-smoke 与 2 位工作边映射；原模型需独立验证的链式嵌入。',
        );
      process.exitCode = 1;
    }
  } else {
    // ---- 形态 2：演示链路 ----
    console.log('\n[形态2] 默认离线演示链路（不发起真实 QPU 请求）');

    // 2a. 本地精确引擎（真 QPU 的对照基准）
    const local = getBackend('local-subspace');
    const localResult = await solveAssignmentOnBackend(problem, local, { numReads: 512 });
    console.log(`\n  2a. 本地精确引擎（${local.name}）:`);
    console.log(
      `      assignment = [${localResult.assignment}]  welfare = ${localResult.welfare.toFixed(3)}`,
    );
    console.log(
      `      optimality = ${(localResult.optimality!.ratio * 100).toFixed(1)}%  （对照基准）`,
    );

    // 2b. Verify documented wire encoding on a declared synthetic graph.
    const dry = encodeSapiQpIsing({
      topology: {
        solverName: 'offline-fixture',
        graphId: 'demo',
        numVariables: 3,
        orderedQubits: [0, 1, 2],
        orderedCouplers: [
          [0, 1],
          [1, 2],
        ],
      },
      logicalToPhysical: [0, 1],
      linear: [-0.5, 0.5],
      quadratic: [{ left: 0, right: 1, coefficient: -1 }],
    });
    console.log('\n  2b. SAPI v3 qp 编码离线检查：');
    console.log(`      format=${dry.data.format}; graphDigest=${dry.topologyDigest}; 无网络请求`);

    // 2c. Qiskit 程序导出（含 QAOA 训练角度）
    const qaoa = qaoaSolve(problem, {
      layers: 3,
      restarts: 2,
      select: 'shots-best',
      shots: 256,
      objectiveModel: 'hardware-qubo',
    });
    const program = toQiskitProgramFromSolution(problem, qaoa);
    // 相对脚本自身目录落盘（06#9）：相对 CWD 写入会让「从仓库根运行
    // npm run example:qpu」把生成物丢进根目录污染仓库；固定在示例旁，
    // 无论从哪个 CWD 启动都落在同一处
    const outPath = fileURLToPath(new URL('./qaoa_schedule.py', import.meta.url));
    writeFileSync(outPath, program);
    console.log(`\n  2c. Qiskit 程序已导出: qaoa_schedule.py`);
    console.log(`      量子比特 15 · QAOA p=${qaoa.layers} · 训练角度已嵌入`);
    console.log(`      本地运行: pip install qiskit qiskit-aer && python qaoa_schedule.py`);
    console.log(
      `      换 IBM 真机: 将 AerSimulator() 替换为 qiskit_ibm_runtime 后端（文件内有 TODO 标注）`,
    );

    // 2d. 调度器全链路（本地后端）
    const scheduler = new QuantumScheduler({
      scheduling: { quantumAlgorithm: 'quantum-annealing', autoSchedule: false },
    });
    for (let i = 0; i < 5; i++) {
      scheduler.registerAgent({
        id: `a${i}`,
        name: `Agent-${i}`,
        type: 'developer',
        capabilities: ['qpu-task'],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: i === 0 ? ['a1'] : i === 1 ? ['a0'] : [],
        lastHeartbeat: new Date(),
      });
    }
    for (let i = 0; i < 3; i++) {
      scheduler.submitTask({
        name: `量子任务-${i}`,
        type: 'qpu',
        priority: 'critical',
        requirements: [{ type: 'capability', name: 'qpu-task', value: null, weight: 1 }],
        dependencies: [],
        estimatedDuration: 5000,
        actualDuration: 0,
        status: 'pending',
      });
    }
    const report = await scheduler.scheduleBatchQuantumQpu(new LocalQuantumBackend(), {
      numReads: 512,
    });
    console.log(`\n  2d. 调度器全链路 scheduleBatchQuantumQpu():`);
    console.log(`      representation=${report.representation}  分配=${report.assigned}/3`);
    for (const a of report.assignments) {
      console.log(
        `        ${a.taskName} → ${a.agentId} (采样频率 ${(a.probability * 100).toFixed(1)}%)`,
      );
    }
    console.log(`      optimality=${(report.optimality!.ratio * 100).toFixed(1)}%`);
    scheduler.shutdown();

    console.log('\n  接入真 QPU 三步:');
    console.log('    1. https://cloud.dwavesys.com/leap/ 注册并获取 API token');
    console.log('    2. set DWAVE_API_TOKEN=<your-token>');
    console.log(
      '    3. 设置 DWAVE_STRUCTURED_TARGET_FILE（真实工作图及15变量直嵌映射 JSON），npm run example:qpu -- --live',
    );
  }
}

main().catch((err: unknown) => {
  console.error('示例失败:', err);
  process.exit(1);
});
