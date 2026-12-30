/**
 * subspace-parallel —— 子空间绝热退火的多线程确定性并行内核。
 *
 * ============ 设计陈述 ============
 *
 * 退火演化的两个算符天然可并行：
 * 1. 纤维混合：纤维之间无共享元素 ⇒ 按纤维区间划分给各 Worker；
 * 2. 代价相位递推：元素之间独立 ⇒ 按元素区间划分。
 *
 * **确定性并行**：任何单纤维/单元素的计算由且仅由一个线程完成，串行与
 * 并行路径调用同一份内核源码（fiber-kernel 的函数经 toString 序列化进
 * Worker），浮点结果与线程调度无关、与串行路径**逐位一致**——这不是
 * 近似并行，而是精确同一条数值轨迹。
 *
 * 协议（Atomics 售票 + 屏障，全程同步无事件循环依赖）：
 * - 主线程把 op/组号/β 写入共享 header，递增票据 seq 并 notify；
 * - Worker 在 seq 上 Atomics.wait 醒来，计算自己划分的区间，Atomics.add
 *   完成计数；
 * - 主线程在完成计数上等待全体，进入下一算符。同步退火循环里主线程
 *   Atomics.wait 合法（Node 允许主线程等待；Worker 各自有独立事件循环）。
 *
 * ⚠️ 阻塞契约（08#34 显式声明）：本函数是同步 API——演化期间主线程
 * 阻塞在 Atomics.wait 上，HTTP/WS 心跳、GC、immediate 队列全部停摆。
 * 防护是双层时间预算：单 dispatch 预算 + 全程总预算（EVOLVE_TOTAL_BUDGET_MS），
 * Worker 停摆时最迟在总预算内失败并回退串行，不会无限期挂死主线程。
 * 彻底解除阻塞需要把求解管线 async 化（主线程 await），属公共 API
 * 破坏性变更，见审计路线图 Wave 4。
 *
 * 内存：态矢量/相位递推/纤维 order-runs 全部落在 SharedArrayBuffer 上，
 * 各 Worker 以视图零拷贝共享（order/runs 共 58MB @ 8×10，逐 Worker 复制
 * 不可行）。Worker 按次求解创建、用后即终，无跨调用状态。
 *
 * 所有权不变量（08#37 显式声明）：dispatch 超时后共享缓冲可能仍被
 * Worker 写入中——本函数立即返回 null，所有 SAB 缓冲随调用栈废弃、
 * 绝不复用给下一次求解（「每次新建」是所有权隔离的机制，不是巧合）。
 *
 * 失败语义：任何环节（创建/握手/分发超时）失败即终止全部 Worker 并返回
 * null，调用方回退串行路径——功能永不中断，只是变慢。
 */

import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  applyFiberRunsKernel,
  applyFiberLaplacianRunsKernel,
  advanceCostKernel,
  buildFiberGroupKernel,
} from './fiber-kernel.js';
import { throwIfAborted } from './solver-common.js';
import {
  snapshotFiberGroups,
  validateSubspaceAnnealingContext,
} from './subspace-kernel-context.js';
import { QuantumEngineError } from '../utils/errors.js';
import { logDebug } from '../utils/logger.js';
import type { SubspaceModel } from './subspace-optimizer.js';

/** 并行启用的最小维度（低于此值每步 9 次屏障的延迟支配收益，串行更快） */
const PARALLEL_MIN_DIM = 1 << 19;
/** Worker 数上限（浮点内核按物理核扩展，超线程与 E 核收益递减） */
const MAX_WORKERS = 16;
/**
 * 演化全程总预算（毫秒）：Worker 停摆（调度饥饿/内核崩溃挂起）时，
 * 主线程最迟在此预算内放弃并行、回退串行。典型演化 1350 次 dispatch
 * × 实际数毫秒 ≈ 数秒；60s 上限为慢机大维度留足余量，同时把
 * 「分钟级无界阻塞」收敛为有界失败。
 */
const EVOLVE_TOTAL_BUDGET_MS = 60_000;
const monotonicWorkerClock = () => performance.now();
/** Preserve existing fallback and deadline semantics while exposing the
 * actual failure reason through the existing opt-in diagnostic channel. */
function debugParallelFailure(phase: string, error: unknown): void {
  if (process.env.QUANTUM_PARALLEL_DEBUG)
    logDebug(
      'SubspaceParallel',
      `[parallel-${phase}] failed:`,
      error instanceof Error ? error.message : String(error),
    );
}

/** Never reuse a stale per-step remaining budget or wait beyond the current
 * deadline. An observed barrier completion after the deadline is not an
 * admitted evolution result, even if the worker itself finished sooner. */
function workerWaitBudget(deadline: number, clock: () => number): number {
  const left = deadline - clock();
  return Number.isFinite(left) && left > 0 ? Math.min(50, left) : 0;
}

/** header（SharedArrayBuffer，64 字节）的字段布局 */
const OP = 0; // 1=纤维混合 2=代价相位 3=关闭
const GROUP = 1;
const SEQ = 2;
const DONE = 3;
const READY = 4;
/**
 * 入栏计数：Worker 先捕获 seq 基线再自增本计数，主线程等到全体入栏才首次
 * 分发——否则主线程可能在 Worker 捕获基线之前递增 seq，该 Worker 会把
 * 进行中的票据当作基线而错过一次分发（Atomics.wait 的入队检查是原子的，
 * 基线捕获与入栏声明的先后次序消除整类竞态）。
 */
