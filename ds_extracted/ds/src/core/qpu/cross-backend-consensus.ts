/**
 * cross-backend-consensus —— 跨后端结果融合与交叉验证统计器（R14 创新，opt-in）
 *
 * ============ 定位 ============
 *
 * solve.ts 的三道闸门是**单后端**质量管线：一次运行、一个后端、一个
 * optimality 对照。本模块把同一调度问题在**多个后端**（本地精确引擎 /
 * D-Wave / 门型机导出回灌 / 任何 QuantumBackend 实现）上的采样结果放到
 * 一起，产出交叉验证统计：
 *
 *   - 融合计数：跨后端按分配聚合出现次数，选出共识胜者（福利优先，
 *     平局取融合出现次数，再平局取字典序——与 solve.ts 的平局规则
 *     差异见下方「与既有闸门的关系」）；
 *   - 逐后端一致性面：valid/invalid 占比、顶层分配、顶层频率的 Wilson
 *     score 区间、与共识胜者的重合度；
 *   - 两两一致性面：后端间频率分布的 Kendall tau-b（并列修正）与
 *     总变差距离（TVD）。
 *
 * ============ 与既有闸门的关系（不重复、不替代） ============
 *
 * - 本模块**不做**合法性修复、**不做**最优率对照（那是 solve.ts +
 *   bruteForceOptimum/buildSubspaceModel 的职责）；它消费的是与第一道
 *   闸门同口径的解码语义（下方 decodeAssignmentFromSpins 与 solve.ts
 *   的内联解码逐点同义：z=-1 ↔ x=1，逐任务 one-hot，违约记 -1）。
 * - 默认路径**零接触**：本文件不被任何既有文件 import；编排者显式
 *   接线（新文件 import 既有模块是允许方向）。
 * - 刻意的口径差异（逐条如实声明）：
 *   1. occurrences 与 spins 长度不一致 → 本模块**点名拒绝**（统计证据
 *      不允许静默缺省计数）；solve.ts 使用同一计数验证器。
 *   2. 顶层平局：solve.ts 取 stateStats 首见项；本模块在跨后端融合后
 *      取字典序最小——多后端场景下首见序依赖调用方传入的报告顺序，
 *      字典序才与传入顺序无关。
 *   3. 频率分母与 solve.ts 的 sampleFrequency 同口径：全部出现次数
 *      （含非法样本），使跨后端频率可直接与单次运行报告对读。
 *   4. 错长自旋行 / 非 ±1 数值 → 按 solve.ts 同口径计为非法样本
 *      （非 ±1 值不再被误解码为未选中），
 *      不拒收输入。
 *
 * ============ 诚实的边界 ============
 *
 * - 计数必须是非负安全整数，总数不得溢出；零次记录不构成可行候选证据。
 * - Wilson 区间是频率的置信区间，不是「真分配概率」的界；后端采样
 *   相关（同一硬件重复运行）时区间偏窄，读数按独立 Bernoulli 近似
 *   报告，不做相关性建模。
 * - Kendall tau-b 在计数并列（含缺席=0）上定义；全并列或单一候选时
 *   返回 null（无定义），不伪造 0。
 * - 复杂度：聚合 O(ΣS)（S=各后端样本数）；两两统计 O(B²·K²)
 *   （B=后端数，K=并集分配数）——K 由唯一合法分配数封顶，通常远小于
 *   采样总数。
 * - 无 RNG；Map 按插入序、并集支撑按键排序遍历，输出确定性。
 */

import { createHash } from 'node:crypto';
import { solveHardQuadraticAssignmentBound } from '../../research/hard-quadratic-assignment-bound.js';
import { exactBinary64Units } from '../../utils/exact-binary64.js';
import { isObservedSpinRow, validateObservedShotCounts } from './observed-shot-evidence.js';
import { evaluatePairwiseCountEvidence } from './pairwise-count-evidence.js';
import type { AssignmentProblem } from '../quantum-optimizer.js';
import {
  validateAssignmentProblem,
  isValidAssignment,
  assignmentObjectiveDigest,
} from '../quantum-optimizer.js';
import type { QpuSampleSet, QpuExecutionOrigin } from './quantum-backend.js';
import { BackendError, QuantumEstimateError } from '../../utils/errors.js';
import {
  exactQpuWelfareModel,
  roundedQpuWelfare,
  compareExactQpuCandidates,
  snapshotAssignmentProblem,
} from './exact-assignment-welfare.js';

