/**
 * quantum-optimizer —— 真正的量子态调度引擎
 *
 * 本模块不再是"量子词汇 + 经典加权评分"的隐喻，而是把任务分配问题
 * 编码为量子哈密顿量，在态矢量（复振幅）上执行真实的量子力学演化，
 * 再按 Born 规则 |ψ(x)|² 测量坍缩出调度决策：
 *
 *   1. 叠加态：一个批次的所有「任务→agent」分配方案同时存在于
 *      一个 2^nq 维复希尔伯特空间中（nq = 任务数 × agent数，one-hot 编码）；
 *   2. 演化：两种真实量子算法（在经典硬件上模拟薛定谔方程）——
 *        a) QAOA（量子近似优化算法）：交替施加代价哈密顿量
 *           e^{-iγC}（对角，精确）与混合算符 e^{-iβΣX_j}（单比特旋转
 *           之积，X_j 相互对易故亦精确），变分优化角度 (γ, β) 最小化 ⟨C⟩；
 *        b) 绝热量子退火：H(s) = (1-s)·ΣX_j + s·C，s: 0→1 的
 *           Trotter 化薛定谔演化，初态 |−⟩^nq 为横场基态（|+⟩^n 是
 *           H_X 的最高态，从它出发的绝热跟随会落到能量最高点——
 *           见 setTransverseGroundState 的实测注记）；
 *   3. 干涉：低能量（高福利）分配方案的振幅相长，高能量方案相消——
 *      这是相位（复数虚部）真实参与运算的体现；
 *   4. 坍缩：测量按 |amp(x)|² 采样；SchedulingDecision.probability
 *      从此是真实的 Born 概率，而非归一化分数。
 *
 * 哈密顿量编码（QUBO → Ising）：
 *   福利  W(x) = Σ_{t,a} w_{t,a}·x_{t,a} + Σ_{耦合} J·x_{q1}·x_{q2}
 *   其中耦合项来自 Agent 间的"量子纠缠"：纠缠对共同承接相关任务
 *   获得福利加成——纠缠从装饰字段变成哈密顿量中的物理耦合。
 *   约束：每任务 one-hot（Σ_a x_{t,a}=1）与每 agent 容量（≤1），
 *   均以二次罚项进入能量 E(x) = -W(x) + 罚项，保持 QUBO 结构。
 *
 * ============ 诚实的边界 ============
 * - 这是量子力学的**经典模拟**（含时薛定谔方程的数值积分），不是真 QPU。
 *   态矢量模拟指数内存 O(2^nq)，引擎以 qubitCap 分块控制规模；
 *   大规模热路径仍走经典启发式（quantumAlgorithm 默认 'hybrid'）。
 * - toIsing() 可导出 (h, J) Ising 系数——同一问题可直接交给
 *   真实量子退火机（D-Wave）或 QAOA 硬件运行，接口即插即用。
 * - 每批演化为幺正演化，测量坍缩遵循 Born 规则；QAOA 角度优化
 *   在经典侧完成（这是 QAOA 的本义：变分量子-经典混合算法）。
 */

import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import { mulberry32 } from '../utils/rng.js';
import { QuantumEngineError } from '../utils/errors.js';
import { logWarn } from '../utils/logger.js';
import {
  certifyFullspaceAnnealingTrotter,
  type AnnealingTrotterCertificate,
} from '../research/annealing-trotter-certificate.js';
import {
  ComplexAmplitudes,
  applyValidatedCostPhase,
  cvarExpectationOrdered,
  cvarOrder,
  denormalizeExpectation,
  expandLayerAnglesToMulti,
  expectationValueInto,
  normalizedEnergies as normalizedEnergiesOf,
  optimizeAnglesByCoordinateDescent,
  optimizeAnglesByCoordinateDescentSeeded,
  resolveCommonSolverOptions,
  resolveQaoaDescentOptions,
  remainingDescentOptions,
  reportOptimizationBudget,
  sampleBestIndexByShots,
  sampleIndexByProbabilities,
  assertUnitStateProbabilityMass,
  throwIfAborted,
  topKByProbabilityDesc,
  validateAnnealOptions,
} from './solver-common.js';
import type { DescentOptions, OptimizationBudgetReport } from './solver-common.js';
import {
  BETA_BOUND,
  BORN_VALID_MASS_FLOOR,
  FULLSPACE_ANNEAL_STEPS,
  FULLSPACE_ANNEAL_TAU,
  FULLSPACE_QUBIT_LIMIT,
  GAMMA_BOUND,
} from './constants.js';

// ----------------------------------------------------------------------------
// 类型定义
// ----------------------------------------------------------------------------

/** 任务→agent 批量分配问题（one-hot 编码的 QUBO） */
export interface AssignmentProblem {
  /** 任务标识（索引即任务编号） */
  taskIds: string[];
  /** agent 标识（索引即 agent 编号） */
  agentIds: string[];
  /**
   * 福利权重 w[t][a]：任务 t 交给 agent a 的当期价值。
   * ineligible[t][a] = true 的格子不可选（权重仍需有限值）。
   */
  weights: number[][];
  /** 资格掩码：true = 该 (任务, agent) 对不允许 */
  ineligible: boolean[][];
  /**
   * 二次耦合（纠缠加成等）：键 = lo * nqubits + hi（lo < hi，请经
   * couplingKey() 构造——它归一化传序并拒绝对角键），值 = 两比特
   * 同时为 1 时的福利加成 J（J>0 鼓励共同选中）。
   * 对角键（q1 === q2）被四条能量路径按不同语义处理，一律禁止：
   * 对角耦合请并入 weights（它是线性项）。
   */
  couplings: Map<number, number>;
  /** one-hot 违约罚系数 */
  penaltyOneHot: number;
  /**
   * agent 容量违约罚系数。注意容量契约（08#22）：本问题表示的每
   * agent 容量恒为 1（isValidAssignment 以 used 集合强制）——多容量
   * 场景由上层市场清算承担（compound-brain 向 MinCostFlow 传
   * a.capacity，cap>1），再复制任务/分裂 agent 归约到本引擎。
   * 两层契约刻意分层：变分引擎只解「每任务一 agent、每 agent 一任务」。
   */
  penaltyCapacity: number;
}

export type QuantumEngineKind = 'qaoa' | 'annealing';
/** Fullspace cost encoding. The hardware-QUBO mode is opt-in until its performance is validated. */
export type FullspaceObjectiveModel = 'legacy-filtered' | 'hardware-qubo';
/** Local primitive-coefficient spectrum; never substitutes a rounded exported hardware polynomial. */
export type FullspaceObjectivePrecision = 'legacy-binary64' | 'exact-primitive-centered';
export type CollapseMode = 'argmax-valid' | 'shots-best' | 'born';

export interface QuantumSolverOptions {
  /** Fullspace-only objective provenance; legacy remains the guarded production default. */
  objectiveModel?: FullspaceObjectiveModel;
  fullspaceObjectivePrecision?: FullspaceObjectivePrecision;
  maxExactFullspaceCostWork?: number;
  /** QAOA 层数 p（默认 3） */
  layers?: number;
  /** 测量采样次数（shots-best 模式用，默认 128） */
  shots?: number;
  /** QAOA 角度优化随机重启次数（默认 2） */
  restarts?: number;
  /**
   * 坍缩模式。缺省依引擎而定：全空间（qaoaSolve/annealSolve）为
   * argmax-valid（取末态 Born 分布上概率最大的合法分配）；约束子空间
   * （qaoaSolveSubspace/annealSolveSubspace）为 shots-best（多次测量取
   * 能量最低分支）——全部基态合法时后者以采样数换更低能量。
   */
  select?: CollapseMode;
  /** 退火参数（全空间默认 tau=120/steps=1200；子空间默认 tau=20/steps=150，见 constants.ts） */
  anneal?: {
    tau?: number;
    steps?: number;
    maxTrotterOperatorError?: number;
    maxTrotterCertificateWork?: number;
  };
  /** 随机种子（可复现；默认 42） */
  seed?: number;
  /** 输出 top-K 候选（默认 3） */
  topK?: number;
  /**
   * CVaR-QAOA 分位系数 α ∈ (0,1]（默认 1 = 经典均值目标，位级不变）。
   * α<1 时 QAOA 角度优化以「最优 α 分位上的能量期望」为目标
   * （Barkoutsos et al. 2020）——低层数下组合优化命中率的实证提升
   * 显著。坍缩/报告仍按真实 Born 分布进行，只有变分目标改变。
   */
  cvarAlpha?: number;
  /**
   * 角度参数化（默认 'layer' 位级不变）。'multi' = ma-QAOA
   * （Chandarana et al. 2020）：每个混合算子持有独立变分角
   * （全空间逐量子比特 / 子空间逐纤维组），代价角仍逐层。
   * 实现以 layer 最优角展开为种子 + 坐标下降单调不劣 ⇒
   * 构造性保证 ma-QAOA ≥ QAOA（同一变分目标下）。
   * 与 cvarAlpha 正交可组合。
   */
  angleMode?: 'layer' | 'multi';
  /**
   * 重启热启动（08#20，默认关闭 = 位级不变）。开启后随机重启的初值
   * 不再纯随机，而是「当前最优角度 + 受限扰动」——已找到的好角度成为
   * 后续探索的锚点，多重启的预算不再浪费在远离好盆地的起跑线上。
   * 只影响重启初值，坐标下降与坍缩语义不变。
   */
  warmStart?: boolean;
  /** QAOA-only: replace the first layer-angle restart with a supplied [γ..., β...] seed.
   * The seed must be within the standard angle bounds and exactly match the selected layer count.
   * Multi-angle mode still starts from the optimized layer baseline. Does not add a restart.
   */
  initialLayerAngles?: readonly number[];
  /** QAOA-only hard cap on optimization objective evaluations across layer and multi restarts.
   * Final state reconstruction and measurement are excluded from this optimization-only cap.
   */
  maxOptimizationEvaluations?: number;
  /**
   * 协作式中止（08#19，默认无）。求解是同步长计算——中止请求在
   * 协作点被观察：角度优化的每次评估边界、退火演化的每一步。
   * 触发即抛 QuantumEngineError（name='AbortError'），部分计算的
   * 状态不外泄。并行演化内核在 Worker 内部不可打断，检查落在
   * 分发边界（构建/演化相位之间）。
   */
  signal?: AbortSignal;
}

export interface QuantumCandidate {
  /** assignment[t] = agent 索引，-1 = 未分配 */
  assignment: number[];
  welfare: number;
  energy: number;
  /** 该分配的 Born 概率 |ψ(x)|² */
  probability: number;
}

/**
 * 两套求解器解类型的共同基接口（08#32）：全空间 QuantumSolution 与
 * 子空间 SubspaceSolution 字段大量重叠——门面层此前被迫双分支处理。
 * 消费方按基接口编程，引擎特有字段（validMass/repaired 与
 * optimalityRatio/dimension）留在各自扩展。
 */
