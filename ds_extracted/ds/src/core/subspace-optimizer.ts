/**
 * subspace-optimizer —— 约束本征子空间中的精确量子调度（v1.2 核心突破）
 *
 * ============ 突破陈述 ============
 *
 * v1.1 的全空间态矢量在 nq = 任务数×agent数 个量子比特上演化，内存 O(2^nq)，
 * 单块上限 ~20 量子比特。但调度的物理约束（one-hot + 容量）决定了量子态
 * 从一开始就只生活在全希尔伯特空间的一个极小子空间——**合法分配集合**：
 *
 *   dim(subspace) = P(n, m) = n!/(n-m)!   （m 任务注入 n agent）
 *   vs dim(full) = 2^(m·n)
 *
 * 例：8 任务 × 10 agent：子空间 1,814,400 维；全空间 2^80 ≈ 1.2×10^24 维
 * （≈10^15 TB 内存——全空间模拟在宇宙尺度上不可行）。本模块把量子演化
 * **整体搬进约束子空间**，用经典内存精确模拟此前不可能规模的量子调度。
 * 这是量子模拟中利用对称性/约束结构压缩希尔伯特空间的同一类技术
 * （如量子化学的对称子空间方法），首次应用于多Agent任务分配调度。
 *
 * ============ 三个关键构造 ============
 *
 * 1. **零罚项编码**：子空间的基矢 = 合法分配（天然满足 one-hot、容量、资格），
 *    能量 E(x) = −W(x)（福利含纠缠耦合），无需违约罚项——罚项导致的
 *    能量尺度压缩/近简并问题（v1.1 退火调参的主要困难）从根上消失。
 *
 * 2. **纤维混合算符（本模块的数学核心）**：
 *    单任务移动邻接 A_t = Σ_{base} Σ_{a,a'∈free(base)} |x_{t→a'}⟩⟨x_{t→a}|
 *    （把任务 t 挪到任一空闲agent）。固定其余任务（base）后，该 fiber 上
 *    A_t 限制为完全图邻接 K_k = J − I（k = fiber 大小），其指数有**闭式解**：
 *
 *      e^{-iβ(J−I)}: a_j ↦ e^{iβ}·a_j + (e^{−iβ(k−1)} − e^{iβ})·μ_fiber
 *
 *    （μ 为 fiber 平均振幅；K_k 本征值 k−1 在均匀分量、−1 在正交补。）
 *    因此 e^{-iβ·A_t} 逐 fiber **精确**施加，O(dim) 完成——无 Trotter 误差、
 *    无逐边枚举。m 个任务的 A_t 互不对易 → 混合层 = Π_t e^{-iβ_t A_t}
 *    （每个因子精确），这是 QAOA 乘积拟设的标准结构。
 *    n == m（无空闲agent）时移动纤维退化，改用**换位混合** A_{t1,t2}
 *    （两任务交换agent，fiber = K_2），同样精确。
 *
 * 3. **两种算法的子空间形态**：
 *    - QAOA：初态均匀（在每组纤维等尺寸时为公共顶本征矢；资格掩码下不保证），
 *      变分优化 (γ, β) 最小化 ⟨E⟩；
 *    - 绝热退火：H(s) = −(1−s)·Σ_t A_t + s·C，均匀初态仅在总邻接行和恒定时保证是 −ΣA 的基态；
 *      一般掩码下为声明的试探态，不保证绝热跟随或基态命中。
 *
 * ============ 性能内核（v1.5） ============
 *
 * 演化与构建的算术内核在 fiber-kernel.ts（纯函数，串行/并行同一份源码）：
 * - 纤维混合按纤维尺寸 k 查表旋转系数 + 小纤维展开特化；
 * - 退火代价相位走递推（γ_t 线性 ⇒ ph(t) = ph(t−1)·z_k）；
 * - 构建 DFS 的元组键取"字典序单调"编码 ⇒ 升序键数组 + 二分查找，
 *   取代 Map<double,double>；
 * - 大维度退火经 subspace-parallel.ts 多线程确定性并行（逐位一致）。
 *
 * ============ 诚实的边界 ============
 * - 子空间维度仍组合增长 P(n,m)，默认上限 2^21（~200MB 内存），可配置。
 * - 逐块 O(m·dim) 演化成本：dim 百万级时 QAOA 变分训练慢（数百次评估），
 *   大实例推荐退火（一次演化）；QAOA 适合 ≤ ~10^5 维。
 * - 这是经典硬件上的精确量子模拟（含时薛定谔方程在约束子空间的数值积分）；
 *   子空间结构本身就是给真 QPU 的 ansatz 建议（约束感知电路设计）。
 */

import {
  buildRectangularSwapFiber,
  rectangularSwapWorkBound,
  DEFAULT_RECTANGULAR_SWAP_WORK,
  MAX_RECTANGULAR_SWAP_WORK,
} from './rectangular-swap-fibers.js';
import {
  buildSparseEligibilityFiber,
  sparseEligibilityKeyPlan,
  sparseFiberWorkAdmitted,
  type SparseEligibilityKeyPlan,
} from './sparse-eligibility-keys.js';
import { subspaceModelDigest } from './subspace-model-provenance.js';
import {
  snapshotFiberGroups,
  validateFiberGroup,
  validateSubspaceAnnealingContext,
} from './subspace-kernel-context.js';
import { performance } from 'node:perf_hooks';
import type {
  AssignmentProblem,
  QuantumSolverOptions,
  QuantumCandidate,
  CollapseMode,
  SolverSolution,
} from './quantum-optimizer.js';
import { welfareOf, decodeCouplingKey, validateAssignmentProblem } from './quantum-optimizer.js';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import { exactQpuRatio, snapshotAssignmentProblem } from './qpu/exact-assignment-welfare.js';
import { mulberry32 } from '../utils/rng.js';
import {
  ComplexAmplitudes,
  applyValidatedCostPhase,
  argmaxProbabilityIndex,
  cvarExpectationOrdered,
  cvarOrder,
  expandLayerAnglesToMulti,
  expectationValueInto,
  throwIfAborted,
  minMaxOf,
  normalizedEnergies as normalizedEnergiesOf,
  denormalizeExpectation,
  optimizeAnglesByCoordinateDescent,
  optimizeAnglesByCoordinateDescentSeeded,
  resolveCommonSolverOptions,
  resolveQaoaDescentOptions,
  remainingDescentOptions,
  reportOptimizationBudget,
  sampleBestReadoutByShots,
  sampleIndexByProbabilities,
  assertUnitStateProbabilityMass,
  topKByProbabilityDesc,
  validateAnnealOptions,
} from './solver-common.js';
import type { DescentOptions } from './solver-common.js';
import {
  applyFiberRunsKernel,
  applyFiberLaplacianRunsKernel,
  advanceCostKernel,
  buildFiberGroupKernel,
} from './fiber-kernel.js';
import {
  parallelAnnealEvolve,
  parallelAnnealEvolveAsyncOwned,
  parallelBuildFiberGroups,
} from './subspace-parallel.js';
import {
  BETA_BOUND,
  GAMMA_BOUND,
  SUBSPACE_ANNEAL_STEPS,
  SUBSPACE_ANNEAL_TAU,
  SUBSPACE_DIMENSION_CAP,
  SERIAL_YIELD_BUDGET_MS,
} from './constants.js';
import { logDebug, logWarn } from '../utils/logger.js';
import { QuantumEngineError } from '../utils/errors.js';
import {
  certifySubspaceAnnealingTrotter,
  type AnnealingTrotterCertificate,
} from '../research/annealing-trotter-certificate.js';

// ----------------------------------------------------------------------------
// 子空间模型
// ----------------------------------------------------------------------------

/** 一个任务的移动纤维组：order 为按 base 分组连续排列的规范索引，runs 切分纤维 */
interface FiberGroup {
  label: string;
  /** 演化遍历顺序（规范索引），同 fiber 连续 */
  order: Int32Array;
  /** runs[2i..2i+1] = order 上的 [start, end) 区间 */
  runs: Int32Array;
}

/** Shared deterministic work estimate for exact centered model construction. */
export function exactSubspaceCostWorkBound(
  m: number,
  n: number,
  dimension: number,
  couplingCount: number,
): number {
  return (
    dimension * (m + couplingCount + 4 + Math.ceil(Math.log2(dimension))) + m * n + couplingCount
  );
}

export interface SubspaceModel {
  problem: AssignmentProblem;
  m: number;
  n: number;
  /** 子空间维度 = 合法分配总数 */
  dimension: number;
  /** 每个基态（合法分配）的能量 = −福利（零罚项） */
  energies: Float64Array;
  /** assignmentAt[s*m + t] = 基态 s 中任务 t 的 agent 索引 */
  assignmentAt: Int32Array;
  /** 每任务一个移动纤维组；n == m 时为换位纤维组；掩码可能断开连通性 */
  mixers: FiberGroup[];
  mixerHamiltonian?: 'adjacency' | 'laplacian';
  mixerTopology?: 'move-and-swap';
  /** 优化解参照：精确最优福利（子空间枚举天然给出） */
  optimalWelfare: number;
  exactCenteredCost?: {
    normalized: Float64Array;
    rank: Int32Array;
    energyUnits: readonly bigint[];
    minimumEnergyUnits: bigint;
    maximumEnergyUnits: bigint;
    phaseResolutionCollisions: number;
  };
}