/** 单个后端的采样报告（backend 名必须唯一非空） */
export interface BackendSampleReport {
  readonly backend: string;
  readonly samples: QpuSampleSet;
  /** Declared submitted hardware-QUBO identity, not authenticated provider proof. */
  readonly objectiveDigest?: string;
}

/** Wilson score 区间（[low, high] ⊆ [0,1]，center 为区间中心） */
export interface WilsonInterval {
  readonly center: number;
  readonly low: number;
  readonly high: number;
}

export interface CrossBackendHardQualityOptions {
  readonly maxNodes: number;
  readonly maxWork: number;
  /** Absolute original-welfare gap, interpreted as the exact supplied binary64 value. */
  readonly maximumWelfareGap: number;
}
export interface CrossBackendHardQuality {
  readonly modelDigest: string;
  readonly targetDigest: string;
  readonly status: 'optimum-proved' | 'bounded' | 'hard-infeasible';
  readonly lowerUnits: string | null;
  readonly upperUnits: string | null;
  readonly gapToleranceUnits: string;
  readonly nodesVisited: number;
  readonly work: number;
  readonly perBackend: ReadonlyArray<{
    backend: string;
    guaranteedTargetOccurrences: number;
    possibleTargetOccurrences: number;
    totalOccurrences: number;
  }>;
  readonly fusedGuaranteedTargetOccurrences: number;
  readonly fusedPossibleTargetOccurrences: number;
  readonly fusedTotalOccurrences: number;
  readonly scope: 'matched-declared-objective-hard-quality';
}
export interface CrossBackendOptions {
  /**
   * Wilson 区间的正态分位数（双尾）。缺省 1.959963984540054（95%）。
   * 必须为正有限数。
   */
  readonly z?: number;
  readonly requireMatchedObjectiveDigest?: boolean;
  readonly hardQuality?: CrossBackendHardQualityOptions;
}

/** 逐后端一致性统计 */
export interface BackendAgreementStats {
  readonly backend: string;
  readonly executionOrigin?: QpuExecutionOrigin;
  readonly declaredRealHardware?: boolean;
  /** 合法样本出现次数（与第一道闸门同口径解码） */
  readonly validOccurrences: number;
  /** 非法样本出现次数（错长行/one-hot 违约/资格与复用违约，solve.ts 同口径） */
  readonly invalidOccurrences: number;
  /** 该后端观察到的唯一合法分配数 */
  readonly uniqueAssignments: number;
  /** 该后端内部的顶层分配（福利优先→次数→字典序）；零合法样本时为 null */
  readonly topAssignment: number[] | null;
  /** 顶层分配频率 = 顶层出现次数 / 全部出现次数（与 solve.ts sampleFrequency 同分母） */
  readonly topFrequency: number;
  /** 顶层频率的 Wilson 区间 */
  readonly topFrequencyWilson: WilsonInterval;
  /** 共识胜者在该后端合法样本中的占比；零合法样本时为 0 */
  readonly consensusShare: number;
  /** 该后端顶层分配是否与共识胜者同一（键级比较） */
  readonly agreesWithConsensus: boolean;
}

/** 两两一致性统计 */
export interface PairwiseAgreement {
  readonly a: string;
  readonly b: string;
  /**
   * 频率排名的 Kendall tau-b（并列修正；缺席分配计 0）。
   * null = 无定义（并集只有 0/1 个候选，或某一侧计数全并列）。
   */
  readonly kendallTauB: number | null;
  /**
   * 合法频率分布的总变差距离 0.5·Σ|p_a − p_b|（并集支撑上）。
   * null = 任一侧零合法样本（分布未定义）。
   */
  readonly totalVariation: number | null;
  readonly countEvidence?: ReturnType<typeof evaluatePairwiseCountEvidence>['counts'];
  readonly totalVariationExact?: ReturnType<
    typeof evaluatePairwiseCountEvidence
  >['totalVariationExact'];
}

