/**
 * 优化器 + 机制大脑 + 通信总线 + 平台入口域的审计回归网（A3，2026-09-06 重派）。
 *
 * 逐条先回读源码验证修复状态后的收口锚定：
 *
 * ① A3#1 子空间 shots-best 回退（P1，已修于 HEAD）：collapseSubspace 在
 *    chosen < 0 时不再回退第 0 号基态，改走与全空间引擎一致的 argmax
 *    扫描。子空间坍缩无资格过滤、shots ≥ 1 时该分支对有限输入是防御性
 *    死支（sampleBestIndexByShots 首发采样必置 chosen），可观测契约是
 *    「回退语义 == argmax 语义」——这里锚定两模式在集中分布下同解，
 *    并锚定全空间同族回退（shots-best 全采样非法 → argmax-valid 兜底）。
 * ② A3#2 归一化期望还原（P1，已修于 HEAD 08#24）：denormalizeExpectation
 *    单一实现在 solver-common.ts，四个调用点（全空间 QAOA/退火 × 子空间
 *    QAOA/退火）统一。黄金值/往返性质见 golden-contracts.test.ts；此处补
 *    端到端锚：四条求解路径的 expectation 都落在原始能量谱 [min, max] 内
 *    （还原公式错一处就会越界）。
 * ③ A3#3 computeEnergies 记忆表（P1·性能，已修于 HEAD 08#14）：按 problem
 *    身份 WeakMap memo + 轻量指纹强制（weights/ineligible/couplings/罚项）。
 * ④ A3#4 对角耦合疑点验证（P1，验证结论=不一致）：raw 对角键
 *    （q1 === q2）在四条能量路径语义分裂——bruteForceOptimum 的 extra
 *    循环只查 t2 < t 永不命中、computeEnergies 的 q1 < q2 过滤直接排除、
 *    welfareOf 计入一次、toIsing 并入线性项。故构造点（couplingKey）
 *    拒绝对角键（抛域错误）是正确收口；第二遍质量遍历把禁令延伸到全部
 *    消费入口（validateAssignmentProblem 同名拒绝 raw 注入），本测试随之
 *    更新为「四入口一致拒绝 + 合法耦合四路径同口径」的正面锚。
 *    若未来解除消费入口禁令，须同步重审该分裂证据。
 * ⑤ A3#5 订阅频道运行时校验（P1，已修于 HEAD F01）：非字符串/空串/超长
 *    （>128）一律忽略并计入 invalidChannelRejections。
 * ⑥ A3#6 离线队列桶基数上界（P1，已修于 HEAD F02）：MAX_QUEUED_AGENTS
 *    （4096）封顶 per-agent 建桶数，超限新桶拒建并计入 droppedMessages，
 *    既有桶继续正常服务。
 * ⑦ A3#7 跨组件监听器解除（P1，HEAD 以 dispose() 收口）：setupEventHandlers
 *    注册的 8 个跨组件监听器经 dispose() 统一解除；stop() 刻意保留
 *    （stop→start 重启语义），锚定两者的边界。
 * ⑧ A3#8 start() 逆序回滚栈（P2，已修于 HEAD）：中途失败按 LIFO 回滚
 *    已初始化组件——总线拆除、系统 agents 不残留、失败后可重新启动。
 * ⑨ A3#10 Date 字段 DTO 语义（P2，本次修复）：类型层 Date 经 JSON 退化
 *    string；新增 reviveDate/reviveDateRequired 入站复活帮助函数 +
 *    字段级文档（quantum-types.ts 文件头）。
 *
 * （A3#9 compound-brain settle 校验次序/emit 隔离已修于 HEAD 08#1/08#2，
 *  回归锚已在 tests/audit-p2p3-hardening.test.ts，不在此重复。）
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import WebSocket from 'ws';

import {
  annealSolve,
  bruteForceOptimum,
  computeEnergies,
  couplingKey,
  isValidAssignment,
  qaoaSolve,
  toIsing,
  welfareOf,
} from '../../src/core/quantum-optimizer.js';
import type { AssignmentProblem, IsingModel } from '../../src/core/quantum-optimizer.js';
import {
  annealSolveSubspace,
  buildSubspaceModel,
  qaoaSolveSubspace,
} from '../../src/core/subspace-optimizer.js';
import { QuantumBus } from '../../src/communication/quantum-bus.js';
import QuantumMultiAgentPlatform from '../../src/index.js';
import type { DeepPartial } from '../../src/index.js';
import { reviveDate, reviveDateRequired } from '../../src/types/quantum-types.js';
import type { QuantumMessage } from '../../src/types/quantum-types.js';
import { DateValidationError, PlatformError } from '../../src/utils/errors.js';

// ----------------------------------------------------------------------------
// 工厂
// ----------------------------------------------------------------------------

function makeProblem(m: number, n: number): AssignmentProblem {
  return {
    taskIds: Array.from({ length: m }, (_, t) => `t${t}`),
    agentIds: Array.from({ length: n }, (_, a) => `a${a}`),
    weights: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => ((t + a) % 3) * 4 + 2),
    ),
    ineligible: Array.from({ length: m }, () => new Array<boolean>(n).fill(false)),
    couplings: new Map(),
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  };
}

function openSocket(port: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/quantum-bus`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitForEvent<T>(
  bus: QuantumBus,
  name: string,
  predicate: (e: T) => boolean,
  timeoutMs = 3000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const listener = (e: T) => {
      if (!predicate(e)) return;
      clearTimeout(timer);
      bus.off(name, listener);
      resolve(e);
    };
    const timer = setTimeout(() => {
      bus.off(name, listener);
      reject(new Error(`timeout waiting for '${name}'`));
    }, timeoutMs);
    bus.on(name, listener);
  });
}

/** Ising 能量求值（z 基）：E = offset + Σh_i z_i + ΣJ_ij z_i z_j */
function isingEnergyOf(model: IsingModel, bits: number[]): number {
  const zOf = (q: number): number => 1 - 2 * (bits[q] ?? 0);
  let e = model.offset;
  for (let q = 0; q < model.nqubits; q++) e += model.h[q]! * zOf(q);
  for (const [key, J] of model.J) {
    const q1 = Math.floor(key / model.nqubits);
    const q2 = key % model.nqubits;
    e += J * zOf(q1) * zOf(q2);
  }
  return e;
}

