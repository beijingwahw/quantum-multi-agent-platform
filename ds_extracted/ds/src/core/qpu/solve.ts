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
 *   3. 本地有界精确福利对照（只有完整枚举或独立上界证明才报告最优）。
 */

import type { AssignmentProblem } from '../quantum-optimizer.js';
import { toIsing, isValidAssignment, assignmentObjectiveDigest } from '../quantum-optimizer.js';
import { roundExactBinary64Units } from '../../utils/exact-binary64.js';
import type { QuantumBackend, QpuSolveOptions, QpuExecutionOrigin } from './quantum-backend.js';
import { LocalQuantumBackend, DEFAULT_NUM_READS_LOCAL_EXACT } from './quantum-backend.js';
import { decideExecutionTier } from './execution-tier.js';
import type { ExecutionTierDecision } from './execution-tier.js';
import { BackendError, FtqcDeferredError } from '../../utils/errors.js';
import { QpuElapsedDeadline, monotonicQpuClock } from './qpu-elapsed-deadline.js';
import { digestRoundedHostIsing } from './rounded-ising-model-digest.js';
import {
  exactQpuWelfareModel,
  roundedQpuWelfare,
  exactQpuRatio,
  compareExactQpuCandidates,
  snapshotAssignmentProblem,
} from './exact-assignment-welfare.js';
import { validateObservedShotCounts, isObservedSpinRow } from './observed-shot-evidence.js';
import {
  prepareProductSupportAudit,
  auditObservedProductSupport,
  unavailableLocalProductSupport,
  type QpuProductSupportEvidence,
} from './product-support-audit.js';
import { BRUTE_FORCE_QUBIT_LIMIT } from '../constants.js';

