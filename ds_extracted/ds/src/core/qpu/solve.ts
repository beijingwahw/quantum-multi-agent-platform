/**
 * solve —— QPU 采样 → 调度分配的桥接层
 *
 * 真实量子硬件有噪声与读出误差：任何 QPU 采样结果在进入调度器之前
 * 必须过三道闸门：
 *   1. 合法性校验（one-hot / 容量 / 资格）——非法样本**直接丢弃**并计入
 *      invalidSamples（不做修复：修复产物不是测量结果）；
 *   2. 福利聚合排名——合法样本按福利（并列取出现次数）选出最优分配，
 *      后端上报的 energies 仅随样本记录、**不参与校验**（刻意的信任
 *      姿态：对后端数值的不信任由下一道闸门兜底）；
 *   3. 本地精确最优对照（子空间枚举在 ≤2²¹ 维时给出精确最优，
 *      QPU 解的 optimalityRatio 因此是可验证的观测量——采样值或解码
 *      的退化在这里暴露，而不是被静默接受）。
 */

import type { AssignmentProblem } from '../quantum-optimizer.js';
import { toIsing, isValidAssignment, assignmentObjectiveDigest } from '../quantum-optimizer.js';
import { buildSubspaceModel } from '../subspace-optimizer.js';
import type { QuantumBackend, QpuSolveOptions, QpuExecutionOrigin } from './quantum-backend.js';
import { LocalQuantumBackend, DEFAULT_NUM_READS_LOCAL_EXACT } from './quantum-backend.js';
import { decideExecutionTier } from './execution-tier.js';
import type { ExecutionTierDecision } from './execution-tier.js';
import { BackendError, FtqcDeferredError } from '../../utils/errors.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
import {
  exactQpuWelfareModel,
  roundedQpuWelfare,
  exactQpuRatio,
  compareExactQpuCandidates,
  snapshotAssignmentProblem,
} from './exact-assignment-welfare.js';
import { validateObservedShotCounts, isObservedSpinRow } from './observed-shot-evidence.js';
import { BRUTE_FORCE_QUBIT_LIMIT, SUBSPACE_DIMENSION_CAP } from '../constants.js';

import { selectPriorityFeasibleBatch, verifyHallDeficiency } from '../priority-feasible-batch.js';
import { solveHardQuadraticAssignmentBound } from '../../research/hard-quadratic-assignment-bound.js';
type HardReference = ReturnType<typeof solveHardQuadraticAssignmentBound>;
export interface QpuWelfareEvidence {
  units: string;
  exactSmallOptimumUnits?: string;
  referenceStatus:
    | 'exact-small'
    | 'floating-subspace'
    | 'unavailable'
    | 'comparison-unrepresentable'
    | 'exact-hard-bound'
    | 'bounded-hard-reference';
  hardReference?: {
    modelDigest: string;
    searchStatus: HardReference['status'];
    classicalIncumbentUnits: string | null;
    bestKnownLowerUnits: string;
    upperUnits: string;
    observedGapLowerUnits: string;
    observedGapUpperUnits: string;
    optimumProved: boolean;
    nodesVisited: number;
    work: number;
  };
}
function compareHardReference(reference: HardReference, observed: bigint) {
  if (reference.status === 'infeasible' || reference.upperBound === null)
    throw new BackendError('Hard reference contradicts feasible backend sample');
  const upper = BigInt(reference.upperBound.numerator),
    inc = reference.objective === null ? null : BigInt(reference.objective.numerator);
  if (observed > upper || (inc !== null && inc > upper))
    throw new BackendError('Backend sample contradicts exact hard upper bound');
  const lower = inc !== null && inc > observed ? inc : observed,
    proven = lower === upper;
  const evidence: QpuWelfareEvidence = {
    units: observed.toString(),
    referenceStatus: proven ? 'exact-hard-bound' : 'bounded-hard-reference',
    hardReference: {
      modelDigest: reference.modelDigest,
      searchStatus: reference.status,
      classicalIncumbentUnits: inc === null ? null : inc.toString(),
      bestKnownLowerUnits: lower.toString(),
      upperUnits: upper.toString(),
      observedGapLowerUnits: (lower - observed).toString(),
      observedGapUpperUnits: (upper - observed).toString(),
      optimumProved: proven,
      nodesVisited: reference.nodesVisited,
      work: reference.work,
    },
  };
  const optimum = proven ? roundedQpuWelfare(upper) : undefined,
    ratio = proven ? exactQpuRatio(observed, upper) : null;
  return { evidence, optimum, ratio };
}