const WAITING = 5;
/**
 * Worker 侧致命错误标志：主线程阻塞在 Atomics.wait 期间事件循环不转，
 * 'error' 事件无法送达——错误经共享内存直报（细节随后补发消息供日志）。
 */
const POISON = 6;
/**
 * 构建路径专属计数槽（08#38）：Worker 每完成一个纤维组的构建内核就
 * 自增——主线程的超时诊断用它区分「全体慢」与「部分组卡死」
 * （done=W 但 groupsDone< 总组数 ⇒ 尾部组悬挂）。
 */
const GROUPS_DONE = 7;
/**
 * Float64 通道：字节偏移 32 起（i32 槽 8+），与控制字段完全不重叠。
 * 曾把 Float64 视图建在偏移 0——写混合角 b 时 double 位模式直接覆写
 * OP/GROUP 两个控制字，Worker 全体错乱（教训：同 SAB 多视图必须显式错开）。
 */
const F64_BYTE_OFFSET = 32;
const F64_B = 0; // Float64 视图：混合角 b

/**
 * 结构性失败负缓存：握手超时/Worker 中毒意味着环境本身坏掉（打包器改写
 * Function.toString 序列化、SAB 语义异常等），不设置负缓存的话此后每次
 * 调用都要先付 10s 握手超时才回退串行——记住失败，本进程内直接走串行。
 * 与 QUANTUM_DISABLE_PARALLEL（用户/环境显式关闭）相互独立。
 */
let parallelStructurallyBroken = false;

function parallelEnabled(): boolean {
  return (
    typeof Worker === 'function' &&
    process.env.QUANTUM_DISABLE_PARALLEL !== '1' &&
    !parallelStructurallyBroken
  );
}

/**
 * QUANTUM_WORKERS 的模块级一次解析（08#36）：热路径不再每次求解重读
 * process.env——运行中改 env 曾可使同进程前后调用使用不同 W，
 * 破坏「同进程内行为确定」的直觉。非法值（非数字/0/负数）在此收敛为
 * null（回退自动决策），不会静默变成 NaN 个 Worker。
 */
const ENV_WORKERS: number | null = (() => {
  const raw = process.env.QUANTUM_WORKERS;
  if (raw === undefined) return null;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < 1) return null;
  return Math.min(Math.floor(v), MAX_WORKERS);
})();

/** Worker 数统一决策（08#40）：可用核数（留一核给主线程）按上限裁剪，
 * 再以调用方给出的规模下界（dim/fibers/组数）收紧、保底 2。
 * 构建与演化路径此前各写一份，口径已收敛至此单点。 */
export function decideWorkerCount(
  scaleBound: number,
  parallelism = availableParallelism(),
): number {
  // Node's availableParallelism accounts for the process's available CPU set;
  // the host's raw CPU enumeration is not a worker-budget recommendation.
  const usable = Math.max(1, parallelism - 1);
  return Math.max(2, Math.min(usable, MAX_WORKERS, scaleBound));
}

function workerCount(dim: number, fibers: number): number {
  // 显式指定时尊重用户值（含 W=1，仅受 MAX_WORKERS 上限约束）；
  // 否则按演化规模自动决策——维度与纤维数都不能小于 W（否则 Worker 空转）
  if (ENV_WORKERS !== null) return ENV_WORKERS;
  return decideWorkerCount(Math.min(dim, fibers));
}

/**
 * Worker 源码：内核函数从 fiber-kernel 序列化注入（同一份源码 = 逐位一致）。
 * 注意：Node 的 eval Worker 无 self 全局，消息入口用 parentPort
 * （此字符串在 Worker 内以 CommonJS 运行，require 可用）。
 */