export interface ConsensusResult {
  /** 共识胜者分配（福利优先→融合次数→字典序）；零合法样本（全体）时为 [] */
  readonly assignment: number[];
  readonly welfare: number;
  readonly objectiveDigest?: string;
  readonly exactWelfareUnits?: string;
  readonly hardQuality?: CrossBackendHardQuality;
  readonly objectiveBinding?: {
    readonly status: 'all-declared-match' | 'partially-unbound';
    readonly unboundBackends: readonly string[];
  };
  /** 融合后落到共识胜者的出现次数 */
  readonly fusedOccurrences: number;
  /** 融合总出现次数（全部后端全部样本，含非法） */
  readonly totalOccurrences: number;
  /** 共识胜者频率（与 solve.ts sampleFrequency 同分母口径） */
  readonly fusedFrequency: number;
  readonly fusedFrequencyWilson: WilsonInterval;
  readonly perBackend: BackendAgreementStats[];
  readonly pairwise: PairwiseAgreement[];
  /** 任一后端顶层 ≠ 共识胜者，或任一后端零合法样本 */
  readonly disagreement: boolean;
}

/** 默认 z：95% 双尾正态分位数 */
export const WILSON_Z_95 = 1.959963984540054;

/** Wilson score 区间（k 成功 / n 试验，z 正态分位数） */
export function wilsonInterval(k: number, n: number, z: number): WilsonInterval {
  if (!Number.isSafeInteger(k) || !Number.isSafeInteger(n) || n < 1 || k < 0 || k > n) {
    throw new QuantumEstimateError(
      `wilsonInterval: need safe integers 0 <= k <= n with n >= 1, got k=${k}, n=${n}`,
    );
  }
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new QuantumEstimateError(`wilsonInterval: z must be a positive finite number, got ${z}`);
  }
  const p = k / n;
  // Scale before squaring: finite z can otherwise overflow z² and yield NaN.
  const scale = Math.hypot(Math.sqrt(n), z);
  const u = Math.sqrt(n) / scale;
  const v = z / scale;
  const center = u * u * p + (v * v) / 2;
  const half = v * Math.hypot(u * Math.sqrt(p * (1 - p)), v / 2);
  return {
    center,
    low: k === 0 ? 0 : Math.max(0, center - half),
    high: k === n ? 1 : Math.min(1, center + half),
  };
}

// ----------------------------------------------------------------------------
// 解码（与 solve.ts 内联解码逐点同义——z=-1 ↔ x=1，逐任务 one-hot）
// ----------------------------------------------------------------------------

/**
 * 自旋向量 → 分配候选（含 -1 哨兵）。错长输入由调用方按非法样本计数
 * （solve.ts 同口径）；本函数假定长度已核。
 */
function decodeAssignmentFromSpins(spins: number[], m: number, n: number): number[] {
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
  return assignment;
}

// ----------------------------------------------------------------------------
// 聚合
// ----------------------------------------------------------------------------

interface AggregatedBackend {
  readonly backend: string;
  readonly executionOrigin?: QpuExecutionOrigin;
  readonly declaredRealHardware?: boolean;
  /** key → 出现次数（仅合法分配；键 = assignment.join(',')） */
  readonly counts: Map<string, number>;
  /** key → assignment（首见建档；合法键全为非负索引，键空间无碰撞） */
  readonly assignments: Map<string, number[]>;
  /** key → welfare（首见建档；welfare 是分配的纯函数，键相同则值相同） */
  readonly welfares: Map<string, bigint>;
  readonly validOccurrences: number;
  readonly invalidOccurrences: number;
  readonly totalOccurrences: number;
}

/**
 * 单后端聚合：解码 → 合法性（无效键局部备忘，与 solve.ts 的 invalidKeys
 * 备忘同思路；备忘是**本函数局部状态**，保证可重入/跨问题零泄漏）→
 * 按分配累计出现次数。
 */