export interface SolverSolution {
  engine: QuantumEngineKind;
  assignment: number[];
  welfare: number;
  energy: number;
  /** 所选分配的 Born 概率 */
  probability: number;
  /** Raw numerical total squared norm before normalization of Born readout. */
  observedStateNormSquared?: number;
  /** 末态能量期望 ⟨E⟩（原始能量尺度） */
  expectation: number;
  /** QAOA 实际层数 / 退火步数 */
  layers: number;
  /** QAOA 优化后的角度 [γ1..γp, β1..βp]（退火为 null） */
  angles: number[] | null;
  /** 角度优化中电路评估次数 */
  evaluations: number;
  optimizationBudget?: OptimizationBudgetReport;
  annealTrotterEvidence?: AnnealingTrotterCertificate;
  /** 按 Born 概率排序的候选分配 */
  candidates: QuantumCandidate[];
}

export interface QaoaCircuitProvenance {
  readonly problemDigest: string;
  readonly circuitDigest: string;
  readonly objectiveModel: FullspaceObjectiveModel;
  readonly angleMode: 'layer' | 'multi';
  readonly layers: number;
  readonly nqubits: number;
  /** Exact binary64 span used by the full-space solver (zero means a flat spectrum). */
  readonly normalizationSpan: number;
}
export interface ExactPrimitiveObjectiveEvidence {
  readonly model: 'exact-primitive-centered';
  readonly spectrumDigest: string;
  readonly sourceProblemDigest: string;
  readonly minimumEnergyUnits: string;
  readonly maximumEnergyUnits: string;
  readonly selectedEnergyUnits: string | null;
  readonly bestHardFeasibleEnergyUnits: string | null;
  readonly hardFeasibleStates: number;
  readonly simulatorCircuitDigest: string;
  readonly simulatorAngleMode?: 'layer' | 'multi';
  readonly phaseScale: number;
  readonly exponent2: -1074;
  readonly phaseResolutionCollisions: number;
  readonly selectedUnrepairedBasisState: boolean;
  readonly hardwareCircuitExportCertified: false;
}
export interface QuantumSolution extends SolverSolution {
  exactPrimitiveObjectiveEvidence?: ExactPrimitiveObjectiveEvidence;
  objectiveModel: FullspaceObjectiveModel;
  /** Present for legacy-numeric full-space QAOA; exact primitive mode has simulator-only evidence. */
  circuitProvenance?: QaoaCircuitProvenance;
  /** 全体合法分配上的概率质量（电路质量指标） */
  validMass: number;
  /** born 模式采样到非法解而触发的修复标记 */
  repaired: boolean;
}

/** 基态置位数（横场基态 |−⟩^{⊗n} 的相位符号） */
function popcount(k: number): number {
  let c = 0;
  while (k) {
    k &= k - 1;
    c++;
  }
  return c;
}

// ----------------------------------------------------------------------------
// 态矢量：nq 量子比特的复振幅寄存器（薛定谔演化的载体）
// ----------------------------------------------------------------------------

function validatedStatevectorDimension(nqubits: number, basis: number): number {
  if (!Number.isSafeInteger(nqubits) || nqubits < 0 || nqubits > FULLSPACE_QUBIT_LIMIT)
    throw new QuantumEngineError('Invalid statevector qubit count');
  const dim = 2 ** nqubits;
  if (!Number.isSafeInteger(basis) || basis < 0 || basis >= dim)
    throw new QuantumEngineError('Invalid statevector basis index');
  return dim;
}
export class QuantumStateVector extends ComplexAmplitudes {
  readonly nqubits: number;

  constructor(nqubits: number, basisState = 0) {
    super(validatedStatevectorDimension(nqubits, basisState));
    this.nqubits = nqubits;
    this.re[basisState] = 1;
  }

  /** |+⟩^{⊗nq}：均匀叠加，所有分配方案等权共存（QAOA 初态） */
  setUniformSuperposition(): void {
    this.setUniform();
  }

  /**
   * |−⟩^{⊗nq}：横场 H_X = ΣX_j 的基态（本征值 −nq）。
   * 绝热退火的正确初态：从 H_X 基态出发才能跟随到代价哈密顿量的基态
   * （|+⟩^n 是 H_X 的最高态，绝热跟随会落到能量最高点——已实测验证）。
   */
  setTransverseGroundState(): void {
    const amp = 1 / Math.sqrt(this.dim);
    for (let k = 0; k < this.dim; k++) {
      this.re[k] = amp * (popcount(k) % 2 === 0 ? 1 : -1);
      this.im[k] = 0;
    }
  }

  /**
   * 代价哈密顿量演化 e^{-iγC}（继承自共享复振幅基座：对角相位，精确）。
   * 本类不再持有副本——全空间与子空间引擎共用同一实现。
   */

  /**
   * 横场混合算符 e^{-iβ Σ_j X_j}。X_j 相互对易，故积之积精确：
   * 每个量子比特独立旋转 exp(-iβX) = cosβ·I - i·sinβ·X。
   */
  applyMixer(beta: number): void {
    if (!Number.isFinite(beta)) throw new QuantumEngineError('Invalid statevector mixer angle');
    const { re, im, dim, nqubits } = this;
    const c = Math.cos(beta);
    const s = Math.sin(beta);
    for (let j = 0; j < nqubits; j++) {
      const mask = 1 << j;
      // R13（P1 循环重构）：按 [base, base+mask) 块只访问 bit j 为 0 的
      // dim/2 个下标——块序列升序 ⇒ 与「k 全升序 + if (k & mask) continue」
      // 严格同一访问序；每对的算术逐字不变，位级同一。此前对每个置位
      // 下标白付一次循环条件+分支（退火 1200 步 × nq 比特全程如此）。
      const mask2 = mask << 1;
      for (let base = 0; base < dim; base += mask2) {
        for (let k = base; k < base + mask; k++) {
          const p = k | mask;
          const re0 = re[k]!,
            im0 = im[k]!;
          const re1 = re[p]!,
            im1 = im[p]!;
          // new_a0 = c·a0 - i·s·a1
          re[k] = c * re0 + s * im1;
          im[k] = c * im0 - s * re1;
          // new_a1 = c·a1 - i·s·a0
          re[p] = c * re1 + s * im0;
          im[p] = c * im1 - s * re0;
        }
      }
    }
  }

  /**
   * 逐量子比特混合角（ma-QAOA）：e^{-i Σ_j β_j X_j}。全部 β_j 相等时
   * 与 applyMixer(β) 逐位一致（同循环序、同每对比特运算）——这是
   * ma-QAOA 支配性种子的位级前提。
   */
  applyMixerAngles(betas: readonly number[]): void {
    if (betas.length !== this.nqubits)
      throw new QuantumEngineError('Invalid statevector mixer angle count');
    for (const beta of betas)
      if (!Number.isFinite(beta)) throw new QuantumEngineError('Invalid statevector mixer angle');
    const { re, im, dim, nqubits } = this;
    for (let j = 0; j < nqubits; j++) {
      const c = Math.cos(betas[j]!);
      const s = Math.sin(betas[j]!);
      const mask = 1 << j;
      // R13（P1）：同 applyMixer 的块遍历重构（访问序严格不变，位级同一）
      const mask2 = mask << 1;
      for (let base = 0; base < dim; base += mask2) {
        for (let k = base; k < base + mask; k++) {
          const p = k | mask;
          const re0 = re[k]!,
            im0 = im[k]!;
          const re1 = re[p]!,
            im1 = im[p]!;
          re[k] = c * re0 + s * im1;
          im[k] = c * im0 - s * re1;
          re[p] = c * re1 + s * im0;
          im[p] = c * im1 - s * re0;
        }
      }
    }
  }

  /** 各基态的 Born 概率与范数（继承自共享复振幅基座） */

  clone(): QuantumStateVector {
    const copy = new QuantumStateVector(this.nqubits);
    copy.re.set(this.re);
    copy.im.set(this.im);
    return copy;
  }
}

// ----------------------------------------------------------------------------
// 问题构建与能量
// ----------------------------------------------------------------------------

interface ExactPrimitiveCenteredSpectrum {
  readonly energyUnits: readonly bigint[];
  readonly normalized: Float64Array;
  readonly rank: Int32Array;
  readonly minimum: bigint;
  readonly maximum: bigint;
  readonly bestHardFeasible: bigint | null;
  readonly hardFeasibleStates: number;
  readonly digest: string;
  readonly sourceProblemDigest: string;
}
export interface ProblemEnergies {
  exactPrimitiveCentered?: ExactPrimitiveCenteredSpectrum;
  objectiveModel: FullspaceObjectiveModel;
  /** 每个基态的原始能量 E(x) */
  energies: Float64Array;
  min: number;
  max: number;
  nqubits: number;
  dim: number;
}

function nQubitsOf(problem: AssignmentProblem): number {
  return problem.taskIds.length * problem.agentIds.length;
}

/**
 * 问题形状校验（第二遍质量遍历收口）：weights/ineligible 的缺行/短行、
 * 非有限权重、非有限罚项、越界/对角/未归一化的裸耦合键——此前全部静默
 * 穿流（短行读 undefined → NaN 能量表 → min/max 比较恒假 → 谱 [-Inf,Inf]；
 * 掩码缺格被当合格；键 q1 ≥ nqubits 被 `k & (1<<q1)` 的回绕静默混叠到低
 * 位比特）。求解器在经典硬件上会给出**看起来合理**的答案（NaN 概率经
 * argmax 兜底读出低基态），这正是本仓逐波消灭的「静默垃圾」类。
 * 所有能量/福利/Ising/穷举入口统一调用；良构问题的求解路径位级不变。
 */