/** 演化 Worker 源（导出供序列化自检测试使用） */
export function workerSource(): string {
  return (
    "'use strict';\n" +
    // esbuild(tsx)会给含嵌套函数的内核注入模块级 __name 辅助调用；函数体
    // 经 toString 序列化进 Worker 后该标识符不存在会 ReferenceError——
    // 前奏中提供与 esbuild 逐字同义的实现（tsc 构建路径无注入，纯冗余）。
    "const __name = (target, value) => Object.defineProperty(target, 'name', " +
    '{ value: value, configurable: true });\n' +
    "const parentPort = require('node:worker_threads').parentPort;\n" +
    `const applyFiberRunsKernel = ${applyFiberRunsKernel.toString()};\n` +
    `const applyFiberLaplacianRunsKernel = ${applyFiberLaplacianRunsKernel.toString()};\n` +
    `const advanceCostKernel = ${advanceCostKernel.toString()};\n` +
    `
let H = null, F = null, re = null, im = null, phRe = null, phIm = null, zRe = null, zIm = null;
let dim = 0, W = 0, rank = 0, groups = null, laplacian = false;
parentPort.on('message', function (m) {
  if (m.type !== 'init') return;
  H = new Int32Array(m.header);
  F = new Float64Array(m.header, ${F64_BYTE_OFFSET}, 4);
  re = new Float64Array(m.re);
  im = new Float64Array(m.im);
  phRe = new Float64Array(m.phRe);
  phIm = new Float64Array(m.phIm);
  zRe = new Float64Array(m.zRe);
  zIm = new Float64Array(m.zIm);
  dim = m.dim;
  W = m.workers;
  rank = m.rank;
  laplacian = m.laplacian === true;
  groups = [];
  for (let i = 0; i < m.groups.length; i++) {
    groups.push({
      order: new Int32Array(m.groups[i].order.buf, m.groups[i].order.off, m.groups[i].order.len),
      runs: new Int32Array(m.groups[i].runs.buf, m.groups[i].runs.off, m.groups[i].runs.len),
    });
  }
  Atomics.add(H, ${READY}, 1);
  let last = Atomics.load(H, ${SEQ});
  Atomics.add(H, ${WAITING}, 1);
  try {
    for (;;) {
      // A notify may arrive after a worker has already observed the ticket
      // via not-equal, then completed and re-entered wait. Waking is not
      // authorization to execute again: only a changed sequence is a ticket.
      let next = Atomics.load(H, ${SEQ});
      while (next === last) {
        Atomics.wait(H, ${SEQ}, last);
        next = Atomics.load(H, ${SEQ});
      }
      last = next;
      const op = Atomics.load(H, ${OP});
      if (op === 3) break;
      if (op === 1) {
        const g = groups[Atomics.load(H, ${GROUP})];
        const b = F[${F64_B}];
        const fibers = g.runs.length >> 1;
        const lo = Math.floor((fibers * rank) / W) * 2;
        const hi = Math.floor((fibers * (rank + 1)) / W) * 2;
        if (laplacian) applyFiberLaplacianRunsKernel(re, im, g.order, g.runs, lo, hi, -b);
        else applyFiberRunsKernel(re, im, g.order, g.runs, lo, hi, b);
      } else if (op === 2) {
        const lo = Math.floor((dim * rank) / W);
        const hi = Math.floor((dim * (rank + 1)) / W);
        advanceCostKernel(re, im, phRe, phIm, zRe, zIm, lo, hi);
      }
      Atomics.add(H, ${DONE}, 1);
      // Atomics.add 不唤醒等待者：显式 notify 让主线程立即出栏
      // （否则主线程只能等 50ms 超时轮询——1350 次分发 ≈ 67s 纯协议税）
      Atomics.notify(H, ${DONE}, 1);
    }
  } catch (e) {
    Atomics.store(H, ${POISON}, 1);
    parentPort.postMessage({
      type: 'worker-fatal',
      rank: rank,
      message: String((e && e.message) || e),
    });
    return;
  }
  process.exit(0);
});
`
  );
}

// ----------------------------------------------------------------------------
// 序列化自检（08#33 的机制保证）
// ----------------------------------------------------------------------------

/**
 * Worker 源完整性自检：序列化产物中的内核函数体必须与 live 内核的
 * toString 逐字一致（打包器改写会先在这里暴露，而不是等到 10s 握手
 * 超时 + 回退串行才显现）。由单元测试在 CI 中对每个 worker 变体调用。
 */
export function verifyWorkerSourceIntegrity(
  source: string,
  kernels: ReadonlyArray<{ name: string; fn: (...args: never[]) => unknown }>,
): { ok: boolean; reason?: string } {
  for (const { name, fn } of kernels) {
    if (!source.includes(fn.toString())) {
      return {
        ok: false,
        reason:
          `kernel ${name} serialization mismatch: worker source does not contain the live ` +
          'toString() output (bundler rewrite suspected)',
      };
    }
  }
  return { ok: true };
}

/**
 * 演化执行上下文：同步/异步两个驱动共享的全部状态（单源准备，
 * 双驱动零漂移——这是「同一条数值轨迹」承诺的结构保证）。
 */
interface EvolutionContext {
  model: SubspaceModel;
  dim: number;
  W: number;
  H: Int32Array;
  F: Float64Array;
  re: Float64Array;
  im: Float64Array;
  workers: Worker[];
  poisoned: boolean;
  /**
   * 故障收尾单点（08#35）：先同步发「关闭票」（OP=3 + SEQ++ + notify）
   * 唤醒所有阻塞在 Atomics.wait 的 Worker 令其自行退出，再对全体
   * terminate 强杀兜底——此前失败路径直接 fire-and-forget terminate，
   * 等待中的 Worker 要等强杀或 1s 兜底定时器才消亡。成功路径的
   * dispatch 序列不经此函数（位级不变）。
   */
  abortAll(): void;
  terminateAll(): void;
}

/**
 * 演化准备（资格检查 + 共享缓冲 + 初态写入 + Worker 孵化）。
 * 同步与异步驱动共用——两路径从同一份状态出发，逐位一致由结构保证。
 */
