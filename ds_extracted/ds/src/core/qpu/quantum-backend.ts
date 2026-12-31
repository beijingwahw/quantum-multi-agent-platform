/**
 * quantum-backend —— 真 QPU 后端抽象层（v1.4）
 *
 * ============ 定位 ============
 *
 * 把量子调度核心接到**真实量子硬件**。三条执行路径统一在一个接口下：
 *
 *   1. D-Wave Leap（量子退火机）：AssignmentProblem → toIsing()，
 *      显式声明工作图和逻辑映射后使用 SAPI v3 qp 格式；旧版适配器
 *      不自动声明真实硬件证据。
 *   2. IBM Qiskit（门型机）：导出含本仓库 QAOA 训练角度的可运行
 *      Qiskit 程序（qiskit-export.ts）。
 *   3. 本地精确引擎（LocalQuantumBackend）：约束子空间绝热演化——
 *      无凭据时的回退，也是真 QPU 结果的**对照基准**（optimality 比对）。
 *
 * ============ 诚实的边界 ============
 * - 真 QPU 调用需要用户自己的云端凭据（DWAVE_API_TOKEN 等 env 或显式
 *   传入）。无凭据时自动回退本地精确引擎，功能不中断。
 * - 结构化 QPU 需要匹配工作图和逻辑映射；当前 SAPI 路径验证直嵌，
 *   不自动执行 minor-embedding。官方 hybrid BQM multipart 不是旧版
 *   adapter 的请求格式；仅凭 token 不自动选择该 adapter 为真机。
 * - 所有 QPU 采样结果都做合法性校验（one-hot/容量/资格）并与本地
 *   精确最优对照——真实硬件的噪声意味着结果必须被验证后才进调度器。
 */

import type { AssignmentProblem } from '../quantum-optimizer.js';
import { buildSubspaceModelOwned, annealSolveSubspaceAsyncOwned } from '../subspace-optimizer.js';
import type { SubspaceSolution } from '../subspace-optimizer.js';
import { BackendError } from '../../utils/errors.js';
import type { ExecutionTierRouting } from './execution-tier.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
import type { QpuProductSupportAuditOptions } from './product-support-audit.js';

/** QPU 采样结果：自旋 z_i ∈ {−1,+1}（z = 1 − 2x） */
export type QpuExecutionOrigin =
  | 'local-simulated'
  | 'injected-transport'
  | 'structured-provider-declared'
  | 'remote-hybrid-unattributed'
  | 'custom-gateway-unattributed'
  | 'legacy-adapter';
export interface QpuSampleSet {
  /** Optional explicit execution provenance; declaration is not a performance proof. */
  executionOrigin?: QpuExecutionOrigin;
  /** Present only when an explicit exact programming range was applied.
   * Reported provider energies use programmed units; energies are independently
   * evaluated in the original model units. */
  programmingEvidence?: {
    rangeDigest: string;
    downscaleExponent: number;
    providerReportedEnergies: number[];
  };
  /** A broken-chain sample is explicitly rejected (empty logical row);
   * its original occurrence count remains in the denominator. */
  embeddingEvidence?: {
    modelDigest: string;
    physicalQubits: number;
    brokenChainOccurrences: number;
  };
  /** 每次采样一个自旋向量；明确拒绝的链样本为空行。 */
  spins: number[][];
  /** 对应 Ising 能量 */
  energies: number[];
  /** 每个样本的出现次数 */
  occurrences: number[];
  /** 实际使用的求解器名（报告用） */
  solver: string;
  /** 是否来自真实量子硬件 */
  realHardware: boolean;
}

/**
 * Q8：numReads 的两个后端缺省（刻意不统一——语义不同）：
 * - D-Wave：真机按 shot 计费/限时，100 是 Leap 混合求解器的常规工作点
 *   （更多 reads 只线性增加费用与排队时长，不改变精确性保证）；
 * - 本地精确引擎：128 = annealSolveSubspace 的 DEFAULT_SHOTS
 *   （core/constants.ts），本地零成本，采样只服务于频率统计口径，
 *   且经 solveAssignmentOnBackend 显式钉住并原样上报 totalReads。
 * 两处使用点（dwave-backend / solve）统一引用本常量对，禁止再散写字面量。
 */