// ----------------------------------------------------------------------------
// A3#1 子空间 shots-best 回退语义
// ----------------------------------------------------------------------------

describe('A3#1 子空间 shots-best 回退语义（argmax 对齐）', () => {
  it('集中分布下 shots-best 与 argmax 模式同解（回退语义 == argmax 语义）', () => {
    const problem = makeProblem(3, 4);
    // 唯一最优 [2,1,0]（福利 30，次优 ≤ 21）：避免简并最优下两模式
    // 合法地选中不同最优分支而误报
    problem.weights = [
      [2, 3, 10, 4],
      [3, 10, 4, 2],
      [10, 4, 2, 6],
    ];
    // 2026-11-01 修复：旧键 couplingKey(0, 4, 12) 在 n=4 下解码为
    // (t0,a0)-(t1,a0) —— 同 agent 对，容量 1 下任何合法分配都不会同时
    // 占用 a0，耦合从未生效（结构性惰性），注释所写的 (t0,a0)-(t1,a1)
    // 是另一键。改为 5（q=5 → t1,a1），纠缠加成真正参与哈密顿量；
    // 唯一最优 [2,1,0]（30）不受影响（[0,1,·] 类合法解 +2 仍远低于 30）。
    problem.couplings.set(couplingKey(0, 5, 12), 2); // (t0,a0)-(t1,a1) 纠缠加成
    const model = buildSubspaceModel(problem);
    assert.ok(model, '3 任务 × 4 agent 必然可建子空间模型');

    const byShots = annealSolveSubspace(model, { select: 'shots-best', shots: 128, seed: 3 });
    const byArgmax = annealSolveSubspace(model, { select: 'argmax-valid', seed: 3 });

    assert.equal(byShots.optimalityRatio, 1, 'shots-best 应命中最优');
    assert.equal(byArgmax.optimalityRatio, 1, 'argmax 应命中最优');
    assert.deepEqual(byShots.assignment, byArgmax.assignment, '两坍缩模式同解');
    assert.equal(byShots.welfare, model.optimalWelfare);
  });

  it('全空间 shots-best 单发采样全落非法态时走 argmax-valid 兜底（种子无关、不经修复路径）', () => {
    // 零罚 + 全任务偏好同一 agent：合法质量 ~1e-21，单发采样几乎必然落非法态
    // → chosen < 0 → argmax-valid 兜底（与子空间回退同语义的族系锚）
    const problem = makeProblem(3, 3);
    problem.weights = [
      [10, 1, 1],
      [10, 1, 1],
      [10, 1, 1],
    ];
    problem.penaltyOneHot = 0;
    problem.penaltyCapacity = 0;

    const results = [3, 7, 11, 29, 97].map((seed) =>
      annealSolve(problem, { select: 'shots-best', shots: 1, seed }),
    );
    for (const r of results) {
      assert.ok(r.validMass < 1e-6, `病态电路合法质量应近零（${r.validMass}）`);
      assert.ok(
        r.assignment.every((a) => a >= 0),
        '兜底路径产出合法分配',
      );
      assert.ok(isValidAssignment(problem, r.assignment), '兜底分配须通过合法性校验');
      assert.equal(r.repaired, false, '兜底是合法基态直读，不得标记 repaired');
      assert.ok(r.probability > 0);
    }
    for (const r of results.slice(1)) {
      assert.deepEqual(
        r.assignment,
        results[0]!.assignment,
        '兜底确定性：与种子无关（采样结果被丢弃）',
      );
    }
  });
});