export interface SubspaceSolution extends SolverSolution {
  /** Actual finite simulated measurement counts, separate from analytic Born probability. */
  shotReadoutEvidence?: {
    totalReads: number;
    selectedOccurrences: number;
    observedFrequency: number;
  };

  /** Public canonical model identity, independently revalidated at solve admission. */
  modelProvenanceDigest?: string;
  mixerHamiltonian?: 'laplacian';
  mixerTopology?: 'move-and-swap';
  /**
   * 最优福利之比（=1 即命中最优）。全负福利（价值−成本量为负）下比值
   * 语义反转（更差的解比值更大），且最优恰为 0 时除法发散——因此
   * 仅在 optimalWelfare > 0 时有意义；否则约定为命中即 1、未命中即 0
   * （见 safeOptimalityRatio）。
   */
  optimalityRatio: number;
  dimension: number;
  /**
   * 末态 Born 总质量（08#27）：子空间全体基态构造性合法，故它不再像
   * 全空间那样度量「合法占比」，而是幺正演化保范数的读数——正常电路
   * |Σ|ψ|² − 1| ≪ 1e-9，显著偏离即数值发散的红旗。与全空间解的
   * validMass 同名同报告语义（门面层/实验口径统一消费）。
   */
  validMass: number;
  exactObjectiveEvidence?: {
    selectedWelfareUnits: string;
    optimalWelfareUnits: string;
    exponent2: -1074;
    phaseResolutionCollisions: number;
  };
}

/** optimalityRatio 的非退化定义：正常域直接取比值；最优 ≤ 0 时比值语义
 * 反转/发散，退化为二值命中判定（浮点容差内视为命中） */
function safeOptimalityRatio(welfare: number, optimalWelfare: number): number {
  if (optimalWelfare > 0) return welfare / optimalWelfare;
  return welfare >= optimalWelfare - 1e-9 ? 1 : 0;
}

export interface SubspaceBuildOptions {
  /** Positive clique Laplacian, with uniform feasible ground state even under irregular masks. */
  mixerHamiltonian?: 'adjacency' | 'laplacian';
  /** Explicit rectangular occupied-pair transpositions in addition to moves. */
  mixerTopology?: 'legacy' | 'move-and-swap';
  maxRectangularSwapWork?: number;
  /** 子空间维度上限（默认 2^21 = SUBSPACE_DIMENSION_CAP）；枚举超过即放弃并返回 null */
  dimensionCap?: number;
  /** Opt-in dyadic centered phase spectrum and exact observed-state ranking. */
  objectivePrecision?: 'legacy-binary64' | 'exact-centered';
  maxExactCostWork?: number;
  /**
   * 内存预算（字节，08#25）：按每基态字节数折算成等效维度上限，
   * effectiveCap = min(dimensionCap, SUBSPACE_DIMENSION_CAP, floor(budget / bytesPerState))。
   * bytesPerState 从真实分配推导（见 bytesPerBasisState）：模型构建的
   * 主要内存是 assignmentAt(Int32×m) + keys(Float64) + energies(Float64)
   * + 每混合器组 order/runs(Int32×2)。预算不足一态（effectiveCap < 1）
   * 时与维度超限同路：logWarn + 返回 null（调用方回退全空间引擎）。
   */
  memoryBudgetBytes?: number;
}

/**
 * 每基态（合法分配）的估算字节数（08#25，构建前可知——只依赖 m/n）：
 * - assignmentAt：Int32Array(capacity·m)，4·m B/态；
 * - keys：Float64Array(capacity)，8 B/态；
 * - energies：Float64Array(dimension ≤ capacity)，8 B/态；
 * - 每混合器组 order+runs：2×Int32Array(dimension)，8·G B/态
 *   （G = 移动混合器组数 m（n>m）或换位组数 C(m,2)（n==m））。
 * 不计入： ineligibleFlat(m·n B)、耦合展平数组、Worker 侧态矢量副本——
 * 与主构建分配相比是低阶项；串行/并行构建的 order/runs 底座尺寸相同。
 */
function bytesPerBasisState(m: number, n: number, rectangularSwaps = false): number {
  const groups = n > m ? m + (rectangularSwaps ? (m * (m - 1)) / 2 : 0) : (m * (m - 1)) / 2;
  return m * 4 + 8 + 8 + groups * 8;
}

/** Int32 缓冲：优先 SharedArrayBuffer 底座（多线程演化零拷贝共享），不可用时退普通数组 */
/**
 * SAB 可用性模块级一次解析（08#26）：热路径不再每次分配重读
 * process.env——运行中改 env 曾可使同进程前后分配混用两种底座。
 * QUANTUM_NO_SAB=1（旧名，保持兼容）或 QUANTUM_FORCE_AB=1 都选择
 * 普通 ArrayBuffer 路径；模块加载后改动 env 不再生效（确定性行为）。
 */
const SAB_AVAILABLE: boolean =
  process.env.QUANTUM_NO_SAB !== '1' &&
  process.env.QUANTUM_FORCE_AB !== '1' &&
  typeof SharedArrayBuffer === 'function';

function allocI32(count: number): ArrayBufferLike {
  if (!SAB_AVAILABLE) {
    return new ArrayBuffer(count * 4);
  }
  return new SharedArrayBuffer(count * 4);
}

/** 字节缓冲（Uint8 底座）与 Float64 缓冲：同 allocI32 策略 */
function allocBytes(count: number): ArrayBufferLike {
  if (!SAB_AVAILABLE) {
    return new ArrayBuffer(count);
  }
  return new SharedArrayBuffer(count);
}

function allocF64(count: number): ArrayBufferLike {
  if (!SAB_AVAILABLE) {
    return new ArrayBuffer(count * 8);
  }
  return new SharedArrayBuffer(count * 8);
}

// ----------------------------------------------------------------------------
// 枚举：合法分配（DFS）+ 纤维结构
// ----------------------------------------------------------------------------

/**
 * 构建子空间模型。dimension 超过 cap 时返回 null（调用方回退全空间引擎）。
 */
const admittedSubspaceModels = new WeakMap<SubspaceModel, string>();

export function buildSubspaceModel(
  problem: AssignmentProblem,
  options: SubspaceBuildOptions = {},
): SubspaceModel | null {
  const model = buildSubspaceModelOwned(problem, options);
  if (model !== null) admittedSubspaceModels.set(model, subspaceModelDigest(model));
  return model;
}

/** Internal fresh model remains private through solving; no public-mutation
 * digest is required on scheduler hot paths. */