export function validateAssignmentProblem(problem: AssignmentProblem): void {
  // IDs are provenance and capacity identities, not interchangeable labels:
  // duplicate agent IDs otherwise create fictitious independent capacity.
  for (const [name, ids] of [
    ['taskIds', problem.taskIds],
    ['agentIds', problem.agentIds],
  ] as const) {
    for (const id of ids)
      if (typeof id !== 'string' || !id.trim())
        throw new QuantumEngineError(`AssignmentProblem requires nonempty ${name}`);
    if (new Set(ids).size !== ids.length)
      throw new QuantumEngineError(`AssignmentProblem requires distinct ${name}`);
  }
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  if (problem.weights.length !== m || problem.ineligible.length !== m) {
    throw new QuantumEngineError(
      `AssignmentProblem rows must match taskIds: weights=${problem.weights.length}, ` +
        `ineligible=${problem.ineligible.length}, taskIds=${m}`,
    );
  }
  for (let t = 0; t < m; t++) {
    const wRow = problem.weights[t]!;
    const iRow = problem.ineligible[t]!;
    if (wRow.length !== n || iRow.length !== n) {
      throw new QuantumEngineError(
        `AssignmentProblem row ${t} must have exactly n=${n} cells ` +
          `(weights=${wRow.length}, ineligible=${iRow.length}); ragged rows read undefined cells silently`,
      );
    }
    for (let a = 0; a < n; a++) {
      const w = wRow[a]!;
      if (typeof w !== 'number' || !Number.isFinite(w)) {
        throw new QuantumEngineError(
          `AssignmentProblem.weights[${t}][${a}] must be a finite number, got ${w} ` +
            '(ineligible cells still need finite weights — the contract of this encoding)',
        );
      }
      if (iRow[a] === undefined) {
        throw new QuantumEngineError(
          `AssignmentProblem.ineligible[${t}][${a}] is undefined (sparse row) — ` +
            'missing mask cells are silently treated as eligible',
        );
      }
      if (typeof iRow[a] !== 'boolean') {
        throw new QuantumEngineError(`AssignmentProblem.ineligible[${t}][${a}] must be boolean`);
      }
    }
  }
  if (typeof problem.penaltyOneHot !== 'number' || !Number.isFinite(problem.penaltyOneHot)) {
    throw new QuantumEngineError(
      `AssignmentProblem.penaltyOneHot must be a finite number, got ${problem.penaltyOneHot}`,
    );
  }
  if (typeof problem.penaltyCapacity !== 'number' || !Number.isFinite(problem.penaltyCapacity)) {
    throw new QuantumEngineError(
      `AssignmentProblem.penaltyCapacity must be a finite number, got ${problem.penaltyCapacity}`,
    );
  }
  const nqubits = nQubitsOf(problem);
  for (const [key, j] of problem.couplings) {
    if (!Number.isSafeInteger(key))
      throw new QuantumEngineError(`AssignmentProblem.couplings key ${key} must be a safe integer`);
    if (typeof j !== 'number' || !Number.isFinite(j)) {
      throw new QuantumEngineError(
        `AssignmentProblem.couplings value at key ${key} must be a finite number, got ${j}`,
      );
    }
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    if (q1 < 0 || q2 <= q1 || q2 >= nqubits) {
      throw new QuantumEngineError(
        `AssignmentProblem.couplings key ${key} must decode to 0 <= q1 < q2 < ${nqubits} ` +
          `(got q1=${q1}, q2=${q2}); construct keys via couplingKey() — raw reversed keys are ` +
          'silently dropped by computeEnergies and out-of-range keys alias low qubits via int32 wrap',
      );
    }
  }
}

/** 罚系数默认值：福利量级的 2 倍，保证违约方案能量必然劣于任何合法方案 */
export function defaultPenalties(problem: AssignmentProblem): { oneHot: number; capacity: number } {
  let magnitude = 1;
  for (const row of problem.weights) {
    for (const w of row) magnitude = Math.max(magnitude, Math.abs(w));
  }
  let couplingSum = 0;
  for (const j of problem.couplings.values()) couplingSum += Math.abs(j);
  const scale = 2 * (magnitude * problem.taskIds.length + couplingSum + 1);
  return { oneHot: scale, capacity: scale };
}

/**
 * Energy cache hits must match the complete energy-defining input, not a
 * lossy integer fingerprint. In particular, XOR of the two words of an
 * IEEE-754 value has easy collisions; position-sensitive rolling hashes do
 * not establish equality. Retain an exact coefficient/mask snapshot on a
 * miss, compare in O(m*n+c) without allocating on a hit. Coupling order is
 * significant for the binary64 accumulation path. Labels are not energy terms.
 */
interface EnergyProblemSnapshot {
  readonly objectiveModel: FullspaceObjectiveModel;
  readonly tasks: number;
  readonly agents: number;
  readonly weights: Float64Array;
  readonly ineligible: Uint8Array;
  readonly couplingKeys: readonly number[];
  readonly couplingValues: Float64Array;
  readonly oneHot: number;
  readonly capacity: number;
}
interface EnergyCacheEntry {
  snapshot: EnergyProblemSnapshot;
  info: ProblemEnergies;
  /** Public consumers may mutate typed arrays; never share the trusted solver backing store. */
  published?: ProblemEnergies;
}
const energiesMemo = new WeakMap<AssignmentProblem, EnergyCacheEntry>();

function energySnapshot(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel,
): EnergyProblemSnapshot {
  const tasks = problem.taskIds.length,
    agents = problem.agentIds.length;
  const weights = new Float64Array(tasks * agents),
    ineligible = new Uint8Array(tasks * agents);
  let i = 0;
  for (let t = 0; t < tasks; t++)
    for (let a = 0; a < agents; a++) {
      weights[i] = problem.weights[t]![a]!;
      ineligible[i] = problem.ineligible[t]![a] ? 1 : 0;
      i++;
    }
  const couplingKeys: number[] = [],
    couplingValues = new Float64Array(problem.couplings.size);
  i = 0;
  for (const [key, value] of problem.couplings) {
    couplingKeys.push(key);
    couplingValues[i++] = value;
  }
  return {
    objectiveModel,
    tasks,
    agents,
    weights,
    ineligible,
    couplingKeys,
    couplingValues,
    oneHot: problem.penaltyOneHot,
    capacity: problem.penaltyCapacity,
  };
}

function snapshotMatches(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel,
  s: EnergyProblemSnapshot,
): boolean {
  if (
    s.objectiveModel !== objectiveModel ||
    s.tasks !== problem.taskIds.length ||
    s.agents !== problem.agentIds.length ||
    !Object.is(s.oneHot, problem.penaltyOneHot) ||
    !Object.is(s.capacity, problem.penaltyCapacity) ||
    s.couplingKeys.length !== problem.couplings.size
  )
    return false;
  let i = 0;
  for (let t = 0; t < s.tasks; t++)
    for (let a = 0; a < s.agents; a++) {
      if (
        !Object.is(s.weights[i], problem.weights[t]![a]) ||
        s.ineligible[i] !== (problem.ineligible[t]![a] ? 1 : 0)
      )
        return false;
      i++;
    }
  i = 0;
  for (const [key, value] of problem.couplings) {
    if (s.couplingKeys[i] !== key || !Object.is(s.couplingValues[i], value)) return false;
    i++;
  }
  return true;
}

function trustedEnergyEntry(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel = 'legacy-filtered',
): EnergyCacheEntry {
  validateAssignmentProblem(problem);
  const declared: unknown = objectiveModel;
  if (declared !== 'legacy-filtered' && declared !== 'hardware-qubo')
    throw new QuantumEngineError('Unknown fullspace objective model');
  const cached = energiesMemo.get(problem);
  if (cached && snapshotMatches(problem, objectiveModel, cached.snapshot)) return cached;
  const info = computeEnergiesUncached(problem, objectiveModel);
  const entry: EnergyCacheEntry = { snapshot: energySnapshot(problem, objectiveModel), info };
  energiesMemo.set(problem, entry);
  return entry;
}
/** Public energy snapshot. Reuse an unchanged publication for callers relying on
 * identity, but a mutated or detached public array never changes trusted data.
 * Solvers use the private cache directly, avoiding full-state copying/scanning. */
export function computeEnergies(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel = 'legacy-filtered',
): ProblemEnergies {
  const entry = trustedEnergyEntry(problem, objectiveModel),
    p = entry.published,
    i = entry.info;
  let matches = false;
  if (p !== undefined) {
    try {
      matches =
        p.objectiveModel === i.objectiveModel &&
        Object.is(p.min, i.min) &&
        Object.is(p.max, i.max) &&
        p.nqubits === i.nqubits &&
        p.dim === i.dim &&
        p.exactPrimitiveCentered === undefined &&
        p.energies instanceof Float64Array &&
        p.energies.length === i.energies.length;
      if (matches)
        for (let k = 0; k < i.energies.length; k++)
          if (!Object.is(p.energies[k], i.energies[k])) {
            matches = false;
            break;
          }
    } catch {
      matches = false;
    }
  }
  if (matches && p !== undefined) return p;
  const published = { ...i, energies: i.energies.slice() };
  entry.published = published;
  return published;
}

/** Bounded exact primitive objective in common binary64 units. Under hardware-qubo
 * eligibility terms are included, but this is deliberately NOT the rounded
 * polynomial from toAssignmentQubo or toIsing. */
export function computeExactPrimitiveCenteredEnergies(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel = 'legacy-filtered',
  maxWork = 2_000_000,
): ProblemEnergies {
  validateAssignmentProblem(problem);
  const declared: unknown = objectiveModel;
  if (declared !== 'legacy-filtered' && declared !== 'hardware-qubo')
    throw new QuantumEngineError('Unknown fullspace objective model');
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    nqubits = nQubitsOf(problem);
  if (nqubits > 16 || !Number.isSafeInteger(maxWork) || maxWork < 1 || maxWork > 20_000_000)
    throw new QuantumEngineError('Exact primitive fullspace dimension/work admission failed');
  const dim = 2 ** nqubits;
  if (dim * (nqubits + m + n + problem.couplings.size + 4 + Math.ceil(Math.log2(dim))) > maxWork)
    throw new QuantumEngineError('Exact primitive fullspace cost work bound exceeded');
  const weights = problem.weights.flat().map(exactBinary64Units),
    mask = problem.ineligible.flat(),
    one = exactBinary64Units(problem.penaltyOneHot),
    capacity = exactBinary64Units(problem.penaltyCapacity);
  const interactions = [...problem.couplings].map(([key, value]) => {
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    return { mask: (1 << q1) | (1 << q2), units: exactBinary64Units(value) };
  });
  const perTask = new Int32Array(m),
    perAgent = new Int32Array(n),
    energies = new Float64Array(dim),
    energyUnits: bigint[] = [];
  let minimum: bigint | null = null,
    maximum: bigint | null = null,
    bestHardFeasible: bigint | null = null,
    hardFeasibleStates = 0;
  const sourceProblemDigest = assignmentObjectiveDigest(problem, objectiveModel),
    hash = createHash('sha256').update('exact-primitive-centered-v1:' + sourceProblemDigest + '\n');
  for (let state = 0; state < dim; state++) {
    perTask.fill(0);
    perAgent.fill(0);
    let e = 0n,
      forbidden = 0;
    for (let q = 0; q < nqubits; q++)
      if ((state & (1 << q)) !== 0) {
        e -= weights[q]!;
        perTask[Math.floor(q / n)]!++;
        perAgent[q % n]!++;
        if (mask[q]) forbidden++;
      }
    for (const c of interactions) if ((state & c.mask) === c.mask) e -= c.units;
    let rows = objectiveModel === 'hardware-qubo' ? 2 * forbidden : 0,
      pairs = 0;
    for (const k of perTask) rows += (k - 1) ** 2;
    for (const k of perAgent) pairs += (k * (k - 1)) / 2;
    e += one * BigInt(rows) + capacity * BigInt(pairs);
    if (rows === 0 && pairs === 0 && forbidden === 0) {
      hardFeasibleStates++;
      if (bestHardFeasible === null || e < bestHardFeasible) bestHardFeasible = e;
    }
    const v = roundExactBinary64Units(e, 1n);
    if (v === null)
      throw new QuantumEngineError('Exact primitive energy display exceeds finite range');
    energies[state] = v;
    energyUnits.push(e);
    hash.update(e.toString() + '\n');
    if (minimum === null || e < minimum) minimum = e;
    if (maximum === null || e > maximum) maximum = e;
  }
  if (minimum === null || maximum === null)
    throw new QuantumEngineError('Empty exact primitive spectrum');
  const span = maximum - minimum,
    normalized = new Float64Array(dim),
    rank = new Int32Array(dim);
  for (let k = 0; k < dim; k++) {
    const v =
      span === 0n ? 0 : roundExactBinary64Units((energyUnits[k]! - minimum) * (1n << 1074n), span);
    if (v === null) throw new QuantumEngineError('Exact primitive phase normalization failed');
    normalized[k] = v;
  }
  const sorted = Array.from({ length: dim }, (_, k) => k).sort((a, b) =>
    energyUnits[a]! < energyUnits[b]! ? -1 : energyUnits[a]! > energyUnits[b]! ? 1 : a - b,
  );
  let dense = 0;
  for (let i = 0; i < sorted.length; i++) {
    const k = sorted[i]!;
    if (i > 0 && energyUnits[k] !== energyUnits[sorted[i - 1]!]) dense++;
    rank[k] = dense;
  }
  return {
    objectiveModel,
    nqubits,
    dim,
    energies,
    min: energies[sorted[0]!]!,
    max: energies[sorted[dim - 1]!]!,
    exactPrimitiveCentered: {
      energyUnits,
      normalized,
      rank,
      minimum,
      maximum,
      bestHardFeasible,
      hardFeasibleStates,
      digest: hash.digest('hex'),
      sourceProblemDigest,
    },
  };
}