function prepareEvolution(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
): EvolutionContext | null {
  if (!parallelEnabled()) return null;
  // SAB 不可用的平台直接走串行：下面第一行就分配 SharedArrayBuffer，
  // 抛出而不是回退会让调用方（annealSolveSubspace）整个失败
  if (typeof SharedArrayBuffer !== 'function') return null;
  // 混合器缓冲必须为 SAB 底座：禁用 SAB（QUANTUM_NO_SAB/QUANTUM_FORCE_AB）
  // 下串行构建的产物是普通 ArrayBuffer，postMessage 会为每个 Worker
  // 结构化克隆一份完整拷贝（大维度下 GB 级内存），零拷贝共享的设计
  // 前提被静默破坏
  if (
    !model.mixers.every(
      (g) =>
        g.order.buffer instanceof SharedArrayBuffer && g.runs.buffer instanceof SharedArrayBuffer,
    )
  ) {
    return null;
  }
  const dim = model.dimension;
  const totalFibers = model.mixers.reduce((acc, g) => acc + (g.runs.length >> 1), 0);
  if (dim < PARALLEL_MIN_DIM || totalFibers === 0) return null;

  const W = workerCount(dim, totalFibers);
  const header = new SharedArrayBuffer(64);
  const H = new Int32Array(header);
  const F = new Float64Array(header, F64_BYTE_OFFSET, 4);

  const reBuf = new SharedArrayBuffer(dim * 8);
  const imBuf = new SharedArrayBuffer(dim * 8);
  const phReBuf = new SharedArrayBuffer(dim * 8);
  const phImBuf = new SharedArrayBuffer(dim * 8);
  const zReBuf = new SharedArrayBuffer(dim * 8);
  const zImBuf = new SharedArrayBuffer(dim * 8);
  const re = new Float64Array(reBuf);
  const im = new Float64Array(imBuf);
  // phRe 初值 1 / phIm 初值 0（SAB 零初始化）：仅填充，主线程无需保留视图
  new Float64Array(phReBuf).fill(1);
  const zRe = new Float64Array(zReBuf);
  const zIm = new Float64Array(zImBuf);

  // 均匀初态与代价相位步进因子 z = e^{−i·e·dt/steps}（主线程一次性写入）
  const amp = 1 / Math.sqrt(dim);
  const dtPerStep = tau / steps / steps;
  for (let k = 0; k < dim; k++) {
    re[k] = amp;
    const theta = energies[k]! * dtPerStep;
    zRe[k] = Math.cos(theta);
    zIm[k] = -Math.sin(theta);
  }

  const workers: Worker[] = [];
  const terminateAll = (): void => {
    for (const w of workers) w.terminate().catch(() => undefined);
  };
  const ctx: EvolutionContext = {
    model,
    dim,
    W,
    H,
    F,
    re,
    im,
    workers,
    poisoned: false,
    abortAll: () => {
      // 08#35：关闭票先行——唤醒所有 Atomics.wait 的 Worker 自行退出
      //（演化 Worker 见 op===3 break；构建 Worker 见 op!==4 跳过处理后
      // 同样 process.exit(0)），随后强杀兜底（含仍在计算中、无法被唤醒的）
      Atomics.store(H, OP, 3);
      Atomics.store(H, SEQ, Atomics.load(H, SEQ) + 1);
      Atomics.notify(H, SEQ, Infinity);
      terminateAll();
    },
    terminateAll,
  };

  const src = workerSource();
  // 08#29：调试输出经分级日志器（QUANTUM_PARALLEL_DEBUG 门控保留；
  // 另需 QUANTUM_LOG_LEVEL=debug，默认 info 压制 debug 级）
  if (process.env.QUANTUM_PARALLEL_DEBUG) {
    logDebug('SubspaceParallel', '[parallel] worker source bytes:', src.length);
  }
  try {
    for (let rank = 0; rank < W; rank++) {
      const w = new Worker(src, { eval: true });
      workers.push(w);
      // A referenced worker must finish its close/exit path before the
      // process can terminate (including native coverage finalization).
      w.on('error', (err) => {
        ctx.poisoned = true;
        if (process.env.QUANTUM_PARALLEL_DEBUG) {
          // @types/node 26 types Worker 'error' payloads as unknown
          logDebug(
            'SubspaceParallel',
            `[parallel] worker ${rank} error:`,
            err instanceof Error ? err.message : String(err),
          );
        }
      });
      w.on('exit', (code) => {
        if (process.env.QUANTUM_PARALLEL_DEBUG) {
          logDebug('SubspaceParallel', `[parallel] worker ${rank} exit code=${code}`);
        }
      });
      w.on('message', (msg: { type?: string; rank?: number; message?: string }) => {
        if (msg.type === 'worker-fatal') {
          ctx.poisoned = true;
          if (process.env.QUANTUM_PARALLEL_DEBUG) {
            logDebug('SubspaceParallel', `[parallel] worker ${msg.rank} fatal: ${msg.message}`);
          }
        }
      });
      w.postMessage({
        type: 'init',
        header,
        re: reBuf,
        im: imBuf,
        phRe: phReBuf,
        phIm: phImBuf,
        zRe: zReBuf,
        zIm: zImBuf,
        dim,
        workers: W,
        rank,
        laplacian: model.mixerHamiltonian === 'laplacian',
        groups: model.mixers.map((g) => ({
          // 子视图必须显式传 byteOffset/length：runs 底座按上界分配，尾部未填充
          order: { buf: g.order.buffer, off: g.order.byteOffset, len: g.order.length },
          runs: { buf: g.runs.buffer, off: g.runs.byteOffset, len: g.runs.length },
        })),
      });
    }
    return ctx;
  } catch (error) {
    debugParallelFailure('startup', error);
    // A constructor or postMessage failure may occur after prior workers
    // started. Revoke the partially created group before serial fallback.
    ctx.abortAll();
    return null;
  }
}