export function buildSubspaceModelOwned(
  problem: AssignmentProblem,
  options: SubspaceBuildOptions = {},
  remainingBudget?: () => number,
): SubspaceModel | null {
  remainingBudget?.();
  let visits = 0;
  const checkBudget =
    remainingBudget === undefined
      ? undefined
      : () => {
          remainingBudget();
        };
  const checkpoint = () => {
    if (checkBudget !== undefined && (++visits & 1023) === 0) checkBudget();
  };
  const mixer: unknown = options.mixerHamiltonian ?? 'adjacency';
  if (mixer !== 'adjacency' && mixer !== 'laplacian')
    throw new QuantumEngineError('Invalid subspace mixer Hamiltonian');
  const topology: unknown = options.mixerTopology ?? 'legacy';
  if (topology !== 'legacy' && topology !== 'move-and-swap')
    throw new QuantumEngineError('Invalid subspace mixer topology');
  const rectangularSwaps = topology === 'move-and-swap';
  const swapWork = options.maxRectangularSwapWork ?? DEFAULT_RECTANGULAR_SWAP_WORK;
  if (!Number.isSafeInteger(swapWork) || swapWork < 1 || swapWork > MAX_RECTANGULAR_SWAP_WORK)
    throw new QuantumEngineError('Invalid rectangular swap work bound');
  const precision: unknown = options.objectivePrecision ?? 'legacy-binary64';
  if (precision !== 'legacy-binary64' && precision !== 'exact-centered')
    throw new QuantumEngineError('Invalid subspace objective precision');
  const centered = precision === 'exact-centered',
    exactWork = options.maxExactCostWork ?? 2000000;
  if (centered && (!Number.isSafeInteger(exactWork) || exactWork < 1 || exactWork > 20000000))
    throw new QuantumEngineError('Invalid exact subspace cost work bound');
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  if (m === 0 || n === 0 || m > n) return null;
  // 内存预算（08#25）：折算成等效维度上限与 dimensionCap 取小——预算路径
  // 在任何大分配之前判退，不足一态时与维度超限同路返回 null。
  // 非有限/负预算显式判退：NaN 与任何比较均为 false，静默绕过上限
  // 恰是本项要堵的「预算被无声忽略」通道
  const requestedCap = options.dimensionCap ?? SUBSPACE_DIMENSION_CAP;
  // NaN silently disables all >= comparisons; fractional caps can allocate
  // truncated typed arrays yet admit a larger DFS dimension. Clamp only
  // a valid integer request to the supported hard dimension ceiling.
  if (!Number.isSafeInteger(requestedCap) || requestedCap < 1) {
    logWarn('SubspaceOptimizer', 'Invalid subspace dimension cap');
    return null;
  }
  let cap = Math.min(
    requestedCap,
    SUBSPACE_DIMENSION_CAP,
    centered ? 65536 : SUBSPACE_DIMENSION_CAP,
  );
  if (options.memoryBudgetBytes !== undefined) {
    const budget = options.memoryBudgetBytes;
    const perState = bytesPerBasisState(m, n, rectangularSwaps) + (centered ? 532 : 0);
    const budgetCap =
      Number.isSafeInteger(budget) && budget >= 0 ? Math.floor(budget / perState) : 0;
    cap = Math.min(cap, budgetCap);
    if (cap < 1) {
      logWarn(
        'SubspaceOptimizer',
        `memory budget ${options.memoryBudgetBytes}B < ${perState}B per basis state ` +
          `(m=${m}, n=${n}) — build abandoned like dimension-cap exceeded`,
      );
      return null;
    }
  }
  // 形状校验与全空间能量入口同一单源：短行 weights 在此同样读 undefined
  // 进 NaN 能量表（静默垃圾），良构问题的构建路径位级不变
  validateAssignmentProblem(problem);
  problem = snapshotAssignmentProblem(problem);
  remainingBudget?.();

  // 元组键：Σ a_t · n^(m−1−t)（a_0 为最高位）。关键性质：DFS 按字典序枚举
  // ⇒ 键严格升序 ⇒ keys 数组天然有序，任意元组 → 规范索引用二分查找即可，
  // 无需哈希 Map（大维度时 Map<double,double> 的插入/查询是构建的主要成本）。
  // Keep the established dense key path bit-for-bit. If n^m itself
  // overflows, a bounded eligibility Cartesian product can still have an
  // exact injective mixed-radix key with no candidate truncation.
  const powers = new Float64Array(m);
  let sparse: SparseEligibilityKeyPlan | null = null;
  {
    let size = 1;
    for (let t = m - 1; t >= 0; t--) {
      powers[t] = size;
      size *= n;
      if (size > Number.MAX_SAFE_INTEGER) {
        sparse = sparseEligibilityKeyPlan(m, n, problem.ineligible, checkBudget);
        if (sparse === null) return null;
        powers.set(sparse.powers);
        break;
      }
    }
  }

  // 资格掩码展平（DFS 与纤维构建内核共用一份；SAB 底座供并行构建共享）
  const ineligibleFlat = new Uint8Array(allocBytes(m * n));
  for (let t = 0; t < m; t++) {
    for (let a = 0; a < n; a++) {
      if (checkBudget !== undefined) checkpoint();
      if (problem.ineligible[t]?.[a]) ineligibleFlat[t * n + a] = 1;
    }
  }

  // ---- 1) 规范枚举：任务 0..m−1 升序 DFS（预分配类型化数组，无装箱/扩容） ----
  // 容量上界 = min(P(n,m), cap)：无资格约束时即精确维度
  let capacity = 1;
  for (let t = 0; t < m; t++) {
    capacity *= n - t;
    if (capacity > cap) {
      capacity = cap;
      break;
    }
  }
  if (sparse !== null) capacity = Math.min(capacity, sparse.product);
  remainingBudget?.();
  const assignmentAt = new Int32Array(capacity * m);
  const keys = new Float64Array(allocF64(capacity));
  let dimCount = 0;
  const used = new Uint8Array(n);
  const current = new Int32Array(m).fill(-1);

  const dfs = (t: number): boolean => {
    if (checkBudget !== undefined) checkpoint();
    if (t === m) {
      if (dimCount >= cap) return false; // 已达维度上限：中止枚举
      let key = 0;
      const base = dimCount * m;
      if (sparse === null) {
        for (let i = 0; i < m; i++) {
          const a = current[i]!;
          assignmentAt[base + i] = a;
          key += a * powers[i]!;
        }
      } else {
        for (let i = 0; i < m; i++) {
          const a = current[i]!;
          assignmentAt[base + i] = a;
          key += sparse.rankFlat[i * n + a]! * powers[i]!;
        }
      }
      keys[dimCount] = key;
      dimCount++;
      return true;
    }
    if (sparse !== null) {
      for (const a of sparse.rows[t]!) {
        if (checkBudget !== undefined) checkpoint();
        if (used[a]!) continue;
        used[a] = 1;
        current[t] = a;
        if (!dfs(t + 1)) {
          used[a] = 0;
          current[t] = -1;
          return false;
        }
        used[a] = 0;
        current[t] = -1;
      }
      return true;
    }
    for (let a = 0; a < n; a++) {
      if (checkBudget !== undefined) checkpoint();
      if (ineligibleFlat[t * n + a] || used[a]!) continue;
      used[a] = 1;
      current[t] = a;
      if (!dfs(t + 1)) {
        used[a] = 0;
        current[t] = -1;
        return false;
      }
      used[a] = 0;
      current[t] = -1;
    }
    return true;
  };

  const dfsStart = Date.now();
  if (!dfs(0)) return null;
  remainingBudget?.();
  const dimension = dimCount;
  if (
    dimension === 0 ||
    (sparse !== null && !sparseFiberWorkAdmitted(m, n, dimension, rectangularSwaps))
  )
    return null;
  if (rectangularSwaps && rectangularSwapWorkBound(m, n, dimension) > swapWork) return null;
  const sortedKeys = keys.subarray(0, dimension); // 严格升序——二分查找底座
  // 08#29：调试输出经分级日志器（QUANTUM_PARALLEL_DEBUG 门控保留；
  // 另需 QUANTUM_LOG_LEVEL=debug，默认 info 压制 debug 级）
  if (process.env.QUANTUM_PARALLEL_DEBUG) {
    logDebug(
      'SubspaceOptimizer',
      `[build] dfs1+keys: ${Date.now() - dfsStart}ms (dim=${dimension})`,
    );
  }

  // ---- 2) 能量：E = −福利（含纠缠耦合，零罚项） ----
  // 展平权重矩阵与耦合表（解码键 → 平行数组），一次预换取逐状态免
  // Map 迭代/键解码：dim 百万级时此循环是构建的主要算术成本。
  // 加法次序与 welfareOf 完全一致（t 升序，后耦合按 Map 插入序）→ 逐位一致。
  const weightsFlat = new Float64Array(m * n);
  for (let t = 0; t < m; t++) {
    for (let a = 0; a < n; a++) weightsFlat[t * n + a] = problem.weights[t]![a]!;
  }
  const couplingLen = problem.couplings.size;
  const cplT1 = new Int32Array(couplingLen);
  const cplA1 = new Int32Array(couplingLen);
  const cplT2 = new Int32Array(couplingLen);
  const cplA2 = new Int32Array(couplingLen);
  const cplJ = new Float64Array(couplingLen);
  {
    const nqubits = m * n;
    let ci = 0;
    for (const [key, j] of problem.couplings) {
      if (checkBudget !== undefined) checkpoint();
      const { q1, q2 } = decodeCouplingKey(key, nqubits);
      cplT1[ci] = Math.floor(q1 / n);
      cplA1[ci] = q1 % n;
      cplT2[ci] = Math.floor(q2 / n);
      cplA2[ci] = q2 % n;
      cplJ[ci] = j;
      ci++;
    }
  }
  const energiesStart = Date.now();
  const energies = new Float64Array(dimension);
  let optimalWelfare = -Infinity;
  let exactCenteredCost: SubspaceModel['exactCenteredCost'];
  if (centered) {
    if (exactSubspaceCostWorkBound(m, n, dimension, couplingLen) > exactWork)
      throw new QuantumEngineError('Exact subspace cost work bound exceeded');
    const weights = Array.from(weightsFlat, exactBinary64Units),
      couplings = Array.from(cplJ, exactBinary64Units),
      energyUnits: bigint[] = [];
    let minimum: bigint | null = null,
      maximum: bigint | null = null;
    for (let s = 0; s < dimension; s++) {
      if (checkBudget !== undefined) checkpoint();
      const base = s * m;
      let w = 0n;
      for (let t = 0; t < m; t++) w += weights[t * n + assignmentAt[base + t]!]!;
      for (let c = 0; c < couplingLen; c++) {
        if (checkBudget !== undefined) checkpoint();
        if (
          assignmentAt[base + cplT1[c]!] === cplA1[c]! &&
          assignmentAt[base + cplT2[c]!] === cplA2[c]!
        )
          w += couplings[c]!;
      }
      const e = -w,
        v = roundExactBinary64Units(e, 1n);
      if (v === null)
        throw new QuantumEngineError('Exact subspace energy display exceeds binary64 range');
      energies[s] = v;
      energyUnits.push(e);
      if (minimum === null || e < minimum) minimum = e;
      if (maximum === null || e > maximum) maximum = e;
    }
    if (minimum === null || maximum === null)
      throw new QuantumEngineError('Empty exact subspace spectrum');
    const span = maximum - minimum,
      normalized = new Float64Array(dimension),
      rank = new Int32Array(dimension);
    for (let s = 0; s < dimension; s++) {
      if (checkBudget !== undefined) checkpoint();
      const v =
        span === 0n
          ? 0
          : roundExactBinary64Units((energyUnits[s]! - minimum) * (1n << 1074n), span);
      if (v === null)
        throw new QuantumEngineError('Exact centered normalization exceeds binary64 range');
      normalized[s] = v;
    }
    remainingBudget?.();
    const order = Array.from({ length: dimension }, (_, i) => i).sort((a, b) =>
      energyUnits[a]! < energyUnits[b]! ? -1 : energyUnits[a]! > energyUnits[b]! ? 1 : a - b,
    );
    remainingBudget?.();
    let denseRank = 0,
      collisions = 0;
    for (let i = 0; i < order.length; i++) {
      if (checkBudget !== undefined) checkpoint();
      const s = order[i]!;
      if (i > 0 && energyUnits[s] !== energyUnits[order[i - 1]!]!) {
        denseRank++;
        if (normalized[s] === normalized[order[i - 1]!]!) collisions++;
      }
      rank[s] = denseRank;
    }
    optimalWelfare = -energies[order[0]!]!;
    exactCenteredCost = {
      normalized,
      rank,
      energyUnits,
      minimumEnergyUnits: minimum,
      maximumEnergyUnits: maximum,
      phaseResolutionCollisions: collisions,
    };
  } else {
    for (let s = 0; s < dimension; s++) {
      if (checkBudget !== undefined) checkpoint();
      const base = s * m;
      let w = 0;
      for (let t = 0; t < m; t++) w += weightsFlat[t * n + assignmentAt[base + t]!]!;
      for (let c = 0; c < couplingLen; c++) {
        if (checkBudget !== undefined) checkpoint();
        if (
          assignmentAt[base + cplT1[c]!] === cplA1[c]! &&
          assignmentAt[base + cplT2[c]!] === cplA2[c]!
        ) {
          w += cplJ[c]!;
        }
      }
      if (!Number.isFinite(w))
        throw new QuantumEngineError(
          'Legacy subspace welfare overflow; use exact-centered cost when representable',
        );
      energies[s] = -w;
      if (w > optimalWelfare) optimalWelfare = w;
    }
  }
  if (process.env.QUANTUM_PARALLEL_DEBUG) {
    logDebug('SubspaceOptimizer', `[build] energies(flattened): ${Date.now() - energiesStart}ms`);
  }

  // ---- 3) 纤维结构（内核构建；order/runs 落在共享底座上供并行演化复用） ----
  // order 恰为 0..dim−1 的排列（精确 dim）；被记录的纤维均含 ≥2 元素，
  // 故 runs 实际长度 ≤ dim。大维度时优先多线程并行构建（每组完整归属
  // 单一 Worker、同一内核源码 ⇒ 与串行逐位一致），失败回退串行。
  remainingBudget?.();
  const varyLists: number[][] = [];
  const labels: string[] = [];
  if (n > m) {
    // 单任务移动：e^{-iβ A_t}，A_t = 任务 t 移动到空闲agent的邻接
    for (let t = 0; t < m; t++) {
      varyLists.push([t]);
      labels.push(`move-t${t}`);
    }
  } else {
    // n == m：无空闲agent，用换位混合（两任务交换agent）
    for (let t1 = 0; t1 < m; t1++) {
      for (let t2 = t1 + 1; t2 < m; t2++) {
        varyLists.push([t1, t2]);
        labels.push(`swap-t${t1}t${t2}`);
      }
    }
  }

  const buildFiberGroup = (varyLast: number[], label: string): FiberGroup => {
    const order = new Int32Array(allocI32(dimension));
    const runs = new Int32Array(allocI32(dimension));
    const { orderLen, runsLen } =
      sparse === null
        ? buildFiberGroupKernel(
            m,
            n,
            ineligibleFlat,
            sortedKeys,
            Int32Array.from(varyLast),
            dimension,
            order,
            runs,
            checkBudget,
          )
        : buildSparseEligibilityFiber(
            sparse,
            m,
            n,
            dimension,
            sortedKeys,
            assignmentAt,
            varyLast,
            order,
            runs,
            checkBudget,
          );
    if (orderLen !== dimension || runsLen % 2 !== 0 || runsLen > dimension)
      throw new QuantumEngineError('Invalid serial fiber census');
    return {
      label,
      order: order.subarray(0, orderLen),
      runs: runs.subarray(0, runsLen),
    };
  };

  const mixersStart = Date.now();
  let mixers: FiberGroup[];
  const parallelBuilt =
    sparse === null
      ? parallelBuildFiberGroups(
          {
            m,
            n,
            dimension,
            ineligible: ineligibleFlat,
            sortedKeys,
            varies: varyLists,
          },
          undefined,
          remainingBudget,
        )
      : null;
  remainingBudget?.();
  if (parallelBuilt) {
    mixers = parallelBuilt.map((r, g) => ({ label: labels[g]!, order: r.order, runs: r.runs }));
  } else {
    mixers = varyLists.map((vary, g) => buildFiberGroup(vary, labels[g]!));
  }
  if (process.env.QUANTUM_PARALLEL_DEBUG) {
    logDebug(
      'SubspaceOptimizer',
      `[build] mixers(${parallelBuilt ? `parallel` : 'serial'}): ${Date.now() - mixersStart}ms`,
    );
  }

  if (rectangularSwaps && n > m) {
    for (let t1 = 0; t1 < m; t1++)
      for (let t2 = t1 + 1; t2 < m; t2++) {
        remainingBudget?.();
        const order = new Int32Array(allocI32(dimension)),
          runs = new Int32Array(allocI32(dimension));
        const lengths = buildRectangularSwapFiber(
          m,
          n,
          dimension,
          t1,
          t2,
          ineligibleFlat,
          assignmentAt,
          sortedKeys,
          powers,
          sparse?.rankFlat ?? null,
          order,
          runs,
          checkBudget,
        );
        if (
          lengths.orderLen !== dimension ||
          lengths.runsLen % 2 !== 0 ||
          lengths.runsLen > dimension
        )
          throw new QuantumEngineError('Invalid rectangular swap fiber census');
        mixers.push({
          label: 'rectswap-t' + t1 + 't' + t2,
          order,
          runs: runs.subarray(0, lengths.runsLen),
        });
      }
  }
  remainingBudget?.();
  return {
    problem,
    m,
    n,
    dimension,
    energies,
    assignmentAt: assignmentAt.subarray(0, dimension * m),
    mixers,
    ...(mixer === 'laplacian' ? { mixerHamiltonian: mixer } : {}),
    ...(rectangularSwaps ? { mixerTopology: 'move-and-swap' as const } : {}),
    optimalWelfare,
    ...(exactCenteredCost === undefined ? {} : { exactCenteredCost }),
  };
}