export interface QpuAssignmentResult {
  executionOrigin?: QpuExecutionOrigin;
  programmingEvidence?: { rangeDigest: string; downscaleExponent: number };
  embeddingEvidence?: {
    modelDigest: string;
    physicalQubits: number;
    brokenChainOccurrences: number;
  };
  backend: string;
  /** Identity of the frozen submitted hardware-QUBO model. */
  objectiveDigest?: string;
  /** Exact sampled welfare and optional independent hard-objective bound. */
  welfareEvidence?: QpuWelfareEvidence;
  realHardware: boolean;
  /** 解码并校验后的分配（assignment[t] = agent 索引） */
  assignment: number[];
  welfare: number;
  /** 该分配在采样中的出现频率（量子分布的频率估计） */
  sampleFrequency: number;
  observedSampleOccurrences?: number;
  /** Analytic ideal simulator probability is not a sampled frequency. */
  analyticBornProbability?: number;
  /** 采样总次数 */
  totalReads: number;
  /** 非法样本数（QPU 噪声/约束违背的实测指标） */
  invalidSamples: number;
  /** 与本地精确最优的对照（维度允许时提供） */
  optimality?: { achieved: number; optimal: number; ratio: number };
  solver: string;
  /** 提交前的执行层级判定（仅当传入 routing 时存在） */
  executionTier?: ExecutionTierDecision;
  assignmentTiming?: {
    scope: 'assignment-solve-bridge';
    origin: 'local-monotonic-clock';
    preprocessEndMs: number;
    backendEndMs: number;
    elapsedMs: number;
  };
  assignmentSolveBudget?: {
    limitMs: number;
    remainingWholeMs: number;
    scope: 'assignment-solve-bridge';
  };
}

/**
 * 在指定后端上求解调度问题。真实硬件路径：Ising 编码 → QPU 采样 →
 * 解码校验 → 最优对照；本地路径：约束子空间精确演化。
 * 传入 options.routing 时先做执行层级判定：NISQ 直发 / FTQC 排队
 * （抛 FtqcDeferredError，不执行）/ 经典回退（转本地精确引擎）。
 */