function aggregateBackend(
  problem: AssignmentProblem,
  report: BackendSampleReport,
  exact: ReturnType<typeof exactQpuWelfareModel>,
): AggregatedBackend {
  const m = problem.taskIds.length;
  const n = problem.agentIds.length;
  const nqubits = m * n;
  const { samples } = report;
  const total = validateObservedShotCounts(
    samples,
    `crossBackendConsensus: backend '${report.backend}'`,
    nqubits,
  );
  const counts = new Map<string, number>();
  const assignments = new Map<string, number[]>();
  const welfares = new Map<string, bigint>();
  const invalidKeys = new Set<string>();
  let valid = 0;
  let invalid = 0;
  for (let s = 0; s < samples.spins.length; s++) {
    const spins = samples.spins[s]!;
    const occ = samples.occurrences[s]!;
    if (occ === 0) continue; // No observed shot: must not create a candidate.
    if (!isObservedSpinRow(spins, nqubits)) {
      invalid += occ; // solve.ts 同口径：错长行是非法样本，不是拒收输入
      continue;
    }
    const assignment = decodeAssignmentFromSpins(spins, m, n);
    const key = assignment.join(',');
    if (invalidKeys.has(key)) {
      invalid += occ; // 备忘命中：同键重复无效样本不重验，按次数累计
      continue;
    }
    if (!counts.has(key)) {
      if (!isValidAssignment(problem, assignment)) {
        invalidKeys.add(key);
        invalid += occ;
        continue;
      }
      counts.set(key, 0);
      assignments.set(key, assignment);
      welfares.set(key, exact.score(assignment));
    }
    counts.set(key, counts.get(key)! + occ);
    valid += occ;
  }
  if (valid + invalid !== total)
    throw new BackendError('crossBackendConsensus: occurrence conservation failed');
  return {
    backend: report.backend,
    ...(samples.executionOrigin === undefined
      ? {}
      : { executionOrigin: samples.executionOrigin, declaredRealHardware: samples.realHardware }),
    counts,
    assignments,
    welfares,
    validOccurrences: valid,
    invalidOccurrences: invalid,
    totalOccurrences: total,
  };
}

// ----------------------------------------------------------------------------

/**
 * 跨后端共识与交叉验证统计。
 *
 * 输入：同一 AssignmentProblem 在 ≥1 个后端上的采样报告（backend 名唯一）。
 * 输出：共识胜者 + 逐后端一致性面 + 两两 tau-b/TVD。全确定性、无 RNG。
 */