/** A structurally cloned public model is admissible only if a fresh canonical
 * enumeration agrees. Mutation of an already admitted object is not silently
 * treated as a new scheduling problem; the caller can rebuild instead. */
function assertModelProvenance(model: SubspaceModel): string {
  try {
    validateAssignmentProblem(model.problem);
    const actual = subspaceModelDigest(model),
      known = admittedSubspaceModels.get(model);
    if (known !== undefined) {
      if (actual !== known)
        throw new QuantumEngineError('Subspace model provenance changed; rebuild the model');
      return known;
    }
    const rebuilt = buildSubspaceModelOwned(model.problem, {
      dimensionCap: model.dimension,
      mixerHamiltonian: model.mixerHamiltonian ?? 'adjacency',
      mixerTopology: model.mixerTopology ?? 'legacy',
      maxRectangularSwapWork: MAX_RECTANGULAR_SWAP_WORK,
      objectivePrecision:
        model.exactCenteredCost === undefined ? 'legacy-binary64' : 'exact-centered',
      maxExactCostWork: 20_000_000,
    });
    if (rebuilt === null || subspaceModelDigest(rebuilt) !== actual)
      throw new QuantumEngineError('Unverified subspace model provenance; rebuild the model');
    admittedSubspaceModels.set(model, actual);
    return actual;
  } catch (error) {
    if (error instanceof QuantumEngineError && error.message.includes('model provenance'))
      throw error;
    throw new QuantumEngineError('Invalid subspace model provenance; rebuild the model');
  }
}

// ----------------------------------------------------------------------------
// 子空间态矢量与演化
// ----------------------------------------------------------------------------