/** One forbidden occupied cell carries the same explicit linear penalty in both numeric paths. */
function eligibilityPenaltyOf(problem: AssignmentProblem): number {
  return 2 * problem.penaltyOneHot;
}

function computeEnergiesUncached(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel,
): ProblemEnergies {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = nQubitsOf(problem);
  if (nqubits > FULLSPACE_QUBIT_LIMIT) {
    // 位掩码回绕、typed array 构造抛错；即便 2^30 也需 ~17GB 双精度振幅。
    // 全空间引擎必须在构建前显式失败，而不是静默算错。
    throw new QuantumEngineError(
      `Full-space statevector supports at most ${FULLSPACE_QUBIT_LIMIT} qubits (got ${nqubits} = ${m} tasks × ${n} agents); ` +
        `reduce the batch size or use the constraint-subspace engine.`,
    );
  }
  const dim = 1 << nqubits;
  const energies = new Float64Array(dim);
  const couplings = problem.couplings;
  // perTask 按任务索引（长 m），perAgent 按 agent 索引（长 n）——长度互换会
  // 使 typed array 越界写入静默丢失，非方阵问题的罚项随之整体失效
  const perTask = new Int32Array(m);
  const perAgent = new Int32Array(n);
  let min = Infinity;
  let max = -Infinity;

  // R13（P1/P3 循环不变量外提）：bit 掩码、展平权重与解码后的耦合参数
  // 与基态 k 无关，曾随每个基态重算（含每耦合一次 decodeCouplingKey 的
  // 小对象分配：dim×C 次构造噪音）。外提后内层只剩读/判/加：
  // - 福利累加序保持 t 升序 × a 升序（weightsFlat 平铺不改访问序）；
  // - 耦合累加序保持 Map 插入序（展平数组按同一迭代序填充）；
  // - q1<q2 是 validateAssignmentProblem 在本函数入口保证的常真条件
  //   （键校验 0 ≤ q1 < q2 < nqubits），外提不改变任何判定结果；
  // - (k & mask) === mask 与 (k & (1<<q1))!==0 && (k & (1<<q2))!==0
  //   在恰含 q1/q2 两比特的 mask 上逐点等价。
  // 加法序列逐位不变 ⇒ energies/min/max 逐位一致。
  const bitMask = new Int32Array(m * n);
  const weightsFlat = new Float64Array(m * n);
  let ineligibleMask = 0;
  const eligibilityPenalty = eligibilityPenaltyOf(problem);
  for (let q = 0; q < m * n; q++) {
    bitMask[q] = 1 << q;
    weightsFlat[q] = problem.weights[(q / n) | 0]![q % n]!;
    if (objectiveModel === 'hardware-qubo' && problem.ineligible[(q / n) | 0]![q % n])
      ineligibleMask |= bitMask[q]!;
  }
  const couplingLen = couplings.size;
  const cplMask = new Int32Array(couplingLen);
  const cplJ = new Float64Array(couplingLen);
  {
    let ci = 0;
    for (const [key, j] of couplings) {
      const { q1, q2 } = decodeCouplingKey(key, nqubits);
      cplMask[ci] = (1 << q1) | (1 << q2);
      cplJ[ci] = j;
      ci++;
    }
  }

  for (let k = 0; k < dim; k++) {
    // 统计每个任务/agent 的选中比特数
    perTask.fill(0);
    perAgent.fill(0);
    let welfare = 0;
    for (let q = 0; q < m * n; q++) {
      if (k & bitMask[q]!) {
        perTask[(q / n) | 0] = perTask[(q / n) | 0]! + 1;
        perAgent[q % n] = perAgent[q % n]! + 1;
        welfare += weightsFlat[q]!;
      }
    }
    // 二次耦合（纠缠加成）
    for (let c = 0; c < couplingLen; c++) {
      if ((k & cplMask[c]!) === cplMask[c]!) {
        welfare += cplJ[c]!;
      }
    }
    let penalty = 0;
    for (let t = 0; t < m; t++) {
      if (perTask[t]! !== 1)
        penalty += problem.penaltyOneHot * (perTask[t]! - 1) * (perTask[t]! - 1);
    }
    for (let a = 0; a < n; a++) {
      const c = perAgent[a]!;
      if (c > 1) penalty += problem.penaltyCapacity * ((c * (c - 1)) / 2);
    }
    // Hardware-aligned opt-in mode matches the exported qualification term
    // on every bitstring. Legacy filtering retains its existing phase landscape.
    const forbidden = k & ineligibleMask;
    if (forbidden !== 0) penalty += eligibilityPenalty * popcount(forbidden);
    const e = -welfare + penalty;
    if (!Number.isFinite(e)) throw new QuantumEngineError('Assignment energy exceeds finite range');
    energies[k] = e;
    if (e < min) min = e;
    if (e > max) max = e;
  }
  return { energies, min, max, nqubits, dim, objectiveModel };
}

/**
 * 耦合键编码：归一化为 lo < hi 后编码（lo·nqubits + hi）。
 *
 * 契约（对角耦合禁令，3.4.1 疑点验证后的收口）：对角键（q1 === q2，
 * 即「任务 t 选 agent a」与自身的耦合）在四条消费路径上语义分裂——
 * computeEnergies 按 q1<q2 过滤排除、bruteForce 的 extra 循环只查询
 * t2 < t 永不命中、welfareOf 计入一次、toIsing 并入线性项 c[q]——
 * 同一问题在穷举/态矢量/Ising 导出上会给出不同能量语义，静默腐蚀
 * 「精确最优对照」的可信度。对角耦合本质是线性项：请并入
 * weights[t][a]，构造点直接拒绝。
 *
 * 顺序归一化：此前传入 q1 > q2 的调用方会得到一个被 computeEnergies
 * 的 q1<q2 过滤静默丢弃的耦合（编码-解码不对称）；归一化后任意
 * 传序都落同一键，bruteForce 手工构造的 lo·(m·n)+hi 查询保持一致。
 */
export function couplingKey(q1: number, q2: number, nqubits: number): number {
  if (q1 === q2) {
    throw new QuantumEngineError(
      `Diagonal coupling (q=${q1}) is not allowed: fold it into weights (a diagonal J is a linear term); ` +
        'couplings must connect two distinct qubits',
    );
  }
  const lo = Math.min(q1, q2);
  const hi = Math.max(q1, q2);
  return lo * nqubits + hi;
}

/**
 * 耦合键解码（couplingKey 的精确逆）：key = lo·nqubits + hi → {q1, q2}。
 * 此前同一两行整数解码在五处内联（computeEnergies / welfareOf /
 * toIsing ×2 / buildSubspaceModel 展平）——键布局的单点真相在此与
 * 编码侧相邻。Math.floor(key/nqubits) 与 key%nqubits 是精确整数运算，
 * 收敛不改任何下游浮点结果；三路径位同构对拍锚定见
 * tests/twin-convergence.test.ts。消费方均为构建期/逐调用路径
 * （computeEnergies 有按问题实例的记忆化），返回小对象与这些循环
 * 既有的 Map 条目解构分配同级。
 */
export function decodeCouplingKey(key: number, nqubits: number): { q1: number; q2: number } {
  return { q1: Math.floor(key / nqubits), q2: key % nqubits };
}

/** 解码基态 → 分配（assignment[t] = agent 索引；违约记 -1） */
/**
 * 基态 → 分配解码。跨语言双实现（Q5）：qpu/qiskit-export.ts 生成的
 * Python decode() 与本函数 + isValidAssignment 的 one-hot/不复用部分
 * 语义一致——生成物内嵌 SELF_CHECK 向量（此处为真值源），CI 双侧锚定。
 */
export function decodeAssignment(state: number, m: number, n: number): number[] {
  const assignment = new Array<number>(m).fill(-1);
  for (let t = 0; t < m; t++) {
    let chosen = -1;
    for (let a = 0; a < n; a++) {
      if (state & (1 << (t * n + a))) {
        if (chosen >= 0) {
          chosen = -1; // one-hot 违约
          break;
        }
        chosen = a;
      }
    }
    assignment[t] = chosen;
  }
  return assignment;
}

/** 分配是否合法：one-hot + 资格 + 容量 */
export function isValidAssignment(problem: AssignmentProblem, assignment: number[]): boolean {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  if (assignment.length !== m) return false;
  const used = new Set<number>();
  for (let t = 0; t < m; t++) {
    const a = assignment[t];
    if (a == null || !Number.isSafeInteger(a) || a < 0 || a >= n) return false;
    if (problem.ineligible[t]![a]!) return false;
    if (used.has(a)) return false;
    used.add(a);
  }
  return true;
}

/** 分配的福利（含耦合加成，不含罚项） */
export function welfareOf(problem: AssignmentProblem, assignment: number[]): number {
  validateAssignmentProblem(problem);
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = nQubitsOf(problem);
  let welfare = 0;
  for (let t = 0; t < m; t++) {
    const a = assignment[t];
    if (a != null && a >= 0) welfare += problem.weights[t]![a]!;
  }
  for (const [key, j] of problem.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    const t1 = Math.floor(q1 / n),
      a1 = q1 % n;
    const t2 = Math.floor(q2 / n),
      a2 = q2 % n;
    if (assignment[t1] === a1 && assignment[t2] === a2) welfare += j;
  }
  return welfare;
}