export function crossBackendConsensus(
  inputProblem: AssignmentProblem,
  reports: readonly BackendSampleReport[],
  options: CrossBackendOptions = {},
): ConsensusResult {
  const problem = snapshotAssignmentProblem(inputProblem);
  validateAssignmentProblem(problem);
  const objectiveDigest = assignmentObjectiveDigest(problem, 'hardware-qubo');
  const requireBinding: unknown = options.requireMatchedObjectiveDigest;
  const hardOptions = options.hardQuality === undefined ? null : { ...options.hardQuality };
  if (
    hardOptions !== null &&
    (!Number.isFinite(hardOptions.maximumWelfareGap) || hardOptions.maximumWelfareGap < 0)
  )
    throw new BackendError('Invalid hard quality welfare gap');
  if (requireBinding !== undefined && typeof requireBinding !== 'boolean')
    throw new BackendError('Invalid objective digest requirement');
  const unboundBackends: string[] = [];
  if (reports.length === 0) {
    throw new BackendError(
      'crossBackendConsensus: need at least one backend report (got 0); ' +
        'cross-validation over an empty evidence pool has no meaning',
    );
  }
  const seen = new Set<string>();
  for (const report of reports) {
    if (typeof report.backend !== 'string' || report.backend.length === 0) {
      throw new BackendError(
        `crossBackendConsensus: backend name must be a non-empty string, got ${String(report.backend)}`,
      );
    }
    if (seen.has(report.backend)) {
      throw new BackendError(
        `crossBackendConsensus: duplicate backend name '${report.backend}' — ` +
          'per-backend and pairwise statistics are keyed by name',
      );
    }
    seen.add(report.backend);
    if (report.objectiveDigest === undefined) {
      if (requireBinding === true || hardOptions !== null)
        throw new BackendError('crossBackendConsensus: missing objective digest');
      unboundBackends.push(report.backend);
    } else if (report.objectiveDigest !== objectiveDigest) {
      throw new BackendError('crossBackendConsensus: objective digest mismatch');
    }
  }
  const z = options.z ?? WILSON_Z_95;
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new QuantumEstimateError(
      `crossBackendConsensus: options.z must be a positive finite number, got ${z}`,
    );
  }

  const exact = exactQpuWelfareModel(problem);
  const aggregated = reports.map((r) => aggregateBackend(problem, r, exact));

  // ---- 融合计数与共识胜者 ----
  const fusedCounts = new Map<string, number>();
  for (const agg of aggregated) {
    for (const [key, count] of agg.counts) {
      fusedCounts.set(key, (fusedCounts.get(key) ?? 0) + count);
    }
  }
  let totalOccurrences = 0;
  for (const agg of aggregated) {
    totalOccurrences += agg.totalOccurrences;
    if (!Number.isSafeInteger(totalOccurrences)) {
      throw new BackendError('crossBackendConsensus: fused occurrences exceed safe integer range');
    }
  }

  let consensusKey: string | null = null;
  let consensusBest: { welfareUnits: bigint; count: number; assignment: number[] } | null = null;
  if (fusedCounts.size > 0) {
    for (const [key, count] of fusedCounts) {
      const candidate = {
        welfareUnits: firstWelfareOf(aggregated, key),
        count,
        assignment: firstAssignmentOf(aggregated, key),
      };
      if (consensusBest === null || compareExactQpuCandidates(candidate, consensusBest) > 0) {
        consensusBest = candidate;
        consensusKey = key;
      }
    }
  }

  // ---- 逐后端一致性面 ----
  const perBackend: BackendAgreementStats[] = aggregated.map((agg) => {
    let topKey: string | null = null;
    let topBest: { welfareUnits: bigint; count: number; assignment: number[] } | null = null;
    for (const [key, count] of agg.counts) {
      const candidate = {
        welfareUnits: agg.welfares.get(key)!,
        count,
        assignment: agg.assignments.get(key)!,
      };
      if (topBest === null || compareExactQpuCandidates(candidate, topBest) > 0) {
        topBest = candidate;
        topKey = key;
      }
    }
    const topCount = topKey === null ? 0 : agg.counts.get(topKey)!;
    const share =
      agg.validOccurrences === 0 || consensusKey === null
        ? 0
        : (agg.counts.get(consensusKey) ?? 0) / agg.validOccurrences;
    return {
      backend: agg.backend,
      ...(agg.executionOrigin === undefined
        ? {}
        : {
            executionOrigin: agg.executionOrigin,
            declaredRealHardware: agg.declaredRealHardware!,
          }),
      validOccurrences: agg.validOccurrences,
      invalidOccurrences: agg.invalidOccurrences,
      uniqueAssignments: agg.counts.size,
      topAssignment: topBest === null ? null : topBest.assignment,
      topFrequency: topCount / agg.totalOccurrences,
      topFrequencyWilson: wilsonInterval(topCount, agg.totalOccurrences, z),
      consensusShare: share,
      agreesWithConsensus: topKey !== null && topKey === consensusKey,
    };
  });

  // ---- 两两 tau-b / TVD ----
  const pairwise: PairwiseAgreement[] = [];
  for (let i = 0; i < aggregated.length; i++) {
    for (let j = i + 1; j < aggregated.length; j++) {
      pairwise.push(pairwiseOf(aggregated[i]!, aggregated[j]!));
    }
  }

  let hardQuality: CrossBackendHardQuality | undefined;
  if (hardOptions !== null) {
    const reference = solveHardQuadraticAssignmentBound(problem, hardOptions),
      gap = exactBinary64Units(hardOptions.maximumWelfareGap);
    let lower = reference.objective === null ? null : BigInt(reference.objective.numerator);
    const upper = reference.upperBound === null ? null : BigInt(reference.upperBound.numerator);
    if (consensusBest !== null) {
      if (upper === null || consensusBest.welfareUnits > upper)
        throw new BackendError('Consensus witness contradicts hard reference');
      if (lower === null || consensusBest.welfareUnits > lower) lower = consensusBest.welfareUnits;
    }
    const perBackend = aggregated.map((agg) => {
      let guaranteedTargetOccurrences = 0,
        possibleTargetOccurrences = 0;
      for (const [key, count] of agg.counts) {
        const w = agg.welfares.get(key)!;
        if (upper !== null && w + gap >= upper) guaranteedTargetOccurrences += count;
        if (reference.status !== 'infeasible' && (lower === null || w + gap >= lower))
          possibleTargetOccurrences += count;
      }
      return {
        backend: agg.backend,
        guaranteedTargetOccurrences,
        possibleTargetOccurrences,
        totalOccurrences: agg.totalOccurrences,
      };
    });
    hardQuality = {
      modelDigest: reference.modelDigest,
      targetDigest: createHash('sha256')
        .update(
          JSON.stringify({
            version: 'hard-welfare-absolute-gap-v1',
            modelDigest: reference.modelDigest,
            gapToleranceUnits: gap.toString(),
          }),
        )
        .digest('hex'),
      status:
        reference.status === 'infeasible'
          ? 'hard-infeasible'
          : lower !== null && lower === upper
            ? 'optimum-proved'
            : 'bounded',
      lowerUnits: lower?.toString() ?? null,
      upperUnits: upper?.toString() ?? null,
      gapToleranceUnits: gap.toString(),
      nodesVisited: reference.nodesVisited,
      work: reference.work,
      perBackend,
      fusedGuaranteedTargetOccurrences: perBackend.reduce(
        (s, x) => s + x.guaranteedTargetOccurrences,
        0,
      ),
      fusedPossibleTargetOccurrences: perBackend.reduce(
        (s, x) => s + x.possibleTargetOccurrences,
        0,
      ),
      fusedTotalOccurrences: totalOccurrences,
      scope: 'matched-declared-objective-hard-quality',
    };
  }
  const fusedCount = consensusKey === null ? 0 : fusedCounts.get(consensusKey)!;
  const zeroValidBackend = aggregated.some((agg) => agg.validOccurrences === 0);
  return {
    assignment: consensusBest === null ? [] : consensusBest.assignment,
    welfare: consensusBest === null ? 0 : roundedQpuWelfare(consensusBest.welfareUnits),
    objectiveDigest,
    ...(hardQuality === undefined ? {} : { hardQuality }),
    objectiveBinding: {
      status: unboundBackends.length === 0 ? 'all-declared-match' : 'partially-unbound',
      unboundBackends,
    },
    ...(consensusBest === null ? {} : { exactWelfareUnits: consensusBest.welfareUnits.toString() }),
    fusedOccurrences: fusedCount,
    totalOccurrences,
    fusedFrequency: fusedCount / totalOccurrences,
    fusedFrequencyWilson: wilsonInterval(fusedCount, totalOccurrences, z),
    perBackend,
    pairwise,
    disagreement:
      consensusKey === null || zeroValidBackend || perBackend.some((s) => !s.agreesWithConsensus),
  };
}