/**
 * 子空间态矢量：共享复振幅基座 + 纤维混合算符（本引擎特有的演化结构）。
 * 均匀叠加 / 范数 / Born 概率 / 对角代价相位均继承自 ComplexAmplitudes。
 */
export class SubspaceState extends ComplexAmplitudes {
  constructor(dim: number) {
    super(dim);
  }

  /**
   * 纤维混合 e^{-iβ A_group}：逐 fiber 的完全图旋转（闭式，精确）。
   * a_j ↦ e^{iβ}·a_j + (e^{−iβ(k−1)} − e^{iβ})·μ，μ 为 fiber 平均振幅。
   * annealing 用负号方向（等价于 β → −β）。
   */
  applyFiberMixer(group: FiberGroup, beta: number, sign: 1 | -1 = 1): void {
    if ((sign as number) !== 1 && (sign as number) !== -1)
      throw new QuantumEngineError('Invalid fiber mixer sign');
    validateFiberGroup(this.dim, group, beta, false);
    applyTrustedFiberGroup(this, group, sign * beta, false);
  }
  applyFiberLaplacian(group: FiberGroup, beta: number): void {
    validateFiberGroup(this.dim, group, beta, true);
    applyTrustedFiberGroup(this, group, beta, true);
  }
}

function applyTrustedFiberGroup(
  state: SubspaceState,
  group: FiberGroup,
  beta: number,
  laplacian: boolean,
): void {
  const { order, runs } = group;
  if (laplacian)
    applyFiberLaplacianRunsKernel(state.re, state.im, order, runs, 0, runs.length, beta);
  else applyFiberRunsKernel(state.re, state.im, order, runs, 0, runs.length, beta);
}

// ----------------------------------------------------------------------------
// QAOA / 退火（子空间形态）
// ----------------------------------------------------------------------------

function expectationOfSubspace(state: SubspaceState, energies: Float64Array): number {
  // expectationValueInto（01#18）：|ψ|² 逐位内联进累加，省一次 dim 维
  // Float64Array 分配；运算次序与 expectationValue 逐位一致（见其文档）
  return expectationValueInto(state, energies);
}

function runSubspaceQaoaCircuit(
  angles: number[],
  layers: number,
  model: SubspaceModel,
  energies: Float64Array,
  scratch?: SubspaceState,
): SubspaceState {
  // R13（P2 分配搅动）：坐标下降每次评估曾 new 一块 2×dim 态矢量
  //（子空间 QAOA 维度上限 2^16 ⇒ 每评估 1MB，数百次评估的分配+清零
  // 噪音）。同一求解内维度不变，复用调用方 scratch：setUniform 先覆写
  // 全部 re/im 再被读，数值轨迹与逐次新建逐位一致。
  const state = scratch?.dim === model.dimension ? scratch : new SubspaceState(model.dimension);
  state.setUniform();
  for (let p = 0; p < layers; p++) {
    applyValidatedCostPhase(state, angles[p]!, energies);
    for (const group of model.mixers) {
      applyTrustedFiberGroup(
        state,
        group,
        angles[layers + p]!,
        model.mixerHamiltonian === 'laplacian',
      );
    }
  }
  return state;
}

/** 坐标下降角度优化（共享实现：全空间/子空间两引擎的同一变分循环）。
 * cvarAlpha < 1 时变分目标换为 CVaR_α（预排序跨评估复用）；
 * α ≥ 1 保持均值目标原路径（默认位级不变）。 */
function optimizeSubspaceQaoaAngles(
  layers: number,
  model: SubspaceModel,
  energies: Float64Array,
  restarts: number,
  rng: () => number,
  cvarAlpha = 1,
  descentOpts: DescentOptions = {},
  // R13（P2）：求解级态矢量 scratch——每次评估的电路在同一块寄存器上
  // 重建（初态覆写全部元素，见 runSubspaceQaoaCircuit 注记）
  stateScratch?: SubspaceState,
): { angles: number[]; expectation: number; evaluations: number } {
  if (cvarAlpha < 1) {
    // scratch 概率缓冲（01#18）：与全空间引擎 optimizeQaoaAngles 同款——
    // 每次评估一块 dim 维分配改为整求解单块复用，逐位结果不变。
    // R13：仅 CVaR 分支需要，均值分支不再为它付分配
    const scratch = new Float64Array(energies.length);
    const order = cvarOrder(energies);
    return optimizeAnglesByCoordinateDescent(
      (angles) =>
        cvarExpectationOrdered(
          runSubspaceQaoaCircuit(angles, layers, model, energies, stateScratch).probabilitiesInto(
            scratch,
          ),
          energies,
          order,
          cvarAlpha,
        ),
      layers,
      restarts,
      rng,
      descentOpts,
    );
  }
  return optimizeAnglesByCoordinateDescent(
    (angles) =>
      expectationValueInto(
        runSubspaceQaoaCircuit(angles, layers, model, energies, stateScratch),
        energies,
      ),
    layers,
    restarts,
    rng,
    descentOpts,
  );
}

/**
 * ma-QAOA 角度布局（子空间形态）：[γ_1..γ_p, β_{p,g}（层主序 × 纤维组）]。
 * 全部 β_{p,·} 取 layer 角 β_p 时，multi 电路与 layer 电路逐位相同
 * （applyFiberMixer 按组施加，同组序同运算）。展开构造单源于
 * solver-common.expandLayerAnglesToMulti（两引擎同一构造，位同构对拍见
 * tests/twin-convergence.test.ts）。
 */

function runSubspaceQaoaCircuitMulti(
  angles: number[],
  layers: number,
  model: SubspaceModel,
  energies: Float64Array,
  scratch?: SubspaceState,
): SubspaceState {
  // R13（P2）：同 runSubspaceQaoaCircuit 的求解级 scratch 复用
  const state = scratch?.dim === model.dimension ? scratch : new SubspaceState(model.dimension);
  state.setUniform();
  const G = model.mixers.length;
  for (let p = 0; p < layers; p++) {
    applyValidatedCostPhase(state, angles[p]!, energies);
    for (let g = 0; g < G; g++) {
      applyTrustedFiberGroup(
        state,
        model.mixers[g]!,
        angles[layers + p * G + g]!,
        model.mixerHamiltonian === 'laplacian',
      );
    }
  }
  return state;
}

/** ma-QAOA 精修（子空间）：layer 最优角展开为种子，坐标下降单调不劣 */
function refineSubspaceQaoaAnglesMulti(
  layers: number,
  model: SubspaceModel,
  energies: Float64Array,
  restarts: number,
  rng: () => number,
  cvarAlpha: number,
  layerAngles: number[],
  layerEvaluations: number,
  layerExpectation: number,
  descentOpts: DescentOptions = {},
  // R13（P2）：求解级态矢量 scratch（同 optimizeSubspaceQaoaAngles）
  stateScratch?: SubspaceState,
): { angles: number[]; expectation: number; evaluations: number } {
  const G = model.mixers.length;
  const seed = expandLayerAnglesToMulti(layerAngles, layers, G);
  const remaining = remainingDescentOptions(descentOpts, layerEvaluations);
  if (!remaining)
    return { angles: seed, expectation: layerExpectation, evaluations: layerEvaluations };
  const angleCount = layers + layers * G;
  const bounds: number[] = Array.from({ length: angleCount }, (_, i) =>
    i < layers ? GAMMA_BOUND : BETA_BOUND,
  );
  const evaluate =
    cvarAlpha < 1
      ? (() => {
          // scratch 复用（01#18）：multi 角度空间的评估次数更多，收益同上。
          // R13：仅 CVaR 分支需要，均值分支不再为它付分配
          const scratch = new Float64Array(energies.length);
          const order = cvarOrder(energies); // 预排序跨评估复用
          return (angles: number[]): number =>
            cvarExpectationOrdered(
              runSubspaceQaoaCircuitMulti(
                angles,
                layers,
                model,
                energies,
                stateScratch,
              ).probabilitiesInto(scratch),
              energies,
              order,
              cvarAlpha,
            );
        })()
      : (angles: number[]): number =>
          expectationValueInto(
            runSubspaceQaoaCircuitMulti(angles, layers, model, energies, stateScratch),
            energies,
          );
  const result = optimizeAnglesByCoordinateDescentSeeded(
    evaluate,
    angleCount,
    bounds,
    restarts,
    rng,
    seed,
    remaining,
  );
  return { ...result, evaluations: result.evaluations + layerEvaluations };
}