// ----------------------------------------------------------------------------
// 精确最优（分支定界穷举，作为量子解质量的诚实参照）
// ----------------------------------------------------------------------------

export interface BruteForceResult {
  assignment: number[];
  welfare: number;
  /** Exact binary64-coefficient welfare in units 2^-1074, null if infeasible. */
  exactWelfareUnits: string | null;
  validCount: number;
  ranking: number[];
  exactRankingUnits: string[];
  exponent2: -1074;
  searchWork: number;
}

/** Exhaustive hard-eligible injective reference, exact dyadic ranking.
 * Bounded work and top-K min-heap; an exhausted search never claims optimum.
 * Rounded displays are separate from exact candidate selection. */
export function bruteForceOptimum(
  problem: AssignmentProblem,
  limit = 10,
  maxWork = 20000000,
): BruteForceResult {
  validateAssignmentProblem(problem);
  if (
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > 1000000 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 20000000
  )
    throw new QuantumEngineError('Invalid brute force ranking/work budget');
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    nq = m * n;
  let work = 0;
  function charge(v = 1) {
    work += v;
    if (work > maxWork) throw new QuantumEngineError('Brute force exact reference work exhausted');
  }
  const empty = (): BruteForceResult => ({
    assignment: [],
    welfare: 0,
    exactWelfareUnits: null,
    validCount: 0,
    ranking: [],
    exactRankingUnits: [],
    exponent2: -1074,
    searchWork: work,
  });
  if (m > n) return empty();
  charge(nq + problem.couplings.size);
  const weights = problem.weights.map((row) => row.map(exactBinary64Units));
  const byLater = new Map<number, Map<number, bigint>>();
  for (const [key, v] of problem.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, nq);
    let row = byLater.get(q2);
    if (row === undefined) {
      row = new Map();
      byLater.set(q2, row);
    }
    row.set(q1, exactBinary64Units(v));
  }
  const assignment = new Array<number>(m).fill(-1),
    used = new Uint8Array(n),
    next = new Array<number>(m).fill(0),
    partial = new Array<bigint>(m + 1).fill(0n),
    heap: bigint[] = [];
  let best: bigint | null = null,
    bestAssignment: number[] = [],
    validCount = 0,
    t = 0;
  function addRank(value: bigint) {
    if (limit === 0) return;
    if (heap.length < limit) {
      heap.push(value);
      let i = heap.length - 1;
      while (i > 0) {
        const parent = Math.floor((i - 1) / 2);
        if (heap[parent]! <= heap[i]!) break;
        [heap[i], heap[parent]] = [heap[parent]!, heap[i]!];
        i = parent;
      }
    } else if (value > heap[0]!) {
      heap[0] = value;
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let child = 2 * i + 1;
        if (child + 1 < heap.length && heap[child + 1]! < heap[child]!) child++;
        if (heap[i]! <= heap[child]!) break;
        [heap[i], heap[child]] = [heap[child]!, heap[i]!];
        i = child;
      }
    }
  }
  while (t >= 0) {
    if (t === m) {
      charge();
      const v = partial[t]!;
      if (!Number.isSafeInteger(++validCount))
        throw new QuantumEngineError('Brute force feasible count exceeds safe integer range');
      if (best === null || v > best) {
        best = v;
        bestAssignment = [...assignment];
      }
      addRank(v);
      t--;
      if (t >= 0) {
        used[assignment[t]!] = 0;
        assignment[t] = -1;
      }
      continue;
    }
    let found = false;
    for (let a = next[t]!; a < n; a++) {
      charge();
      next[t] = a + 1;
      if (problem.ineligible[t]![a] || used[a] !== 0) continue;
      charge(t);
      let extra = weights[t]![a]!;
      const couplings = byLater.get(t * n + a);
      if (couplings !== undefined)
        for (let j = 0; j < t; j++) extra += couplings.get(j * n + assignment[j]!) ?? 0n;
      assignment[t] = a;
      used[a] = 1;
      partial[t + 1] = partial[t]! + extra;
      t++;
      if (t < m) next[t] = 0;
      found = true;
      break;
    }
    if (!found) {
      t--;
      if (t >= 0) {
        used[assignment[t]!] = 0;
        assignment[t] = -1;
      }
    }
  }
  if (best === null) return empty();
  const ranked = heap.sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
  function display(x: bigint) {
    const value = roundExactBinary64Units(x, 1n);
    if (value === null)
      throw new QuantumEngineError(
        'Exact brute force welfare exceeds finite binary64 display range',
      );
    return value;
  }
  return {
    assignment: bestAssignment,
    welfare: display(best),
    exactWelfareUnits: best.toString(),
    validCount,
    ranking: ranked.map(display),
    exactRankingUnits: ranked.map(String),
    exponent2: -1074,
    searchWork: work,
  };
}

// ----------------------------------------------------------------------------
// QAOA：变分量子-经典混合算法
// ----------------------------------------------------------------------------

/**
 * 构建 p 层 QAOA 电路并返回末态。
 * energies 需先归一化到 [0,1]（γ 的有效区间依赖量纲）。
 */
function runQaoaCircuit(
  angles: number[],
  layers: number,
  nqubits: number,
  energies: Float64Array,
  scratch?: QuantumStateVector,
): QuantumStateVector {
  // R13（P2 分配搅动）：坐标下降每次评估曾 new 一块 2×dim 的态矢量
  //（1090 次评估 × 512KB @15 qubit ≈ 560MB/s 的分配+清零噪音）。同一
  // 求解内维度不变，复用调用方传入的 scratch：setUniformSuperposition
  // 先覆写全部 re/im 再被读，数值轨迹与逐次新建逐位一致。
  const state = scratch?.dim === 1 << nqubits ? scratch : new QuantumStateVector(nqubits);
  state.setUniformSuperposition();
  for (let p = 0; p < layers; p++) {
    applyValidatedCostPhase(state, angles[p]!, energies);
    state.applyMixer(angles[layers + p]!);
  }
  return state;
}

function expectationOf(state: QuantumStateVector, energies: Float64Array): number {
  // expectationValueInto（01#18）：|ψ|² 逐位内联进累加，省一次 dim 维
  // Float64Array 分配；运算次序与 expectationValue 逐位一致（见其文档）
  return expectationValueInto(state, energies);
}

/** 坐标下降角度优化（共享实现：全空间/子空间两引擎的同一变分循环）。
 * cvarAlpha < 1 时变分目标换为 CVaR_α（最优 α 分位的能量期望），
 * 预排序跨全部评估复用；α ≥ 1 保持均值目标原路径（默认位级不变）。 */