function firstWelfareOf(aggregated: AggregatedBackend[], key: string): bigint {
  for (const agg of aggregated) {
    const w = agg.welfares.get(key);
    if (w !== undefined) return w;
  }
  throw new BackendError(`crossBackendConsensus: internal invariant broken (welfare of '${key}')`);
}

function firstAssignmentOf(aggregated: AggregatedBackend[], key: string): number[] {
  for (const agg of aggregated) {
    const a = agg.assignments.get(key);
    if (a !== undefined) return a;
  }
  throw new BackendError(
    `crossBackendConsensus: internal invariant broken (assignment of '${key}')`,
  );
}

// ----------------------------------------------------------------------------
// 两两统计
// ----------------------------------------------------------------------------

function pairwiseOf(a: AggregatedBackend, b: AggregatedBackend): PairwiseAgreement {
  const keys = new Set<string>([...a.counts.keys(), ...b.counts.keys()]);
  const sortedKeys = [...keys].sort(); // 并集支撑的确定性遍历序
  const xa = sortedKeys.map((k) => a.counts.get(k) ?? 0);
  const xb = sortedKeys.map((k) => b.counts.get(k) ?? 0);

  const evidence = evaluatePairwiseCountEvidence(xa, xb);
  return {
    a: a.backend,
    b: b.backend,
    kendallTauB: evidence.kendallTauB,
    totalVariation: evidence.totalVariation,
    countEvidence: evidence.counts,
    totalVariationExact: evidence.totalVariationExact,
  };
}