/** 子空间内的测量坍缩（所有基态均合法——无罚项无违约） */
function collapseSubspace(
  model: SubspaceModel,
  probs: Float64Array,
  mode: CollapseMode,
  shots: number,
  rng: () => number,
  topK: number,
): {
  assignment: number[];
  chosenIndex: number;
  probability: number;
  candidates: QuantumCandidate[];
  validMass: number;
  shotReadoutEvidence?: SubspaceSolution['shotReadoutEvidence'];
} {
  const { m, energies } = model;
  // born / shots-best / argmax-valid 三分支都对 chosen 无条件赋值
  //（argmaxProbabilityIndex 空数组返回 -1，下游按「无基态」兜底）
  let chosen: number;
  let shotReadoutEvidence: SubspaceSolution['shotReadoutEvidence'];

  // 全部基态合法不等于数值演化必然有效。未经有限近单位范数
  // 检查的轨迹不能坍缩，更不能向调度器伪报 100% 概率质量。
  let mass = 0;
  // eslint-disable-next-line @typescript-eslint/prefer-for-of -- indexed TypedArray scan on large statevectors
  for (let s = 0; s < probs.length; s++) {
    const p = probs[s]!;
    if (!Number.isFinite(p) || p < 0)
      throw new QuantumEngineError('Invalid Born probability weight');
    mass += p;
  }
  assertUnitStateProbabilityMass(mass);

  if (mode === 'born') {
    chosen = sampleIndexByProbabilities(probs, rng);
    shotReadoutEvidence = { totalReads: 1, selectedOccurrences: 1, observedFrequency: 1 };
  } else if (mode === 'shots-best') {
    const sampled = sampleBestReadoutByShots(
      probs,
      shots,
      rng,
      (s) => model.exactCenteredCost?.rank[s] ?? energies[s]!,
    );
    chosen = sampled.index;
    if (chosen >= 0)
      shotReadoutEvidence = {
        totalReads: sampled.totalReads,
        selectedOccurrences: sampled.selectedOccurrences,
        observedFrequency: sampled.selectedOccurrences / sampled.totalReads,
      };
    if (chosen < 0) {
      // 采到 0 概率态时的回退：与全空间引擎同语义——在末态 Born 分布上
      // 取概率最大的基态（argmax）。此前回退到第 0 号基态（DFS 字典序
      // 最小解，无任何最优语义），两引擎同场景不同回退策略且子空间
      // 质量显著更差。
      chosen = argmaxProbabilityIndex(probs);
    }
  } else {
    // argmax-valid → 子空间内即 argmax
    chosen = argmaxProbabilityIndex(probs);
  }

  const assignment: number[] = [];
  for (let t = 0; t < m; t++) assignment.push(model.assignmentAt[chosen * m + t]!);

  // top-K 线性选择（与全量稳定排序逐项相同的共享单源实现）：
  // solver-common.topKByProbabilityDesc——大维度下免 dim 个对象分配与
  // O(dim·log dim) 排序（8×10 实例的旧全量排序实测 ~7s）
  const candidates: QuantumCandidate[] = topKByProbabilityDesc(
    probs.length,
    (s) => probs[s]!,
    topK,
  ).map(({ index, probability }) => {
    const a: number[] = [];
    for (let t = 0; t < m; t++) a.push(model.assignmentAt[index * m + t]!);
    return {
      assignment: a,
      welfare: -energies[index]!,
      energy: energies[index]!,
      probability: probability / mass,
    };
  });

  return {
    assignment,
    chosenIndex: chosen,
    probability: probs[chosen]! / mass,
    candidates,
    validMass: mass,
    ...(shotReadoutEvidence === undefined ? {} : { shotReadoutEvidence }),
  };
}

function exactEvidence(
  model: SubspaceModel,
  index: number,
  phaseEnergies: Float64Array,
): SubspaceSolution['exactObjectiveEvidence'] {
  const e = model.exactCenteredCost;
  if (e === undefined) return undefined;
  if (phaseEnergies.length !== model.dimension)
    throw new QuantumEngineError('Exact phase evidence dimension mismatch');
  const rankValues = new Float64Array(model.dimension);
  let maxRank = 0,
    collisions = 0;
  for (let i = 0; i < model.dimension; i++) {
    const rank = e.rank[i]!;
    rankValues[rank] = phaseEnergies[i]!;
    maxRank = Math.max(maxRank, rank);
  }
  for (let rank = 1; rank <= maxRank; rank++)
    if (rankValues[rank] === rankValues[rank - 1]) collisions++;
  return {
    selectedWelfareUnits: (-e.energyUnits[index]!).toString(),
    optimalWelfareUnits: (-e.minimumEnergyUnits).toString(),
    exponent2: -1074,
    phaseResolutionCollisions: collisions,
  };
}
function exactRatio(model: SubspaceModel, index: number, welfare: number) {
  const e = model.exactCenteredCost;
  if (e === undefined) return safeOptimalityRatio(welfare, model.optimalWelfare);
  const ratio = exactQpuRatio(-e.energyUnits[index]!, -e.minimumEnergyUnits);
  if (ratio === null) throw new QuantumEngineError('Exact centered ratio display overflow');
  return ratio;
}
function restoreExpectation(model: SubspaceModel, mean: number, scale: number) {
  const e = model.exactCenteredCost;
  if (e === undefined) {
    const { min, max } = minMaxOf(model.energies);
    return denormalizeExpectation(mean, scale, min, max);
  }
  if (e.minimumEnergyUnits === e.maximumEnergyUnits) return model.energies[0]!;
  if (!Number.isFinite(scale) || scale <= 0)
    throw new QuantumEngineError('Nonflat exact spectrum requires positive normalization scale');
  const denominator = exactBinary64Units(scale),
    numerator =
      e.minimumEnergyUnits * denominator +
      exactBinary64Units(mean) * (e.maximumEnergyUnits - e.minimumEnergyUnits);
  const value = roundExactBinary64Units(numerator, denominator);
  if (value === null) throw new QuantumEngineError('Exact centered expectation display overflow');
  return value;
}
function normalizedEnergies(model: SubspaceModel, scale: number): Float64Array {
  if (model.exactCenteredCost !== undefined) {
    if (
      !Number.isFinite(scale) ||
      scale < 0 ||
      (scale === 0 &&
        model.exactCenteredCost.minimumEnergyUnits !== model.exactCenteredCost.maximumEnergyUnits)
    )
      throw new QuantumEngineError('Invalid exact normalization scale');
    return Float64Array.from(model.exactCenteredCost.normalized, (v) => v * scale);
  }
  const { min, max } = minMaxOf(model.energies);
  return normalizedEnergiesOf(model.energies, min, max, scale);
}

/**
 * 子空间 QAOA 求解：纤维混合算符形态的变分循环 + 子空间内坍缩
 * （全部基态合法，无罚项无修复）。@see QuantumSolverOptions 逐项语义。
 */
export function qaoaSolveSubspace(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): SubspaceSolution {
  throwIfAborted(options.signal);
  const modelProvenanceDigest = assertModelProvenance(model);
  return { ...qaoaSolveSubspaceOwned(model, options), modelProvenanceDigest };
}

/** Internal scheduler owns a canonical model from its private construction. */
export function qaoaSolveSubspaceOwned(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): SubspaceSolution {
  const resolved = resolveCommonSolverOptions(options, 'shots-best');
  const { layers, shots, restarts, select, seed, topK, cvarAlpha, angleMode } = resolved;
  const rng = mulberry32(seed);
  const descentOpts = resolveQaoaDescentOptions(options, resolved);

  for (const group of model.mixers)
    validateFiberGroup(model.dimension, group, BETA_BOUND, model.mixerHamiltonian === 'laplacian');
  const energies = normalizedEnergies(model, 1);
  // R13（P2）：整求解一块态矢量 scratch，layer/multi 变分与末态重建共用
  //（末态读出 probabilities/期望均同步完成，不跨求解存活）
  const stateScratch = new SubspaceState(model.dimension);
  // layer 基线先行；multi 模式以基线最优角的展开为种子精修（支配性同全空间）
  const layer = optimizeSubspaceQaoaAngles(
    layers,
    model,
    energies,
    restarts,
    rng,
    cvarAlpha,
    descentOpts,
    stateScratch,
  );
  const { angles, evaluations } =
    angleMode === 'multi'
      ? refineSubspaceQaoaAnglesMulti(
          layers,
          model,
          energies,
          restarts,
          rng,
          cvarAlpha,
          layer.angles,
          layer.evaluations,
          layer.expectation,
          descentOpts,
          stateScratch,
        )
      : layer;
  const finalState =
    angleMode === 'multi'
      ? runSubspaceQaoaCircuitMulti(angles, layers, model, energies, stateScratch)
      : runSubspaceQaoaCircuit(angles, layers, model, energies, stateScratch);
  const probs = finalState.probabilities();
  const collapse = collapseSubspace(model, probs, select, shots, rng, topK);

  // 报告口径恒为真实 ⟨E⟩（layer+均值模式保持优化器返回值——与历史逐位一致）
  const meanExpectation =
    cvarAlpha < 1 || angleMode === 'multi'
      ? expectationOfSubspace(finalState, energies)
      : layer.expectation;

  // 还原原始能量尺度的期望（denormalizeExpectation 单一实现，scale=1）
  const rawExpectation = restoreExpectation(model, meanExpectation / collapse.validMass, 1);

  const solutionWelfare =
    model.exactCenteredCost === undefined
      ? welfareOfModel(model, collapse.assignment)
      : -model.energies[collapse.chosenIndex]!;
  const evidence = exactEvidence(model, collapse.chosenIndex, energies);
  const optimizationBudget = reportOptimizationBudget(descentOpts, layer.evaluations, evaluations);

  return {
    engine: 'qaoa',
    ...(model.mixerHamiltonian === 'laplacian' ? { mixerHamiltonian: 'laplacian' as const } : {}),
    ...(model.mixerTopology === undefined ? {} : { mixerTopology: model.mixerTopology }),
    assignment: collapse.assignment,
    welfare: solutionWelfare,
    energy: -solutionWelfare,
    validMass: collapse.validMass,
    observedStateNormSquared: collapse.validMass,
    ...(collapse.shotReadoutEvidence === undefined
      ? {}
      : { shotReadoutEvidence: collapse.shotReadoutEvidence }),
    probability: collapse.probability,
    optimalityRatio: exactRatio(model, collapse.chosenIndex, solutionWelfare),
    ...(evidence === undefined ? {} : { exactObjectiveEvidence: evidence }),
    expectation: rawExpectation,
    layers,
    angles,
    evaluations,
    ...(optimizationBudget ? { optimizationBudget } : {}),
    candidates: collapse.candidates,
    dimension: model.dimension,
  };
}