function tryPrepareEvolution(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
): EvolutionContext | null {
  try {
    return prepareEvolution(model, energies, tau, steps);
  } catch (error) {
    debugParallelFailure('prepare', error);
    // Pre-worker buffer allocation/setup failure has no active workers.
    return null;
  }
}

/**
 * 多线程绝热退火（同步驱动）：返回末态振幅（SharedArrayBuffer 底座），
 * 失败返回 null（调用方回退串行）。数值与串行路径逐位一致。
 */
export function parallelAnnealEvolve(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
  clock = monotonicWorkerClock,
): { re: Float64Array; im: Float64Array } | null {
  validateSubspaceAnnealingContext(model, energies, tau, steps);
  const ctx = tryPrepareEvolution(model, energies, tau, steps);
  if (!ctx) return null;
  const { H, F, model: m, W } = ctx;
  let seq = 0;

  try {
    // 同步握手：等待全体 Worker 就绪并入栏（Worker 各自的事件循环独立运转）
    const readyDeadline = clock() + 10_000;
    for (;;) {
      const observed = Atomics.load(H, WAITING);
      const wait = workerWaitBudget(readyDeadline, clock);
      if (wait === 0) {
        // 结构性失败：Worker 根本没起来（序列化损坏/资源枯竭），负缓存之
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('worker handshake timeout');
      }
      // poisoned 由 error/worker-fatal 回调闭包改写——阻塞等待期间事件
      // 无法送达恰恰依赖它兜底（与异步驱动同读 ctx.poisoned 单点）
      if (ctx.poisoned) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('worker boot poisoned');
      }
      if (observed >= W) break;
      Atomics.wait(H, WAITING, observed, wait);
    }

    const dispatch = (op: number, group: number, b: number, budgetMs: number): boolean => {
      const deadline = Math.min(evolveDeadline, clock() + budgetMs);
      if (workerWaitBudget(deadline, clock) === 0 || ctx.poisoned) return false;
      Atomics.store(H, DONE, 0);
      Atomics.store(H, GROUP, group);
      F[F64_B] = b;
      Atomics.store(H, OP, op);
      Atomics.store(H, SEQ, ++seq);
      Atomics.notify(H, SEQ, Infinity);
      for (;;) {
        const observed = Atomics.load(H, DONE);
        const wait = workerWaitBudget(deadline, clock);
        if (Atomics.load(H, POISON) === 1) {
          // Worker 内核执行即崩（结构性：序列化产物坏）——负缓存，
          // 否则每次 dispatch 重付整个握手+首dispatch的超时税
          parallelStructurallyBroken = true;
          ctx.poisoned = true;
        }
        if (ctx.poisoned || wait === 0) {
          if (process.env.QUANTUM_PARALLEL_DEBUG) {
            logDebug(
              'SubspaceParallel',
              `[parallel] dispatch fail op=${op} group=${group} seq=${seq} done=${Atomics.load(H, DONE)}/${W} poisoned=${ctx.poisoned}`,
            );
          }
          return false;
        }
        if (observed >= W) break;
        Atomics.wait(H, DONE, observed, wait);
      }
      return true;
    };

    // 与串行路径完全一致的演化循环（H(s) = −(1−s)ΣA + sC，−A 方向支路）。
    // 全程总预算（文件头「阻塞契约」）：典型演化 1350 次 dispatch × 实际
    // 数毫秒 ≈ 数秒，60s 上限只会在 Worker 停摆时触发——超限即失败回退
    // 串行，主线程阻塞时间由此获得硬上界。
    const dt = tau / steps;
    const stepBudget = Math.max(2_000, 30_000 / steps);
    const evolveDeadline = clock() + EVOLVE_TOTAL_BUDGET_MS;
    for (let t = 1; t <= steps; t++) {
      const s = t / steps;
      for (let g = 0; g < m.mixers.length; g++) {
        if (!dispatch(1, g, -(1 - s) * dt, stepBudget))
          throw new QuantumEngineError('mixer dispatch failed');
      }
      if (!dispatch(2, 0, 0, stepBudget)) throw new QuantumEngineError('cost dispatch failed');
    }

    if (workerWaitBudget(evolveDeadline, clock) === 0)
      throw new QuantumEngineError('evolution deadline expired before result admission');
    Atomics.store(H, OP, 3);
    Atomics.store(H, SEQ, ++seq);
    Atomics.notify(H, SEQ, Infinity);
    return { re: ctx.re, im: ctx.im };
  } catch (error) {
    debugParallelFailure('sync-evolve', error);
    // 08#35：失败路径先唤醒再强杀（同步驱动无法 await terminate——
    // 关闭票让等待中的 Worker 即刻自退出，不等 1s 兜底定时器）
    ctx.abortAll();
    return null;
  } finally {
    // Referenced Workers complete their normal close/exit path; the
    // unref'ed watchdog can terminate a stuck worker without keeping an
    // otherwise finished process alive.
    setTimeout(() => {
      ctx.terminateAll();
    }, 1_000).unref();
  }
}