function optimizeQaoaAngles(
  layers: number,
  nqubits: number,
  energies: Float64Array,
  restarts: number,
  rng: () => number,
  cvarAlpha = 1,
  descentOpts: DescentOptions = {},
  // R13（P2）：求解级态矢量 scratch——每次评估的电路在同一块寄存器上重建
  //（初态覆写全部元素，见 runQaoaCircuit 注记）
  stateScratch?: QuantumStateVector,
): { angles: number[]; expectation: number; evaluations: number } {
  if (cvarAlpha < 1) {
    // 目标闭包的 scratch 概率缓冲（01#18）：坐标下降每次评估物化一块
    // dim 维 Float64Array——同一求解内 energies/维度不变，一块缓冲反复
    // 覆写即可；逐位结果与逐次新建完全一致。R13：仅 CVaR 分支需要，
    // 均值分支不再为它付分配
    const scratch = new Float64Array(energies.length);
    const order = cvarOrder(energies);
    return optimizeAnglesByCoordinateDescent(
      (angles) =>
        cvarExpectationOrdered(
          runQaoaCircuit(angles, layers, nqubits, energies, stateScratch).probabilitiesInto(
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
        runQaoaCircuit(angles, layers, nqubits, energies, stateScratch),
        energies,
      ),
    layers,
    restarts,
    rng,
    descentOpts,
  );
}

/**
 * ma-QAOA 角度布局：[γ_1..γ_p, β_{p,q}（层主序 × 量子比特）]。
 * 全部 β_{p,·} 取 layer 角 β_p 时，multi 电路与 layer 电路产生
 * 逐位相同的态（applyMixerAngles 与 applyMixer 同循环序同运算）。
 * 展开构造单源于 solver-common.expandLayerAnglesToMulti（两引擎同一
 * 构造，位同构对拍见 tests/twin-convergence.test.ts）。
 */

function runQaoaCircuitMulti(
  angles: number[],
  layers: number,
  nqubits: number,
  energies: Float64Array,
  scratch?: QuantumStateVector,
): QuantumStateVector {
  // R13（P2）：同 runQaoaCircuit 的求解级 scratch 复用（位级同一论证同上）
  const state = scratch?.dim === 1 << nqubits ? scratch : new QuantumStateVector(nqubits);
  state.setUniformSuperposition();
  const betas: number[] = new Array<number>(nqubits);
  for (let p = 0; p < layers; p++) {
    applyValidatedCostPhase(state, angles[p]!, energies);
    for (let q = 0; q < nqubits; q++) betas[q] = angles[layers + p * nqubits + q]!;
    state.applyMixerAngles(betas);
  }
  return state;
}

/**
 * ma-QAOA 精修：以 layer 最优角的展开为种子做种子化坐标下降。
 * 支配性 = 两个事实的复合：展开种子的评估值与 layer 最优逐位相同 +
 * 坐标下降只接受严格改进 ⇒ 返回的变分值 ≤ layer 最优（同目标函数）。
 */
function refineQaoaAnglesMulti(
  layers: number,
  nqubits: number,
  energies: Float64Array,
  restarts: number,
  rng: () => number,
  cvarAlpha: number,
  layerAngles: number[],
  layerEvaluations: number,
  layerExpectation: number,
  descentOpts: DescentOptions = {},
  // R13（P2）：求解级态矢量 scratch（同 optimizeQaoaAngles）
  stateScratch?: QuantumStateVector,
): { angles: number[]; expectation: number; evaluations: number } {
  const seed = expandLayerAnglesToMulti(layerAngles, layers, nqubits);
  const remaining = remainingDescentOptions(descentOpts, layerEvaluations);
  if (!remaining)
    return { angles: seed, expectation: layerExpectation, evaluations: layerEvaluations };
  const angleCount = layers + layers * nqubits;
  const bounds: number[] = Array.from({ length: angleCount }, (_, i) =>
    i < layers ? GAMMA_BOUND : BETA_BOUND,
  );
  const evaluate =
    cvarAlpha < 1
      ? (() => {
          // scratch 复用同 optimizeQaoaAngles（01#18）：ma-QAOA 的角度维数更大，
          // 评估次数只多不少，分配噪音收益更显著。R13：仅 CVaR 分支需要
          const scratch = new Float64Array(energies.length);
          const order = cvarOrder(energies); // 预排序跨全部评估复用
          return (angles: number[]): number =>
            cvarExpectationOrdered(
              runQaoaCircuitMulti(
                angles,
                layers,
                nqubits,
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
            runQaoaCircuitMulti(angles, layers, nqubits, energies, stateScratch),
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

// ----------------------------------------------------------------------------
// 量子退火：绝热演化的 Trotter 化薛定谔模拟
// ----------------------------------------------------------------------------

/**
 * 一阶 Trotter 化绝热演化：局部算符分裂误差为 O(dt²)，但
 * 累积全路径误差（含右端点时间离散）一般为 O(1/steps)。
 * 可选 maxTrotterOperatorError 使用实际归一化谱与交换子范数
 * 进行预算门控；它只认证理想算符离散误差，不认证浮点误差或基态制备。
 * 缺省仍采用经基准校准的步数，不把范数保持当作收敛证明。
 */
function runAnnealingCircuit(
  tau: number,
  steps: number,
  nqubits: number,
  energies: Float64Array,
  abortSignal?: AbortSignal,
): QuantumStateVector {
  const state = new QuantumStateVector(nqubits);
  state.setTransverseGroundState(); // H_X 基态 |−⟩^{⊗n}
  const dt = tau / steps;
  for (let t = 1; t <= steps; t++) {
    // 逐步协作点（08#19）：布尔读取代价远低于两步幺正演化，退火是
    // 求解器里最长的同步循环——外部中止请求在此可预期地被观察到
    throwIfAborted(abortSignal);
    const s = t / steps; // 绝热调度 s: 0 → 1
    state.applyMixer((1 - s) * dt); // e^{-i(1-s)dt ΣX}（X_j 对易，精确）
    applyValidatedCostPhase(state, s * dt, energies); // e^{-i s dt C}（对角，精确）
  }
  return state;
}

// ----------------------------------------------------------------------------
// 测量坍缩：从末态概率分布提取调度决策
// ----------------------------------------------------------------------------

function selectSolution(
  problem: AssignmentProblem,
  energiesInfo: ProblemEnergies,
  probs: Float64Array,
  mode: CollapseMode,
  shots: number,
  rng: () => number,
  topK: number,
): {
  assignment: number[];
  probability: number;
  repaired: boolean;
  validMass: number;
  totalMass: number;
  candidates: QuantumCandidate[];
} {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;

  // 合法基态集合、概率质量与最大概率合法基态（坍缩参照）。
  // validity 为全维度掩码（不限于 p>0 的态）：shots-best 的采样可能落到
  // 零概率基态（r=0 且前导累计为 0 的角落），掩码必须与原逐次
  // isValidAssignment(decode(k)) 谓词对所有 k 逐点等价，否则该角落
  // 的接受判定会分叉。mask[k] 存的就是原谓词的布尔值——严格等价。
  //
  // R13（P2 分配搅动）：此前的等价实现是「每基态 decodeAssignment 分配
  // 一个 Array(m) + isValidAssignment 分配一个 Set」——dim=2^20 的坍缩
  // 扫描一次分配 2M 个小对象。改为位级内联：单块 bit 掩码/used 标志
  // 复用，逐点等价论证——
  // - decodeAssignment 对任务 t 产出 -1 ⟺ 该行选中比特数 ≠ 1（0 或 ≥2，
  //   原实现遇第二比特 break 置 -1）；isValidAssignment 对 -1 判非法
  //   ⟺ 内联的 count !== 1 判非法；
  // - 行内恰一比特时两者得到同一 agent 索引 a，随后按同序检查
  //   ineligible[t][a] 与「a 是否已被先前任务占用」（Set.has ⟺ 标志位）；
  // - 全部检查为纯谓词，求值序不影响布尔结果。
  let validMass = 0;
  let totalMass = 0;
  let bestValidProb = 0;
  const validStates: number[] = [];
  const validity = new Uint8Array(probs.length);
  const bitMask = new Int32Array(m * n);
  for (let q = 0; q < m * n; q++) bitMask[q] = 1 << q;
  const usedMask = new Uint8Array(n);
  for (let k = 0; k < probs.length; k++) {
    const p = probs[k]!;
    if (!Number.isFinite(p) || p < 0)
      throw new QuantumEngineError('Invalid Born probability weight');
    totalMass += p;
    if (p <= 0) continue;
    usedMask.fill(0);
    let ok = true;
    for (let t = 0; t < m; t++) {
      const row = t * n;
      let chosen = -1;
      for (let a = 0; a < n; a++) {
        if (k & bitMask[row + a]!) {
          if (chosen >= 0) {
            chosen = -1; // one-hot 违约（第二比特）
            break;
          }
          chosen = a;
        }
      }
      if (chosen < 0 || problem.ineligible[t]![chosen]! || usedMask[chosen]) {
        ok = false;
        break;
      }
      usedMask[chosen] = 1;
    }
    if (ok) {
      validity[k] = 1;
      validMass += p;
      validStates.push(k);
      if (p > bestValidProb) bestValidProb = p;
    }
  }
  assertUnitStateProbabilityMass(totalMass);
  validMass /= totalMass;
  // 零概率基态的谓词值延迟补齐（仅当采样真正落到其上才需要）：
  // 由 validityMask 闭包按需解码——热路径 p>0 部分已就绪，角落语义等价
  const isValid = (k: number): boolean => {
    if (validity[k] !== 0) return true;
    if (probs[k]! > 0) return false; // p>0 且掩码未置位 → 已判非法
    return isValidAssignment(problem, decodeAssignment(k, m, n));
  };

  let chosenState = -1;
  let repaired = false;

  if (mode === 'born') {
    // 合法质量护栏（08#18）：病态电路（罚参数失效）下合法质量近零，
    // 单次 Born 采样几乎必然采到非法态、随即被改写成「采样→修复」的
    // 伪 Born——随机性只是伪装。显式放弃采样、落入下方 argmax-valid
    // 兜底（确定性、可解释），漂移进日志而非静默。
    if (validMass < BORN_VALID_MASS_FLOOR) {
      logWarn(
        'QuantumOptimizer',
        `born collapse: valid mass ${validMass.toExponential(3)} below floor ` +
          `${BORN_VALID_MASS_FLOOR} — falling back to argmax-valid`,
      );
    } else {
      // 真随机坍缩：按 |ψ|² 采一次样（Born 规则的忠实实现）
      chosenState = sampleIndexByProbabilities(probs, rng);
    }
  } else if (mode === 'shots-best' && validStates.length > 0) {
    // 多次测量取最优：采样 shots 次在其中选能量最低的合法结果。
    // 有效性判定走掩码闭包：常规（p>0）情形 O(1) 字节读取，
    // 不再对每个采样做 O(m·n) 解码+校验
    chosenState = sampleBestIndexByShots(
      probs,
      shots,
      rng,
      (k) => energiesInfo.exactPrimitiveCentered?.rank[k] ?? energiesInfo.energies[k]!,
      isValid,
    );
  }

  // argmax-valid 兜底（也是 shots-best 全部采到非法解时的回退）：
  // 在末态分布上取概率最大的合法分配——仍是 Born 分布的读取
  if (chosenState < 0) {
    let bestProb = -1;
    for (const k of validStates) {
      if (probs[k]! > bestProb) {
        bestProb = probs[k]!;
        chosenState = k;
      }
    }
  }

  // 极端情形（罚参数失效导致合法质量≈0）：修复采样结果
  let assignment: number[];
  if (chosenState >= 0) {
    assignment = decodeAssignment(chosenState, m, n);
    if (!isValidAssignment(problem, assignment)) {
      assignment = repairAssignment(problem, assignment);
      repaired = true;
      chosenState = -1;
    }
  } else {
    assignment = repairAssignment(problem, new Array<number>(m).fill(-1));
    repaired = true;
  }

  // 概率与报告的分配同源（「指标与决策同源」口径）：修复路径此前上报
  // bestValidProb——那是**另一个**（概率最大的合法）分配的 Born 概率，
  // 与 QuantumSolution.probability 的字段契约「所选分配的 Born 概率」
  // 相违。修复分配若完整（每任务有 agent），它本身就是合法基态，按其
  // 真实 Born 概率上报；不可行残缺分配（存在 -1）无对应基态，如实报 0。
  // nqubits ≤ FULLSPACE_QUBIT_LIMIT(30) 由 computeEnergies 前置保证，
  // 1 << q 无 int32 回绕。
  let probability: number;
  if (chosenState >= 0) {
    probability = probs[chosenState]!;
  } else if (repaired && assignment.every((a) => a >= 0)) {
    let repairedState = 0;
    for (let t = 0; t < m; t++) repairedState |= 1 << (t * n + assignment[t]!);
    probability = probs[repairedState]!;
  } else if (repaired) {
    probability = 0;
  } else {
    probability = bestValidProb;
  }

  // top-K 候选（按 Born 概率降序；线性选择与全量稳定排序逐项相同——
  // 见 solver-common.topKByProbabilityDesc 的等价性说明）。
  // index 是 validStates 的**位置**而非基态（probabilityAt 经 validStates
  // 间接寻址）：概率与解码/能量必须读同一个基态对象——R1 单源化时此处
  // 曾直接 decode(index)，把合法基态的概率安到了无关低位基态的分配上
  //（候选表出现 [-1,-1] 等非法分配，能量也不再等于 -welfare）。
  const candidates: QuantumCandidate[] = topKByProbabilityDesc(
    validStates.length,
    (i) => probs[validStates[i]!]!,
    topK,
  ).map(({ index, probability }) => {
    const k = validStates[index]!;
    const a = decodeAssignment(k, m, n);
    return {
      assignment: a,
      welfare:
        energiesInfo.exactPrimitiveCentered === undefined
          ? welfareOf(problem, a)
          : -energiesInfo.energies[k]!,
      energy: energiesInfo.energies[k]!,
      probability: probability / totalMass,
    };
  });

  return {
    assignment,
    probability: probability / totalMass,
    repaired,
    validMass,
    totalMass,
    candidates,
  };
}

/**
 * 贪心填充：按任务序为每个未分配（< 0）的任务选择权重最高且未被占用
 * 的合格 agent（并列取先到——严格大于才替换），原地写入 assignment 并
 * 登记 used。全空间 repairAssignment 的兜底阶段与 classical-baselines
 * 的 greedyStart（局部搜索初始解）此前各持一份逐语句相同的循环，收敛
 * 于此；对全 -1 输入即纯贪心初始解，位同构对拍锚定见
 * tests/twin-convergence.test.ts。
 */
export function greedyAssignRemaining(
  problem: AssignmentProblem,
  assignment: number[],
  used: Set<number>,
): void {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  for (let t = 0; t < m; t++) {
    if (assignment[t]! >= 0) continue;
    let best = -1;
    let bestW = -Infinity;
    for (let a = 0; a < n; a++) {
      if (problem.ineligible[t]![a]! || used.has(a)) continue;
      if (problem.weights[t]![a]! > bestW) {
        bestW = problem.weights[t]![a]!;
        best = a;
      }
    }
    if (best >= 0) {
      assignment[t] = best;
      used.add(best);
    }
  }
}

/** 非法分配修复：违约任务贪心转给剩余最优合法 agent */
function repairAssignment(problem: AssignmentProblem, assignment: number[]): number[] {
  const m = problem.taskIds.length;
  const used = new Set<number>();
  const repaired = new Array<number>(m).fill(-1);
  for (let t = 0; t < m; t++) {
    const a = assignment[t];
    if (a != null && a >= 0 && !problem.ineligible[t]![a]! && !used.has(a)) {
      repaired[t] = a;
      used.add(a);
    }
  }
  greedyAssignRemaining(problem, repaired, used);
  return repaired;
}

// ----------------------------------------------------------------------------
// 求解入口
// ----------------------------------------------------------------------------

/** 能量谱归一化到 [0, scale]（供对角相位演化；scale=1 即归一化到 [0,1]） */
function normalizedEnergies(info: ProblemEnergies, scale = 1): Float64Array {
  if (info.exactPrimitiveCentered !== undefined)
    return Float64Array.from(info.exactPrimitiveCentered.normalized, (v) => v * scale);
  return normalizedEnergiesOf(info.energies, info.min, info.max, scale);
}
function resolveFullspaceEnergies(problem: AssignmentProblem, options: QuantumSolverOptions) {
  const mode: unknown = options.fullspaceObjectivePrecision ?? 'legacy-binary64';
  if (mode === 'legacy-binary64') return trustedEnergyEntry(problem, options.objectiveModel).info;
  if (mode !== 'exact-primitive-centered')
    throw new QuantumEngineError('Invalid fullspace objective precision');
  return computeExactPrimitiveCenteredEnergies(
    problem,
    options.objectiveModel,
    options.maxExactFullspaceCostWork,
  );
}
function restoreFullspaceExpectation(info: ProblemEnergies, mean: number, scale: number) {
  const e = info.exactPrimitiveCentered;
  if (e === undefined) return denormalizeExpectation(mean, scale, info.min, info.max);
  if (e.minimum === e.maximum) return info.min;
  const denom = exactBinary64Units(scale);
  if (denom <= 0n) throw new QuantumEngineError('Invalid exact primitive phase scale');
  const value = roundExactBinary64Units(
    e.minimum * denom + exactBinary64Units(mean) * (e.maximum - e.minimum),
    denom,
  );
  if (value === null) throw new QuantumEngineError('Exact primitive expectation display overflow');
  return value;
}
function primitiveEvidence(
  problem: AssignmentProblem,
  info: ProblemEnergies,
  selection: ReturnType<typeof selectSolution>,
  phaseEnergies: Float64Array,
  protocol:
    | { engine: 'qaoa'; angleMode: 'layer' | 'multi'; layers: number; angles: readonly number[] }
    | { engine: 'annealing'; tau: number; steps: number; scale: number },
): ExactPrimitiveObjectiveEvidence | undefined {
  const e = info.exactPrimitiveCentered;
  if (e === undefined) return undefined;
  let selected: bigint | null = null;
  if (isValidAssignment(problem, selection.assignment)) {
    let state = 0;
    for (let t = 0; t < selection.assignment.length; t++)
      state |= 1 << (t * problem.agentIds.length + selection.assignment[t]!);
    selected = e.energyUnits[state]!;
  }
  const level = new Float64Array(info.dim);
  let maxRank = 0,
    collisions = 0;
  for (let k = 0; k < info.dim; k++) {
    const rank = e.rank[k]!;
    level[rank] = phaseEnergies[k]!;
    maxRank = Math.max(maxRank, rank);
  }
  for (let k = 1; k <= maxRank; k++) if (level[k] === level[k - 1]) collisions++;
  return {
    model: 'exact-primitive-centered',
    simulatorCircuitDigest: exactPrimitiveSimulatorCircuitDigest(e.digest, protocol),
    ...(protocol.engine === 'qaoa' ? { simulatorAngleMode: protocol.angleMode } : {}),
    phaseScale: protocol.engine === 'qaoa' ? 1 : protocol.scale,
    spectrumDigest: e.digest,
    sourceProblemDigest: e.sourceProblemDigest,
    minimumEnergyUnits: e.minimum.toString(),
    maximumEnergyUnits: e.maximum.toString(),
    selectedEnergyUnits: selected?.toString() ?? null,
    bestHardFeasibleEnergyUnits: e.bestHardFeasible?.toString() ?? null,
    hardFeasibleStates: e.hardFeasibleStates,
    exponent2: -1074,
    phaseResolutionCollisions: collisions,
    selectedUnrepairedBasisState: selected !== null && !selection.repaired,
    hardwareCircuitExportCertified: false,
  };
}

export function exactPrimitiveSimulatorCircuitDigest(
  spectrumDigest: string,
  protocol:
    | { engine: 'qaoa'; angleMode: 'layer' | 'multi'; layers: number; angles: readonly number[] }
    | { engine: 'annealing'; tau: number; steps: number; scale: number },
): string {
  const view = new DataView(new ArrayBuffer(8));
  const hex = (v: number) => {
    view.setFloat64(0, v);
    return view.getBigUint64(0).toString(16);
  };
  const identity =
    protocol.engine === 'qaoa'
      ? {
          engine: protocol.engine,
          angleMode: protocol.angleMode,
          layers: protocol.layers,
          angles: protocol.angles.map(hex),
        }
      : {
          engine: protocol.engine,
          tau: hex(protocol.tau),
          steps: protocol.steps,
          scale: hex(protocol.scale),
        };
  return createHash('sha256').update(JSON.stringify({ spectrumDigest, identity })).digest('hex');
}

/** Exact source identity of the full-space energy and hard interpretation.
 * Coupling insertion order is included because binary64 summation follows it.
 * Float bit patterns are preserved, including signed zero. */
export function assignmentObjectiveDigest(
  problem: AssignmentProblem,
  objectiveModel: FullspaceObjectiveModel,
): string {
  validateAssignmentProblem(problem);
  const declared: unknown = objectiveModel;
  if (declared !== 'legacy-filtered' && declared !== 'hardware-qubo')
    throw new QuantumEngineError('Unknown fullspace objective model');
  const view = new DataView(new ArrayBuffer(8));
  function hex(v: number) {
    view.setFloat64(0, v);
    return view.getBigUint64(0).toString(16);
  }
  return createHash('sha256')
    .update(
      JSON.stringify({
        version: 'fullspace-assignment-v1',
        objectiveModel,
        tasks: problem.taskIds,
        agents: problem.agentIds,
        weights: problem.weights.map((row) => row.map(hex)),
        ineligible: problem.ineligible,
        couplings: [...problem.couplings].map(([k, v]) => [k, hex(v)]),
        oneHot: hex(problem.penaltyOneHot),
        capacity: hex(problem.penaltyCapacity),
      }),
    )
    .digest('hex');
}

/** Bind the logical full-space circuit layout and exact parameter bit patterns. */
export function qaoaCircuitDigest(
  provenance: Omit<QaoaCircuitProvenance, 'circuitDigest'>,
  angles: readonly number[],
): string {
  const view = new DataView(new ArrayBuffer(8));
  function hex(v: number) {
    if (!Number.isFinite(v)) throw new QuantumEngineError('Nonfinite QAOA circuit parameter');
    view.setFloat64(0, v);
    return view.getBigUint64(0).toString(16);
  }
  return createHash('sha256')
    .update(
      JSON.stringify({
        version: 'fullspace-qaoa-circuit-v1',
        problemDigest: provenance.problemDigest,
        objectiveModel: provenance.objectiveModel,
        angleMode: provenance.angleMode,
        layers: provenance.layers,
        nqubits: provenance.nqubits,
        normalizationSpan: hex(provenance.normalizationSpan),
        angles: angles.map(hex),
      }),
    )
    .digest('hex');
}
/** 由坍缩选择组装量子解（QAOA 与退火路径的公共收尾） */
function assembleSolution(
  engine: QuantumEngineKind,
  problem: AssignmentProblem,
  selection: ReturnType<typeof selectSolution>,
  extras: {
    objectiveModel: FullspaceObjectiveModel;
    circuitProvenance?: QaoaCircuitProvenance;
    exactPrimitiveObjectiveEvidence?: ExactPrimitiveObjectiveEvidence;
    expectation: number;
    layers: number;
    angles: number[] | null;
    evaluations: number;
    optimizationBudget?: OptimizationBudgetReport;
    annealTrotterEvidence?: AnnealingTrotterCertificate;
  },
): QuantumSolution {
  const selected = extras.exactPrimitiveObjectiveEvidence?.selectedEnergyUnits;
  const exactWelfare =
    selected === undefined || selected === null
      ? null
      : roundExactBinary64Units(-BigInt(selected), 1n);
  const welfare = exactWelfare ?? welfareOf(problem, selection.assignment);
  const isValid = isValidAssignment(problem, selection.assignment);
  return {
    engine,
    objectiveModel: extras.objectiveModel,
    ...(extras.circuitProvenance ? { circuitProvenance: extras.circuitProvenance } : {}),
    ...(extras.exactPrimitiveObjectiveEvidence === undefined
      ? {}
      : { exactPrimitiveObjectiveEvidence: extras.exactPrimitiveObjectiveEvidence }),
    assignment: selection.assignment,
    welfare,
    energy: isValid ? -welfare : -welfare + problem.penaltyOneHot, // 近似能量（报告用）
    probability: selection.probability,
    validMass: selection.validMass,
    observedStateNormSquared: selection.totalMass,
    expectation: extras.expectation,
    layers: extras.layers,
    angles: extras.angles,
    evaluations: extras.evaluations,
    ...(extras.optimizationBudget ? { optimizationBudget: extras.optimizationBudget } : {}),
    ...(extras.annealTrotterEvidence === undefined
      ? {}
      : { annealTrotterEvidence: extras.annealTrotterEvidence }),
    repaired: selection.repaired,
    candidates: selection.candidates,
  };
}

/**
 * 全空间 QAOA 求解：layer 角度坐标下降（multi 模式再以最优角展开为种子
 * 精修）→ 末态测量坍缩。@see QuantumSolverOptions 的逐项语义。
 */
export function qaoaSolve(
  problem: AssignmentProblem,
  options: QuantumSolverOptions = {},
): QuantumSolution {
  const resolved = resolveCommonSolverOptions(options, 'argmax-valid');
  const { layers, shots, restarts, select, seed, topK, cvarAlpha, angleMode } = resolved;
  const rng = mulberry32(seed);
  const descentOpts = resolveQaoaDescentOptions(options, resolved);

  const energiesInfo = resolveFullspaceEnergies(problem, options);
  const normalized = normalizedEnergies(energiesInfo);

  // R13（P2）：整求解一块态矢量 scratch，layer/multi 变分与末态重建共用
  //（末态读出 probabilities/expectation 均同步完成，不跨求解存活）
  const stateScratch = new QuantumStateVector(energiesInfo.nqubits);
  // layer 基线先行；multi 模式以基线最优角的展开为种子精修
  //（支配性：种子在 multi 电路下的态与基线逐位相同 + 坐标下降单调不劣）
  const layer = optimizeQaoaAngles(
    layers,
    energiesInfo.nqubits,
    normalized,
    restarts,
    rng,
    cvarAlpha,
    descentOpts,
    stateScratch,
  );
  const { angles, evaluations } =
    angleMode === 'multi'
      ? refineQaoaAnglesMulti(
          layers,
          energiesInfo.nqubits,
          normalized,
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
      ? runQaoaCircuitMulti(angles, layers, energiesInfo.nqubits, normalized, stateScratch)
      : runQaoaCircuit(angles, layers, energiesInfo.nqubits, normalized, stateScratch);
  const probs = finalState.probabilities();

  const selection = selectSolution(problem, energiesInfo, probs, select, shots, rng, topK);

  // 报告口径恒为真实 ⟨E⟩：CVaR/ma 只改变"选哪组角度"，不改变末态的
  // 物理读数（优化器返回值可能是 CVaR 或不再对应末态，一律以末态重算；
  // layer+均值模式保持优化器返回值——与历史逐位一致）
  const meanExpectation =
    cvarAlpha < 1 || angleMode === 'multi'
      ? expectationOf(finalState, normalized)
      : layer.expectation;

  const optimizationBudget = reportOptimizationBudget(descentOpts, layer.evaluations, evaluations);
  const provenance = {
    problemDigest: assignmentObjectiveDigest(problem, energiesInfo.objectiveModel),
    objectiveModel: energiesInfo.objectiveModel,
    angleMode,
    layers,
    nqubits: energiesInfo.nqubits,
    normalizationSpan: energiesInfo.max - energiesInfo.min,
  };
  const evidence = primitiveEvidence(problem, energiesInfo, selection, normalized, {
    engine: 'qaoa',
    angleMode,
    layers,
    angles,
  });
  return assembleSolution('qaoa', problem, selection, {
    objectiveModel: energiesInfo.objectiveModel,
    ...(evidence === undefined
      ? {
          circuitProvenance: {
            ...provenance,
            circuitDigest: qaoaCircuitDigest(provenance, angles),
          },
        }
      : { exactPrimitiveObjectiveEvidence: evidence }),
    expectation: restoreFullspaceExpectation(
      energiesInfo,
      meanExpectation / selection.totalMass,
      1,
    ),
    layers,
    angles,
    evaluations,
    ...(optimizationBudget ? { optimizationBudget } : {}),
  });
}

/**
 * 全空间绝热退火求解：|−⟩^{⊗nq} 初态的 Trotter 化薛定谔演化
 * （H(s) = (1−s)ΣX + sC）→ 测量坍缩。
 */
export function annealSolve(
  problem: AssignmentProblem,
  options: QuantumSolverOptions = {},
): QuantumSolution {
  const tau = options.anneal?.tau ?? FULLSPACE_ANNEAL_TAU;
  const steps = options.anneal?.steps ?? FULLSPACE_ANNEAL_STEPS;
  validateAnnealOptions(tau, steps);
  const { shots, select, seed, topK, signal } = resolveCommonSolverOptions(options, 'argmax-valid');
  throwIfAborted(signal);
  const rng = mulberry32(seed);

  const energiesInfo = resolveFullspaceEnergies(problem, options);
  // 代价能量尺度取横场谱宽（≈2·nqubits）同量级：与 ΣX 公平竞争，
  // 过小则合法/非法态近乎简并（实测会把质量散在非法子空间上）
  const scale = 2 * energiesInfo.nqubits;
  if (!Number.isFinite((tau / steps) * scale))
    throw new QuantumEngineError('Annealing phase range overflow');
  const normalized = normalizedEnergies(energiesInfo, scale);
  const targetOperatorError = options.anneal?.maxTrotterOperatorError;
  const trotter =
    targetOperatorError === undefined
      ? undefined
      : certifyFullspaceAnnealingTrotter(energiesInfo.nqubits, normalized, {
          tau,
          steps,
          targetOperatorError,
          ...(options.anneal?.maxTrotterCertificateWork === undefined
            ? {}
            : { maxWork: options.anneal.maxTrotterCertificateWork }),
        });
  if (trotter !== undefined && !trotter.meetsOperatorErrorBudget)
    throw new QuantumEngineError(
      `Annealing Trotter operator budget not met; sufficient steps ${trotter.minimumSufficientStepsFromMonotoneEnvelope}`,
    );

  const finalState = runAnnealingCircuit(tau, steps, energiesInfo.nqubits, normalized, signal);
  const probs = finalState.probabilities();
  const selection = selectSolution(problem, energiesInfo, probs, select, shots, rng, topK);

  // expectationValueInto 与逐位手写循环（probs[k]·normalized[k] 累加）运算
  // 次序逐位一致：|ψ|² 内联展开为 re²+im² 后同基态序乘加
  const expectation = expectationOf(finalState, normalized);
  // normalized = ((E-min)/span)·scale：还原原始能量经 denormalizeExpectation
  // 单一实现（与 QAOA/子空间路径共享同一逆变换）
  const rawExpectation = restoreFullspaceExpectation(
    energiesInfo,
    expectation / selection.totalMass,
    scale,
  );
  const evidence = primitiveEvidence(problem, energiesInfo, selection, normalized, {
    engine: 'annealing',
    tau,
    steps,
    scale,
  });

  return assembleSolution('annealing', problem, selection, {
    objectiveModel: energiesInfo.objectiveModel,
    ...(evidence === undefined ? {} : { exactPrimitiveObjectiveEvidence: evidence }),
    expectation: rawExpectation,
    layers: steps,
    angles: null,
    evaluations: 1,
    ...(trotter === undefined ? {} : { annealTrotterEvidence: trotter }),
  });
}

// ----------------------------------------------------------------------------
// QPU 导出：QUBO / Ising 系数（可直接交给真实量子硬件）
// ----------------------------------------------------------------------------

export interface IsingModel {
  /** 外场 h_i（z 基） */
  h: number[];
  /** 耦合 J_{ij}（i < j） */
  J: Map<number, number>;
  /** 常数偏移（能量 = Σh_i z_i + ΣJ_ij z_i z_j + offset, z ∈ {±1}） */
  offset: number;
  nqubits: number;
}

/** Canonical binary polynomial before Ising lowering. Pair keys use couplingKey. */
export interface AssignmentQubo {
  readonly linear: readonly number[];
  readonly quadratic: ReadonlyMap<number, number>;
  readonly offset: number;
  readonly nVariables: number;
}

/**
 * Expose the actual soft-penalty QUBO used by Ising export. This objective
 * is not a hard-feasibility assignment model: finite penalties may admit
 * a lower-energy infeasible bitstring.
 */
export function toAssignmentQubo(problem: AssignmentProblem): AssignmentQubo {
  validateAssignmentProblem(problem);
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = nQubitsOf(problem);

  // QUBO：E = Σ c_q x_q + Σ Q_{q1q2} x_q1 x_q2 + const
  const c = new Array<number>(nqubits).fill(0);
  const Q = new Map<number, number>();
  const addQ = (q1: number, q2: number, v: number) => {
    if (q1 > q2) [q1, q2] = [q2, q1];
    if (q1 === q2) {
      c[q1]! += v;
      return;
    }
    const key = q1 * nqubits + q2;
    Q.set(key, (Q.get(key) ?? 0) + v);
  };
  let offset = 0;

  // 线性：福利（负号进能量）+ one-hot 线性部分 −λ·x
  // (Σx−1)² = 2·C(c,2) − c + 1：每任务常数 +λ，每比特线性 −λ，对内 +2λ
  for (let t = 0; t < m; t++) {
    offset += problem.penaltyOneHot;
    for (let a = 0; a < n; a++) {
      const q = t * n + a;
      c[q]! += -problem.weights[t]![a]!;
      c[q]! += -problem.penaltyOneHot;
      // 资格掩码必须显式进入导出能量：不合法格子的能量罚 ≥ 2λ，
      // 否则真 QPU 会在"高权重但无资格"的格子上集中采样，废样本率飙升
      if (problem.ineligible[t]![a]!) {
        c[q]! += eligibilityPenaltyOf(problem);
      }
    }
  }
  // one-hot 二次部分：同任务对 +2λ
  for (let t = 0; t < m; t++) {
    for (let a1 = 0; a1 < n; a1++) {
      for (let a2 = a1 + 1; a2 < n; a2++) {
        addQ(t * n + a1, t * n + a2, 2 * problem.penaltyOneHot);
      }
    }
  }
  // 容量：同 agent 跨任务对 +λcap
  for (let a = 0; a < n; a++) {
    for (let t1 = 0; t1 < m; t1++) {
      for (let t2 = t1 + 1; t2 < m; t2++) {
        addQ(t1 * n + a, t2 * n + a, problem.penaltyCapacity);
      }
    }
  }
  // 纠缠耦合：福利加成 J → 能量 -J
  for (const [key, j] of problem.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    addQ(q1, q2, -j);
  }

  if (!Number.isFinite(offset) || !c.every(Number.isFinite))
    throw new QuantumEngineError('Assignment QUBO coefficients exceed finite range');
  for (const value of Q.values())
    if (!Number.isFinite(value))
      throw new QuantumEngineError('Assignment QUBO coefficients exceed finite range');
  return { linear: c, quadratic: Q, offset, nVariables: nqubits };
}

/**
 * Export the same assignment QUBO as Ising. Coefficient order is unchanged,
 * so floating-point summation and existing hardware encoding remain stable.
 */
export function toIsing(problem: AssignmentProblem): IsingModel {
  const { linear: c, quadratic: Q, offset, nVariables: nqubits } = toAssignmentQubo(problem);
  // x = (1 - z)/2 → Ising：h_i = -(c_i/2 + Σ_j Q_ij/4)，J_ij = Q_ij/4，offset += Σc_i/2 + ΣQ_ij/4
  const h = new Array<number>(nqubits).fill(0);
  const J = new Map<number, number>();
  let isingOffset = offset;
  for (let q = 0; q < nqubits; q++) {
    h[q] = -c[q]! / 2;
    isingOffset += c[q]! / 2;
  }
  for (const [key, v] of Q) {
    const { q1, q2 } = decodeCouplingKey(key, nqubits);
    J.set(key, v / 4);
    h[q1]! -= v / 4;
    h[q2]! -= v / 4;
    isingOffset += v / 4;
  }
  if (!Number.isFinite(isingOffset) || !h.every(Number.isFinite))
    throw new QuantumEngineError('Assignment Ising coefficients exceed finite range');
  for (const value of J.values())
    if (!Number.isFinite(value))
      throw new QuantumEngineError('Assignment Ising coefficients exceed finite range');
  return { h, J, offset: isingOffset, nqubits };
}