// ----------------------------------------------------------------------------
// A3#2 归一化期望还原（denormalizeExpectation 四处统一）
// ----------------------------------------------------------------------------

describe('A3#2 期望还原四处统一', () => {
  it('全空间 QAOA/退火 + 子空间 QAOA/退火的 expectation 均落在原始能量谱 [min, max] 内', () => {
    const problem = makeProblem(3, 3);
    problem.couplings.set(couplingKey(0, 4, 9), 2);

    // 全空间：能量谱含罚项（非法态）
    const info = computeEnergies(problem);
    const fullQaoa = qaoaSolve(problem, { layers: 2, restarts: 2, seed: 5 });
    const fullAnneal = annealSolve(problem, { seed: 5 });
    assert.ok(
      fullQaoa.expectation >= info.min - 1e-9 && fullQaoa.expectation <= info.max + 1e-9,
      `全空间 QAOA 期望越界：${fullQaoa.expectation} ∉ [${info.min}, ${info.max}]`,
    );
    assert.ok(
      fullAnneal.expectation >= info.min - 1e-9 && fullAnneal.expectation <= info.max + 1e-9,
      `全空间退火期望越界：${fullAnneal.expectation} ∉ [${info.min}, ${info.max}]`,
    );

    // 子空间：能量谱 = 合法分配的 -福利
    const model = buildSubspaceModel(problem);
    assert.ok(model);
    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const e of model.energies) {
      if (e < rawMin) rawMin = e;
      if (e > rawMax) rawMax = e;
    }
    const subQaoa = qaoaSolveSubspace(model, { layers: 2, restarts: 2, seed: 5 });
    const subAnneal = annealSolveSubspace(model, { seed: 5 });
    assert.ok(
      subQaoa.expectation >= rawMin - 1e-9 && subQaoa.expectation <= rawMax + 1e-9,
      `子空间 QAOA 期望越界：${subQaoa.expectation} ∉ [${rawMin}, ${rawMax}]`,
    );
    assert.ok(
      subAnneal.expectation >= rawMin - 1e-9 && subAnneal.expectation <= rawMax + 1e-9,
      `子空间退火期望越界：${subAnneal.expectation} ∉ [${rawMin}, ${rawMax}]`,
    );
  });
});

// ----------------------------------------------------------------------------
// A3#3 computeEnergies 记忆表
// ----------------------------------------------------------------------------

describe('A3#3 computeEnergies 记忆表（08#14）', () => {
  it('同一 problem 重复调用返回同一缓存快照（引用相等，无重算）', () => {
    const p = makeProblem(3, 3);
    const first = computeEnergies(p);
    const second = computeEnergies(p);
    assert.ok(first === second, '冻结契约命中时应返回同一对象');
  });

  it('轻量指纹强制：weights/couplings/ineligible/罚项任一变更都使缓存失效并重算', () => {
    const p = makeProblem(3, 3); // nqubits = 9
    const i0 = computeEnergies(p);
    assert.ok(computeEnergies(p) === i0, '未变更时持续命中');

    // weights 变更：基态 k=1（仅 qubit0 置位）能量含 w[0][0]
    p.weights[0]![0] = 100;
    const i1 = computeEnergies(p);
    assert.ok(i1 !== i0, 'weights 变更必须失效缓存');
    assert.notEqual(i1.energies[1], i0.energies[1], '能量须反映新权重');
    assert.ok(computeEnergies(p) === i1, '新指纹重新命中');

    // couplings 变更（合法非对角键）：基态 k=9（qubit0 与 qubit3 同置位）
    p.couplings.set(couplingKey(0, 3, 9), 2);
    const i2 = computeEnergies(p);
    assert.ok(i2 !== i1, 'couplings 变更必须失效缓存');
    assert.notEqual(i2.energies[9], i1.energies[9], '两比特同置位的能量须计入耦合');

    // ineligible 变更：不进入能量公式，但指纹仍保守失效（重算）
    p.ineligible[0]![0] = true;
    const i3 = computeEnergies(p);
    assert.ok(i3 !== i2, 'ineligible 变更必须失效缓存（保守指纹）');
    assert.deepEqual([...i3.energies], [...i2.energies], '但 ineligible 不改变任何基态能量');

    // 罚项变更：基态 k=0（全零，one-hot 全违约）能量含罚
    p.penaltyOneHot = 200;
    const i4 = computeEnergies(p);
    assert.ok(i4 !== i3, '罚项变更必须失效缓存');
    assert.notEqual(i4.energies[0], i3.energies[0], '违约基态能量须反映新罚项');
  });
});