export const DEFAULT_NUM_READS_DWAVE = 100;
export const DEFAULT_NUM_READS_LOCAL_EXACT = 128;

export interface QpuSolveOptions {
  /** Optional local empirical joint support audit, never sent to the backend. */
  productSupportAudit?: QpuProductSupportAuditOptions;
  /** Expected exact rounded host Ising digest; verify before routing/dispatch, never forward. */
  expectedHostIsingDigest?: string;
  /** Optional local hard-objective proof, never sent to the backend. */
  hardReference?: { maxNodes: number; maxWork: number };
  /**
   * 采样次数。缺省依后端而定（不是统一值）：D-Wave 提交
   * DEFAULT_NUM_READS_DWAVE；本地精确引擎 DEFAULT_NUM_READS_LOCAL_EXACT
   * （annealSolveSubspace 的 DEFAULT_SHOTS，经 solveAssignmentOnBackend
   * 显式钉住并原样上报 totalReads）。取值差异的理由见上方常量注释。
   */
  numReads?: number;
  /** Provider polling timeout, or cooperative local evolution timeout when explicitly set (milliseconds). */
  timeoutMs?: number;
  /** Optional monotonic wall budget for the assignment solve bridge, including compilation, backend execution and local verification. Never sent directly to the provider. Late results are rejected; noncooperative CPU/backend work is not forcibly canceled. */
  assignmentSolveTimeoutMs?: number;
  /** Opt-in local monotonic timing for the assignment solve bridge, not provider hardware time or the whole scheduler batch. */
  captureAssignmentTiming?: boolean;
  /**
   * 执行层级路由（可选）：提交前由 FTQC 估算器判定 NISQ 直发 /
   * FTQC 排队（抛 FtqcDeferredError，画像随行）/ 经典回退（转本地精确引擎）。
   * 省略时行为与历史版本完全一致。
   */
  routing?: ExecutionTierRouting;
}

export interface QuantumBackend {
  /** 后端名（registry 键） */
  readonly name: string;
  /** 是否真实量子硬件 */
  readonly realHardware: boolean;
  /** 凭据/网络是否就绪（不发起网络请求） */
  isAvailable(): boolean;
  /** 求解 Ising 问题：h（稠密数组，索引=逻辑量子比特）、J（键 q1*nq+q2） */
  solveIsing(
    h: number[],
    j: Map<number, number>,
    nqubits: number,
    options?: QpuSolveOptions,
  ): Promise<QpuSampleSet>;
}

// ----------------------------------------------------------------------------
// 本地精确引擎后端（默认/回退/对照基准）
// ----------------------------------------------------------------------------

export class LocalQuantumBackend implements QuantumBackend {
  readonly name = 'local-subspace';
  readonly realHardware = false;

  // 04 P2-11（erasableSyntaxOnly）：参数属性改为显式字段 + 构造器赋值
  private readonly annealParams: { tau?: number; steps?: number };
  private readonly clock: () => number;

  constructor(
    annealParams: { tau?: number; steps?: number } = {},
    clock: () => number = monotonicQpuClock,
  ) {
    this.annealParams = { ...annealParams };
    this.clock = clock;
  }

  isAvailable(): boolean {
    return true; // 纯本地计算，恒可用
  }