// ----------------------------------------------------------------------------
// 非阻塞异步驱动（waitAsync）：主线程事件循环全程存活
// ----------------------------------------------------------------------------

/**
 * 非阻塞等待一拍：Atomics.waitAsync 在主线程合法且不阻塞事件循环——
 * 值已变化时立即返回（async:false），否则挂起 Promise 直到 notify 或
 * 超时。HTTP/WS 心跳、GC、immediate 队列在演化期间照常运转。
 */
async function waitTick(
  H: Int32Array,
  index: number,
  expected: number,
  wait: number,
): Promise<void> {
  const result = Atomics.waitAsync(H, index, expected, wait);
  if (result.async) {
    await result.value;
  }
}

/**
 * 多线程绝热退火（异步驱动，08#34 的彻底解法）：与同步驱动共享同一份
 * prepareEvolution 状态与同一 Worker 协议——数值逐位一致由结构保证
 * （同一 dispatch 序列、同一内核），唯一区别是主线程用 waitAsync
 * 等待而非阻塞 wait。
 *
 * 推荐所有可 async 化的调用方使用本入口；同步版本保留是为兼容既有
 * 同步公共 API（迁移评估见审计 Wave 4）。
 */
export async function parallelAnnealEvolveAsync(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
  clock = monotonicWorkerClock,
  signal?: AbortSignal,
): Promise<{ re: Float64Array; im: Float64Array } | null> {
  throwIfAborted(signal);
  return parallelAnnealEvolveAsyncOwned(
    { ...model, mixers: snapshotFiberGroups(model.mixers) },
    energies,
    tau,
    steps,
    clock,
    signal,
  );
}

/** Internal runner uses input fibers whose lifetime is owned by the solver. */
export async function parallelAnnealEvolveAsyncOwned(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
  clock = monotonicWorkerClock,
  signal?: AbortSignal,
): Promise<{ re: Float64Array; im: Float64Array } | null> {
  throwIfAborted(signal);
  validateSubspaceAnnealingContext(model, energies, tau, steps);
  const ctx = tryPrepareEvolution(model, energies, tau, steps);
  if (!ctx) return null;
  const { H, F, model: m, W } = ctx;
  let seq = 0;

  try {
    // 异步握手：事件循环存活，Worker error/message 事件一等活动空间
    const readyDeadline = clock() + 10_000;
    for (;;) {
      throwIfAborted(signal);
      const observed = Atomics.load(H, WAITING);
      const wait = workerWaitBudget(readyDeadline, clock);
      if (wait === 0) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('worker handshake timeout');
      }
      if (ctx.poisoned) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('worker boot poisoned');
      }
      if (observed >= W) break;
      await waitTick(H, WAITING, observed, wait);
    }

    const dispatch = async (
      op: number,
      group: number,
      b: number,
      budgetMs: number,
    ): Promise<boolean> => {
      throwIfAborted(signal);
      const deadline = Math.min(evolveDeadline, clock() + budgetMs);
      if (workerWaitBudget(deadline, clock) === 0 || ctx.poisoned) return false;
      Atomics.store(H, DONE, 0);
      Atomics.store(H, GROUP, group);
      F[F64_B] = b;
      Atomics.store(H, OP, op);
      Atomics.store(H, SEQ, ++seq);
      Atomics.notify(H, SEQ, Infinity);
      for (;;) {
        throwIfAborted(signal);
        const observed = Atomics.load(H, DONE);
        const wait = workerWaitBudget(deadline, clock);
        if (Atomics.load(H, POISON) === 1) {
          parallelStructurallyBroken = true;
          ctx.poisoned = true;
        }
        if (ctx.poisoned || wait === 0) {
          if (process.env.QUANTUM_PARALLEL_DEBUG) {
            logDebug(
              'SubspaceParallel',
              `[parallel-async] dispatch fail op=${op} group=${group} seq=${seq} done=${Atomics.load(H, DONE)}/${W} poisoned=${ctx.poisoned}`,
            );
          }
          return false;
        }
        if (observed >= W) break;
        await waitTick(H, DONE, observed, wait);
      }
      return true;
    };

    // 演化循环：与同步驱动同一 dispatch 序列（H(s) = −(1−s)ΣA + sC）
    const dt = tau / steps;
    const stepBudget = Math.max(2_000, 30_000 / steps);
    const evolveDeadline = clock() + EVOLVE_TOTAL_BUDGET_MS;
    for (let t = 1; t <= steps; t++) {
      const s = t / steps;
      for (let g = 0; g < m.mixers.length; g++) {
        if (!(await dispatch(1, g, -(1 - s) * dt, stepBudget))) {
          throw new QuantumEngineError('mixer dispatch failed');
        }
      }
      if (!(await dispatch(2, 0, 0, stepBudget))) {
        throw new QuantumEngineError('cost dispatch failed');
      }
    }

    throwIfAborted(signal);
    if (workerWaitBudget(evolveDeadline, clock) === 0)
      throw new QuantumEngineError('evolution deadline expired before result admission');
    Atomics.store(H, OP, 3);
    Atomics.store(H, SEQ, ++seq);
    Atomics.notify(H, SEQ, Infinity);
    return { re: ctx.re, im: ctx.im };
  } catch (error) {
    debugParallelFailure('async-evolve', error);
    // 08#35：异步驱动可以等——唤醒（关闭票）+ 强杀后，**等待全部终止
    // 完成**（allSettled）再返回 null：串行回退开始时不再有存活 Worker
    // 写共享缓冲；1s 兜底定时器仅作最后手段保留
    ctx.abortAll();
    await Promise.allSettled(ctx.workers.map((w) => w.terminate()));
    // Cancellation is distinct from structural failure: never start a serial
    // fallback or expose partially written amplitudes after an abort.
    throwIfAborted(signal);
    return null;
  } finally {
    setTimeout(() => {
      ctx.terminateAll();
    }, 1_000).unref();
  }
}