// ----------------------------------------------------------------------------
// A3#4 对角耦合：四路径语义分裂（疑点验证的证据锚）
// ----------------------------------------------------------------------------

describe('A3#4 对角耦合疑点验证（结论：不一致 → 构造点禁止；第二遍把禁令延伸到消费入口）', () => {
  it('raw 对角键被四个消费入口一致拒绝——曾经的语义分裂不再可静默触达', () => {
    const nq = 6; // 2 任务 × 3 agent
    const J = 7;
    const diagQubit = 1; // (t0, a1)，键 = 1*6+1 = 7（q1 === q2 的对角键）
    const baseline = makeProblem(2, 3);
    baseline.weights = [
      [5, 4, 1],
      [3, 6, 2],
    ];
    const withDiag = makeProblem(2, 3);
    withDiag.weights = [
      [5, 4, 1],
      [3, 6, 2],
    ];
    withDiag.couplings.set(diagQubit * nq + diagQubit, J); // 绕过 couplingKey 的 raw 注入

    // 第一遍的证据锚：bruteForce/computeEnergies 忽略、welfareOf/toIsing
    // 计入——四路径分裂本身即「精确最优对照」被腐蚀的证据，故构造点禁令
    // （couplingKey 拒绝对角）成立。第二遍收口（validateAssignmentProblem）：
    // 禁令延伸到全部消费入口，raw 注入不再静默分裂而是同名拒绝。
    assert.throws(() => bruteForceOptimum(withDiag), /must decode to 0 <= q1 < q2/);
    assert.throws(() => computeEnergies(withDiag), /must decode to 0 <= q1 < q2/);
    assert.throws(() => welfareOf(withDiag, [1, 0]), /must decode to 0 <= q1 < q2/);
    assert.throws(() => toIsing(withDiag), /must decode to 0 <= q1 < q2/);
    assert.throws(() => couplingKey(diagQubit, diagQubit, nq), /Diagonal coupling/);
    // 干净的对照实例照常可解（守卫不误伤良构问题）
    assert.ok(Number.isFinite(bruteForceOptimum(baseline).welfare));

    // 良构邻域不受新守卫影响：合法**非对角**耦合（经 couplingKey 构造）在
    // 四条路径上完全一致——对照可信度以正面锚钉住。
    const qA = 1; // (t0, a1)
    const qB = 1 * 3 + 2; // (t1, a2)
    const legal = makeProblem(2, 3);
    legal.weights = [
      [5, 4, 1],
      [3, 6, 2],
    ];
    legal.couplings.set(couplingKey(qA, qB, nq), 3);
    const occupies = [1, 2]; // 同时占据 (t0,a1) 与 (t1,a2) → 耦合生效
    // 四路径一致：bruteForce 可解且最优合法 = 态矢量能量表口径 = welfareOf = Ising
    const brute = bruteForceOptimum(legal);
    assert.ok(isValidAssignment(legal, brute.assignment), '穷举最优仍是合法分配');
    const energies = computeEnergies(legal).energies;
    const bitsOfOccupies = [0, 1, 0, 0, 0, 1];
    const state = bitsOfOccupies.reduce((acc, b, q) => acc | (b << q), 0);
    assert.ok(
      Math.abs(energies[state]! + welfareOf(legal, occupies)) < 1e-12,
      'computeEnergies 与 welfareOf 在合法耦合上同口径',
    );
    assert.ok(
      Math.abs(isingEnergyOf(toIsing(legal), bitsOfOccupies) - energies[state]!) < 1e-9,
      'toIsing 与态矢量能量在合法耦合上同口径',
    );
  });
});

// ----------------------------------------------------------------------------
// A3#5 订阅频道运行时校验
// ----------------------------------------------------------------------------

describe('A3#5 订阅频道运行时校验（F01）', () => {
  it('非字符串/空串/超长频道被忽略并计数，合法订阅照常生效', async () => {
    const bus = new QuantumBus({ communication: { port: 0 } });
    await bus.start();
    try {
      const ws = await openSocket(bus.getPort()!);
      ws.send(JSON.stringify({ type: 'subscribe', channel: 42 })); // 数字
      ws.send(JSON.stringify({ type: 'subscribe', channel: '' })); // 空串
      ws.send(JSON.stringify({ type: 'subscribe', channel: 'x'.repeat(200) })); // 超长
      // 三帧非法频道先发（静默拒绝无事件可等——设计如此）。S1（R13 测试网）：
      // 原 sleep(300) 时间界定改为同连接有序定罪——紧随的合法订阅的
      // agent_subscribed 事件到达时，前三帧必然已被处理
      const subscribed = waitForEvent<{ channel: string }>(bus, 'agent_subscribed', () => true);
      ws.send(JSON.stringify({ type: 'subscribe', channel: 'status_update' }));
      const ev = await subscribed;
      assert.equal(ev.channel, 'status_update', '合法频道订阅不受影响');
      assert.equal(bus.getMetrics().security.invalidChannelRejections, 3, '三次非法频道各计一次');
      ws.close();
    } finally {
      bus.shutdown();
    }
  });
});