function welfareOfModel(model: SubspaceModel, assignment: number[]): number {
  return welfareOf(model.problem, assignment);
}

/**
 * 串行绝热退火演化：与并行路径（subspace-parallel）同一算符序列、同一内核，
 * 数值逐位一致。γ_t = (t/steps)·dt 线性增长 ⇒ 代价相位走递推内核
 * （每元素每步 2 次三角函数 → 8 次乘加，相位误差 O(t·ε)≈1e−14，幺正不受影响）。
 */
export function serialAnnealEvolve(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
): { re: Float64Array; im: Float64Array } {
  const k = prepareSerialEvolution(model, energies, tau, steps);
  for (let t = 1; t <= steps; t++) {
    applyEvolutionStep(k, t / steps);
  }
  return { re: k.state.re, im: k.state.im };
}

/**
 * 串行绝热退火的非阻塞变体：算符序列与串行版共享单源（prepare +
 * applyEvolutionStep，数值逐位一致由测试锚定），唯一区别是按忙时预算
 * 让出事件循环——连续占用超过 SERIAL_YIELD_BUDGET_MS（单调 performance.now()）
 * 时 await 一次 setImmediate，使 WS/HTTP 心跳、
 * GC、immediate 队列在无 Worker 环境（QUANTUM_DISABLE_PARALLEL=1 /
 * SAB 不可用回退串行）下仍然存活。小维度快演化几乎不触发让出（开销趋
 * 零），大维度每步毫秒级时近似每步让出——annealSolveSubspaceAsync 的
 * 回退路径据此兑现「异步入口不冻结事件循环」的完整契约。
 */
export async function serialAnnealEvolveAsync(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
  signal?: AbortSignal,
): Promise<{ re: Float64Array; im: Float64Array }> {
  throwIfAborted(signal);
  return serialAnnealEvolveAsyncOwned(
    { ...model, mixers: snapshotFiberGroups(model.mixers) },
    energies,
    tau,
    steps,
    signal,
  );
}

/** Trusted call: the solver owns the model throughout the async trajectory. */
async function serialAnnealEvolveAsyncOwned(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
  signal?: AbortSignal,
): Promise<{ re: Float64Array; im: Float64Array }> {
  throwIfAborted(signal);
  const k = prepareSerialEvolution(model, energies, tau, steps);
  let started = performance.now();
  for (let t = 1; t <= steps; t++) {
    applyEvolutionStep(k, t / steps);
    if (performance.now() - started >= SERIAL_YIELD_BUDGET_MS) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      throwIfAborted(signal);
      started = performance.now();
    }
  }
  return { re: k.state.re, im: k.state.im };
}

/** 串行演化就绪态：初态、递推相位核（两条驱动路径的单源，防双实现漂移） */
interface SerialEvolutionKernel {
  state: SubspaceState;
  mixers: SubspaceModel['mixers'];
  laplacian: boolean;
  dt: number;
  phRe: Float64Array;
  phIm: Float64Array;
  zRe: Float64Array;
  zIm: Float64Array;
  dim: number;
}

function prepareSerialEvolution(
  model: SubspaceModel,
  energies: Float64Array,
  tau: number,
  steps: number,
): SerialEvolutionKernel {
  validateSubspaceAnnealingContext(model, energies, tau, steps);
  const dim = model.dimension;
  const state = new SubspaceState(dim);
  state.setUniform();

  const dt = tau / steps;
  const dtPerStep = dt / steps;
  const phRe = new Float64Array(dim).fill(1);
  const phIm = new Float64Array(dim);
  const zRe = new Float64Array(dim);
  const zIm = new Float64Array(dim);
  for (let k = 0; k < dim; k++) {
    const theta = energies[k]! * dtPerStep;
    zRe[k] = Math.cos(theta);
    zIm[k] = -Math.sin(theta);
  }
  return {
    state,
    mixers: model.mixers,
    laplacian: model.mixerHamiltonian === 'laplacian',
    dt,
    phRe,
    phIm,
    zRe,
    zIm,
    dim,
  };
}

/**
 * H(s) = −(1−s)·ΣA + s·C 的单步算符（同步/异步驱动共享；均匀初态不必是
 * −ΣA 的基态；等行和时才有该保证）。
 */
function applyEvolutionStep(k: SerialEvolutionKernel, s: number): void {
  for (const group of k.mixers) {
    applyTrustedFiberGroup(k.state, group, (k.laplacian ? 1 : -1) * (1 - s) * k.dt, k.laplacian);
  }
  advanceCostKernel(k.state.re, k.state.im, k.phRe, k.phIm, k.zRe, k.zIm, 0, k.dim);
}

/**
 * 谱宽的诚实估计（08#28，同步/异步退火共用单点；原 Wave 4 遗留的
 * m·(n−m) 粗上界已落地为实际 fiber 结构口径）：
 *
 * 混合算符 A_group 在其纤维组上分块对角，每纤维是完全图邻接 K_{k_f}
 * （k_f = run 长度，runs 只记录 ≥2 元素的纤维）——ρ(K_k) = k−1，故
 * ρ(A_group) = max_f (k_f − 1)；总混合 Σ_g A_g 的谱宽按三角不等式以
 * Σ_g (maxRun_g − 1) 封顶，且该界在无掩码实例上精确成立（移动混合器
 * 每纤维恰 n−m+1 元素 ⇒ 每组贡献 n−m，总和 = m·(n−m)，与旧公式逐值
 * 相等；换位混合器每纤维恰 2 ⇒ C(m,2)·1）。掩码切断纤维时新口径更
 * 紧（≤ 旧界），归一化谱宽更小 ⇒ 有效代价相位更小——方向安全：谱宽
 * 低估只会让退火更偏混合主导，不产生数值发散（幺正性不受归一化影响）。
 * 全部纤维退化（宽度 0）时能量归一化全零，末态概率恒均匀——与旧口径
 * 下的行为一致（混合器为恒等时代价相位不改变 |ψ|²）。
 */
function subspaceSpectralWidth(model: SubspaceModel): number {
  let width = 0;
  for (const group of model.mixers) {
    const runs = group.runs;
    let maxRun = 1;
    for (let i = 0; i + 1 < runs.length; i += 2) {
      const k = runs[i + 1]! - runs[i]!;
      if (k > maxRun) maxRun = k;
    }
    width += maxRun - 1;
  }
  return width;
}

/**
 * 子空间绝热退火求解（同步）：大维度优先并行演化、失败回退串行，
 * 数值与串行逐位一致——阻塞契约见 {@link parallelAnnealEvolve}；
 * 长驻服务进程请用异步孪生 {@link annealSolveSubspaceAsync}。
 */
export function annealSolveSubspace(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): SubspaceSolution {
  throwIfAborted(options.signal);
  const modelProvenanceDigest = assertModelProvenance(model);
  return { ...annealSolveSubspaceOwned(model, options), modelProvenanceDigest };
}