export async function solveAssignmentOnBackend(
  inputProblem: AssignmentProblem,
  backend: QuantumBackend,
  inputOptions: QpuSolveOptions = {},
  clock: () => number = monotonicQpuClock,
): Promise<QpuAssignmentResult> {
  const {
    hardReference: hardReferenceOptions,
    assignmentSolveTimeoutMs,
    captureAssignmentTiming,
    ...options
  } = structuredClone(inputOptions);
  const timingFlag: unknown = captureAssignmentTiming;
  if (timingFlag !== undefined && typeof timingFlag !== 'boolean')
    throw new BackendError('Invalid assignment timing capture option');
  let timingLast: number | null = null;
  const readClock = () => {
    const now = clock();
    if (!Number.isFinite(now) || (timingLast !== null && now < timingLast))
      throw new BackendError('Invalid assignment timing monotonic clock');
    timingLast = now;
    return now;
  };
  const started = captureAssignmentTiming === true ? readClock() : null;
  let preprocessEnd: number | null = null,
    backendEnd: number | null = null;
  const markDispatch = () => {
    if (started !== null) preprocessEnd = readClock();
  };
  const markBackendEnd = () => {
    if (started !== null) backendEnd = readClock();
  };
  const deadline =
    assignmentSolveTimeoutMs === undefined
      ? null
      : new QpuElapsedDeadline(
          assignmentSolveTimeoutMs,
          started === null ? clock : readClock,
          'Assignment solve bridge',
        );
  if (
    deadline !== null &&
    options.timeoutMs !== undefined &&
    (!Number.isSafeInteger(options.timeoutMs) ||
      options.timeoutMs < 1 ||
      options.timeoutMs > 2147483647)
  )
    throw new BackendError('Invalid backend timeout within assignment solve budget');
  const dispatchOptions = (): QpuSolveOptions =>
    deadline === null
      ? options
      : { ...options, timeoutMs: Math.min(options.timeoutMs ?? 60000, deadline.remaining()) };
  const budgetEvidence = () =>
    deadline === null || assignmentSolveTimeoutMs === undefined
      ? {}
      : {
          assignmentSolveBudget: {
            limitMs: assignmentSolveTimeoutMs,
            remainingWholeMs: deadline.remaining(),
            scope: 'assignment-solve-bridge' as const,
          },
        };
  const finish = (result: QpuAssignmentResult): QpuAssignmentResult => {
    if (started === null) return { ...result, ...budgetEvidence() };
    if (preprocessEnd === null || backendEnd === null)
      throw new BackendError('Incomplete assignment timing');
    const elapsed = readClock() - started,
      pre = preprocessEnd - started,
      end = backendEnd - started;
    if (![elapsed, pre, end].every(Number.isFinite) || pre < 0 || end < pre || elapsed < end)
      throw new BackendError('Invalid assignment timing interval');
    // Capture itself is included in admission when a wall budget is enabled.
    return {
      ...result,
      ...budgetEvidence(),
      assignmentTiming: {
        scope: 'assignment-solve-bridge',
        origin: 'local-monotonic-clock',
        preprocessEndMs: pre,
        backendEndMs: end,
        elapsedMs: elapsed,
      },
    };
  };
  const problem = snapshotAssignmentProblem(inputProblem);
  const objectiveDigest = assignmentObjectiveDigest(problem, 'hardware-qubo');
  const exact = exactQpuWelfareModel(problem);
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = m * n;

  // The hard one-hot/capacity universe must admit a complete eligible
  // injection before compiling or contacting an execution backend.
  const feasible = selectPriorityFeasibleBatch(
    problem.taskIds.map((_id, t) => t),
    problem.agentIds.map((_id, a) => a),
    m,
    (t, a) => !problem.ineligible[t]![a]!,
  );
  if (feasible.selected.length !== m) {
    const witness = feasible.firstDeficiency ?? {
      taskIndices: problem.taskIds.map((_id, t) => t),
      neighborAgentIndices: problem.agentIds.flatMap((_id, a) =>
        problem.ineligible.some((row) => !row[a]) ? [a] : [],
      ),
    };
    if (!verifyHallDeficiency(m, n, (t, a) => !problem.ineligible[t]![a]!, witness))
      throw new BackendError('Missing verified Hall deficiency for impossible assignment');
    throw new BackendError(
      'Hard assignment is infeasible before backend execution (no complete eligible matching)',
      {
        cause: {
          kind: 'hall-deficiency',
          objectiveDigest,
          taskIds: witness.taskIndices.map((t) => problem.taskIds[t]!),
          neighborAgentIds: witness.neighborAgentIndices.map((a) => problem.agentIds[a]!),
          witness,
        },
      },
    );
  }

  // ---- 执行层级路由（可选）：估算器决定 NISQ / FTQC 排队 / 经典回退 ----
  let decision: ExecutionTierDecision | undefined;
  let engine: QuantumBackend = backend;
  if (options.routing) {
    // 耦合数取自真实 Ising 编码（含罚项折叠），不是估算值
    const ising = toIsing(problem);
    decision = decideExecutionTier({
      logicalQubits: nqubits,
      couplings: ising.J.size,
      ...(options.routing.circuitDepth !== undefined
        ? { circuitDepth: options.routing.circuitDepth }
        : {}),
      ...(options.routing.nisq !== undefined ? { nisq: options.routing.nisq } : {}),
      ...(options.routing.ft !== undefined ? { ft: options.routing.ft } : {}),
    });
    if (decision.tier === 'ftqc-queue') {
      // 不执行：调用方捕获后进 FTQC 等待队列，decision.ftqc 是资源画像
      throw new FtqcDeferredError(
        `assignment problem (${m} tasks x ${n} agents = ${nqubits} qubits) routed to FTQC queue: ${decision.reason}`,
        decision,
      );
    }
    if (decision.tier === 'classical') {
      engine = new LocalQuantumBackend();
    }
  }

  const hardReference =
    hardReferenceOptions === undefined
      ? null
      : solveHardQuadraticAssignmentBound(problem, hardReferenceOptions);
  if (hardReference?.status === 'infeasible')
    throw new BackendError('Hard reference proves assignment infeasible before backend execution');

  // ---- 本地精确路径 ----
  if (engine instanceof LocalQuantumBackend) {
    // 显式钉住采样数并原样上报：否则后端默认值(128)与报告值(100)不一致。
    // Q8：缺省值引用 quantum-backend.ts 的命名常量（差异理由见其注释）
    const numReads = options.numReads ?? DEFAULT_NUM_READS_LOCAL_EXACT;
    const backendName = engine.name;
    const submitted = structuredClone(problem);
    markDispatch();
    const localOptions = { ...dispatchOptions(), numReads };
    const solution = await engine.solveProblem(submitted, localOptions);
    markBackendEnd();
    deadline?.remaining();
    if (!isValidAssignment(problem, solution.assignment))
      throw new BackendError('Local solver returned invalid assignment');
    const observed = solution.shotReadoutEvidence;
    if (
      observed?.totalReads !== numReads ||
      !Number.isSafeInteger(observed.selectedOccurrences) ||
      observed.selectedOccurrences < 1 ||
      observed.selectedOccurrences > numReads ||
      observed.observedFrequency !== observed.selectedOccurrences / numReads
    )
      throw new BackendError('Missing or contradictory local simulated observed shot counts');

    const units = exact.score(solution.assignment),
      welfare = roundedQpuWelfare(units);
    const hard = hardReference === null ? null : compareHardReference(hardReference, units);
    const reference =
      hard === null && nqubits <= BRUTE_FORCE_QUBIT_LIMIT ? exact.smallOptimum() : null;
    const model = hard === null && reference === null ? buildSubspaceModel(problem) : null;
    const optimal =
      hard !== null
        ? hard.optimum
        : reference !== null
          ? roundedQpuWelfare(reference)
          : model?.optimalWelfare;
    const ratio =
      hard !== null
        ? hard.ratio
        : reference !== null
          ? exactQpuRatio(units, reference)
          : optimal !== undefined && Number.isFinite(optimal) && welfare <= optimal
            ? optimalityRatioOf(welfare, optimal)
            : null;
    return finish({
      backend: backendName,
      objectiveDigest,
      welfareEvidence: hard?.evidence ?? {
        units: units.toString(),
        ...(reference === null ? {} : { exactSmallOptimumUnits: reference.toString() }),
        referenceStatus:
          optimal === undefined
            ? 'unavailable'
            : ratio === null || !Number.isFinite(ratio)
              ? 'comparison-unrepresentable'
              : reference === null
                ? 'floating-subspace'
                : 'exact-small',
      },
      realHardware: false,
      executionOrigin: 'local-simulated',
      assignment: [...solution.assignment],
      welfare,
      sampleFrequency: observed.observedFrequency,
      observedSampleOccurrences: observed.selectedOccurrences,
      analyticBornProbability: solution.probability,
      totalReads: numReads,
      invalidSamples: 0,
      ...(optimal !== undefined &&
      Number.isFinite(optimal) &&
      ratio !== null &&
      Number.isFinite(ratio)
        ? { optimality: { achieved: welfare, optimal, ratio } }
        : {}),
      solver: backendName,
      ...(decision !== undefined ? { executionTier: decision } : {}),
    });
  }

  // ---- 真实硬件路径：Ising 编码 → 提交 → 采样 ----
  const ising = toIsing(problem);
  const backendName = engine.name,
    declaredHardware = engine.realHardware;
  markDispatch();
  const providerOptions = dispatchOptions();
  const samples = await engine.solveIsing(ising.h, ising.J, nqubits, providerOptions);
  markBackendEnd();
  deadline?.remaining();

  let invalidSamples = 0;
  // 按分配聚合出现次数（同一分配的重复样本合并计数）。
  // 键为分配的字符串形式：QPU 路径不受 30 量子比特限制（一轮可吃满空闲池），
  // nqubits ≥ 33 时位掩码 `1 << q` 以 int32 回绕（qubit 32 混叠 qubit 0），
  // 因此不经中间整数态、直接由 spins 解码 one-hot。
  const stateStats = new Map<
    string,
    {
      assignment: number[];
      welfare: number;
      welfareUnits: bigint;
      energy: number;
      occurrences: number;
    }
  >();
  // 无效分配的键备忘（R13）：isValidAssignment 是纯函数，同一分配的重复
  // 样本逐个重验纯属冗余——重噪声轮次里无效样本可以是多数
  const invalidKeys = new Set<string>();
  const totalOccurrences = validateObservedShotCounts(samples, 'solveAssignmentOnBackend', nqubits);
  if (samples.realHardware !== declaredHardware)
    throw new BackendError('QPU sample evidence origin contradicts the declared backend');
  const origin = samples.executionOrigin,
    programming = samples.programmingEvidence,
    embedding = samples.embeddingEvidence;

  for (let s = 0; s < samples.spins.length; s++) {
    const spins = samples.spins[s]!;
    const count = samples.occurrences[s]!;
    if (count === 0) continue;
    if (!isObservedSpinRow(spins, nqubits)) {
      invalidSamples += count;
      continue;
    }
    // z_i ∈ {−1,+1} → x_i = 1 当且仅当 z_i = −1；逐任务 one-hot 解码
    const assignment = new Array<number>(m).fill(-1);
    for (let t = 0; t < m; t++) {
      let chosen = -1;
      for (let a = 0; a < n; a++) {
        if (spins[t * n + a] === -1) {
          if (chosen >= 0) {
            chosen = -1; // one-hot 违约
            break;
          }
          chosen = a;
        }
      }
      assignment[t] = chosen;
    }
    // 键先查后算（R13）：合法性/福利是分配的纯函数，重复样本只累加出现
    // 次数——首个样本求值一次即可（合法分配含 -1 分隔键位、合法分配全
    // 为非负索引，键空间无碰撞）；无效键经 invalidKeys 备忘，重噪声下
    // 的重复无效样本不再逐个重验。聚合值与逐样本求值逐点一致
    const key = assignment.join(',');
    const existing = stateStats.get(key);
    if (existing) {
      existing.occurrences += count;
      continue;
    }
    if (invalidKeys.has(key)) {
      invalidSamples += count;
      continue;
    }
    if (!isValidAssignment(problem, assignment)) {
      invalidKeys.add(key);
      invalidSamples += count;
      continue;
    }
    const welfareUnits = exact.score(assignment);
    const welfare = roundedQpuWelfare(welfareUnits);
    // 后端能量是**信息性**字段（缺省时以 −福利 占位）：不参与闸门校验，
    // 退化由最优率对照兜底——见文件头「三道闸门」第 2 条的信任姿态说明
    const energy = samples.energies[s] ?? -welfare;
    stateStats.set(key, {
      assignment,
      welfare,
      welfareUnits,
      energy,
      occurrences: count,
    });
  }

  if (stateStats.size === 0) {
    throw new BackendError(
      `QPU sampling returned ${samples.spins.length} solutions and all failed validation ` +
        '(constraints not satisfied). With real-hardware noise, increase num_reads or ' +
        'reduce the problem size.',
    );
  }

  // 最优分配：福利优先，平局取出现次数多者
  let best: {
    assignment: number[];
    welfare: number;
    welfareUnits: bigint;
    energy: number;
    occurrences: number;
  } | null = null;
  for (const stats of stateStats.values()) {
    if (
      !best ||
      compareExactQpuCandidates(
        {
          welfareUnits: stats.welfareUnits,
          count: stats.occurrences,
          assignment: stats.assignment,
        },
        { welfareUnits: best.welfareUnits, count: best.occurrences, assignment: best.assignment },
      ) > 0
    ) {
      best = stats;
    }
  }
  if (!best) throw new BackendError('unreachable: a non-empty stateStats always has a best entry');

  // ---- 本地精确最优对照（≤16 量子比特时穷举，≤子空间上限时枚举） ----
  let optimal: number | undefined;
  let exactOptimalUnits: bigint | null = null;
  let ratio: number | null = null;
  const hard =
    hardReference === null ? null : compareHardReference(hardReference, best.welfareUnits);
  if (hard !== null) {
    optimal = hard.optimum;
    ratio = hard.ratio;
  } else if (nqubits <= BRUTE_FORCE_QUBIT_LIMIT) {
    exactOptimalUnits = exact.smallOptimum();
    if (exactOptimalUnits !== null) {
      optimal = roundedQpuWelfare(exactOptimalUnits);
      ratio = exactQpuRatio(best.welfareUnits, exactOptimalUnits);
    }
  } else {
    const model = buildSubspaceModel(problem, { dimensionCap: SUBSPACE_DIMENSION_CAP });
    if (model && Number.isFinite(model.optimalWelfare)) {
      optimal = model.optimalWelfare;
      const observedRatio = optimalityRatioOf(best.welfare, optimal);
      if (Number.isFinite(observedRatio) && best.welfare <= optimal) ratio = observedRatio;
    }
  }

  return finish({
    backend: backendName,
    objectiveDigest,
    welfareEvidence: hard?.evidence ?? {
      units: best.welfareUnits.toString(),
      ...(exactOptimalUnits === null
        ? {}
        : { exactSmallOptimumUnits: exactOptimalUnits.toString() }),
      referenceStatus:
        optimal === undefined
          ? 'unavailable'
          : ratio === null
            ? 'comparison-unrepresentable'
            : exactOptimalUnits === null
              ? 'floating-subspace'
              : 'exact-small',
    },
    realHardware: samples.realHardware,
    ...(origin === undefined ? {} : { executionOrigin: origin }),
    ...(programming === undefined
      ? {}
      : {
          programmingEvidence: {
            rangeDigest: programming.rangeDigest,
            downscaleExponent: programming.downscaleExponent,
          },
        }),
    ...(embedding === undefined ? {} : { embeddingEvidence: { ...embedding } }),
    assignment: best.assignment,
    welfare: best.welfare,
    sampleFrequency: best.occurrences / totalOccurrences,
    observedSampleOccurrences: best.occurrences,
    totalReads: totalOccurrences,
    invalidSamples,
    // Q10：optimal === 0（全零福利问题）此前被 `> 0` 守卫静默丢弃，
    // 最优对照整段缺失。现在纳入；ratio 语义见 optimalityRatioOf。
    ...(optimal !== undefined && Number.isFinite(optimal) && ratio !== null
      ? {
          optimality: {
            achieved: best.welfare,
            optimal,
            ratio,
          },
        }
      : {}),
    solver: samples.solver,
    ...(decision !== undefined ? { executionTier: decision } : {}),
  });
}

/** Numeric comparison only for the larger declared floating subspace.
 * Exact small references compare the dyadic objective separately. A
 * contradictory or nonfinite numeric comparison is not published as proof. */
function optimalityRatioOf(achieved: number, optimal: number): number {
  if (optimal > 0) return achieved / optimal;
  return achieved === optimal ? 1 : achieved < optimal ? 0 : Number.POSITIVE_INFINITY;
}