// ----------------------------------------------------------------------------
// 纤维组并行构建（build 阶段的 DFS2）
// ----------------------------------------------------------------------------

/** 构建并行的最小维度（组数少、无逐步屏障，阈值较演化宽松一档） */
const PARALLEL_BUILD_MIN_DIM = 1 << 18;

/** 构建结果：每组 {order 精确视图, runs 精确视图}，与串行内核逐位一致 */
export interface ParallelBuildResult {
  order: Int32Array;
  runs: Int32Array;
}

/** 构建专用 Worker 源码：一次 op=4 出发，各 Worker 按 g % W 领组，单屏障收尾 */
/** 构建 Worker 源（导出供序列化自检测试使用） */
export function buildWorkerSource(): string {
  return (
    "'use strict';\n" +
    "const __name = (target, value) => Object.defineProperty(target, 'name', " +
    '{ value: value, configurable: true });\n' +
    "const parentPort = require('node:worker_threads').parentPort;\n" +
    `const buildFiberGroupKernel = ${buildFiberGroupKernel.toString()};\n` +
    `
parentPort.on('message', function (m) {
  if (m.type !== 'init-build') return;
  const H = new Int32Array(m.header);
  const ineligible = new Uint8Array(m.ineligible);
  const sortedKeys = new Float64Array(m.sortedKeys.buf, m.sortedKeys.off, m.sortedKeys.len);
  const mm = m.m, nn = m.n, dim = m.dim;
  const W = m.workers, rank = m.rank;
  const groups = [];
  for (let i = 0; i < m.groups.length; i++) {
    groups.push({
      vary: new Int32Array(m.groups[i].vary),
      order: new Int32Array(m.groups[i].order),
      runs: new Int32Array(m.groups[i].runs),
      lens: new Int32Array(m.lens),
    });
  }
  Atomics.add(H, ${READY}, 1);
  const last = Atomics.load(H, ${SEQ});
  Atomics.add(H, ${WAITING}, 1);
  try {
    while (Atomics.load(H, ${SEQ}) === last) Atomics.wait(H, ${SEQ}, last);
    if (Atomics.load(H, ${OP}) === 4) {
      for (let g = rank; g < groups.length; g += W) {
        const grp = groups[g];
        const r = buildFiberGroupKernel(mm, nn, ineligible, sortedKeys, grp.vary, dim, grp.order, grp.runs);
        grp.lens[2 * g] = r.orderLen;
        grp.lens[2 * g + 1] = r.runsLen;
        Atomics.add(H, ${GROUPS_DONE}, 1);
      }
    }
    Atomics.add(H, ${DONE}, 1);
    Atomics.notify(H, ${DONE}, 1);
  } catch (e) {
    Atomics.store(H, ${POISON}, 1);
    parentPort.postMessage({
      type: 'worker-fatal',
      rank: rank,
      message: String((e && e.message) || e),
    });
    return;
  }
  process.exit(0);
});
`
  );
}

/**
 * 多线程并行构建纤维组：每组完整归属单一 Worker（g % W === rank），
 * 调用与串行完全相同的 buildFiberGroupKernel ⇒ order/runs 逐位一致。
 * 输入的 ineligible/sortedKeys 须为 SharedArrayBuffer 底座（构建方保证）。
 * 任何失败返回 null，调用方回退串行构建。
 */