/** Internal scheduler-owned model has not been exposed to caller mutation. */
export function annealSolveSubspaceOwned(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): SubspaceSolution {
  // 无罚项子空间景观干净：短退火（τ=20/150步）经多种子验证即可全命中，
  // 大维度时尤其重要（演化成本 ∝ steps×m×dim）
  const tau = options.anneal?.tau ?? SUBSPACE_ANNEAL_TAU;
  const steps = options.anneal?.steps ?? SUBSPACE_ANNEAL_STEPS;
  validateAnnealOptions(tau, steps);
  const { shots, select, seed, topK, signal } = resolveCommonSolverOptions(options, 'shots-best');
  throwIfAborted(signal);
  const rng = mulberry32(seed);

  // 代价尺度与混合算符谱宽同量级（08#28 实际 fiber 估计，说明见 subspaceSpectralWidth）
  const spectralWidth = subspaceSpectralWidth(model);
  // A disconnected feasible basis can have zero mixing width and distinct costs.
  // Use a unit diagonal scale without mixing: the probabilities remain uniform,
  // while the normalized phase and original-scale expectation remain defined.
  const phaseScale = spectralWidth === 0 ? 1 : 2 * spectralWidth;
  if (!Number.isFinite((tau / steps) * phaseScale) || !(tau / steps / steps > 0))
    throw new QuantumEngineError('Subspace annealing phase range invalid');
  const energies = normalizedEnergies(model, phaseScale);
  const targetOperatorError = options.anneal?.maxTrotterOperatorError;
  const trotter =
    targetOperatorError === undefined
      ? undefined
      : certifySubspaceAnnealingTrotter(model, energies, {
          tau,
          steps,
          targetOperatorError,
          ...(options.anneal?.maxTrotterCertificateWork === undefined
            ? {}
            : { maxWork: options.anneal.maxTrotterCertificateWork }),
        });
  if (trotter !== undefined && !trotter.meetsOperatorErrorBudget)
    throw new QuantumEngineError(
      `Subspace annealing Trotter operator budget not met; sufficient steps ${trotter.minimumSufficientStepsFromMonotoneEnvelope}`,
    );

  // 相位边界的协作中止点（08#19）：并行演化内核在 Worker 内部不可打断
  //（整树终止会留下不可判读的半算态），检查落在构建/演化分发之前——
  // 中止请求在可预期的最早边界被观察，而非穿透整次求解
  throwIfAborted(signal);
  // 大维度优先多线程确定性并行（失败自动回退串行，数值逐位一致）
  const evolved =
    parallelAnnealEvolve(model, energies, tau, steps) ??
    serialAnnealEvolve(model, energies, tau, steps);
  throwIfAborted(signal);
  return finishAnnealSolution(model, energies, phaseScale, evolved, {
    tau,
    steps,
    shots,
    select,
    topK,
    rng,
    ...(trotter === undefined ? {} : { trotter }),
  });
}

/**
 * 退火求解的异步入口（08#34 彻底解法）：演化走 waitAsync 非阻塞驱动，
 * 主线程事件循环全程存活（HTTP/WS 心跳、GC 不停摆）；并行不可用回退
 * 串行时同样经 serialAnnealEvolveAsync 按忙时预算让出——异步入口在
 * 任何环境配置下都不冻结事件循环。坍缩与报告收尾与同步路径共用
 * finishAnnealSolution——同一 dispatch 序列保证与同步求解器逐位一致
 * （由测试锚定）。
 */
export async function annealSolveSubspaceAsync(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): Promise<SubspaceSolution> {
  throwIfAborted(options.signal);
  const modelProvenanceDigest = assertModelProvenance(model);
  // Public caller retains mutable views and problem objects. Freeze one
  // independent input before the first await, including the final collapse.
  const exact = model.exactCenteredCost;
  const snapshot: SubspaceModel = {
    ...model,
    problem: {
      ...model.problem,
      taskIds: model.problem.taskIds.slice(),
      agentIds: model.problem.agentIds.slice(),
      weights: model.problem.weights.map((row) => row.slice()),
      ineligible: model.problem.ineligible.map((row) => row.slice()),
      couplings: new Map(model.problem.couplings),
    },
    energies: model.energies.slice(),
    assignmentAt: model.assignmentAt.slice(),
    mixers: snapshotFiberGroups(model.mixers),
    ...(exact === undefined
      ? {}
      : {
          exactCenteredCost: {
            ...exact,
            normalized: exact.normalized.slice(),
            rank: exact.rank.slice(),
            energyUnits: exact.energyUnits.slice(),
          },
        }),
  };
  if (subspaceModelDigest(snapshot) !== modelProvenanceDigest)
    throw new QuantumEngineError('Subspace model provenance changed during snapshot');
  return { ...(await annealSolveSubspaceAsyncOwned(snapshot, options)), modelProvenanceDigest };
}

/** Internal scheduler path. The freshly built model is not exposed to the
 * caller or to scheduler events; ownership avoids doubling large SAB banks. */
export async function annealSolveSubspaceAsyncOwned(
  model: SubspaceModel,
  options: QuantumSolverOptions = {},
): Promise<SubspaceSolution> {
  const tau = options.anneal?.tau ?? SUBSPACE_ANNEAL_TAU;
  const steps = options.anneal?.steps ?? SUBSPACE_ANNEAL_STEPS;
  validateAnnealOptions(tau, steps);
  const { shots, select, seed, topK, signal } = resolveCommonSolverOptions(options, 'shots-best');
  throwIfAborted(signal);
  const rng = mulberry32(seed);

  // 谱宽口径与同步路径逐字相同（08#28 实际 fiber 估计，见同步路径注释）
  const spectralWidth = subspaceSpectralWidth(model);
  // A disconnected feasible basis can have zero mixing width and distinct costs.
  // Use a unit diagonal scale without mixing: the probabilities remain uniform,
  // while the normalized phase and original-scale expectation remain defined.
  const phaseScale = spectralWidth === 0 ? 1 : 2 * spectralWidth;
  if (!Number.isFinite((tau / steps) * phaseScale) || !(tau / steps / steps > 0))
    throw new QuantumEngineError('Subspace annealing phase range invalid');
  const energies = normalizedEnergies(model, phaseScale);
  const targetOperatorError = options.anneal?.maxTrotterOperatorError;
  const trotter =
    targetOperatorError === undefined
      ? undefined
      : certifySubspaceAnnealingTrotter(model, energies, {
          tau,
          steps,
          targetOperatorError,
          ...(options.anneal?.maxTrotterCertificateWork === undefined
            ? {}
            : { maxWork: options.anneal.maxTrotterCertificateWork }),
        });
  if (trotter !== undefined && !trotter.meetsOperatorErrorBudget)
    throw new QuantumEngineError(
      `Subspace annealing Trotter operator budget not met; sufficient steps ${trotter.minimumSufficientStepsFromMonotoneEnvelope}`,
    );

  // Worker 路径在握手/分发屏障与等待拍观察中止；串行回退在每次
  // 单调时间预算让出后立即观察中止，已取消的轨迹不能返回或回退。
  throwIfAborted(signal);
  const evolved =
    (await parallelAnnealEvolveAsyncOwned(model, energies, tau, steps, undefined, signal)) ??
    (await serialAnnealEvolveAsyncOwned(model, energies, tau, steps, signal));
  throwIfAborted(signal);
  return finishAnnealSolution(model, energies, phaseScale, evolved, {
    tau,
    steps,
    shots,
    select,
    topK,
    rng,
    ...(trotter === undefined ? {} : { trotter }),
  });
}

/** 退火求解共享收尾：坍缩 + 期望还原 + 解组装（同步/异步路径单源） */
function finishAnnealSolution(
  model: SubspaceModel,
  energies: Float64Array,
  phaseScale: number,
  evolved: { re: Float64Array; im: Float64Array },
  ctx: {
    tau: number;
    steps: number;
    shots: number;
    select: CollapseMode;
    topK: number;
    rng: () => number;
    trotter?: AnnealingTrotterCertificate;
  },
): SubspaceSolution {
  const { shots, select, topK, rng, steps: stepCount } = ctx;
  const probs = new Float64Array(model.dimension);
  for (let k = 0; k < probs.length; k++) {
    probs[k] = evolved.re[k]! * evolved.re[k]! + evolved.im[k]! * evolved.im[k]!;
  }
  const collapse = collapseSubspace(model, probs, select, shots, rng, topK);

  let expectation = 0;
  for (let s = 0; s < probs.length; s++) expectation += probs[s]! * energies[s]!;
  const rawExpectation = restoreExpectation(model, expectation / collapse.validMass, phaseScale);

  const welfare =
    model.exactCenteredCost === undefined
      ? welfareOfModel(model, collapse.assignment)
      : -model.energies[collapse.chosenIndex]!;
  const evidence = exactEvidence(model, collapse.chosenIndex, energies);
  return {
    engine: 'annealing',
    ...(ctx.trotter === undefined ? {} : { annealTrotterEvidence: ctx.trotter }),
    ...(model.mixerHamiltonian === 'laplacian' ? { mixerHamiltonian: 'laplacian' as const } : {}),
    ...(model.mixerTopology === undefined ? {} : { mixerTopology: model.mixerTopology }),
    assignment: collapse.assignment,
    welfare,
    energy: -welfare,
    validMass: collapse.validMass,
    observedStateNormSquared: collapse.validMass,
    ...(collapse.shotReadoutEvidence === undefined
      ? {}
      : { shotReadoutEvidence: collapse.shotReadoutEvidence }),
    probability: collapse.probability,
    optimalityRatio: exactRatio(model, collapse.chosenIndex, welfare),
    ...(evidence === undefined ? {} : { exactObjectiveEvidence: evidence }),
    expectation: rawExpectation,
    layers: stepCount,
    angles: null,
    evaluations: 1,
    candidates: collapse.candidates,
    dimension: model.dimension,
  };
}