  /**
   * 本地后端不从 h/J 反解问题（罚项已折叠进线性项，不可逆）。
   * 调度场景统一走 solveAssignment(problem, backend)——本地路径直接
   * 在约束子空间精确演化，与真 QPU 路径同接口。
   * 拒绝以 Promise.reject 送达而非同步 throw：同步 throw 会绕过
   * Promise.all/.catch 组合的调用方（接口契约是 Promise 返回）。
   */
  solveIsing(_h: number[], _j: Map<number, number>, nqubits: number): Promise<QpuSampleSet> {
    return Promise.reject(
      new BackendError(
        'LocalQuantumBackend cannot solve raw h/J directly (penalties are folded into ' +
          `linear terms, irreversible). Use solveAssignmentOnBackend(problem, backend). ` +
          `(received nqubits=${nqubits})`,
      ),
    );
  }

  /** 对调度问题做精确子空间退火（采样语义与真 QPU 报告一致） */
  async solveProblem(
    problem: AssignmentProblem,
    options?: QpuSolveOptions,
  ): Promise<SubspaceSolution> {
    const deadline =
      options?.timeoutMs === undefined
        ? null
        : new QpuElapsedDeadline(options.timeoutMs, this.clock, 'LocalQuantumBackend');
    deadline?.remaining();
    const model = buildSubspaceModelOwned(
      problem,
      {},
      deadline === null ? undefined : () => deadline.remaining(),
    );
    // Cooperatively checked build consumes the same wall budget. Native
    // allocations or other noncooperative operations may cross a deadline;
    // reject before starting evolution rather than accept a late result.
    const signal = deadline === null ? undefined : AbortSignal.timeout(deadline.remaining());
    if (!model) {
      throw new BackendError(
        'LocalQuantumBackend: subspace dimension exceeds the cap; ' +
          'reduce the batch size or raise dimensionCap',
      );
    }
    try {
      const solution = await annealSolveSubspaceAsyncOwned(model, {
        anneal: this.annealParams,
        select: 'shots-best',
        ...(signal === undefined ? {} : { signal }),
        // exactOptionalPropertyTypes：显式 undefined 不得进入可选属性
        ...(options?.numReads !== undefined ? { shots: options.numReads } : {}),
      });
      if (signal?.aborted) throw new BackendError('LocalQuantumBackend timed out');
      deadline?.remaining();
      return solution;
    } catch (error) {
      if (signal?.aborted && error instanceof Error && error.name === 'AbortError')
        throw new BackendError('LocalQuantumBackend timed out', { cause: error });
      throw error;
    }
  }
}

// ----------------------------------------------------------------------------
// 后端注册表
// ----------------------------------------------------------------------------

const registry = new Map<string, QuantumBackend>();

export function registerBackend(backend: QuantumBackend): void {
  registry.set(backend.name, backend);
}

/**
 * 注销命名后端（05#20：注册表此前只进不出，测试注册的临时后端只能
 * 靠同名覆盖清理）。返回是否确有该项被移除（不存在则 false）。
 */
export function unregisterBackend(name: string): boolean {
  return registry.delete(name);
}

export function getBackend(name?: string): QuantumBackend {
  if (name) {
    const backend = registry.get(name);
    if (!backend) {
      throw new BackendError(
        `Unknown quantum backend '${name}'. Registered: [${[...registry.keys()].join(', ')}]`,
      );
    }
    return backend;
  }
  // 默认：优先真实硬件（已注册且凭据就绪），否则本地精确引擎
  for (const backend of registry.values()) {
    if (backend.realHardware && backend.isAvailable()) return backend;
  }
  const local = registry.get('local-subspace');
  if (local) return local;
  throw new BackendError('No quantum backend registered');
}

export function listBackends(): Array<{ name: string; realHardware: boolean; available: boolean }> {
  return [...registry.values()].map((b) => ({
    name: b.name,
    realHardware: b.realHardware,
    available: b.isAvailable(),
  }));
}

/**
 * 注册默认本地后端（Q6：从模块顶层移入此函数——导入必须零副作用，
 * 与仓库文档的注册哲学一致）。唯一刻意调用点是 qpu/index.ts 桶；
 * 绕过桶直接使用量子后端的代码不隐式获得任何注册。
 */
export function registerLocalDefaults(): void {
  registerBackend(new LocalQuantumBackend());
}