// ----------------------------------------------------------------------------
// A3#6 离线队列桶基数上界
// ----------------------------------------------------------------------------

describe('A3#6 离线队列桶基数上界（F02）', () => {
  it('桶数达 MAX_QUEUED_AGENTS(4096) 后新桶拒建计入 droppedMessages，既有桶继续服务', () => {
    const bus = new QuantumBus({ communication: { port: 0 } });
    // 无连接：全部消息按 targetAgentId 落离线队列，逐 id 建桶
    for (let i = 0; i < 4096; i++) {
      bus.createMessage('src', 'heartbeat', {}, `agent-${i}`);
    }
    let m = bus.getMetrics();
    assert.equal(m.security.queuedAgentBuckets, 4096, '桶数恰为上界');
    assert.equal(m.messageQueueSize, 4096);
    assert.equal(m.droppedMessages, 0, '上界内的建桶不是丢弃');

    bus.createMessage('src', 'heartbeat', {}, 'agent-new'); // 第 4097 个新桶被拒
    m = bus.getMetrics();
    assert.equal(m.security.queuedAgentBuckets, 4096, '新桶不得再建（基数攻击面封顶）');
    assert.equal(m.droppedMessages, 1, '被拒消息计入 droppedMessages');

    bus.createMessage('src', 'heartbeat', {}, 'agent-0'); // 既有桶继续接受
    m = bus.getMetrics();
    assert.equal(m.security.queuedAgentBuckets, 4096);
    assert.equal(m.messageQueueSize, 4097, '既有桶继续服务');
    assert.equal(m.droppedMessages, 1);
    bus.shutdown();
  });
});

// ----------------------------------------------------------------------------
// A3#7 / A3#8 平台生命周期
// ----------------------------------------------------------------------------

describe('A3#7 跨组件监听器解除（stop/dispose 边界）', () => {
  it('stop() 保留跨组件监听（重启语义）；dispose() 解除 setupEventHandlers 的全部监听', async () => {
    const platform = new QuantumMultiAgentPlatform({
      communication: { port: 0 },
      performance: { metricsInterval: 60000 },
    });
    const crossComponentCounts = () => ({
      agentManager:
        platform.agentManager.listenerCount('agent_registered') +
        platform.agentManager.listenerCount('agent_unregistered'),
      scheduler:
        platform.scheduler.listenerCount('task_assigned') +
        platform.scheduler.listenerCount('task_completed') +
        platform.scheduler.listenerCount('task_failed'),
      bus:
        platform.quantumBus.listenerCount('console_query') +
        platform.quantumBus.listenerCount('console_command'),
    });

    platform.on('started', () => undefined); // 外部监听，dispose 须一并解除
    await platform.start();
    const before = crossComponentCounts();
    assert.ok(
      before.agentManager >= 2 && before.scheduler >= 3 && before.bus >= 2,
      'setupEventHandlers 的跨组件监听应在位',
    );

    platform.stop();
    const afterStop = crossComponentCounts();
    assert.equal(afterStop.agentManager, before.agentManager, 'stop 保留监听（可重启）');
    assert.equal(afterStop.scheduler, before.scheduler, 'stop 保留监听（可重启）');
    assert.equal(afterStop.bus, before.bus, 'stop 保留监听（可重启）');

    platform.dispose();
    const zero = crossComponentCounts();
    assert.equal(
      zero.agentManager + zero.scheduler + zero.bus,
      0,
      'dispose 后跨组件监听全部解除（引用链断开，旧实例可被 GC）',
    );
    assert.equal(platform.listenerCount('started'), 0, '平台自身监听同样解除');
  });
});