import { selectPriorityFeasibleBatch, verifyHallDeficiency } from '../priority-feasible-batch.js';
import { solveHardQuadraticAssignmentBound } from '../../research/hard-quadratic-assignment-bound.js';
import {
  solveFactorizedHardAssignment,
  type HardAssignmentFactorizationReport,
} from '../../research/hard-assignment-factorization.js';
type HardReference = ReturnType<typeof solveHardQuadraticAssignmentBound>;
export interface QpuWelfareEvidence {
  units: string;
  exactSmallOptimumUnits?: string;
  exactEnumeratedOptimumUnits?: string;
  exactFactorizedOptimumUnits?: string;
  factorization?: HardAssignmentFactorizationReport;
  exactGapUnits?: string;
  optimumMatched?: boolean;
  enumeration?: {
    complete: boolean;
    feasibleAssignments: number;
    nodesVisited: number;
    work: number;
    incumbentUnits: string | null;
    reason: 'node-budget' | 'work-budget' | 'depth-bound' | null;
  };
  referenceStatus:
    | 'exact-small'
    | 'exact-enumerated'
    | 'exact-factorized'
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

/** The fallback classical reference is exact over hard assignments. A
 * bounded incomplete census produces no numerical "optimality" claim. */
function compareDefaultExactReference(
  exact: ReturnType<typeof exactQpuWelfareModel>,
  problem: AssignmentProblem,
  nqubits: number,
  observed: bigint,
) {
  const small = nqubits <= BRUTE_FORCE_QUBIT_LIMIT;
  const maxNodes = 250_000,
    maxWork = 2_000_000;
  const factorization =
    !small && problem.taskIds.length > 1
      ? solveFactorizedHardAssignment(problem, { maxNodes, maxWork })
      : null;
  if (factorization?.status === 'infeasible')
    throw new BackendError('Factorized hard reference contradicts feasible backend sample');
  if (factorization?.status === 'exact-factorized' && factorization.optimumUnits !== null) {
    const reference = BigInt(factorization.optimumUnits),
      optimal = roundExactBinary64Units(reference, 1n) ?? undefined,
      ratio = exactQpuRatio(observed, reference);
    const evidence: QpuWelfareEvidence = {
      units: observed.toString(),
      exactFactorizedOptimumUnits: reference.toString(),
      exactGapUnits: (reference - observed).toString(),
      optimumMatched: observed === reference,
      referenceStatus:
        optimal === undefined || ratio === null || !Number.isFinite(ratio)
          ? 'comparison-unrepresentable'
          : 'exact-factorized',
      factorization,
    };
    return { optimal, ratio, evidence };
  }
  // The factor attempt and fallback census share one declared local budget.
  const remainingNodes = maxNodes - (factorization?.nodesVisited ?? 0),
    remainingWork = maxWork - (factorization?.work ?? 0);
  const enumeration =
    small || remainingNodes <= 0 || remainingWork <= 0
      ? null
      : exact.boundedOptimum({ maxNodes: remainingNodes, maxWork: remainingWork });
  const reference = small ? exact.smallOptimum() : (enumeration?.optimumUnits ?? null);
  const optimal =
    reference === null ? undefined : (roundExactBinary64Units(reference, 1n) ?? undefined);
  const ratio = reference === null ? null : exactQpuRatio(observed, reference);
  const evidence: QpuWelfareEvidence = {
    units: observed.toString(),
    ...(factorization === null ? {} : { factorization }),
    ...(reference === null
      ? {}
      : {
          ...(small
            ? { exactSmallOptimumUnits: reference.toString() }
            : { exactEnumeratedOptimumUnits: reference.toString() }),
          exactGapUnits: (reference - observed).toString(),
          optimumMatched: observed === reference,
        }),
    ...(enumeration === null
      ? {}
      : {
          enumeration: {
            complete: enumeration.complete,
            feasibleAssignments: enumeration.feasibleAssignments,
            nodesVisited: enumeration.nodesVisited,
            work: enumeration.work,
            incumbentUnits: enumeration.incumbentUnits?.toString() ?? null,
            reason: enumeration.reason,
          },
        }),
    referenceStatus:
      reference === null
        ? 'unavailable'
        : optimal === undefined || ratio === null || !Number.isFinite(ratio)
          ? 'comparison-unrepresentable'
          : small
            ? 'exact-small'
            : 'exact-enumerated',
  };
  return { optimal, ratio, evidence };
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
  productSupportEvidence?: QpuProductSupportEvidence;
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
  /** Identity checked against the rebuilt rounded host model, not device-programming evidence. */
  verifiedHostIsingDigest?: string;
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
  sharedAssignmentDeadline?: QpuElapsedDeadline,
): Promise<QpuAssignmentResult> {
  // Read the requested reporting/budget controls before cloning options so
  // the snapshot itself is included in the measured bridge interval.
  const requestedTimeout = inputOptions.assignmentSolveTimeoutMs;
  const requestedTiming = inputOptions.captureAssignmentTiming;
  let timingLast: number | null = null;
  const readClock = () => {
    const now = clock();
    if (!Number.isFinite(now) || (timingLast !== null && now < timingLast))
      throw new BackendError('Invalid assignment timing monotonic clock');
    timingLast = now;
    return now;
  };
  const entryStarted =
    requestedTimeout !== undefined || requestedTiming === true ? readClock() : null;
  const {
    hardReference: hardReferenceOptions,
    productSupportAudit: productSupportOptions,
    assignmentSolveTimeoutMs,
    captureAssignmentTiming,
    expectedHostIsingDigest,
    ...options
  } = structuredClone(inputOptions);
  if (
    !Object.is(requestedTimeout, assignmentSolveTimeoutMs) ||
    !Object.is(requestedTiming, captureAssignmentTiming)
  )
    throw new BackendError('Assignment solve controls changed during option snapshot');
  const timingFlag: unknown = captureAssignmentTiming;
  if (timingFlag !== undefined && typeof timingFlag !== 'boolean')
    throw new BackendError('Invalid assignment timing capture option');
  const started = captureAssignmentTiming === true ? entryStarted : null;
  if (
    expectedHostIsingDigest !== undefined &&
    (typeof expectedHostIsingDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHostIsingDigest))
  )
    throw new BackendError('Invalid expected rounded host Ising digest');
  let verifiedHostIsingDigest: string | undefined;
  const hostIdentityEvidence = () =>
    verifiedHostIsingDigest === undefined ? {} : { verifiedHostIsingDigest };