export function parallelBuildFiberGroups(
  params: {
    m: number;
    n: number;
    dimension: number;
    ineligible: Uint8Array;
    sortedKeys: Float64Array;
    varies: number[][];
  },
  clock = monotonicWorkerClock,
  remainingBudget?: () => number,
): ParallelBuildResult[] | null {
  remainingBudget?.();
  const { m, n, dimension, ineligible, sortedKeys, varies } = params;
  if (!parallelEnabled()) return null;
  if (dimension < PARALLEL_BUILD_MIN_DIM || varies.length < 2) return null;
  if (typeof SharedArrayBuffer !== 'function') return null;
  if (!(ineligible.buffer instanceof SharedArrayBuffer)) return null;
  if (!(sortedKeys.buffer instanceof SharedArrayBuffer)) return null;

  const G = varies.length;
  // 与演化路径共用同一 Worker 数决策单点（此前两套口径各自维护）
  const W = decideWorkerCount(G);

  const header = new SharedArrayBuffer(64);
  const H = new Int32Array(header);
  const orderBufs: SharedArrayBuffer[] = [];
  const runsBufs: SharedArrayBuffer[] = [];
  for (let g = 0; g < G; g++) {
    remainingBudget?.();
    orderBufs.push(new SharedArrayBuffer(dimension * 4));
    runsBufs.push(new SharedArrayBuffer(dimension * 4));
  }
  const lensBuf = new SharedArrayBuffer(G * 2 * 4);

  const workers: Worker[] = [];
  // 可变持有者（08#39）：闭包改写 let 变量对类型流分析不可见，轮询处
  // 的读取被判「恒 false」——引用对象属性读写没有这个盲区，不再需要
  // eslint-disable 压制（与演化路径的 ctx.poisoned 同一类型化手法）
  const poisoned = { value: false };
  const terminateAll = (): void => {
    for (const w of workers) w.terminate().catch(() => undefined);
  };
  /** 08#35：同演化路径——关闭票唤醒等待中的构建 Worker（op!==4 跳过处理后自退出），再强杀 */
  const abortAll = (): void => {
    Atomics.store(H, OP, 3);
    Atomics.store(H, SEQ, Atomics.load(H, SEQ) + 1);
    Atomics.notify(H, SEQ, Infinity);
    terminateAll();
  };

  try {
    const src = buildWorkerSource();
    for (let rank = 0; rank < W; rank++) {
      remainingBudget?.();
      const w = new Worker(src, { eval: true });
      // A referenced worker must finish its close/exit path before the
      // process can terminate (including native coverage finalization).
      w.on('error', () => {
        poisoned.value = true;
      });
      w.on('message', (msg: { type?: string; rank?: number; message?: string }) => {
        if (msg.type === 'worker-fatal') {
          poisoned.value = true;
          if (process.env.QUANTUM_PARALLEL_DEBUG) {
            logDebug(
              'SubspaceParallel',
              `[parallel-build] worker ${msg.rank} fatal: ${msg.message}`,
            );
          }
        }
      });
      workers.push(w);
      w.postMessage({
        type: 'init-build',
        header,
        ineligible: ineligible.buffer,
        sortedKeys: {
          buf: sortedKeys.buffer,
          off: sortedKeys.byteOffset,
          len: sortedKeys.length,
        },
        m,
        n,
        dim: dimension,
        workers: W,
        rank,
        groups: varies.map((vary, g) => ({ vary, order: orderBufs[g]!, runs: runsBufs[g]! })),
        lens: lensBuf,
      });
    }

    // 同步握手
    const readyDeadline = clock() + 10_000;
    for (;;) {
      const observed = Atomics.load(H, WAITING);
      const wait = Math.min(
        workerWaitBudget(readyDeadline, clock),
        remainingBudget?.() ?? Infinity,
      );
      if (wait === 0) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('build handshake timeout');
      }
      if (poisoned.value) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('build worker boot poisoned');
      }
      if (observed >= W) break;
      Atomics.wait(H, WAITING, observed, wait);
    }

    // 单次出发（op=4），全体完成后收 lengths
    const deadline = clock() + 120_000;
    Atomics.store(H, DONE, 0);
    Atomics.store(H, OP, 4);
    Atomics.store(H, SEQ, 1);
    Atomics.notify(H, SEQ, Infinity);
    for (;;) {
      const observed = Atomics.load(H, DONE);
      const wait = Math.min(workerWaitBudget(deadline, clock), remainingBudget?.() ?? Infinity);
      if (Atomics.load(H, POISON) === 1) {
        parallelStructurallyBroken = true;
        throw new QuantumEngineError('build worker poisoned');
      }
      if (wait === 0) {
        throw new QuantumEngineError(
          `build dispatch timeout (done=${Atomics.load(H, DONE)}/${W}, ` +
            `groupsDone=${Atomics.load(H, GROUPS_DONE)})`,
        );
      }
      if (observed >= W) break;
      Atomics.wait(H, DONE, observed, wait);
    }

    // 校验并装配：order 必为 dim 的排列（orderLen === dim），runs 偶数长
    const lens = new Int32Array(lensBuf);
    const results: ParallelBuildResult[] = [];
    for (let g = 0; g < G; g++) {
      const orderLen = lens[2 * g]!;
      const runsLen = lens[2 * g + 1]!;
      if (orderLen !== dimension || runsLen % 2 !== 0 || runsLen > dimension) {
        throw new QuantumEngineError(
          `build sanity failed g=${g} orderLen=${orderLen} runsLen=${runsLen}`,
        );
      }
      results.push({
        order: new Int32Array(orderBufs[g]!),
        runs: new Int32Array(runsBufs[g]!, 0, runsLen),
      });
    }
    remainingBudget?.();
    if (workerWaitBudget(deadline, clock) === 0)
      throw new QuantumEngineError('build deadline expired before result admission');
    return results;
  } catch (err) {
    if (process.env.QUANTUM_PARALLEL_DEBUG) {
      logDebug(
        'SubspaceParallel',
        '[parallel-build] failed:',
        err instanceof Error ? err.message : String(err),
      );
    }
    // 08#35：先唤醒再强杀（构建路径同款收尾，同步驱动无法 await）
    abortAll();
    remainingBudget?.();
    return null;
  } finally {
    setTimeout(() => {
      terminateAll();
    }, 1_000).unref();
  }
}