describe('A3#8 start() 逆序回滚栈', () => {
  it('中途组件失败：总线拆除、系统 agents 不残留、未发 started、回滚后可重新启动', async () => {
    const platform = new QuantumMultiAgentPlatform({
      communication: { port: 0 },
      performance: { metricsInterval: 60000 },
    });
    let startedEmitted = 0;
    platform.on('started', () => startedEmitted++);

    // 注入第 2 步失败（bus 已启动、系统 agents 尚未注册）
    const originalInit = platform.dshIntegration.initialize.bind(platform.dshIntegration);
    platform.dshIntegration.initialize = async () => {
      throw new Error('dsh-init-boom');
    };

    await assert.rejects(platform.start(), /dsh-init-boom/);
    assert.equal(platform.quantumBus.isStarted(), false, '失败后总线必须拆除（端口释放）');
    assert.equal(platform.agentManager.getAgents().length, 0, '系统 agents 不得残留');
    assert.equal(startedEmitted, 0, "'started' 事件不得发出");

    // 回滚零残留：解除注入后同一实例应能正常启动
    platform.dshIntegration.initialize = originalInit;
    await platform.start();
    assert.equal(platform.agentManager.getAgents().length, 4, '重启后系统 agents 就位');
    assert.equal(platform.quantumBus.isStarted(), true);
    assert.equal(startedEmitted, 1);
    platform.dispose();
  });
});

// ----------------------------------------------------------------------------
// A3#10 Date 字段的 DTO 复活
// ----------------------------------------------------------------------------

describe('A3#10 Date 字段 DTO 复活', () => {
  it('reviveDate：Date 直通、ISO/epoch 复活、垃圾与缺失归约 undefined', () => {
    const d = new Date('2026-09-06T12:00:00.000Z');
    assert.ok(reviveDate(d) === d, 'Date 实例幂等直通');

    const iso = reviveDate('2026-09-06T12:00:00.000Z');
    assert.ok(iso instanceof Date);
    assert.equal(iso?.getTime(), d.getTime());

    const epoch = reviveDate(1757169600000);
    assert.ok(epoch instanceof Date);
    assert.equal(epoch?.getTime(), 1757169600000);

    assert.equal(reviveDate('not-a-date'), undefined, '不可解析字符串不得产生 Invalid Date');
    assert.equal(reviveDate(null), undefined);
    assert.equal(reviveDate(undefined), undefined);
  });

  it('reviveDateRequired：坏载荷指名抛 DateValidationError（PlatformError 层级），合法值返回 Date', () => {
    const ok = reviveDateRequired('2026-09-06T00:00:00.000Z', 'timestamp');
    assert.ok(ok instanceof Date);
    // 错误面收敛回归（R8-C）：此前是 src 内仅存的裸 TypeError——调用方按
    // PlatformError 类别统一捕获的契约在公开复活帮助函数上被击穿
    try {
      reviveDateRequired('garbage', 'timestamp');
      assert.fail('垃圾 DateLike 必须被拒绝');
    } catch (err) {
      assert.ok(
        err instanceof DateValidationError,
        `应是 DateValidationError，got: ${String(err)}`,
      );
      assert.ok(err instanceof PlatformError, 'DateValidationError 应是 PlatformError 子类');
      assert.equal(err.name, 'DateValidationError');
      assert.match(err.message, /'timestamp'/, '消息必须指名字段');
      assert.match(err.message, /got string/, '消息必须指名实际收到的类型');
    }
  });

  it('QuantumMessage JSON 往返：timestamp 退化为 string（DTO 语义），revive 后恢复 Date 且时刻不变', () => {
    const msg: QuantumMessage = {
      id: 'm-1',
      type: 'heartbeat',
      sourceAgentId: 'a-1',
      content: { hello: 1 },
      timestamp: new Date('2026-09-06T12:00:00.000Z'),
      priority: 'medium',
      quantumState: {
        id: 'q-1',
        amplitude: 1,
        phase: 0,
        collapsed: true,
        position: { x: 0, y: 0, z: 0 },
      },
    };
    const wire = JSON.parse(JSON.stringify(msg)) as { timestamp: unknown };
    assert.equal(typeof wire.timestamp, 'string', 'JSON 边界处 Date 退化为 string');
    const revived = reviveDateRequired(wire.timestamp as string, 'timestamp');
    assert.ok(revived instanceof Date);
    assert.equal(revived.getTime(), msg.timestamp.getTime(), '复活后时刻逐毫秒一致');
  });
});

// ----------------------------------------------------------------------------
// R10 收口批（subspace-optimizer / subspace-parallel / index 公开面）
// ----------------------------------------------------------------------------