  let preprocessEnd: number | null = null,
    backendEnd: number | null = null;
  const markDispatch = () => {
    if (started !== null) preprocessEnd = readClock();
  };
  const markBackendEnd = () => {
    if (started !== null) backendEnd = readClock();
  };
  // Reuse the entry timestamp for the deadline rather than restarting its
  // clock after option snapshotting (or after starting timing capture).
  let deadlineFirst = true;
  const localDeadline =
    assignmentSolveTimeoutMs === undefined
      ? null
      : new QpuElapsedDeadline(
          assignmentSolveTimeoutMs,
          () => {
            if (deadlineFirst) {
              deadlineFirst = false;
              if (entryStarted === null)
                throw new BackendError('Missing assignment bridge entry clock');
              return entryStarted;
            }
            return readClock();
          },
          'Assignment solve bridge',
        );
  if (sharedAssignmentDeadline !== undefined && localDeadline === null)
    throw new BackendError('Shared assignment deadline requires an explicit bridge budget');
  // The reduced bridge budget and the original host deadline *both* apply.
  // This prevents an interval between preparation return and bridge entry
  // from resetting or extending the original assignment budget.
  const deadline =
    localDeadline === null
      ? null
      : {
          remaining: () => {
            const localRemaining = localDeadline.remaining();
            return sharedAssignmentDeadline === undefined
              ? localRemaining
              : Math.min(localRemaining, sharedAssignmentDeadline.remaining());
          },
        };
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
    if (started === null) return { ...result, ...hostIdentityEvidence(), ...budgetEvidence() };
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
      ...hostIdentityEvidence(),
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
  const certifiedIsing = expectedHostIsingDigest === undefined ? null : toIsing(problem);
  if (certifiedIsing !== null) {
    verifiedHostIsingDigest = digestRoundedHostIsing(certifiedIsing);
    if (verifiedHostIsingDigest !== expectedHostIsingDigest)
      throw new BackendError('Rounded host Ising digest mismatch before backend dispatch');
  }

  const objectiveDigest = assignmentObjectiveDigest(problem, 'hardware-qubo');
  const exact = exactQpuWelfareModel(problem);
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = m * n;
  const productSupport =
    productSupportOptions === undefined
      ? undefined
      : prepareProductSupportAudit(problem.taskIds, problem.agentIds, productSupportOptions);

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
    const ising = certifiedIsing ?? toIsing(problem);
    decision = decideExecutionTier({
      logicalQubits: nqubits,
      couplings: ising.J.size,
      ...(options.routing.circuitDepth !== undefined
        ? { circuitDepth: options.routing.circuitDepth }
        : {}),
      ...(options.routing.nisq !== undefined ? { nisq: options.routing.nisq } : {}),
      ...(options.routing.ft !== undefined ? { ft: options.routing.ft } : {}),
      ...(options.routing.surfaceScenario !== undefined
        ? { surfaceScenario: options.routing.surfaceScenario }
        : {}),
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
    const reference =
      hardReference === null
        ? compareDefaultExactReference(exact, problem, nqubits, units)
        : compareHardReference(hardReference, units);
    const optimal = 'optimum' in reference ? reference.optimum : reference.optimal;
    const { ratio, evidence } = reference;
    return finish({
      backend: backendName,
      objectiveDigest,
      welfareEvidence: evidence,
      realHardware: false,
      executionOrigin: 'local-simulated',
      assignment: [...solution.assignment],
      welfare,
      sampleFrequency: observed.observedFrequency,
      observedSampleOccurrences: observed.selectedOccurrences,
      ...(productSupport === undefined
        ? {}
        : { productSupportEvidence: unavailableLocalProductSupport(productSupport, numReads) }),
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
  const ising = certifiedIsing ?? toIsing(problem);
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

  // Default reference is a bounded complete hard-assignment census. It
  // never promotes float-rounded subspace welfare to a proved optimum.
  const reference =
    hardReference === null
      ? compareDefaultExactReference(exact, problem, nqubits, best.welfareUnits)
      : compareHardReference(hardReference, best.welfareUnits);
  const optimal = 'optimum' in reference ? reference.optimum : reference.optimal;
  const { ratio, evidence } = reference;
  return finish({
    backend: backendName,
    objectiveDigest,
    welfareEvidence: evidence,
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
    ...(productSupport === undefined
      ? {}
      : {
          productSupportEvidence: auditObservedProductSupport(
            productSupport,
            stateStats.values(),
            totalOccurrences,
            invalidSamples,
          ),
        }),
    // Q10：optimal === 0（全零福利问题）此前被 `> 0` 守卫静默丢弃，
    // 最优对照整段缺失。现在纳入；ratio 语义见 exactQpuRatio。
    ...(optimal !== undefined &&
    Number.isFinite(optimal) &&
    ratio !== null &&
    Number.isFinite(ratio)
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