describe('R10 · subspace-optimizer / index 收口', () => {
  it('08#25: memoryBudgetBytes——预算不足一态即 null；充足预算与无预算逐位一致', () => {
    const problem = makeProblem(3, 5); // P(5,3)=60 维；每态字节 = 4·3+8+8+8·3 = 52
    // 预算 < 每基态字节数 → floor(budget/bytesPerState)=0 → 与维度超限同路 null
    const tiny = buildSubspaceModel(problem, { memoryBudgetBytes: 10 });
    assert.equal(tiny, null, '预算不足一态应返回 null');

    // 非有限/负预算显式判退（NaN 与比较恒 false，不得静默绕过上限）
    assert.equal(buildSubspaceModel(problem, { memoryBudgetBytes: Number.NaN }), null);
    assert.equal(buildSubspaceModel(problem, { memoryBudgetBytes: -1 }), null);

    // 恰好容纳全部 60 态（60×52=3120B）：正常构建
    const exactFit = buildSubspaceModel(problem, { memoryBudgetBytes: 60 * 52 });
    assert.ok(exactFit, '精确预算应可构建');
    const plain = buildSubspaceModel(problem);
    assert.ok(plain);
    assert.equal(exactFit.dimension, plain.dimension);
    for (let s = 0; s < plain.dimension; s++) {
      assert.ok(exactFit.energies[s] === plain.energies[s], `预算充足时 energies[${s}] 逐位一致`);
    }

    // 富余预算：固定 seed 的退火解与无预算逐位一致（位不变性）
    const generous = buildSubspaceModel(problem, { memoryBudgetBytes: 1 << 20 });
    assert.ok(generous);
    const opts = { seed: 7, anneal: { tau: 20, steps: 150 } } as const;
    const a = annealSolveSubspace(generous, opts);
    const b = annealSolveSubspace(plain, opts);
    assert.deepEqual(a.assignment, b.assignment, '退火分配逐位一致');
    assert.ok(a.welfare === b.welfare, '福利逐位一致');
    assert.ok(a.expectation === b.expectation, '期望读数逐位一致');
  });

  it('08#28: 谱宽实际 fiber 估计——无掩码与旧上界逐值相等；掩码收紧后仍命中最优', () => {
    // 无掩码 4×6：每移动纤维恰 n−m+1=3 元素 ⇒ Σ(k_max−1) = m·(n−m) = 8，
    // 与旧公式逐值相等——全部既有（无掩码）退火数值因此不动
    const unmasked = buildSubspaceModel(makeProblem(4, 6))!;
    let sum = 0;
    for (const g of unmasked.mixers) {
      let maxRun = 1;
      for (let i = 0; i + 1 < g.runs.length; i += 2) {
        maxRun = Math.max(maxRun, g.runs[i + 1]! - g.runs[i]!);
      }
      sum += maxRun - 1;
    }
    assert.equal(sum, 4 * (6 - 4), '无掩码：实际 fiber 估计 === 旧 m·(n−m) 上界');

    // 掩码切断纤维（t0 仅可选 a0 ⇒ move-t0 纤维全退化，贡献 0）：
    // 实际估计严格小于旧界（归一化收紧），退火仍须命中最优
    const maskedProblem = makeProblem(4, 6);
    maskedProblem.ineligible[0] = [false, true, true, true, true, true];
    const masked = buildSubspaceModel(maskedProblem)!;
    let maskedSum = 0;
    for (const g of masked.mixers) {
      let maxRun = 1;
      for (let i = 0; i + 1 < g.runs.length; i += 2) {
        maxRun = Math.max(maxRun, g.runs[i + 1]! - g.runs[i]!);
      }
      maskedSum += maxRun - 1;
    }
    assert.ok(maskedSum < 4 * (6 - 4), `掩码收紧谱宽：${maskedSum} < ${8}`);
    const sol = annealSolveSubspace(masked, {
      anneal: { tau: 20, steps: 150 },
      select: 'shots-best',
      shots: 512,
    });
    assert.ok(
      Math.abs(sol.optimalityRatio - 1) < 1e-9,
      `收紧归一化下仍命中最优，ratio=${sol.optimalityRatio}`,
    );
  });

  it('08#35: 关闭票唤醒等待中的 Worker 自行退出（无需 terminate 强杀）', async () => {
    const { workerSource } = await import('../../src/core/subspace-parallel.js');
    // header 布局镜像 subspace-parallel：OP=0, SEQ=2, WAITING=5
    const header = new SharedArrayBuffer(64);
    const H = new Int32Array(header);
    const dim = 8;
    const ampBuf = () => new SharedArrayBuffer(dim * 8);
    const emptyGroup = {
      order: { buf: new SharedArrayBuffer(dim * 4), off: 0, len: 0 },
      runs: { buf: new SharedArrayBuffer(dim * 4), off: 0, len: 0 },
    };
    const w = new Worker(workerSource(), { eval: true });
    let exitedCode: number | undefined;
    const exited = new Promise<number>((resolve) => {
      w.on('exit', (code: number) => {
        exitedCode = code;
        resolve(code);
      });
    });
    w.postMessage({
      type: 'init',
      header,
      re: ampBuf(),
      im: ampBuf(),
      phRe: ampBuf(),
      phIm: ampBuf(),
      zRe: ampBuf(),
      zIm: ampBuf(),
      dim,
      workers: 1,
      rank: 0,
      groups: [emptyGroup],
    });

    // 等待 Worker 捕获 SEQ 基线并入栏
    const readyDeadline = Date.now() + 10_000;
    while (Atomics.load(H, 5) < 1) {
      if (Date.now() > readyDeadline) {
        void w.terminate();
        assert.fail('Worker 未在预算内入栏');
      }
      Atomics.wait(H, 5, Atomics.load(H, 5), 50);
    }

    // 只发关闭票（abortAll 的唤醒半部）：OP=3 + SEQ++ + notify——不调用
    // terminate()。Worker 应被唤醒并自行 process.exit(0)
    Atomics.store(H, 0, 3);
    Atomics.store(H, 2, Atomics.load(H, 2) + 1);
    Atomics.notify(H, 2, Infinity);

    try {
      const code = await Promise.race([
        exited,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('关闭票未唤醒 Worker（5s）')), 5_000),
        ),
      ]);
      assert.equal(code, 0, 'Worker 依靠关闭票自行退出且退出码为 0');
    } finally {
      if (exitedCode === undefined) await w.terminate();
    }
  });

  it('08#54: getSystemMetrics 携带 collectedAt 采集时刻（additive，既有字段全部保留）', () => {
    const platform = new QuantumMultiAgentPlatform({ communication: { port: 0 } });
    try {
      const m = platform.getSystemMetrics();
      assert.equal(typeof m.collectedAt, 'string', 'collectedAt 为 ISO 字符串');
      const t = Date.parse(m.collectedAt);
      assert.ok(Number.isFinite(t), '可解析的 ISO-8601');
      assert.ok(Math.abs(Date.now() - t) < 60_000, '采集时刻为当前时间附近');
      // 既有五组件子报告原样保留
      assert.ok(m.scheduler && m.agents && m.bus && m.dsh && m.health);
    } finally {
      platform.dispose();
    }
  });

  it('08#49: submit_task requirements——合法透传、畸形走 console error 路径拒绝', () => {
    const platform = new QuantumMultiAgentPlatform({ communication: { port: 0 } });
    try {
      platform.registerAgent({ name: 'runner', type: 'custom', capabilities: ['js'] });

      // 合法 requirements：透传到任务（不再硬编码 []）
      platform.quantumBus.emit('console_command', {
        action: 'submit_task',
        payload: {
          name: 'Req Task',
          requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
        },
      });
      const task = platform.getTasks().find((t) => t.name === 'Req Task');
      assert.ok(task, '合法 requirements 应创建任务');
      assert.deepEqual(task.requirements, [
        { type: 'capability', name: 'js', value: null, weight: 1 },
      ]);

      // 非实现的需求类型（调度器对 resource 提交期拒绝，控制台同口径）
      platform.quantumBus.emit('console_command', {
        action: 'submit_task',
        payload: { name: 'Bad Type', requirements: [{ type: 'resource', name: 'gpu', weight: 1 }] },
      });
      // 非数组载荷
      platform.quantumBus.emit('console_command', {
        action: 'submit_task',
        payload: { name: 'Bad Shape', requirements: 'js' },
      });
      // 半指定元素（缺 name/weight）
      platform.quantumBus.emit('console_command', {
        action: 'submit_task',
        payload: { name: 'Bad Element', requirements: [{ type: 'capability' }] },
      });
      for (const bad of ['Bad Type', 'Bad Shape', 'Bad Element']) {
        assert.ok(
          !platform.getTasks().some((t) => t.name === bad),
          `${bad}：畸形 requirements 不得创建任务（console error 路径拒绝）`,
        );
      }
      assert.ok(!platform.quantumBus.isStarted(), '平台未启动（emit 直驱句柄）');
    } finally {
      platform.dispose();
    }
  });

  it('08#51: DeepPartial 数组元素必须完整（类型级锚定——数组整体替换语义）', () => {
    type ProbeConfig = { reqs: Array<{ type: string; name: string; weight: number }> };
    // @ts-expect-error 半指定数组元素不再被接受：deepMerge 对数组整体替换，
    // 元素不会被合并补全（08#51 强化的正是这条静默垃圾通道）
    const partialElement: DeepPartial<ProbeConfig> = { reqs: [{ type: 'capability' }] };
    const completeElement: DeepPartial<ProbeConfig> = {
      reqs: [{ type: 'capability', name: 'js', weight: 1 }],
    };
    assert.ok(Array.isArray(completeElement.reqs) && completeElement.reqs.length === 1);
    // 运行时佐证：被拒载荷本身仍是「数组整体替换」语义下的原样透传对象
    assert.deepEqual(partialElement.reqs, [{ type: 'capability' }]);
  });
});
