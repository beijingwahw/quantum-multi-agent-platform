/**
 * quantum-scheduler —— 量子多agent调度器（01#24 拆分后的门面 + 注册表）。
 *
 * 本类此前是 ~2000 行的 god class，职责已按 01#24 拆分为三个协作对象：
 * - TaskLifecycleManager（task-lifecycle-manager.ts）：任务表、挂起桶、
 *   依赖反向索引、状态计数器、终态/转移应用、巡检簿记与不变量校验；
 * - QuantumEngineOrchestrator（engine-orchestrator.ts）：单任务真量子决策
 *   与批量联合量子调度（子空间精确/全空间态矢量/QPU 后端 + 异步孪生）；
 * - 本类：agent/纠缠注册表、能力匹配与亲和度评分、巡检定时器接线、
 *   公共门面（纯委托——公共 API、事件名、错误消息、日志行、种子化
 *   随机数抽取序保持不变；可观测行为除三处**同波次行为修复**外不变：
 *   01#14 unregisterAgent 清扫其余agent的悬挂纠缠引用（本文件），
 *   01#4 QPU await 窗口后按实时并发余量封顶套用（engine-orchestrator），
 *   01#5 挂起任务缺省 TTL 600s（task-lifecycle-manager）——三项各有
 *   回归测试钉死，逐方法对拍见 R11 漂移审计）。
 */

import {
  selectNeutralAtomMultiprogramMenu,
  type NeutralAtomMultiprogramMenuRequest,
} from './qpu/neutral-atom-multiprogram-menu.js';
import { verifyNeutralAtomMultiprogramMenu } from './qpu/neutral-atom-multiprogram-menu-replay.js';
import { selectNeutralAtomPriorityMultiprogramMenu } from './qpu/neutral-atom-priority-multiprogram-menu.js';
import { verifyNeutralAtomPriorityMultiprogramMenu } from './qpu/neutral-atom-priority-multiprogram-menu-replay.js';

import {
  planNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillRequest,
} from '../research/nonpreemptive-protected-backfill.js';
import { verifyNonpreemptiveProtectedBackfill } from '../research/nonpreemptive-protected-backfill-replay.js';
import {
  planNonpreemptiveProtectedQueueBackfill,
  type NonpreemptiveProtectedQueueBackfillRequest,
} from '../research/nonpreemptive-protected-queue-backfill.js';
import { verifyNonpreemptiveProtectedQueueBackfill } from '../research/nonpreemptive-protected-queue-backfill-replay.js';
import {
  selectProtectedResourceBellBackfillMenu,
  type ProtectedResourceBellBackfillMenuRequest,
} from './qpu/protected-resource-bell-backfill-menu.js';
import { verifyProtectedResourceBellBackfillMenu } from './qpu/protected-resource-bell-backfill-menu-replay.js';
import {
  selectRobustProtectedResourceBellBackfillMenu,
  type RobustProtectedResourceBellBackfillMenuRequest,
} from './qpu/robust-protected-resource-bell-backfill-menu.js';
import { verifyRobustProtectedResourceBellBackfillMenu } from './qpu/robust-protected-resource-bell-backfill-menu-replay.js';
import {
  selectRobustNonanticipativeProtectedBellMenu,
  type RobustNonanticipativeProtectedBellMenuRequest,
} from './qpu/robust-nonanticipative-protected-bell-menu.js';
import { verifyRobustNonanticipativeProtectedBellMenu } from './qpu/robust-nonanticipative-protected-bell-menu-replay.js';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './qpu/packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './qpu/packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  compileFiniteRobustBellChoiceTicketArtifact,
  type FiniteRobustBellChoiceTicketArtifactRequest,
} from './qpu/finite-robust-bell-choice-ticket-artifact.js';
import {
  verifyFiniteRobustBellChoiceTicketArtifact,
  resolveVerifiedFiniteRobustBellTicket,
} from './qpu/finite-robust-bell-choice-ticket-artifact-replay.js';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './qpu/packed-dual-spin-decoder-envelope-artifact.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './qpu/packed-dual-spin-decoder-envelope-artifact-replay.js';
import {
  captureHighestReadyTaskPlanIdentity,
  captureCompleteHighestReadyMenu,
  sameReadyTaskPlanIdentity,
} from './qpu/ready-plan-snapshot.js';
import {
  compileFiniteQsmFixedSiteAuxiliaryPlan,
  type FiniteQsmFixedSiteAuxiliaryPlanRequest,
} from '../research/finite-qsm-fixed-site-auxiliary-plan.js';
import {
  selectPackedDualSpinWeightedSafeRewriteMenu,
  type PackedDualSpinWeightedSafeRewriteMenuRequest,
} from './qpu/packed-dual-spin-weighted-safe-rewrite-menu.js';
import { verifyPackedDualSpinWeightedSafeRewriteMenu } from './qpu/packed-dual-spin-weighted-safe-rewrite-menu-replay.js';
import {
  compilePackedDualSpinCycleFeedbackNetwork,
  type PackedDualSpinCycleFeedbackNetworkRequest,
} from './qpu/packed-dual-spin-cycle-feedback-network.js';
import { verifyPackedDualSpinCycleFeedbackNetwork } from './qpu/packed-dual-spin-cycle-feedback-network-replay.js';
import {
  compileProgressiveCnotQsmDynamicComparison,
  type ProgressiveCnotQsmDynamicComparisonRequest,
} from '../research/progressive-cnot-qsm-dynamic-comparison.js';
import { verifyProgressiveCnotQsmDynamicComparison } from '../research/progressive-cnot-qsm-dynamic-comparison-replay.js';
import {
  searchFiniteQsmDynamicHome,
  type FiniteQsmDynamicHomeSearchRequest,
} from '../research/finite-qsm-dynamic-home-search.js';
import { verifyFiniteQsmDynamicHomeSearch } from '../research/finite-qsm-dynamic-home-search-replay.js';
import {
  certifyExactSmallQsmDynamicTraceSemantics,
  type ExactSmallQsmDynamicTraceSemanticsRequest,
} from '../research/exact-small-qsm-dynamic-trace-semantics.js';
import { verifyExactSmallQsmDynamicTraceSemantics } from '../research/exact-small-qsm-dynamic-trace-semantics-replay.js';
import {
  optimizeFiniteHybridLinkService,
  type FiniteHybridLinkServiceRequest,
} from '../research/finite-hybrid-link-service-plan.js';
import { verifyFiniteHybridLinkService } from '../research/finite-hybrid-link-service-plan-replay.js';
import {
  optimizeExactHybridMetrologyReadoutPlan,
  type ExactHybridMetrologyReadoutPlanRequest,
} from '../research/exact-hybrid-metrology-readout-plan.js';
import { verifyExactHybridMetrologyReadoutPlan } from '../research/exact-hybrid-metrology-readout-plan-replay.js';
import {
  evaluateExactRelaxationCollectionMemoryProfile,
  type ExactRelaxationCollectionMemoryRequest,
} from '../research/exact-relaxation-collection-memory-profile.js';
import { verifyExactRelaxationCollectionMemoryProfile } from '../research/exact-relaxation-collection-memory-profile-replay.js';
import {
  solvePrimePrescribedCommutationLinSat,
  type PrimePrescribedCommutationLinSatRequest,
} from '../research/prime-prescribed-commutation-linsat.js';
import { verifyPrimePrescribedCommutationLinSat } from '../research/prime-prescribed-commutation-linsat-replay.js';
import {
  evaluateExactQecMeasurementMagicResourceEnvelope,
  type ExactQecMeasurementMagicResourceRequest,
} from '../research/exact-qec-measurement-magic-resource-envelope.js';
import { verifyExactQecMeasurementMagicResourceEnvelope } from '../research/exact-qec-measurement-magic-resource-envelope-replay.js';
import {
  compileFiniteStabilizerCompressedRecovery,
  type FiniteStabilizerCompressedRecoveryRequest,
} from '../research/finite-stabilizer-compressed-recovery-plan.js';
import { verifyFiniteStabilizerCompressedRecovery } from '../research/finite-stabilizer-compressed-recovery-plan-replay.js';
import {
  optimizeExactSyndromeParityKernel,
  type ExactSyndromeParityKernelOptimumRequest,
} from '../research/exact-syndrome-parity-kernel-optimum.js';
import { verifyExactSyndromeParityKernel } from '../research/exact-syndrome-parity-kernel-optimum-replay.js';

import { verifyFiniteQsmFixedSiteAuxiliaryPlan } from '../research/finite-qsm-fixed-site-auxiliary-plan-replay.js';
import {
  compilePackedDualSpinAutoDetectorOrderFeedback,
  type PackedDualSpinAutoDetectorOrderFeedbackRequest,
} from './qpu/packed-dual-spin-auto-detector-order-feedback.js';
import {
  verifyPackedDualSpinAutoDetectorOrderFeedback,
  resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord,
} from './qpu/packed-dual-spin-auto-detector-order-feedback-replay.js';
import {
  compilePackedDualSpinDecoderVariableOrderFeedbackMenu,
  type PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
} from './qpu/packed-dual-spin-decoder-variable-order-feedback-menu.js';
import {
  verifyPackedDualSpinDecoderVariableOrderFeedbackMenu,
  resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord,
} from './qpu/packed-dual-spin-decoder-variable-order-feedback-menu-replay.js';
import {
  compilePackedDualSpinPosteriorFeedbackArtifact,
  type PackedDualSpinPosteriorFeedbackArtifactRequest,
} from './qpu/packed-dual-spin-posterior-feedback-artifact.js';
import {
  verifyPackedDualSpinPosteriorFeedbackArtifact,
  resolveVerifiedPackedDualSpinPosteriorFeedbackRecord,
} from './qpu/packed-dual-spin-posterior-feedback-artifact-replay.js';
import {
  selectPackedDualSpinFeedbackEngineMenu,
  type PackedDualSpinFeedbackEngineMenuRequest,
} from './qpu/packed-dual-spin-feedback-engine-menu.js';
import { verifyPackedDualSpinFeedbackEngineMenu } from './qpu/packed-dual-spin-feedback-engine-menu-replay.js';
import {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './qpu/packed-dual-spin-decoder-feedback-artifact.js';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './qpu/packed-dual-spin-decoder-feedback-artifact-replay.js';
import { materializeAbstractCssDecoderPauliFrameIntent } from '../research/abstract-css-decoder-pauli-frame-intent.js';
import { verifyAbstractCssDecoderPauliFrameIntent } from '../research/abstract-css-decoder-pauli-frame-intent-replay.js';
import { resolveVerifiedCssDecoderLookupControllerRecord } from '../research/abstract-css-decoder-lookup-controller-artifact-replay.js';
import {
  selectPackedDualSpinComponentHadamardBiasMenu,
  type PackedDualSpinComponentHadamardBiasMenuRequest,
} from './qpu/packed-dual-spin-component-hadamard-bias-menu.js';
import { verifyPackedDualSpinComponentHadamardBiasMenu } from './qpu/packed-dual-spin-component-hadamard-bias-menu-replay.js';
import {
  selectPackedDualSpinDecoderMultiprogramMenu,
  type PackedDualSpinDecoderMultiprogramMenuRequest,
} from './qpu/packed-dual-spin-decoder-multiprogram-menu.js';
import { verifyPackedDualSpinDecoderMultiprogramMenu } from './qpu/packed-dual-spin-decoder-multiprogram-menu-replay.js';
import {
  selectPackedDualSpinMultiprogramMenu,
  type PackedDualSpinMultiprogramMenuRequest,
} from './qpu/packed-dual-spin-multiprogram-menu.js';
import { verifyPackedDualSpinMultiprogramMenu } from './qpu/packed-dual-spin-multiprogram-menu-replay.js';

import { parseExactProbabilityFraction } from '../research/exact-probability.js';
import type {
  ProbabilityFractionInput,
  certifyIndependentHitBudget,
} from '../research/independent-hit-probability-budget.js';
import type { HardAssignmentFactorizationReport } from '../research/hard-assignment-factorization.js';
import type {
  Agent,
  Task,
  SchedulingDecision,
  QuantumState,
  TaskStatus,
} from '../types/quantum-types.js';
import { AGENT_OVERLOAD_THRESHOLD } from './agent-manager.js';
import { planBoundedPriorityMatching } from './priority-feasible-batch.js';
import type { AssignmentDyadicPenaltyRequest } from '../research/assignment-dyadic-penalty.js';
import type { CertifiedPenaltyAdmissionEvidence } from './qpu/certified-penalty-admission.js';
import {
  optimizeColoredAssignmentQuotas,
  type ColoredAssignmentQuotaRequest,
} from '../research/colored-assignment-quota.js';
import {
  optimizeCoupledColoredAssignmentQuotas,
  type CoupledColoredAssignmentQuotaRequest,
} from '../research/coupled-colored-assignment-quota.js';
import {
  optimizeFixedIntervalEligibleAssignment,
  type FixedIntervalEligibleAssignmentRequest,
} from '../research/fixed-interval-eligible-assignment.js';
import { certifyFixedIntervalGuardedSweep } from '../research/fixed-interval-guarded-sweep.js';
import {
  scheduleFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTScheduleRequest,
} from '../research/fixed-interval-guarded-clifford-t-schedule.js';
import { verifyFixedIntervalGuardedCliffordTSchedule } from '../research/fixed-interval-guarded-clifford-t-schedule-replay.js';
import {
  certifyFixedIntervalGuardedRobustPreparation,
  type FixedIntervalGuardedRobustPreparationRequest,
} from '../research/fixed-interval-guarded-robust-preparation.js';
import type { FixedIntervalGuardedStochasticMagicCohortRequest } from '../research/fixed-interval-guarded-stochastic-magic-cohort.js';
import { selectFixedIntervalGuardedRobustOrderMenu } from '../research/fixed-interval-guarded-robust-order-menu.js';
import {
  compileFixedIntervalGlobalCapacityQubo,
  type FixedIntervalGlobalCapacityQuboRequest,
} from '../research/fixed-interval-global-capacity-qubo.js';
import { verifyFixedIntervalGlobalCapacityQubo } from '../research/fixed-interval-global-capacity-qubo-replay.js';
import {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from '../research/fixed-interval-global-capacity-guarded-sweep.js';
import { compileFixedIntervalGlobalCapacityGuardedLogicalSweep } from '../research/fixed-interval-global-capacity-guarded-logical-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedLogicalSweep } from '../research/fixed-interval-global-capacity-guarded-logical-replay.js';
import { certifyColoredQuotaIsingRobustness } from '../research/colored-quota-ising-robustness.js';
import { certifyColoredQuotaIsingRadiusCensus } from '../research/colored-quota-ising-radius-census.js';
import {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from '../research/budgeted-certified-quota-ising.js';
import { hardQuadraticAssignmentDigest } from '../research/hard-quadratic-assignment-bound.js';
import { couplingKey } from './quantum-optimizer.js';
import { EventEmitter } from 'events';
import { randomUUID } from 'node:crypto';
import { logDebug, logInfo } from '../utils/logger.js';
import { SchedulingError } from '../utils/errors.js';
import { Mulberry32, DEFAULT_SEED } from '../utils/rng.js';
import type {
  CollapseMode,
  FullspaceObjectiveModel,
  FullspaceObjectivePrecision,
  ExactPrimitiveObjectiveEvidence,
} from './quantum-optimizer.js';
import type { OptimizationBudgetReport } from './solver-common.js';
import type { AnnealingTrotterCertificate } from '../research/annealing-trotter-certificate.js';
import { taskInvariantAssertionsEnabled, type InvariantViolation } from './task-lifecycle.js';
// 01#24：生命周期与引擎编排拆入协作模块；本类保留注册表/亲和度/门面
import {
  TaskLifecycleManager,
  PRIORITY_ORDER,
  validSchedulerLoad,
  validTaskSolverFields,
} from './task-lifecycle-manager.js';
import { QuantumEngineOrchestrator, ALTERNATIVES_COUNT } from './engine-orchestrator.js';
import type { QpuWelfareEvidence, QpuAssignmentResult } from './qpu/solve.js';
import type { QuantumBackend, QpuExecutionOrigin, QpuSolveOptions } from './qpu/quantum-backend.js';

// 01#24：挂起 TTL 缺省随 sweep 簿记迁入 task-lifecycle-manager.ts；
// 此处原位 re-export 维持 quantum-scheduler.js 的既有导入路径不变。
export { DEFAULT_PENDING_TIMEOUT_MS } from './task-lifecycle-manager.js';

const DEFAULT_MAX_HISTORY = 10000;

/**
 * 波函数调度的评分权重（单任务决策 / 批量打分两套口径）。
 * 此前两处以字面量散落（且顺序不同），改权重时必须两处同改——集中于此。
 */
const SINGLE_TASK_WEIGHTS = {
  distance: 0.3,
  capability: 0.4,
  load: 0.2,
  correlation: 0.1,
} as const;
const BATCH_SCORE_WEIGHTS = {
  capability: 0.4,
  load: 0.2,
  correlation: 0.1,
  distance: 0.3,
} as const;

/** loadScore = 1/(load + ε) 的分母平滑项：避免零负载agent的除零爆炸 */
const LOAD_EPSILON = 0.1;
/** 决策置信度 = min(2×最优分, 1)：最优分过半即满置信 */
const CONFIDENCE_GAIN = 2;

/**
 * 量子距离得分：越近越高（归一化到 (0,1]）。
 * 单任务与批量两条打分路径共用——此前单任务路径直接用原始距离，
 * 与批量路径方向相反（同权重下选出不同agent），语义错误。
 */
function distanceScoreOf(distance: number): number {
  return 1 / (1 + distance);
}

/** 评分四要素（能力/负载/相关性/距离）——单任务决策与批量打分共用同一组件计算 */
interface AffinityComponents {
  capabilityScore: number;
  loadScore: number;
  correlationScore: number;
  /** 原始欧氏距离（评分统一经 distanceScoreOf 归一） */
  distance: number;
}

/** 量子调度算法：hybrid 为经典启发式热路径；quantum-* 为真实量子算法（态矢量模拟） */
export type QuantumAlgorithm =
  'hybrid' | 'wave-function' | 'probability' | 'quantum-qaoa' | 'quantum-annealing';

/** Strict opt-in one-round factorized common-angle QAOA resource admission. */
export interface FactorizedQaoaConfig {
  maxTasks?: number;
  maxAgents?: number;
  maxFactorDimension?: number;
  maxTotalFactorStates?: number;
  /** Aggregate reserved Int32 order and run backing entries. */
  maxFiberEntries?: number;
  maxProofNodes?: number;
  maxProofWork?: number;
  maxWork?: number;
  maxEvaluations?: number;
  /** Explicit exact global lower-tail convolution, required for cvarAlpha<1. */
  cvar?: {
    maxBins?: number;
    maxRationalBits?: number;
    maxConvolutionWorkPerEvaluation?: number;
  };
  /** Common-angle objective maximizing exact joint probability of welfare >= target. */
  targetProbability?: {
    welfareThreshold: number;
    maxBins?: number;
    maxRationalBits?: number;
    maxConvolutionWorkPerEvaluation?: number;
    requireSelectedTarget?: boolean;
    /** Optional hard admission on the represented ideal independent-shot law, never hardware confidence. */
    maxIdealMissProbability?: ProbabilityFractionInput;
  };
}

export interface PendingColoredQuotaAuditRequest extends Omit<
  ColoredAssignmentQuotaRequest,
  'tasks' | 'agents' | 'edges'
> {
  readonly taskIds: readonly string[];
  /** One declared offer for EVERY currently eligible task/agent pair. */
  readonly offers: ReadonlyArray<{
    readonly taskId: string;
    readonly agentId: string;
    readonly welfare: number;
    readonly color: string | null;
    readonly quotaUnits: number;
  }>;
}

/** Explicit fixed-window planning only; no live dispatch or reservation. */
export interface PendingFixedIntervalAuditRequest {
  readonly agentIds: readonly string[];
  readonly windows: ReadonlyArray<{
    readonly taskId: string;
    readonly start: number;
    readonly end: number;
  }>;
  readonly offers: ReadonlyArray<{
    readonly taskId: string;
    readonly agentId: string;
    readonly value: number;
  }>;
  readonly maxStates: number;
  readonly maxTransitions: number;
}

/** Exact ideal guarded mixer study on the same explicit live snapshot. */
export interface PendingFixedIntervalGuardedAuditRequest extends PendingFixedIntervalAuditRequest {
  readonly order: readonly number[];
  readonly maxPairChecks: number;
  readonly maxConflicts: number;
  readonly maxReplayWork: number;
  readonly maxStateWork: number;
}

/** Resource schedule from live eligibility, under explicit logical durations. */
export interface PendingFixedIntervalCliffordTAuditRequest
  extends
    PendingFixedIntervalAuditRequest,
    Omit<FixedIntervalGuardedCliffordTScheduleRequest, 'resources' | 'tasks'> {
  readonly maxScheduleReplayGates: number;
}

/** Complete conditional resource policy, with the graph bound to the live snapshot. */
export interface PendingFixedIntervalRobustAuditRequest extends PendingFixedIntervalGuardedAuditRequest {
  readonly compile: Omit<
    FixedIntervalGuardedCliffordTScheduleRequest,
    'resources' | 'tasks' | 'order' | 'maxPairChecks' | 'maxConflicts' | 'maxReplayWork'
  >;
  readonly factory: Omit<FixedIntervalGuardedStochasticMagicCohortRequest, 'schedule'>;
  readonly error: Omit<FixedIntervalGuardedRobustPreparationRequest, 'ideal' | 'factory'>;
}

export interface PendingFixedIntervalRobustOrderMenuAuditRequest extends PendingFixedIntervalRobustAuditRequest {
  readonly orders: ReadonlyArray<readonly number[]>;
  readonly maxOrderEvaluations: number;
  readonly maxTotalDeclaredCohortEvaluations: number;
}

/** Global-capacity QUBO compilation with exact expanded-work caps. */
export interface PendingFixedIntervalGlobalCapacityQuboAuditRequest
  extends
    PendingFixedIntervalAuditRequest,
    Omit<FixedIntervalGlobalCapacityQuboRequest, 'resources' | 'tasks' | 'maxConcurrent'> {
  readonly maxBaseReplayWork: number;
  readonly maxPolynomialReplayWork: number;
}

/** Slack-free higher-order guarded sweep on the actual spare capacity graph. */
export interface PendingFixedIntervalGlobalGuardedAuditRequest
  extends
    PendingFixedIntervalAuditRequest,
    Omit<
      FixedIntervalGlobalCapacityGuardedSweepRequest,
      'resources' | 'tasks' | 'maxConcurrent' | 'maxStates' | 'maxTransitions'
    > {}

export interface PendingFixedIntervalGlobalGuardedLogicalAuditRequest extends PendingFixedIntervalGlobalGuardedAuditRequest {
  readonly maxWalshWork: number;
  readonly maxLogicalGates: number;
  readonly maxGateReplayWork: number;
}

/** Pair welfare is caller-declared; no inferred entanglement or personal class. */
export interface PendingCoupledQuotaAuditRequest extends Omit<
  PendingColoredQuotaAuditRequest,
  'maxStates' | 'maxTransitions'
> {
  readonly maxNodes: number;
  readonly maxWork: number;
  readonly couplings: ReadonlyArray<{
    readonly firstTaskId: string;
    readonly firstAgentId: string;
    readonly secondTaskId: string;
    readonly secondAgentId: string;
    readonly welfare: number;
  }>;
}

/** Explicit bounded compiler and declared independent coefficient box. */
export interface PendingCoupledQuotaIsingAuditRequest extends PendingCoupledQuotaAuditRequest {
  readonly maxVariables: number;
  readonly maxCompileWork: number;
  readonly declaredUniformRadius: number;
}

/** Explicit fixed-reference expanded-state census alternative. */
export interface PendingCoupledQuotaIsingCensusRequest extends PendingCoupledQuotaIsingAuditRequest {
  readonly maxCensusStates: number;
  readonly maxCensusWork: number;
}

/** Explicit local simulator training budgets, never a dispatch request. */
export interface PendingCoupledQuotaQaoaRequest extends PendingCoupledQuotaAuditRequest {
  readonly maxVariables: number;
  readonly maxCompileWork: number;
  readonly layers: number;
  readonly maxTotalSimulatorWork: number;
  readonly optimizer: BudgetedCertifiedQuotaIsingRequest['optimizer'];
}

/** 量子引擎配置（态矢量规模与坍缩协议） */
export interface QuantumEngineConfig {
  /** Explicit factorized QAOA batch mode; proof failure does not change representation silently. */
  factorizedQaoa?: FactorizedQaoaConfig;
  /** Strict QPU-only opt-in: require an exact bounded primitive and rounded-compiled penalty certificate before submitting a backend call. */
  certifiedQpuPenaltyCalibration?: Omit<AssignmentDyadicPenaltyRequest, 'requireRoundedIsingProof'>;
  /** Fullspace-only cost-model selection; hardware-qubo is opt-in. */
  objectiveModel?: FullspaceObjectiveModel;
  fullspaceObjectivePrecision?: FullspaceObjectivePrecision;
  maxExactFullspaceCostWork?: number;
  /** QAOA 层数 p */
  layers?: number;
  /** 测量采样次数 */
  shots?: number;
  /** 单块量子比特上限（态矢量指数内存，默认 12 = 4096 维希尔伯特空间） */
  qubitCap?: number;
  /** 纠缠耦合的福利加成系数（作用于两任务优先级权重的较小者） */
  entanglementBonus?: number;
  /** 坍缩模式 */
  select?: CollapseMode;
  /** 随机种子 */
  seed?: number;
  /**
   * CVaR-QAOA 分位系数 α ∈ (0,1]（默认 1 = 经典均值目标）。α<1 时
   * QAOA 路径的角度优化以最优 α 分位能量期望为变分目标
   * （Barkoutsos et al. 2020），低层数下命中率实证更优
   */
  cvarAlpha?: number;
  /**
   * QAOA 角度参数化（默认 'layer'）。'multi' = ma-QAOA：每个混合算子
   * 独立变分角（Chandarana et al. 2020），以 layer 最优为种子 ⇒
   * 构造性保证不劣于 layer 模式
   */
  angleMode?: 'layer' | 'multi';
  /** QAOA-only objective evaluation cap per individual solver invocation, not per batch or QPU. */
  maxOptimizationEvaluationsPerSolve?: number;
  /** 退火参数 */
  anneal?: {
    tau?: number;
    steps?: number;
    maxTrotterOperatorError?: number;
    maxTrotterCertificateWork?: number;
  };
  /**
   * 约束子空间维度上限（默认 2^20 ≈ 100万合法分配，内存~150MB）。
   * 子空间引擎在合法分配集合上做精确量子演化：维度 P(n,m) 而非 2^(m·n)，
   * 可联合调度的批量远超全空间态矢量的能力（8任务×10agent 等效 2^80 全空间）。
   */
  subspaceCap?: number;
  /** Exact-centered feasible-basis mode; never silently replaced with legacy fullspace. */
  subspaceObjectivePrecision?: 'legacy-binary64' | 'exact-centered';
  /** Opt-in positive feasible graph Laplacian; no implicit legacy fullspace fallback. */
  subspaceMixerHamiltonian?: 'adjacency' | 'laplacian';
  /** Opt-in occupied-agent swaps even in rectangular constrained bases. */
  subspaceMixerTopology?: 'legacy' | 'move-and-swap';
  maxRectangularSwapWork?: number;
  maxExactSubspaceCostWork?: number;
}

/** agent 调度统计（O(1) 量子相关性计数；01#24 起由生命周期管理器共构写入） */
export interface AgentScheduleStats {
  total: number;
  byType: Map<string, number>;
}

// QuantumScheduler所需配置切片：平台配置的可选子集（调度与保留策略）
export interface QuantumSchedulerConfig {
  scheduling?: {
    maxHistorySize?: number;
    maxConcurrentTasks?: number;
    sweepInterval?: number;
    taskTimeout?: number;
    /**
     * 挂起任务 TTL（毫秒）。超时未获得调度的 pending 任务以
     * { reason: 'pending_timeout' } 失败并级联下游——不可满足任务
     * （能力无人具备、依赖链断裂）不再永久驻留内存与指标。
     * 未配置时取 DEFAULT_PENDING_TIMEOUT_MS（10 分钟，01#5 收尾：
     * 此前缺省关闭）；显式 0 关闭（长依赖链的合法等待语义）。
     */
    pendingTimeoutMs?: number;
    /**
     * R18-I opt-in：挂起任务可达性早失败（缺省关——位同构，未配置时
     * sweep 行为与既有一致）。开启时 sweep 对全注册表无能力匹配
     * （unsatisfiable，T1 零错杀刻画见 pending-reachability.ts）的挂起
     * 任务立即以 { reason: 'unsatisfiable' } 失败——终态与级联 reason
     * 与等满 pendingTimeoutMs 逐任务相同（T1'）。判定是时点陈述：
     * sweep 之后注册的新 agent 不复活已判死任务（复活通道在判定
     * 之前）——依赖动态注册扩容的部署不应开启。
     */
    failFastUnsatisfiable?: boolean;
    quantumAlgorithm?: QuantumAlgorithm;
    quantum?: QuantumEngineConfig;
    /**
     * 事件驱动的即时调度（默认true）。设为false时提交/注册/完成
     * 不再自动逐任务分配，改由 scheduleBatchQuantum 做联合量子调度——
     * 批量模式需要把任务攒起来联合编码，逐任务贪心会破坏联合最优。
     */
    autoSchedule?: boolean;
    /** Opt-in pending sweep with maximum eligible-matching cardinality and
     * priority-ordered admission. Positive check budget; undefined/0 keeps
     * legacy greedy scheduling. Budget exhaustion falls back on live state. */
    pendingMatchingSweepMaxChecks?: number;
  };
  performance?: {
    retentionMs?: number;
    retentionDays?: number;
  };
}

/** Reject unsafe runtime limits before creating Node timers or admitting work. */
function validatedSchedulerConfig(config: QuantumSchedulerConfig): QuantumSchedulerConfig {
  const scheduling = config.scheduling;
  const performance = config.performance;
  const checked = (
    name: string,
    value: number | undefined,
    min: number,
    max = Number.MAX_SAFE_INTEGER,
  ): void => {
    if (value !== undefined && (!Number.isSafeInteger(value) || value < min || value > max))
      throw new SchedulingError(
        `Invalid scheduler ${name}: expected an integer in [${min}, ${max}]`,
      );
  };
  checked('maxHistorySize', scheduling?.maxHistorySize, 0);
  checked(
    'pendingMatchingSweepMaxChecks',
    scheduling?.pendingMatchingSweepMaxChecks,
    0,
    20_000_000,
  );
  checked('maxConcurrentTasks', scheduling?.maxConcurrentTasks, 0);
  checked('sweepInterval', scheduling?.sweepInterval, 1, 2 ** 31 - 1);
  checked('taskTimeout', scheduling?.taskTimeout, 1);
  checked('pendingTimeoutMs', scheduling?.pendingTimeoutMs, 0);
  checked('quantum.subspaceCap', scheduling?.quantum?.subspaceCap, 1);
  checked('quantum.qubitCap', scheduling?.quantum?.qubitCap, 1);
  checked(
    'quantum.anneal.maxTrotterCertificateWork',
    scheduling?.quantum?.anneal?.maxTrotterCertificateWork,
    1,
    20000000,
  );
  const trotterTarget = scheduling?.quantum?.anneal?.maxTrotterOperatorError;
  if (
    trotterTarget !== undefined &&
    (!Number.isFinite(trotterTarget) || trotterTarget <= 0 || trotterTarget > 2)
  )
    throw new SchedulingError('Invalid scheduler annealing Trotter error target');
  checked(
    'quantum.maxExactFullspaceCostWork',
    scheduling?.quantum?.maxExactFullspaceCostWork,
    1,
    20000000,
  );
  const fullspacePrecision: unknown = scheduling?.quantum?.fullspaceObjectivePrecision;
  if (
    fullspacePrecision !== undefined &&
    fullspacePrecision !== 'legacy-binary64' &&
    fullspacePrecision !== 'exact-primitive-centered'
  )
    throw new SchedulingError('Invalid scheduler fullspace objective precision');
  checked(
    'quantum.maxExactSubspaceCostWork',
    scheduling?.quantum?.maxExactSubspaceCostWork,
    1,
    20000000,
  );
  const precision: unknown = scheduling?.quantum?.subspaceObjectivePrecision;
  if (precision !== undefined && precision !== 'legacy-binary64' && precision !== 'exact-centered')
    throw new SchedulingError('Invalid scheduler subspace objective precision');
  const mixer: unknown = scheduling?.quantum?.subspaceMixerHamiltonian;
  if (mixer !== undefined && mixer !== 'adjacency' && mixer !== 'laplacian')
    throw new SchedulingError('Invalid scheduler subspace mixer Hamiltonian');
  const topology: unknown = scheduling?.quantum?.subspaceMixerTopology;
  if (topology !== undefined && topology !== 'legacy' && topology !== 'move-and-swap')
    throw new SchedulingError('Invalid scheduler subspace mixer topology');
  checked(
    'quantum.maxRectangularSwapWork',
    scheduling?.quantum?.maxRectangularSwapWork,
    1,
    20000000,
  );

  const certifiedPenalty = scheduling?.quantum?.certifiedQpuPenaltyCalibration;
  if (certifiedPenalty !== undefined) {
    const raw: unknown = certifiedPenalty;
    if (
      typeof raw !== 'object' ||
      raw === null ||
      Array.isArray(raw) ||
      !Number.isFinite(certifiedPenalty.additiveTolerance) ||
      certifiedPenalty.additiveTolerance < 0 ||
      certifiedPenalty.additiveTolerance > 1e12 ||
      !Number.isSafeInteger(certifiedPenalty.maxIntegerPenalty) ||
      certifiedPenalty.maxIntegerPenalty < 0 ||
      certifiedPenalty.maxIntegerPenalty > 4096 ||
      !Number.isSafeInteger(certifiedPenalty.maxStates) ||
      certifiedPenalty.maxStates < 1 ||
      certifiedPenalty.maxStates > 65536 ||
      !Number.isSafeInteger(certifiedPenalty.maxCompiledVerifications) ||
      certifiedPenalty.maxCompiledVerifications < 1 ||
      certifiedPenalty.maxCompiledVerifications > 32
    )
      throw new SchedulingError('Invalid certified QPU penalty calibration configuration');
    const uniformRadius = certifiedPenalty.requiredUniformIsingRadius;
    const rawUniformRadius: unknown = uniformRadius;
    if (
      uniformRadius !== undefined &&
      (typeof rawUniformRadius !== 'object' ||
        rawUniformRadius === null ||
        Array.isArray(rawUniformRadius) ||
        !Number.isFinite(uniformRadius.radius) ||
        uniformRadius.radius < 0 ||
        uniformRadius.radius > 1e12 ||
        !Number.isSafeInteger(uniformRadius.maxPairWork) ||
        uniformRadius.maxPairWork < 1 ||
        uniformRadius.maxPairWork > 20_000_000)
    )
      throw new SchedulingError('Invalid certified QPU uniform Ising radius configuration');
  }

  const factorized = scheduling?.quantum?.factorizedQaoa;
  if (factorized !== undefined) {
    const rawFactorized: unknown = factorized;
    if (typeof rawFactorized !== 'object' || rawFactorized === null || Array.isArray(rawFactorized))
      throw new SchedulingError('Invalid factorized QAOA configuration');
    checked('quantum.factorizedQaoa.maxTasks', factorized.maxTasks, 2, 128);
    checked('quantum.factorizedQaoa.maxAgents', factorized.maxAgents, 2, 512);
    checked('quantum.factorizedQaoa.maxFactorDimension', factorized.maxFactorDimension, 1, 65536);
    checked(
      'quantum.factorizedQaoa.maxTotalFactorStates',
      factorized.maxTotalFactorStates,
      1,
      65536,
    );
    checked('quantum.factorizedQaoa.maxFiberEntries', factorized.maxFiberEntries, 1, 20000000);
    checked('quantum.factorizedQaoa.maxProofNodes', factorized.maxProofNodes, 1, 1000000);
    checked('quantum.factorizedQaoa.maxProofWork', factorized.maxProofWork, 1, 20000000);
    checked('quantum.factorizedQaoa.maxWork', factorized.maxWork, 1, 5000000);
    checked('quantum.factorizedQaoa.maxEvaluations', factorized.maxEvaluations, 1, 4096);
    const q = scheduling?.quantum;
    const cvar = factorized.cvar,
      alpha = q?.cvarAlpha ?? 1;
    if (cvar !== undefined) {
      const rawCvar: unknown = cvar;
      if (
        typeof rawCvar !== 'object' ||
        rawCvar === null ||
        Array.isArray(rawCvar) ||
        !Number.isFinite(alpha) ||
        alpha <= 0 ||
        alpha >= 1
      )
        throw new SchedulingError('Bounded factorized CVaR requires cvarAlpha in (0,1)');
      checked('quantum.factorizedQaoa.cvar.maxBins', cvar.maxBins, 1, 65536);
      checked('quantum.factorizedQaoa.cvar.maxRationalBits', cvar.maxRationalBits, 1, 65536);
      checked(
        'quantum.factorizedQaoa.cvar.maxConvolutionWorkPerEvaluation',
        cvar.maxConvolutionWorkPerEvaluation,
        1,
        2000000,
      );
    }
    const target = factorized.targetProbability;
    if (target !== undefined) {
      const rawTarget: unknown = target;
      if (
        typeof rawTarget !== 'object' ||
        rawTarget === null ||
        Array.isArray(rawTarget) ||
        cvar !== undefined ||
        alpha !== 1 ||
        !Number.isFinite(target.welfareThreshold) ||
        (target.requireSelectedTarget !== undefined &&
          typeof target.requireSelectedTarget !== 'boolean')
      )
        throw new SchedulingError('Invalid factorized joint target probability objective');
      if (target.maxIdealMissProbability !== undefined) {
        const tolerance = target.maxIdealMissProbability;
        const rawTolerance: unknown = tolerance;
        if (
          rawTolerance === null ||
          typeof rawTolerance !== 'object' ||
          Array.isArray(rawTolerance)
        )
          throw new SchedulingError('Invalid factorized ideal miss tolerance');
        try {
          parseExactProbabilityFraction(
            tolerance.numerator,
            tolerance.denominator,
            target.maxRationalBits ?? 16384,
          );
        } catch {
          throw new SchedulingError('Invalid factorized ideal miss tolerance');
        }
      }
      checked('quantum.factorizedQaoa.targetProbability.maxBins', target.maxBins, 1, 65536);
      checked(
        'quantum.factorizedQaoa.targetProbability.maxRationalBits',
        target.maxRationalBits,
        1,
        65536,
      );
      checked(
        'quantum.factorizedQaoa.targetProbability.maxConvolutionWorkPerEvaluation',
        target.maxConvolutionWorkPerEvaluation,
        1,
        2000000,
      );
    }
    if (
      scheduling?.quantumAlgorithm === 'quantum-annealing' ||
      (cvar === undefined && alpha !== 1) ||
      (q?.angleMode !== undefined && q.angleMode !== 'layer') ||
      (q?.select !== undefined && q.select !== 'shots-best') ||
      q?.subspaceObjectivePrecision === 'legacy-binary64' ||
      q?.fullspaceObjectivePrecision === 'exact-primitive-centered' ||
      q?.objectiveModel === 'hardware-qubo'
    )
      throw new SchedulingError(
        'Factorized QAOA requires common layer angles, mean energy or explicit bounded global CVaR, shots-best and exact-centered objective',
      );
  }
  checked('retentionMs', performance?.retentionMs, 0);
  if (
    performance?.retentionDays !== undefined &&
    (!Number.isFinite(performance.retentionDays) ||
      performance.retentionDays < 0 ||
      performance.retentionDays * 86400000 > Number.MAX_SAFE_INTEGER)
  )
    throw new SchedulingError(
      'Invalid scheduler retentionDays: expected a nonnegative finite duration',
    );
  if (
    scheduling?.quantumAlgorithm !== undefined &&
    !(
      ['hybrid', 'wave-function', 'probability', 'quantum-qaoa', 'quantum-annealing'] as const
    ).includes(scheduling.quantumAlgorithm)
  )
    throw new SchedulingError('Invalid scheduler quantumAlgorithm');
  // The caller cannot mutate a previously validated capacity or timeout.
  return {
    ...config,
    ...(scheduling === undefined
      ? {}
      : {
          scheduling: {
            ...scheduling,
            ...(scheduling.quantum === undefined
              ? {}
              : {
                  quantum: {
                    ...scheduling.quantum,
                    ...(certifiedPenalty === undefined
                      ? {}
                      : {
                          certifiedQpuPenaltyCalibration: structuredClone(certifiedPenalty),
                        }),
                    ...(factorized === undefined
                      ? {}
                      : {
                          factorizedQaoa: {
                            ...factorized,
                            ...(factorized.cvar === undefined
                              ? {}
                              : { cvar: { ...factorized.cvar } }),
                            ...(factorized.targetProbability === undefined
                              ? {}
                              : {
                                  targetProbability: {
                                    ...factorized.targetProbability,
                                    ...(factorized.targetProbability.maxIdealMissProbability ===
                                    undefined
                                      ? {}
                                      : {
                                          maxIdealMissProbability: {
                                            ...factorized.targetProbability.maxIdealMissProbability,
                                          },
                                        }),
                                  },
                                }),
                          },
                        }),
                    ...(scheduling.quantum.anneal === undefined
                      ? {}
                      : { anneal: { ...scheduling.quantum.anneal } }),
                  },
                }),
          },
        }),
    ...(performance === undefined ? {} : { performance: { ...performance } }),
  };
}

function validateAgentSchedulingFields(agent: Agent): void {
  if (!validSchedulerLoad(agent.load))
    throw new SchedulingError('Invalid agent load: expected a finite number in [0, 100]');
  if (!(['idle', 'working', 'overloaded', 'offline'] as const).includes(agent.state))
    throw new SchedulingError('Invalid agent state');
  if (!Array.isArray(agent.capabilities) || !agent.capabilities.every((c) => typeof c === 'string'))
    throw new SchedulingError('Invalid agent capabilities');
  if (
    !Array.isArray(agent.quantumEntanglement) ||
    !agent.quantumEntanglement.every((id) => typeof id === 'string')
  )
    throw new SchedulingError('Invalid agent entanglement references');
}

/** 批量量子调度报告 */
export interface QuantumBatchReport {
  engine: 'qaoa' | 'annealing' | 'qpu';
  /** 演化载体：subspace = 约束子空间精确模拟；fullspace = 全空间态矢量（分块）；qpu = 真实量子硬件 */
  representation: 'subspace' | 'factorized-subspace' | 'fullspace' | 'qpu';
  chunks: number;
  assigned: number;
  assignments: Array<{
    taskId: string;
    taskName: string;
    agentId: string;
    probability: number;
  }>;
  /** Fullspace legal mass; subspace reports the actual numerical state norm-squared. */
  validMass: number;
  /** 所选联合分配的 Born 概率（各块平均） */
  meanProbability: number;
  /** 纠缠耦合条数（进入哈密顿量的纠缠对） */
  entanglementCouplings: number;
  /** 已求解局部轮次的求解器福利对照（非批次全局最优或已落地福利证明）。 */
  optimality?: {
    achieved: number;
    optimal: number;
    ratio: number;
  };
  /** Frozen objective and exact dyadic sampled welfare, distinct from execution origin. */
  qpuObjectiveEvidence?: QpuWelfareEvidence & { objectiveDigest: string };
  /** Actual execution identity after any classical fallback. Hardware is a backend declaration. */
  executionEvidence?: {
    requestedBackend: string;
    executedBackend: string;
    declaredRealHardware: boolean;
    executionOrigin?: QpuExecutionOrigin;
    productSupportEvidence?: QpuAssignmentResult['productSupportEvidence'];
    /** Actual host-side exact calibration before the outgoing backend request. */
    certifiedPenaltyCalibration?: CertifiedPenaltyAdmissionEvidence;
    verifiedHostIsingDigest?: string;

    programmingEvidence?: { rangeDigest: string; downscaleExponent: number };
    embeddingEvidence?: {
      modelDigest: string;
      physicalQubits: number;
      brokenChainOccurrences: number;
    };
    solver: string;
    /** Observed selected count in the actual execution, not an analytic Born weight. */
    readoutEvidence?: {
      totalReads: number;
      selectedOccurrences: number;
      invalidSamples: number;
      analyticBornProbability?: number;
    };
    executionTier?: 'nisq' | 'ftqc-queue' | 'classical';
    /** Opt-in conditional model evidence, not full device admission. */
    surfaceScalingEvidence?: {
      codeId: string;
      baselineMeetsBudget: boolean;
      conditionalErrorMeetsBudget: boolean;
      echoThermalMeetsBudget: boolean;
      conditionalCircuitErrorModel: { numerator: string; denominator: string };
      scope: 'baseline-ft-plus-conditional-scaling-and-echo-only-checks-not-device-admission';
      checkedSurfaceDistances?: number;
      scanStatus?: 'optimal-in-declared-distance-range' | 'no-feasible-distance-in-declared-range';
    };

    assignmentSolveBudget?: NonNullable<QpuAssignmentResult['assignmentSolveBudget']>;
    assignmentTiming?: NonNullable<QpuAssignmentResult['assignmentTiming']>;
  };
  /** Explicit scope and application evidence for the local solver comparison. */
  optimalityEvidence?: {
    scope: 'solved-round-local-objectives';
    solvedRounds: number;
    solvedTaskSlots: number;
    appliedAssignments: number;
    fullyAppliedRounds: number;
    appliedWelfareOnSolvedModels: number;
    exactAppliedWelfareUnits: string;
    exactAppliedWelfareExponent2: -1074;
    solverLocalReferenceAvailable: boolean;
    exactLocalSolverReferenceComplete: boolean;
    batchGlobalOptimalityProven: false;
  };
  /** 子空间引擎信息（representation=subspace 时提供） */
  subspace?: {
    dimension: number;
    /** 等效全空间维度 2^(m·n) 的对数（量子比特数） */
    equivalentQubits: number;
  };
  /** Product-basis classical simulation, not a dense global state allocation or physical qubits. */
  factorizedSubspace?: {
    buildEvidence: {
      exactCostWork: number;
      rectangularSwapWork: number;
      reservedFiberEntries: number;
      limits: {
        exactCostWork: number;
        rectangularSwapWork: number;
        fiberEntries: number;
      };
      independentCardinalityPreflight: true;
    };
    globalFeasibleDimension: string;
    sumFactorDimensions: number;
    componentCount: number;
    nominalFullspaceQubits: number;
    allCandidateAgentsRetained: boolean;
    admittedTaskCount: number;
    eligibleTaskCount: number;
    globalMixer: 'move' | 'swap' | 'move-and-swap';
    analyticSelectedLogProbability: number;
    normalizedMeanEnergy: number;
    objectiveKind: 'mean' | 'global-lower-tail-cvar' | 'global-target-probability';
    targetEvidence?: {
      welfareThresholdUnits: string;
      idealSingleReadProbability: { numerator: string; denominator: string };
      idealNoHitProbability: {
        baseNumerator: string;
        baseDenominator: string;
        exponent: number;
      };
      idealMissCertificate?: ReturnType<typeof certifyIndependentHitBudget>;
      observedTargetHits: number;
      observedTargetFrequency: number;
      convolutionWork: number;
    };
    normalizedObjectiveEnergy: number;
    cvarAlpha?: number;
    lowerTailCvar?: {
      numerator: string;
      denominator: string;
      exponent2: -1074;
    };
    cvarConvolutionWork?: number;
    evaluationLimit: number;
    evaluations: number;
    work: number;
  };
  /** 各块求解详情 */
  solutions: Array<{
    taskIds: string[];
    welfare: number;
    probability: number;
    validMass: number;
    observedStateNormSquared?: number;
    shotReadoutEvidence?: {
      totalReads: number;
      selectedOccurrences: number;
      observedFrequency: number;
    };
    layers: number;
    evaluations: number;
    optimizationBudget?: OptimizationBudgetReport;
    annealTrotterEvidence?: AnnealingTrotterCertificate;
    objectiveModel?: FullspaceObjectiveModel;
    exactCenteredPhaseResolutionCollisions?: number;
    exactPrimitiveObjectiveEvidence?: ExactPrimitiveObjectiveEvidence;
    subspaceMixerHamiltonian?: 'laplacian';
    subspaceMixerTopology?: 'move-and-swap';
    /** Preallocation proof is for the declared eligible round, not global optimization. */
    subspaceAdmissionEvidence?: {
      basisCapacityUpperBound: number;
      actualDimension: number;
      exactCardinalityCertifiedBeforeBuild: boolean;
      permutationUpperBound: string;
      eligibilityProductUpperBound: string;
      denseTupleTaskLimit: number;
      sparseMixedRadixKeys: boolean;
      cardinalityProofWork: number;
    };
    solverObjectiveEvidence?: {
      referenceStatus:
        | 'exact-small'
        | 'exact-enumerated'
        | 'exact-factorized'
        | 'exact-centered'
        | 'exact-primitive-centered'
        | 'floating-subspace'
        | 'unavailable'
        | 'invalid-witness';
      selectedUnits: string | null;
      referenceOptimumUnits: string | null;
      exactGapUnits: string | null;
      exponent2: -1074;
      factorization?: HardAssignmentFactorizationReport;
      enumeration?: {
        complete: boolean;
        feasibleAssignments: number;
        nodesVisited: number;
        work: number;
      };
    };
    application?: {
      solverWitnessValid: boolean;
      plannedTasks: number;
      appliedTasks: number;
      fullyApplied: boolean;
      appliedWelfareOnSolvedModel: number;
      exactAppliedWelfareUnits: string;
      exactAppliedWelfareExponent2: -1074;
    };
  }>;
}

// 调度器系统指标快照（getSystemMetrics返回结构，计数器化O(1)读取）
export interface SchedulerSystemMetrics {
  totalAgents: number;
  activeAgents: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  /** 取消终态任务数（与 failedTasks 分列——取消≠失败） */
  cancelledTasks: number;
  pendingTasks: number;
  systemLoad: number;
  quantumEfficiency: number;
  schedulingHistoryLength: number;
}

/**
 * 量子多Agent调度器：单任务波函数/量子算法决策 + 批量联合量子调度
 * （全空间/约束子空间/QPU 三种演化载体）。任务生命周期由转移表守卫，
 * 巡检定时器负责超时回收与保留清理（shutdown() 释放）。
 * （01#24：生命周期簿记与量子引擎编排分别拆入 TaskLifecycleManager 与
 * QuantumEngineOrchestrator，本类保留注册表/亲和度/定时器接线与门面）
 */
export class QuantumScheduler extends EventEmitter {
  private agents = new Map<string, Agent>();
  private readonly agentRevisions = new Map<string, symbol>();
  private readonly observedAgentModels = new Map<string, string>();
  private readonly indexedCapabilitiesByAgent = new Map<string, string[]>();
  private quantumState = new Map<string, QuantumState>();
  private schedulingHistory: SchedulingDecision[] = [];
  private config: QuantumSchedulerConfig;
  // 量子态的随机性也走种子化 PRNG：给定 seed 的调度行为完全可复现
  private rngSource: Mulberry32 = new Mulberry32(DEFAULT_SEED);

  // 性能索引：能力 → 具备该能力的agentId集合（候选集O(要求数)求交）
  private capabilityIndex = new Map<string, Set<string>>();
  // 性能统计：替代每次决策过滤整个调度历史（O(1)量子相关性）
  private agentStats = new Map<string, AgentScheduleStats>();
  // 计数器：指标计算O(1)，不随任务总量增长
  private totalDecisions = 0;
  // 周期巡检：超时回收 + 已终结任务保留清理
  private sweepTimer: NodeJS.Timeout | null = null;
  // 01#24 拆分的协作对象（构造注入 ctx 回调，双向纯委托）
  private readonly lifecycle: TaskLifecycleManager;
  private readonly engine: QuantumEngineOrchestrator;

  constructor(config: QuantumSchedulerConfig, lifecycleClock?: () => number) {
    super();
    this.config = validatedSchedulerConfig(config);
    this.rngSource = new Mulberry32(this.config.scheduling?.quantum?.seed ?? DEFAULT_SEED);
    this.lifecycle = new TaskLifecycleManager(
      {
        config: this.config,
        agents: this.agents,
        onAgentReservationChange: (id) => {
          if (this.agents.has(id)) this.agentRevisions.set(id, Symbol(id));
        },
        agentStats: this.agentStats,
        events: this,
        generateQuantumState: () => this.generateQuantumState(),
        scheduleTask: (taskId) => this.scheduleTask(taskId),
        reschedulePendingTasks: () => this.reschedulePendingTasks(),
      },
      lifecycleClock,
    );
    this.engine = new QuantumEngineOrchestrator({
      config: this.config,
      getAgents: () => this.getAgents().filter((agent) => this.isAgentAvailable(agent.id)),
      getAgentRevision: (agentId) => this.observeAgentModelRevision(agentId),
      isAgentAvailable: (agentId) => this.isAgentAvailable(agentId),
      getAgent: (agentId) => this.agents.get(agentId),
      getTask: (taskId) => this.lifecycle.taskMap.get(taskId),
      activeAssignments: () => this.lifecycle.activeAssignmentCount,
      dependenciesMet: (task) => this.lifecycle.dependenciesMet(task),
      collectPendingCandidates: () => this.lifecycle.collectPendingCandidates(),
      checkCapabilityMatch: (agent, task) => this.checkCapabilityMatch(agent, task),
      agentAffinity: (agent, task) => this.agentAffinity(agent, task),
      applyAssignmentDecision: (task, decision, onCommitted) =>
        this.applyAssignmentDecision(task, decision, onCommitted),
    });
    // 巡检定时器随构造启动（审计 A1#3）：此前随首个任务/首次分配才启动，
    // 「只提交从不分配」「只注册 agent」的部署里挂起 TTL 与 assigned/
    // running 超时都不会运行。构造即启动把巡检与调用路径彻底解耦；
    // unref() 保证空转巡检不阻止进程退出。
    this.ensureSweepTimer();
  }

  private get maxHistory(): number {
    return this.config.scheduling?.maxHistorySize ?? DEFAULT_MAX_HISTORY;
  }

  // Agent管理
  registerAgent(agent: Agent): void {
    // 重复 ID 拒绝（01#14）：静默覆盖会留下旧能力索引残留（新能力集
    // 不清理旧条目）与统计归零的半更新状态；本仓另两个调度器
    // （growth/batch-vcg）同场景均 throw——三调度器口径对齐
    if (this.agents.has(agent.id)) {
      throw new SchedulingError(`Agent already registered: ${agent.id}`);
    }
    validateAgentSchedulingFields(agent);
    this.agents.set(agent.id, agent);
    this.agentRevisions.set(agent.id, Symbol(agent.id));
    this.initializeQuantumState(agent);
    this.indexCapabilities(agent);
    this.agentStats.set(agent.id, { total: 0, byType: new Map() });
    this.emit('agent_registered', agent);
    logInfo('QuantumScheduler', `Agent registered: ${agent.name} (${agent.id})`);

    // 新agent加入后，尝试调度之前无agent可用的挂起任务
    if (this.config.scheduling?.autoSchedule !== false) {
      this.reschedulePendingTasks();
    }
  }

  unregisterAgent(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (agent) {
      this.agents.delete(agentId);
      this.agentRevisions.delete(agentId);
      this.observedAgentModels.delete(agentId);
      this.quantumState.delete(agentId);
      // 从能力索引中移除
      this.removeIndexedCapabilities(agentId);
      this.agentStats.delete(agentId);
      // 01#14 收尾：清扫其余 agent 纠缠数组中的悬挂引用——被注销 id 若
      // 残留在对端数组里，后续同 id 重注册会静默复活早已不存在的耦合
      // （buildBatchProblem 直接读这些数组构建哈密顿量耦合项）。
      for (const other of this.agents.values()) {
        if (other.quantumEntanglement.includes(agentId)) {
          other.quantumEntanglement = other.quantumEntanglement.filter((id) => id !== agentId);
          this.agentRevisions.set(other.id, Symbol(other.id));
        }
      }
      // The removed object may be reused by a synchronous re-registration
      // listener; clear its old reservation load before finalization emits.
      if (this.lifecycle.isAgentOccupied(agentId)) {
        agent.load = Math.max(0, agent.load - 1);
        if (agent.state === 'working' || agent.state === 'overloaded')
          agent.state = agent.load > AGENT_OVERLOAD_THRESHOLD ? 'overloaded' : 'idle';
      }
      try {
        this.lifecycle.failAgentAssignment(agentId);
      } finally {
        this.emit('agent_unregistered', agent);
      }
      logInfo('QuantumScheduler', `Agent unregistered: ${agent.name} (${agentId})`);
    }
  }

  private indexCapabilities(agent: Agent): void {
    const capabilities = [...new Set(agent.capabilities)];
    this.indexedCapabilitiesByAgent.set(agent.id, capabilities);
    for (const capability of capabilities) {
      let set = this.capabilityIndex.get(capability);
      if (!set) {
        set = new Set();
        this.capabilityIndex.set(capability, set);
      }
      set.add(agent.id);
    }
  }

  private removeIndexedCapabilities(agentId: string): void {
    for (const capability of this.indexedCapabilitiesByAgent.get(agentId) ?? []) {
      const set = this.capabilityIndex.get(capability);
      set?.delete(agentId);
      if (set?.size === 0) this.capabilityIndex.delete(capability);
    }
    this.indexedCapabilitiesByAgent.delete(agentId);
  }

  /** A shared registry's entanglement change invalidates frozen solver input. */
  invalidateAgentSchedulingModel(agentId: string): void {
    if (this.agents.has(agentId)) this.agentRevisions.set(agentId, Symbol(agentId));
  }

  updateAgent(agent: Partial<Agent> & { id: string }): void {
    const existing = this.agents.get(agent.id);
    if (existing) {
      const merged = { ...existing, ...agent };
      validateAgentSchedulingFields(merged);
      if (this.lifecycle.isAgentOccupied(agent.id)) {
        merged.load = Math.max(1, merged.load);
        if (merged.state === 'idle') merged.state = 'working';
      }
      // Preserve the live object shared by AgentManager and scheduler.
      // Assign only declared fields; an arbitrary runtime property cannot
      // replace its identity or prototype.
      Object.assign(existing, {
        name: merged.name,
        type: merged.type,
        capabilities:
          agent.capabilities === undefined ? merged.capabilities : [...merged.capabilities],
        state: merged.state,
        load: merged.load,
        position: merged.position,
        quantumEntanglement:
          agent.quantumEntanglement === undefined
            ? merged.quantumEntanglement
            : [...merged.quantumEntanglement],
        lastHeartbeat: merged.lastHeartbeat,
      });
      this.invalidateAgentSchedulingModel(agent.id);
      if (agent.capabilities !== undefined) {
        this.removeIndexedCapabilities(agent.id);
        this.indexCapabilities(existing);
      }
      this.emit('agent_updated', existing);
      if (
        this.config.scheduling?.autoSchedule !== false &&
        this.lifecycle.pendingTaskCount > 0 &&
        this.isAgentAvailable(agent.id)
      )
        this.reschedulePendingTasks();
    }
  }

  // Task管理（01#24：簿记委托 TaskLifecycleManager，门面签名不变）
  submitTask(task: Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'quantumState'>): Task {
    return this.lifecycle.submitTask(task);
  }

  /**
   * 状态机安全的任务状态更新：终结态（completed/failed/cancelled）走
   * completeTask 统一收尾（释放agent、级联、重调度）；中间态
   * （pending/assigned/running）只更新状态字段。此前任意非 completed
   * 入参都被静默当作失败收尾——updateTaskStatus(id, 'running') 实际
   * 会杀死任务（行为陷阱，已修复并由测试守护）。
   */
  updateTaskStatus(taskId: string, status: TaskStatus): void {
    this.lifecycle.updateTaskStatus(taskId, status);
  }

  // 任务完成/失败：更新状态、释放agent、触发挂起任务重调度
  completeTask(taskId: string, success = true, result?: unknown): boolean {
    return this.lifecycle.completeTask(taskId, success, result);
  }

  // 量子调度算法
  scheduleTask(taskId: string): SchedulingDecision | null {
    const task = this.lifecycle.taskMap.get(taskId);
    if (!task) {
      logDebug('QuantumScheduler', `Task not found: ${taskId}`);
      return null;
    }

    // 状态守卫：仅 pending 任务可进入调度（与 reschedulePendingTasks 的
    // 惰性状态检查对齐）。缺守卫时外部重试是天然触发场景：
    // 对 completed 任务重调会改回 assigned、随后被超时巡检改判 failed
    // （已完成任务被静默改判）；对 assigned/running 重调会覆盖
    // assignedAgentId、旧 agent 负载不回减、activeAssignments 重复递增。
    if (task.status !== 'pending') {
      logDebug(
        'QuantumScheduler',
        `Task ${taskId} not pending (status=${task.status}), refusing to schedule`,
      );
      return null;
    }

    // 依赖门控：前置任务未全部完成前不调度
    if (!validTaskSolverFields(task) || !this.lifecycle.dependenciesMet(task)) {
      logDebug('QuantumScheduler', `Task ${taskId} waiting for dependencies`);
      return null;
    }

    const decision = this.tryAssign(task, this.resolveCandidates(task));

    if (!decision) {
      logDebug('QuantumScheduler', `No available agents for task: ${taskId}`);
    }

    return decision;
  }

  // 对给定候选集做量子决策并完成分配（供直接调度与重调度共用）
  /** Detect raw live-object mutation even outside the supported registry events.
   * An unchanged heartbeat is not part of the model. The authoritative
   * reservation revision still rejects intervening occupancy/release ABA. */
  private observeAgentModelRevision(agentId: string): symbol | undefined {
    const agent = this.agents.get(agentId);
    if (agent?.id !== agentId || !this.validAgentModelFields(agent)) return undefined;
    const signature = JSON.stringify([
      agent.state,
      agent.load,
      agent.capabilities,
      agent.quantumEntanglement,
    ]);
    if (this.observedAgentModels.get(agentId) !== signature) {
      this.observedAgentModels.set(agentId, signature);
      this.invalidateAgentSchedulingModel(agentId);
    }
    return this.agentRevisions.get(agentId);
  }
  private validAgentStringList(value: unknown): boolean {
    if (!Array.isArray(value)) return false;
    for (const v of value as unknown[]) if (typeof v !== 'string') return false;
    return true;
  }
  private validAgentModelFields(agent: Agent): boolean {
    return (
      validSchedulerLoad(agent.load) &&
      this.validAgentStringList(agent.capabilities) &&
      this.validAgentStringList(agent.quantumEntanglement)
    );
  }
  private isAgentAvailable(agentId: string): boolean {
    const agent = this.agents.get(agentId);
    return (
      agent?.state === 'idle' &&
      agent.id === agentId &&
      this.validAgentModelFields(agent) &&
      !this.lifecycle.isAgentOccupied(agentId)
    );
  }

  private tryAssign(task: Task, candidates: Agent[]): SchedulingDecision | null {
    const live = candidates
      .map((agent) => this.agents.get(agent.id))
      .filter(
        (a): a is Agent =>
          a !== undefined && this.isAgentAvailable(a.id) && this.checkCapabilityMatch(a, task),
      );
    if (live.length === 0) return null;

    // 并发上限背压：占满后任务留待后续释放
    const maxConcurrent = this.config.scheduling?.maxConcurrentTasks;
    if (maxConcurrent != null && this.lifecycle.activeAssignmentCount >= maxConcurrent) {
      logDebug(
        'QuantumScheduler',
        `Concurrency limit reached (${maxConcurrent}), task ${task.id} deferred`,
      );
      return null;
    }

    const decision = this.makeQuantumDecision(task, live);
    const algorithm = this.config.scheduling?.quantumAlgorithm;
    const onCommitted =
      algorithm === 'quantum-qaoa' || algorithm === 'quantum-annealing'
        ? () => {
            this.engine.recordCommittedSingle(decision.probability);
          }
        : undefined;
    return this.applyAssignmentDecision(task, decision, onCommitted);
  }

  // 应用一次已生成的调度决策：占用agent、入历史、广播事件
  // （经典单任务路径与量子批量路径共用）
  private snapshotDecision(decision: SchedulingDecision): SchedulingDecision {
    return {
      ...decision,
      alternatives: decision.alternatives.map((a) => ({ ...a })),
    };
  }

  private applyAssignmentDecision(
    task: Task,
    decision: SchedulingDecision,
    onCommitted?: () => void,
  ): SchedulingDecision | null {
    const admitted = this.snapshotDecision(decision);
    const taskId = task.id;
    if (
      !this.lifecycle.assignTaskToAgent(taskId, admitted.agentId, () => {
        this.schedulingHistory.push(admitted);
        this.totalDecisions++;
        if (this.schedulingHistory.length > this.maxHistory)
          this.schedulingHistory.splice(0, this.schedulingHistory.length - this.maxHistory);
        onCommitted?.();
      })
    )
      return null;
    // Preserve event exception semantics, but not mutable shared audit records.
    for (const listener of this.rawListeners('task_scheduled'))
      Reflect.apply(listener, this, [{ taskId, decision: this.snapshotDecision(admitted) }]);

    logDebug('QuantumScheduler', `Task ${taskId} assigned to agent ${admitted.agentId}`);
    return this.snapshotDecision(admitted);
  }

  // 经能力索引求交得到空闲候选集，避免全agent扫描
  private resolveCandidates(task: Task): Agent[] {
    let candidateIds: Set<string> | null = null;

    for (const req of task.requirements) {
      if (req.type !== 'capability') continue;
      const set = this.capabilityIndex.get(req.name);
      if (!set) {
        return []; // 无任何agent具备该能力
      }
      if (candidateIds === null) {
        candidateIds = new Set(set);
      } else {
        for (const id of candidateIds) {
          if (!set.has(id)) candidateIds.delete(id);
        }
      }
      if (candidateIds.size === 0) return [];
    }

    const available: Agent[] = [];
    const source: Iterable<string> = candidateIds ?? this.agents.keys();
    for (const id of source) {
      const agent = this.agents.get(id);
      if (agent && this.isAgentAvailable(agent.id) && this.checkCapabilityMatch(agent, task)) {
        available.push(agent);
      }
    }
    return available;
  }

  // 挂起任务重调度：按分桶顺序（critical→low）遍历，免除排序。
  // 空闲池匹配：直接在空闲agent池内按能力筛选后量子评分分配，
  // 池空即全局终止——不受"空闲但能力不符"的agent干扰，
  // 每轮成本O(挂起任务+空闲池)，与挂起总量解耦。
  // （01#24：任务表与挂起桶归 TaskLifecycleManager，经只读视图与
  // 桶操作方法读写——遍历序与重建语义不变）
  reschedulePendingTasks(): number {
    const budget = this.config.scheduling?.pendingMatchingSweepMaxChecks ?? 0;
    return budget > 0 ? this.rescheduleMatchingPending(budget) : this.reschedulePendingGreedy();
  }

  /** Freeze a bounded explicit ready/available planning population. Unlike
   * one-round assignment, multiple nonoverlapping windows may name the same
   * agent. The explicit agent pool itself is bounded by current spare
   * concurrency, so no planned instant can exceed that snapshot limit. */
  private preparePendingFixedIntervalAudit<T extends PendingFixedIntervalAuditRequest>(
    input: T,
    allowGlobalCapacity = false,
  ) {
    const raw: unknown = input;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new SchedulingError('Invalid pending fixed interval audit');
    const r = structuredClone(input);
    const isArray = (x: unknown): boolean => Array.isArray(x);
    const arraysValid = isArray(r.agentIds) && isArray(r.windows) && isArray(r.offers);
    if (
      !arraysValid ||
      r.agentIds.length < 1 ||
      r.agentIds.length > 16 ||
      new Set(r.agentIds).size !== r.agentIds.length ||
      r.windows.length < 1 ||
      r.windows.length > 128 ||
      r.offers.length > r.windows.length * r.agentIds.length
    )
      throw new SchedulingError('Invalid bounded pending fixed interval population');
    const limit = Math.max(
      0,
      (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
        this.lifecycle.activeAssignmentCount,
    );
    if (!allowGlobalCapacity && r.agentIds.length > limit)
      throw new SchedulingError('Fixed interval audit pool exceeds current spare concurrency');
    const agents = r.agentIds.map((id) => {
      const agent = this.agents.get(id);
      if (agent === undefined || !this.isAgentAvailable(id))
        throw new SchedulingError('Fixed interval audit agent is not currently available');
      return agent;
    });
    const pending = new Map(this.lifecycle.collectPendingCandidates().map((t) => [t.id, t]));
    const seenTasks = new Set<string>();
    const tasks = r.windows.map((w) => {
      const rawWindow: unknown = w;
      if (
        typeof rawWindow !== 'object' ||
        rawWindow === null ||
        Array.isArray(rawWindow) ||
        seenTasks.has(w.taskId) ||
        !Number.isSafeInteger(w.start) ||
        w.start < 0 ||
        !Number.isSafeInteger(w.end) ||
        w.end <= w.start
      )
        throw new SchedulingError('Invalid or duplicate fixed interval audit window');
      const task = pending.get(w.taskId);
      if (task === undefined)
        throw new SchedulingError('Fixed interval audit task is not dependency-ready pending');
      seenTasks.add(w.taskId);
      return { task, window: w };
    });
    const agentSet = new Set(r.agentIds),
      offers = new Map<string, number>();
    const key = (taskId: string, agentId: string) => JSON.stringify([taskId, agentId]);
    for (const offer of r.offers) {
      const rawOffer: unknown = offer;
      if (
        typeof rawOffer !== 'object' ||
        rawOffer === null ||
        Array.isArray(rawOffer) ||
        !seenTasks.has(offer.taskId) ||
        !agentSet.has(offer.agentId) ||
        !Number.isSafeInteger(offer.value) ||
        offers.has(key(offer.taskId, offer.agentId))
      )
        throw new SchedulingError('Invalid duplicate or out-of-population fixed interval offer');
      offers.set(key(offer.taskId, offer.agentId), offer.value);
    }
    let eligiblePairs = 0;
    const model: FixedIntervalEligibleAssignmentRequest = {
      resources: r.agentIds,
      ...(allowGlobalCapacity ? { maxConcurrent: Math.min(limit, agents.length) } : {}),
      maxStates: r.maxStates,
      maxTransitions: r.maxTransitions,
      tasks: tasks.map(({ task, window }) => ({
        id: task.id,
        start: window.start,
        end: window.end,
        eligible: agents.flatMap((agent) => {
          const value = offers.get(key(task.id, agent.id));
          if (!this.checkCapabilityMatch(agent, task)) {
            if (value !== undefined)
              throw new SchedulingError('Fixed interval audit offer contradicts hard eligibility');
            return [];
          }
          if (value === undefined)
            throw new SchedulingError('Missing declared fixed interval eligible offer');
          eligiblePairs++;
          return [{ resource: agent.id, value }];
        }),
      })),
    };
    return {
      r,
      model,
      population: {
        taskIds: tasks.map((x) => x.task.id),
        agentIds: [...r.agentIds],
        eligiblePairs,
        eligibilityChecks: tasks.length * agents.length,
        spareConcurrency: limit === Infinity ? null : limit,
      },
    };
  }

  /** Read-only exact fixed-window recommendation for a snapshot, never a
   * prediction of future live readiness or a committed reservation. */
  inspectPendingFixedIntervalAdmission(input: PendingFixedIntervalAuditRequest) {
    const { model, population } = this.preparePendingFixedIntervalAudit(input);
    return {
      ...population,
      model,
      certificate: optimizeFixedIntervalEligibleAssignment(model),
      scope:
        'read-only-current-eligible-explicit-fixed-interval-plan-not-dispatch-or-reservation' as const,
    };
  }

  /** Exact ideal empty-seeded guarded quantum mixer probability audit on the
   * live hard graph. The model is historical immediately after return. */
  inspectPendingFixedIntervalGuardedSweep(input: PendingFixedIntervalGuardedAuditRequest) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input);
    const certificate = certifyFixedIntervalGuardedSweep({
      ...model,
      order: r.order,
      maxPairChecks: r.maxPairChecks,
      maxConflicts: r.maxConflicts,
      maxReplayWork: r.maxReplayWork,
      maxStateWork: r.maxStateWork,
    });
    return {
      ...population,
      model,
      certificate,
      scope:
        'read-only-live-hard-graph-exact-ideal-guarded-sweep-not-dispatch-or-hardware' as const,
    };
  }

  /** Compile and independently replay an exact Clifford+T logical wire-DAG
   * from the live point-in-time eligibility snapshot. No hardware dispatch. */
  inspectPendingFixedIntervalCliffordT(input: PendingFixedIntervalCliffordTAuditRequest) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input);
    const request: FixedIntervalGuardedCliffordTScheduleRequest = {
      ...r,
      resources: model.resources,
      tasks: model.tasks,
    };
    const certificate = scheduleFixedIntervalGuardedCliffordT(request);
    const replay = verifyFixedIntervalGuardedCliffordTSchedule(
      request,
      certificate,
      r.maxScheduleReplayGates,
    );
    return {
      ...population,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-hard-graph-exact-Clifford-T-wire-schedule-not-dispatch-or-hardware' as const,
    };
  }

  private preparePendingFixedIntervalRobustAudit<T extends PendingFixedIntervalRobustAuditRequest>(
    input: T,
  ) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input);
    const graph = {
      resources: model.resources,
      tasks: model.tasks,
      order: r.order,
      maxPairChecks: r.maxPairChecks,
      maxConflicts: r.maxConflicts,
      maxReplayWork: r.maxReplayWork,
    };
    const preparation: FixedIntervalGuardedRobustPreparationRequest = {
      ...r.error,
      ideal: { ...model, ...graph, maxStateWork: r.maxStateWork },
      factory: { ...r.factory, schedule: { ...r.compile, ...graph } },
    };
    return { r, model, population, preparation };
  }

  /** Bind ideal success, exact logical compilation and declared typed factory
   * reliability to one live eligibility snapshot, without dispatch. */
  inspectPendingFixedIntervalRobustPreparation(input: PendingFixedIntervalRobustAuditRequest) {
    const { model, population, preparation } = this.preparePendingFixedIntervalRobustAudit(input);
    const certificate = certifyFixedIntervalGuardedRobustPreparation(preparation);
    return {
      ...population,
      model,
      certificate,
      scope:
        'read-only-live-hard-graph-conditional-preparation-resource-audit-not-dispatch-or-hardware' as const,
    };
  }

  /** One frozen live eligibility graph for all matched order candidates. */
  inspectPendingFixedIntervalRobustOrderMenu(
    input: PendingFixedIntervalRobustOrderMenuAuditRequest,
  ) {
    const { r, model, population, preparation } =
      this.preparePendingFixedIntervalRobustAudit(input);
    const certificate = selectFixedIntervalGuardedRobustOrderMenu({
      preparation,
      orders: r.orders,
      maxOrderEvaluations: r.maxOrderEvaluations,
      maxTotalDeclaredCohortEvaluations: r.maxTotalDeclaredCohortEvaluations,
    });
    return {
      ...population,
      model,
      certificate,
      scope:
        'read-only-live-hard-graph-complete-matched-conditional-order-menu-not-dispatch-or-hardware' as const,
    };
  }

  /** Classical exact planning with the full caller-named available pool and
   * a separate global spare concurrency bound. Never send the higher-order
   * cap to the pair-conflict-only quantum compiler. */
  inspectPendingFixedIntervalGlobalCapacity(input: PendingFixedIntervalAuditRequest) {
    const { model, population } = this.preparePendingFixedIntervalAudit(input, true);
    return {
      ...population,
      model,
      certificate: optimizeFixedIntervalEligibleAssignment(model),
      scope:
        'read-only-live-hard-graph-global-concurrency-fixed-interval-classical-reference-not-dispatch' as const,
    };
  }

  /** Exact higher-order global-capacity QUBO derived from the actual spare
   * concurrency bound; do not route this graph through the pair-only mixer. */
  inspectPendingFixedIntervalGlobalCapacityQubo(
    input: PendingFixedIntervalGlobalCapacityQuboAuditRequest,
  ) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input, true);
    if (model.maxConcurrent === undefined)
      throw new SchedulingError('Missing explicit global interval capacity');
    const request: FixedIntervalGlobalCapacityQuboRequest = {
      ...r,
      resources: model.resources,
      tasks: model.tasks,
      maxConcurrent: model.maxConcurrent,
    };
    const certificate = compileFixedIntervalGlobalCapacityQubo(request);
    const replay = verifyFixedIntervalGlobalCapacityQubo(
      request,
      certificate,
      r.maxBaseReplayWork,
      r.maxPolynomialReplayWork,
    );
    return {
      ...population,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-hard-graph-exact-global-capacity-QUBO-not-dispatch-or-hardware' as const,
    };
  }

  /** Actual spare concurrency binds the higher-order insertion guard. Unlike
   * the pair-only route, the available pool may exceed the global capacity. */
  inspectPendingFixedIntervalGlobalGuardedSweep(
    input: PendingFixedIntervalGlobalGuardedAuditRequest,
  ) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input, true);
    if (model.maxConcurrent === undefined)
      throw new SchedulingError('Missing explicit global interval capacity');
    const request: FixedIntervalGlobalCapacityGuardedSweepRequest = {
      ...r,
      resources: model.resources,
      tasks: model.tasks,
      maxConcurrent: model.maxConcurrent,
    };
    return {
      ...population,
      model,
      certificate: certifyFixedIntervalGlobalCapacityGuardedSweep(request),
      scope:
        'read-only-live-hard-graph-higher-order-global-guarded-sweep-not-dispatch-or-hardware' as const,
    };
  }

  /** Compile and independently replay the higher-order guard on the actual
   * eligible graph and global capacity, retaining signed exact angles. */
  inspectPendingFixedIntervalGlobalGuardedLogical(
    input: PendingFixedIntervalGlobalGuardedLogicalAuditRequest,
  ) {
    const { r, model, population } = this.preparePendingFixedIntervalAudit(input, true);
    if (model.maxConcurrent === undefined)
      throw new SchedulingError('Missing explicit global interval capacity');
    const request = {
      ...r,
      resources: model.resources,
      tasks: model.tasks,
      maxConcurrent: model.maxConcurrent,
    };
    const certificate = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(request);
    const replay = verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(
      request,
      certificate,
      r.maxGateReplayWork,
    );
    return {
      ...population,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-hard-graph-higher-order-global-guarded-logical-compile-not-dispatch-or-hardware' as const,
    };
  }

  /**
   * Read-only admission of a declared neutral-atom composition menu over
   * actual dependency-ready pending task IDs. The caller explicitly supplies
   * the physical reserve and native layers; this does not reserve a QPU,
   * change lifecycle state, assign agents, or dispatch to hardware.
   */
  private preparePendingNeutralAtomMultiprogramPopulation<
    T extends Pick<NeutralAtomMultiprogramMenuRequest, 'common'>,
  >(input: T) {
    const raw: unknown = input;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new SchedulingError('Invalid pending neutral-atom multiprogram menu');
    const r = structuredClone(input);
    const isObject = (x: unknown): boolean =>
      typeof x === 'object' && x !== null && !Array.isArray(x);
    if (!isObject(r.common) || !isObject(r.common.composition))
      throw new SchedulingError('Invalid pending neutral-atom common composition');
    const jobs = r.common.composition.jobs;
    const isArray = (x: unknown): boolean => Array.isArray(x);
    if (!isArray(jobs) || jobs.length < 1 || jobs.length > 256)
      throw new SchedulingError('Invalid pending neutral-atom job population');
    const taskIds = jobs.map((j) => j.id);
    if (new Set(taskIds).size !== taskIds.length)
      throw new SchedulingError('Duplicate pending neutral-atom task identity');
    const pending = new Map(this.lifecycle.collectPendingCandidates().map((t) => [t.id, t]));
    if (taskIds.some((id) => !pending.has(id)))
      throw new SchedulingError('Neutral-atom menu task is not dependency-ready pending');
    const limit = Math.max(
      0,
      (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
        this.lifecycle.activeAssignmentCount,
    );
    if (taskIds.length > limit)
      throw new SchedulingError('Neutral-atom menu population exceeds current spare concurrency');
    return {
      r,
      taskIds,
      spareConcurrency: limit === Infinity ? null : limit,
      jobPriorities: taskIds.map((jobId) => ({
        jobId,
        priority: pending.get(jobId)!.priority,
      })),
    };
  }

  inspectPendingNeutralAtomMultiprogramMenu(input: NeutralAtomMultiprogramMenuRequest) {
    const { r, taskIds, spareConcurrency } =
      this.preparePendingNeutralAtomMultiprogramPopulation(input);
    const certificate = selectNeutralAtomMultiprogramMenu(r),
      replay = verifyNeutralAtomMultiprogramMenu(r, certificate);
    return {
      taskIds,
      spareConcurrency,
      certificate,
      replay,
      scope:
        'read-only-live-pending-task-population-declared-neutral-atom-menu-not-dispatch-reservation-or-hardware' as const,
    };
  }

  /** Lexicographic live priority tiers are derived from actual pending tasks,
   * never from caller-supplied weights or fabricated task priority labels. */
  inspectPendingNeutralAtomPriorityMultiprogramMenu(
    input: Omit<NeutralAtomMultiprogramMenuRequest, 'objective'>,
  ) {
    const { r, taskIds, spareConcurrency, jobPriorities } =
      this.preparePendingNeutralAtomMultiprogramPopulation(input);
    const request = { menu: r, jobPriorities },
      certificate = selectNeutralAtomPriorityMultiprogramMenu(request),
      replay = verifyNeutralAtomPriorityMultiprogramMenu(request, certificate);
    return {
      taskIds,
      spareConcurrency,
      jobPriorities,
      certificate,
      replay,
      scope:
        'read-only-live-pending-priority-tiers-declared-neutral-atom-menu-not-dispatch-reservation-or-hardware' as const,
    };
  }

  /** Read-only protected backfill audit over actual dependency-ready
   * pending task priority tiers and current spare concurrency. The caller's
   * declared physical resource ledger is not a live hardware reservation. */
  inspectPendingProtectedBackfill(input: NonpreemptiveProtectedBackfillRequest) {
    const r = structuredClone(input),
      isArray = (x: unknown): boolean => Array.isArray(x);
    if (!isArray(r.backfill) || !isArray(r.resources) || !isArray(r.existing))
      throw new SchedulingError('Invalid protected backfill request');
    const taskIds = [r.protectedJob.id, ...r.backfill.map((x) => x.id)];
    if (new Set(taskIds).size !== taskIds.length)
      throw new SchedulingError('Duplicate protected backfill task identity');
    const pending = new Map(this.lifecycle.collectPendingCandidates().map((t) => [t.id, t]));
    const tasks = taskIds.map((id) => {
      const t = pending.get(id);
      if (!t) throw new SchedulingError('Protected backfill task is not dependency-ready pending');
      return t;
    });
    const high = PRIORITY_ORDER.indexOf(tasks[0]!.priority);
    if (tasks.slice(1).some((t) => PRIORITY_ORDER.indexOf(t.priority) <= high))
      throw new SchedulingError('Backfill candidate is not strictly lower live priority');
    const limit = Math.max(
      0,
      (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
        this.lifecycle.activeAssignmentCount,
    );
    if (limit === 0)
      throw new SchedulingError('No current spare concurrency for protected backfill');
    const slot = '__scheduler_spare_concurrency_snapshot__';
    if (r.resources.some((x) => x.id === slot))
      throw new SchedulingError('Reserved scheduler concurrency resource identity');
    const unit = { resourceId: slot, units: 1 };
    const model: NonpreemptiveProtectedBackfillRequest =
      limit === Infinity
        ? r
        : {
            ...r,
            resources: [...r.resources, { id: slot, capacity: limit }],
            protectedJob: {
              ...r.protectedJob,
              demand: [...r.protectedJob.demand, unit],
            },
            backfill: r.backfill.map((x) => ({
              ...x,
              demand: [...x.demand, unit],
              cleanupDemand: [...(x.cleanupDemand ?? x.demand), unit],
            })),
          };
    const certificate = planNonpreemptiveProtectedBackfill(model),
      replay = verifyNonpreemptiveProtectedBackfill(model, certificate);
    return {
      taskIds,
      priorities: tasks.map((t) => ({ taskId: t.id, priority: t.priority })),
      spareConcurrency: limit === Infinity ? null : limit,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-pending-priority-and-spare-concurrency-declared-protected-backfill-not-dispatch-reservation-or-hardware' as const,
    };
  }

  /** Derive protected and lower-job order from the actual ready pending
   * priority buckets, then independently replay conservative reservations.
   * Caller timing/physical demands remain declared, not hardware state. */
  private preparePendingProtectedQueueModel(
    input: NonpreemptiveProtectedQueueBackfillRequest,
    requireCompleteReadyProtectedTier = false,
  ) {
    const r = structuredClone(input),
      isArray = (x: unknown): boolean => Array.isArray(x);
    if (
      !isArray(r.protectedJobs) ||
      !isArray(r.backfill) ||
      !isArray(r.resources) ||
      r.protectedJobs.length < 1
    )
      throw new SchedulingError('Invalid protected queue backfill manifest');
    const ids = [...r.protectedJobs.map((x) => x.id), ...r.backfill.map((x) => x.id)];
    if (new Set(ids).size !== ids.length)
      throw new SchedulingError('Duplicate protected queue task identity');
    const ready = this.lifecycle.collectPendingCandidates(),
      pending = new Map(ready.map((t, i) => [t.id, { task: t, index: i }]));
    if (ids.some((id) => !pending.has(id)))
      throw new SchedulingError('Protected queue backfill task is not dependency-ready pending');
    const orderedProtected = [...r.protectedJobs].sort(
      (a, b) => pending.get(a.id)!.index - pending.get(b.id)!.index,
    );
    const orderedBackfill = [...r.backfill].sort(
      (a, b) => pending.get(a.id)!.index - pending.get(b.id)!.index,
    );
    const last = PRIORITY_ORDER.indexOf(
      pending.get(orderedProtected[orderedProtected.length - 1]!.id)!.task.priority,
    );
    if (
      orderedBackfill.some((x) => PRIORITY_ORDER.indexOf(pending.get(x.id)!.task.priority) <= last)
    )
      throw new SchedulingError(
        'Backfill candidate is not strictly lower than all protected live priorities',
      );
    if (requireCompleteReadyProtectedTier) {
      const declared = new Set(orderedProtected.map((x) => x.id));
      if (ready.some((t) => PRIORITY_ORDER.indexOf(t.priority) <= last && !declared.has(t.id)))
        throw new SchedulingError(
          'Joint backfill omitted a ready task at or above the protected priority tier',
        );
    }
    const limit = Math.max(
      0,
      (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
        this.lifecycle.activeAssignmentCount,
    );
    if (limit === 0) throw new SchedulingError('No current spare concurrency for protected queue');
    const slot = '__scheduler_spare_concurrency_snapshot__',
      unit = { resourceId: slot, units: 1 };
    if (r.resources.some((x) => x.id === slot))
      throw new SchedulingError('Reserved scheduler concurrency resource identity');
    const ordered = {
      ...r,
      protectedJobs: orderedProtected,
      backfill: orderedBackfill,
    };
    const model: NonpreemptiveProtectedQueueBackfillRequest =
      limit === Infinity
        ? ordered
        : {
            ...ordered,
            resources: [...ordered.resources, { id: slot, capacity: limit }],
            protectedJobs: orderedProtected.map((x) => ({
              ...x,
              demand: [...x.demand, unit],
            })),
            backfill: orderedBackfill.map((x) => ({
              ...x,
              demand: [...x.demand, unit],
              cleanupDemand: [...(x.cleanupDemand ?? x.demand), unit],
            })),
          };
    return {
      protectedTaskIds: orderedProtected.map((x) => x.id),
      backfillTaskIds: orderedBackfill.map((x) => x.id),
      priorities: [...orderedProtected, ...orderedBackfill].map((x) => ({
        taskId: x.id,
        priority: pending.get(x.id)!.task.priority,
      })),
      spareConcurrency: limit === Infinity ? null : limit,
      model,
    };
  }
  inspectPendingProtectedQueueBackfill(input: NonpreemptiveProtectedQueueBackfillRequest) {
    const population = this.preparePendingProtectedQueueModel(input);
    const certificate = planNonpreemptiveProtectedQueueBackfill(population.model),
      replay = verifyNonpreemptiveProtectedQueueBackfill(population.model, certificate);
    return {
      ...population,
      certificate,
      replay,
      scope:
        'read-only-live-ordered-pending-priority-and-spare-concurrency-declared-protected-queue-not-dispatch-reservation-or-hardware' as const,
    };
  }

  /** Use the same actual ready-priority and spare-concurrency snapshot to
   * inspect a declared joint resource-calendar and one-use Bell-pair
   * candidate menu. The staged traces do not predict alternate histories. */
  private preparePendingProtectedResourceBellMenuModel<
    T extends Omit<ProtectedResourceBellBackfillMenuRequest, 'sources'>,
  >(input: T) {
    const r = structuredClone(input),
      population = this.preparePendingProtectedQueueModel(r.queue, true);
    const order = population.backfillTaskIds;
    const candidates = r.candidates.map((c) => {
      const ids = new Set(c.backfillIds);
      if (ids.size !== c.backfillIds.length || c.backfillIds.some((id) => !order.includes(id)))
        throw new SchedulingError(
          'Joint Bell backfill candidate changes original lower job identity population',
        );
      return { ...c, backfillIds: order.filter((id) => ids.has(id)) };
    });
    const model = { ...r, queue: population.model, candidates };
    return { population, model };
  }
  inspectPendingProtectedResourceBellBackfillMenu(input: ProtectedResourceBellBackfillMenuRequest) {
    const { population, model } = this.preparePendingProtectedResourceBellMenuModel(input);
    const certificate = selectProtectedResourceBellBackfillMenu(model),
      replay = verifyProtectedResourceBellBackfillMenu(model, certificate);
    return {
      protectedTaskIds: population.protectedTaskIds,
      backfillTaskIds: population.backfillTaskIds,
      priorities: population.priorities,
      spareConcurrency: population.spareConcurrency,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-ready-priority-declared-joint-resource-Bell-backfill-menu-not-dispatch-reservation-or-hardware' as const,
    };
  }

  /** Require one common lower admission set across the caller's complete
   * declared finite scenario list, using actual ready protected tiers.
   * No guarantee of scenario exhaustiveness or a nonanticipative pair policy. */
  inspectPendingRobustProtectedResourceBellBackfillMenu(
    input: RobustProtectedResourceBellBackfillMenuRequest,
  ) {
    const r = structuredClone(input),
      { population, model: common } = this.preparePendingProtectedResourceBellMenuModel(r.common),
      model = { ...r, common };
    const certificate = selectRobustProtectedResourceBellBackfillMenu(model),
      replay = verifyRobustProtectedResourceBellBackfillMenu(model, certificate);
    return {
      protectedTaskIds: population.protectedTaskIds,
      backfillTaskIds: population.backfillTaskIds,
      priorities: population.priorities,
      spareConcurrency: population.spareConcurrency,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-ready-protected-priority-declared-robust-resource-Bell-subset-not-dispatch-reservation-or-hardware' as const,
    };
  }

  revalidatePendingRobustProtectedResourceBellBackfillMenu(
    input: RobustProtectedResourceBellBackfillMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingRobustProtectedResourceBellBackfillMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'robust-protected-resource-Bell-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingRobustProtectedResourceBellBackfillMenu(input);
      const snapshot = (x: typeof current) => [
        x.protectedTaskIds,
        x.backfillTaskIds,
        x.priorities,
        x.spareConcurrency,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live protected tier, resource calendar or declared scenario population changed',
        );
      const replay = verifyRobustProtectedResourceBellBackfillMenu(
        current.model,
        claimed.certificate,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay) ||
        replay.certificate.selectedId === null
      )
        return withheld('Original common candidate feasibility proof missing or changed');
      return {
        status: 'revalidated-current-declared-robust-protected-resource-Bell-menu' as const,
        certificate: {
          selectedId: replay.certificate.selectedId,
          artifactDigest: replay.certificate.artifactDigest,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Verify actual ready priority resource protection and a common
   * nonanticipative Bell policy over the explicitly declared exogenous
   * window observation histories. No lifecycle state transition. */
  inspectPendingRobustNonanticipativeProtectedBellMenu(
    input: RobustNonanticipativeProtectedBellMenuRequest,
  ) {
    const r = structuredClone(input),
      { population, model: common } = this.preparePendingProtectedResourceBellMenuModel(
        r.robust.common,
      ),
      model = { ...r, robust: { ...r.robust, common } };
    const certificate = selectRobustNonanticipativeProtectedBellMenu(model),
      replay = verifyRobustNonanticipativeProtectedBellMenu(model, certificate);
    return {
      protectedTaskIds: population.protectedTaskIds,
      backfillTaskIds: population.backfillTaskIds,
      priorities: population.priorities,
      spareConcurrency: population.spareConcurrency,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-ready-protected-priority-declared-nonanticipative-exogenous-window-menu-not-dispatch-reservation-or-hardware' as const,
    };
  }

  revalidatePendingRobustNonanticipativeProtectedBellMenu(
    input: RobustNonanticipativeProtectedBellMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingRobustNonanticipativeProtectedBellMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'robust-nonanticipative-protected-Bell-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingRobustNonanticipativeProtectedBellMenu(input);
      const snapshot = (x: typeof current) => [
        x.protectedTaskIds,
        x.backfillTaskIds,
        x.priorities,
        x.spareConcurrency,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live priority closure, resource calendar or scenario model changed',
        );
      const replay = verifyRobustNonanticipativeProtectedBellMenu(
        current.model,
        claimed.certificate,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay) ||
        replay.certificate.selectedId === null
      )
        return withheld(
          'Original common nonanticipative protected Bell candidate proof missing or changed',
        );
      return {
        status: 'revalidated-current-declared-robust-nonanticipative-protected-Bell-menu' as const,
        certificate: {
          selectedId: replay.certificate.selectedId,
          artifactDigest: replay.certificate.artifactDigest,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Complete ready protected tiers and original staged Bell traces must
   * still agree before accepting a prior read-only joint menu certificate.
   * No resource or pair is consumed and no task is dispatched here. */
  revalidatePendingProtectedResourceBellBackfillMenu(
    input: ProtectedResourceBellBackfillMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingProtectedResourceBellBackfillMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'protected-resource-Bell-menu-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingProtectedResourceBellBackfillMenu(input);
      const snapshot = (x: typeof current) => [
        x.protectedTaskIds,
        x.backfillTaskIds,
        x.priorities,
        x.spareConcurrency,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(claimed)) !== JSON.stringify(snapshot(current)))
        return withheld(
          'Original live ready protected tiers, concurrency, resource calendar or Bell trace changed',
        );
      const replay = verifyProtectedResourceBellBackfillMenu(current.model, claimed.certificate);
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original joint resource and Bell-pair certificate differs or was withheld',
        );
      if (replay.certificate.selectedId === null)
        return withheld('No eligible original candidate remains independently verified');
      return {
        status: 'revalidated-current-declared-protected-resource-Bell-menu' as const,
        certificate: {
          selectedId: replay.certificate.selectedId,
          artifactDigest: replay.certificate.artifactDigest,
          rows: replay.certificate.rows,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Recheck a previously inspected protected-queue proposal against the
   * actual current pending priority and spare-concurrency snapshot and the
   * caller's current declared calendar. No automatic task transition. */
  revalidatePendingProtectedQueueBackfill(
    input: NonpreemptiveProtectedQueueBackfillRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingProtectedQueueBackfill']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'protected-queue-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingProtectedQueueBackfill(input);
      if (
        JSON.stringify([
          claimed.protectedTaskIds,
          claimed.backfillTaskIds,
          claimed.priorities,
          claimed.spareConcurrency,
          claimed.model,
        ]) !==
        JSON.stringify([
          current.protectedTaskIds,
          current.backfillTaskIds,
          current.priorities,
          current.spareConcurrency,
          current.model,
        ])
      )
        return withheld(
          'Original protected priority, readiness, concurrency or declared calendar changed',
        );
      const replay = verifyNonpreemptiveProtectedQueueBackfill(current.model, claimed.certificate);
      if (!replay.certificate || replay.certificate.digest !== current.replay.certificate?.digest)
        return withheld(
          'Original protected queue proof withheld or no longer matches current model',
        );
      return {
        status: 'revalidated-current-declared-protected-queue' as const,
        certificate: {
          digest: replay.certificate.digest,
          protectedReservations: replay.certificate.protectedReservations,
          acceptedBackfillIds: replay.certificate.acceptedBackfillIds,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Inspect one declared dual-conveyor repeated syndrome plan against
   * actual dependency-ready priority and current spare concurrency. This
   * is a read-only planning certificate, not hardware resources or dispatch. */
  private prepareHighestReadyTaskSnapshot(taskId: string, label: string) {
    const ready = this.lifecycle.collectPendingCandidates(),
      spare = Math.max(
        0,
        (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
          this.lifecycle.activeAssignmentCount,
      );
    return captureHighestReadyTaskPlanIdentity(ready, taskId, spare, label);
  }
  inspectPendingPackedDualSpinRepeatedFaultPlan(
    taskId: string,
    input: PackedDualSpinRepeatedFaultArtifactRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin rail');
    const model = structuredClone(input),
      certificate = compilePackedDualSpinRepeatedFaultArtifact(model),
      replay = verifyPackedDualSpinRepeatedFaultArtifact(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-ready-highest-priority-declared-dual-spin-repeated-fault-plan-not-dispatch-reservation-or-hardware' as const,
    };
  }

  revalidatePendingPackedDualSpinRepeatedFaultPlan(
    taskId: string,
    input: PackedDualSpinRepeatedFaultArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinRepeatedFaultPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-plan-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinRepeatedFaultPlan(taskId, input);
      const snapshot = (x: typeof current) => [
        x.taskId,
        x.priority,
        x.readyTaskIds,
        x.readyPriorityOrder,
        x.spareConcurrency,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live ready priority population, spare concurrency or declared spin rail model changed',
        );
      const replay = verifyPackedDualSpinRepeatedFaultArtifact(current.model, claimed.certificate);
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original independently verified spin rail repeated fault artifact no longer matches',
        );
      return {
        status: 'revalidated-current-pending-packed-dual-spin-repeated-fault-plan' as const,
        certificate: {
          taskId,
          artifactDigest: replay.certificate.artifactDigest,
          repeatedResources: replay.certificate.repeatedResources,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Read-only plan using declared independent Pauli location likelihoods,
   * never an asserted physical device rate or permission to dispatch. */
  inspectPendingPackedDualSpinDecoderEnvelopePlan(
    taskId: string,
    input: PackedDualSpinDecoderEnvelopeArtifactRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin rail decoder'),
      model = structuredClone(input),
      certificate = compilePackedDualSpinDecoderEnvelopeArtifact(model),
      replay = verifyPackedDualSpinDecoderEnvelopeArtifact(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      declaredModelRiskCapCertified:
        replay.certificate?.risk.classification === 'declared-model-risk-cap-certified',
      scope:
        'read-only-live-highest-ready-declared-dual-spin-decoder-envelope-not-physical-risk-or-dispatch' as const,
    };
  }
  revalidatePendingPackedDualSpinDecoderEnvelopePlan(
    taskId: string,
    input: PackedDualSpinDecoderEnvelopeArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinDecoderEnvelopePlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-decoder-plan-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinDecoderEnvelopePlan(taskId, input),
        snapshot = (x: typeof current) => [
          x.taskId,
          x.priority,
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.spareConcurrency,
          x.model,
          x.scope,
          x.declaredModelRiskCapCertified,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live ready priority population, spare concurrency, model or declared risk classification changed',
        );
      const replay = verifyPackedDualSpinDecoderEnvelopeArtifact(
        current.model,
        claimed.certificate,
      );
      if (
        !current.declaredModelRiskCapCertified ||
        replay.certificate?.risk.classification !== 'declared-model-risk-cap-certified' ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original independent declared risk upper cap is not currently certified');
      return {
        status:
          'revalidated-current-pending-packed-dual-spin-declared-decoder-envelope-plan' as const,
        certificate: {
          taskId,
          artifactDigest: replay.certificate.artifactDigest,
          repeatedResources: replay.certificate.repeatedResources,
          risk: replay.certificate.risk,
          actualPhysicalLogicalFailureRateEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Bind original weighted refinement-qualified compiler candidates to
   * the actual highest dependency-ready task and spare concurrency. */
  inspectPendingPackedDualSpinWeightedSafeRewriteMenu(
    taskId: string,
    input: PackedDualSpinWeightedSafeRewriteMenuRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin weighted safe rewrite'),
      model = structuredClone(input),
      certificate = selectPackedDualSpinWeightedSafeRewriteMenu(model),
      replay = verifyPackedDualSpinWeightedSafeRewriteMenu(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-highest-ready-declared-spin-weighted-safe-rewrite-menu-not-dispatch-or-physical-noise' as const,
    };
  }

  revalidatePendingPackedDualSpinWeightedSafeRewriteMenu(
    taskId: string,
    input: PackedDualSpinWeightedSafeRewriteMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinWeightedSafeRewriteMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-weighted-safe-rewrite-menu-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinWeightedSafeRewriteMenu(taskId, input);
      if (!sameReadyTaskPlanIdentity(current, claimed))
        return withheld(
          'Original live ready tier, spare concurrency or weighted rewrite model changed',
        );
      const replay = verifyPackedDualSpinWeightedSafeRewriteMenu(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        e.selectedId === null ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original weighted refinement-qualified resource selection unavailable or changed',
        );
      return {
        status: 'revalidated-current-pending-packed-dual-spin-weighted-safe-rewrite-menu' as const,
        certificate: {
          taskId,
          selectedId: e.selectedId,
          artifactDigest: e.artifactDigest,
          fullZXEquivalenceEstablished: false as const,
          physicalNoiseProbabilityEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Compare original vs exact-equivalent progressive CNOT word in the
   * declared dynamic QSM model for one actual highest-ready task. */
  inspectPendingProgressiveCnotQsmDynamicComparison(
    taskId: string,
    input: {
      readonly model: ProgressiveCnotQsmDynamicComparisonRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Distributed CNOT QSM comparison',
      ),
      model = structuredClone(input);
    if (
      !Number.isSafeInteger(model.maximumIdealDirectBellPairs) ||
      model.maximumIdealDirectBellPairs < 0
    )
      throw new SchedulingError('Invalid declared CNOT QSM direct Bell pair cap');
    const certificate = compileProgressiveCnotQsmDynamicComparison(model.model),
      replay = verifyProgressiveCnotQsmDynamicComparison(model.model, certificate),
      metrics = replay.certificate?.metrics,
      selectedPairs =
        metrics?.selected === 'original'
          ? metrics.originalIdealDirectBellPairs
          : metrics?.selected === 'optimized'
            ? metrics.optimizedIdealDirectBellPairs
            : null,
      admittedOnDeclaredModel =
        selectedPairs !== null && selectedPairs <= model.maximumIdealDirectBellPairs;
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      selectedPairs,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-declared-progressive-CNOT-QSM-comparison-not-dispatch-or-hardware' as const,
    };
  }
  revalidatePendingProgressiveCnotQsmDynamicComparison(
    taskId: string,
    input: {
      readonly model: ProgressiveCnotQsmDynamicComparisonRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingProgressiveCnotQsmDynamicComparison']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-progressive-CNOT-QSM-comparison-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingProgressiveCnotQsmDynamicComparison(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.selectedPairs, current.admittedOnDeclaredModel],
          [claimed.selectedPairs, claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier or declared CNOT QSM input changed');
      const replay = verifyProgressiveCnotQsmDynamicComparison(
          current.model.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !current.admittedOnDeclaredModel ||
        e.metrics.selected === null ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original exact CNOT/QSM comparison not independently admitted');
      return {
        status: 'revalidated-current-pending-progressive-CNOT-QSM-comparison' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          metrics: e.metrics,
          physicalNetworkTimingOrFidelityEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Exact finite declared dynamic QSM site/move menu for the current
   * highest-ready task, no live network reservation or dispatch. */
  inspectPendingQsmDynamicHomeSearch(
    taskId: string,
    input: {
      readonly model: FiniteQsmDynamicHomeSearchRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Distributed dynamic QSM'),
      model = structuredClone(input);
    if (
      !Number.isSafeInteger(model.maximumIdealDirectBellPairs) ||
      model.maximumIdealDirectBellPairs < 0
    )
      throw new SchedulingError('Invalid declared dynamic QSM ideal direct Bell pair cap');
    const certificate = searchFiniteQsmDynamicHome(model.model),
      replay = verifyFiniteQsmDynamicHomeSearch(model.model, certificate),
      selected = replay.certificate?.selected,
      admittedOnDeclaredModel =
        selected !== null &&
        selected !== undefined &&
        selected.totalIdealDirectBellPairs <= model.maximumIdealDirectBellPairs;
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-declared-QSM-dynamic-site-move-menu-not-reservation-or-dispatch' as const,
    };
  }
  revalidatePendingQsmDynamicHomeSearch(
    taskId: string,
    input: {
      readonly model: FiniteQsmDynamicHomeSearchRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingQsmDynamicHomeSearch']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-QSM-dynamic-home-search-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingQsmDynamicHomeSearch(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModel],
          [claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier, spare capacity or dynamic QSM model changed');
      const replay = verifyFiniteQsmDynamicHomeSearch(current.model.model, claimed.certificate),
        e = replay.certificate;
      if (
        !e?.selected ||
        !current.admittedOnDeclaredModel ||
        e.selected.totalIdealDirectBellPairs > current.model.maximumIdealDirectBellPairs ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original independently verified declared dynamic QSM selection unavailable or over cap',
        );
      return {
        status: 'revalidated-current-pending-QSM-dynamic-home-search' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          selected: e.selected,
          globalAuxiliaryEvictionOptimumEstablished: false as const,
          physicalNetworkTimingOrFidelityEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Require exact ideal data action and clean auxiliary return in small
   * fixed-gate dynamic QSM selections, in addition to declared Bell cost. */
  inspectPendingExactSmallQsmDynamicHomeSearch(
    taskId: string,
    input: {
      readonly model: FiniteQsmDynamicHomeSearchRequest;
      readonly maximumIdealDirectBellPairs: number;
      readonly semanticCaps: Omit<ExactSmallQsmDynamicTraceSemanticsRequest, 'trace'>;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Exact small dynamic QSM semantics',
      ),
      model = structuredClone(input),
      search = this.inspectPendingQsmDynamicHomeSearch(taskId, {
        model: model.model,
        maximumIdealDirectBellPairs: model.maximumIdealDirectBellPairs,
      }),
      selected = search.replay.certificate?.selected,
      originalSelected = search.certificate.certificate?.selected;
    const semanticInput: ExactSmallQsmDynamicTraceSemanticsRequest | null =
      selected && search.admittedOnDeclaredModel
        ? { ...model.semanticCaps, trace: { ...model.model.common, steps: selected.steps } }
        : null;
    const semantic = semanticInput
      ? certifyExactSmallQsmDynamicTraceSemantics(semanticInput)
      : null;
    const semanticReplay =
      semanticInput && semantic
        ? verifyExactSmallQsmDynamicTraceSemantics(semanticInput, semantic)
        : null;
    const admittedOnExactIdealModel = !!(
      selected &&
      originalSelected &&
      semantic?.certificate &&
      semanticReplay?.certificate &&
      JSON.stringify(semantic.certificate.trace) === JSON.stringify(originalSelected.proof) &&
      JSON.stringify(semantic.certificate.traceReplay) === JSON.stringify(originalSelected.replay)
    );
    return {
      ...snapshot,
      model,
      search,
      semanticInput,
      semantic,
      semanticReplay,
      admittedOnExactIdealModel,
      scope:
        'read-only-live-highest-ready-exact-small-QSM-data-and-clean-auxiliary-admission-not-physical-teleportation-or-dispatch' as const,
    };
  }

  revalidatePendingExactSmallQsmDynamicHomeSearch(
    taskId: string,
    input: {
      readonly model: FiniteQsmDynamicHomeSearchRequest;
      readonly maximumIdealDirectBellPairs: number;
      readonly semanticCaps: Omit<ExactSmallQsmDynamicTraceSemanticsRequest, 'trace'>;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingExactSmallQsmDynamicHomeSearch']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-exact-small-QSM-dynamic-search-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingExactSmallQsmDynamicHomeSearch(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnExactIdealModel],
          [claimed.admittedOnExactIdealModel],
        )
      )
        return withheld('Original ready tier, spare capacity or exact semantic model changed');
      const searchReplay = this.revalidatePendingQsmDynamicHomeSearch(
        taskId,
        {
          model: current.model.model,
          maximumIdealDirectBellPairs: current.model.maximumIdealDirectBellPairs,
        },
        claimed.search,
      );
      if (
        !current.admittedOnExactIdealModel ||
        !searchReplay.certificate ||
        !current.semanticInput ||
        !claimed.semantic ||
        !claimed.semanticInput
      )
        return withheld('Original resource or exact semantic selection unavailable');
      if (JSON.stringify(current.semanticInput) !== JSON.stringify(claimed.semanticInput))
        return withheld('Exact semantic trace changed');
      const replay = verifyExactSmallQsmDynamicTraceSemantics(
        current.semanticInput,
        claimed.semantic,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.semanticReplay?.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.semanticReplay)
      )
        return withheld('Independent exact ideal semantics do not verify');
      return {
        status: 'revalidated-current-pending-exact-small-QSM-dynamic-search' as const,
        certificate: {
          taskId,
          selected: searchReplay.certificate.selected,
          verifiedBasisInputs: replay.certificate.verifiedBasisInputs,
          semanticArtifactDigest: replay.certificate.artifactDigest,
          exactIdealDataActionAndCleanAuxiliaryReturn: true as const,
          physicalTeleportationProtocolEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Read-only exact continuation-policy selection for a current
   * highest-ready task. The declared entry balance is not a live ledger
   * reservation: admission still requires the entire selected reservation. */
  inspectPendingHybridLinkServicePolicy(
    taskId: string,
    input: {
      readonly model: FiniteHybridLinkServiceRequest;
      readonly workloadId: string;
      readonly maximumImmediateReservation: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Hybrid link continuation policy',
      ),
      model = structuredClone(input);
    if (
      !Number.isSafeInteger(model.maximumImmediateReservation) ||
      model.maximumImmediateReservation < 0 ||
      model.maximumImmediateReservation > model.model.capacity ||
      model.model.entryConstraint !== undefined
    )
      throw new SchedulingError('Invalid declared immediate link reservation cap');
    if (!model.model.workloads.some((x) => x.id === model.workloadId))
      throw new SchedulingError('Declared workload absent in link service menu');
    // Restrict only the observed entry choice, not all future stochastic
    // arrivals: the global model already handles capacity at each state.
    const constrainedModel: FiniteHybridLinkServiceRequest = {
      ...model.model,
      entryConstraint: {
        workloadId: model.workloadId,
        maximumReservation: model.maximumImmediateReservation,
      },
    };
    const certificate = optimizeFiniteHybridLinkService(constrainedModel),
      replay = verifyFiniteHybridLinkService(constrainedModel, certificate);
    const row =
      certificate.certificate && replay.certificate
        ? certificate.certificate.decisions.find(
            (x) =>
              x.remaining === model.model.horizon &&
              x.balance === model.model.initialBalance &&
              x.workloadId === model.workloadId,
          )
        : undefined;
    const selectedAction = row
      ? (model.model.workloads
          .find((x) => x.id === model.workloadId)
          ?.actions.find((x) => x.id === row.actionId) ?? null)
      : null;
    const admittedOnDeclaredModel =
      selectedAction !== null &&
      selectedAction.reservation <= model.maximumImmediateReservation &&
      selectedAction.reservation <= model.model.initialBalance;
    return {
      ...snapshot,
      model,
      constrainedModel,
      certificate,
      replay,
      selectedAction,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-exact-declared-hybrid-link-continuation-policy-not-ledger-reservation-or-dispatch' as const,
    };
  }

  revalidatePendingHybridLinkServicePolicy(
    taskId: string,
    input: {
      readonly model: FiniteHybridLinkServiceRequest;
      readonly workloadId: string;
      readonly maximumImmediateReservation: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingHybridLinkServicePolicy']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-hybrid-link-service-policy-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingHybridLinkServicePolicy(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.selectedAction, current.admittedOnDeclaredModel],
          [claimed.selectedAction, claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier, declared balance, service model or action changed');
      const replay = verifyFiniteHybridLinkService(current.constrainedModel, claimed.certificate);
      if (
        !current.admittedOnDeclaredModel ||
        !current.selectedAction ||
        !replay.certificate ||
        !claimed.certificate.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Independent finite link policy or full reservation not admitted');
      return {
        status: 'revalidated-current-pending-hybrid-link-service-policy' as const,
        certificate: {
          taskId,
          actionId: current.selectedAction.id,
          fullRequiredReservation: current.selectedAction.reservation,
          declaredAccounting: current.model.model.accounting,
          observedEntryExpectedAggregate:
            claimed.certificate.certificate.observedEntry?.value ?? null,
          artifactDigest: replay.certificate.artifactDigest,
          actualLedgerReserved: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Admit the finite declared aligned-phase readout information target,
   * not an observed estimator accuracy or hardware speedup. */
  inspectPendingExactHybridMetrologyReadoutPlan(
    taskId: string,
    input: {
      readonly model: ExactHybridMetrologyReadoutPlanRequest;
      readonly minimumDeclaredFisher: { readonly numerator: string; readonly denominator: string };
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Exact hybrid metrology readout'),
      model = structuredClone(input);
    const target = model.minimumDeclaredFisher;
    if (
      typeof target.numerator !== 'string' ||
      typeof target.denominator !== 'string' ||
      !/^\d{1,128}$/.test(target.numerator) ||
      !/^\d{1,128}$/.test(target.denominator) ||
      BigInt(target.denominator) <= 0n
    )
      throw new SchedulingError('Invalid declared Fisher target');
    const certificate = optimizeExactHybridMetrologyReadoutPlan(model.model),
      replay = verifyExactHybridMetrologyReadoutPlan(model.model, certificate),
      selected = replay.certificate ? (certificate.certificate?.selected ?? null) : null;
    const admittedOnDeclaredModel =
      selected !== null &&
      BigInt(selected.totalFisher.numerator) * BigInt(target.denominator) >=
        BigInt(selected.totalFisher.denominator) * BigInt(target.numerator);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      selected,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-declared-aligned-metrology-Fisher-resource-admission-not-estimator-accuracy-or-dispatch' as const,
    };
  }

  revalidatePendingExactHybridMetrologyReadoutPlan(
    taskId: string,
    input: {
      readonly model: ExactHybridMetrologyReadoutPlanRequest;
      readonly minimumDeclaredFisher: { readonly numerator: string; readonly denominator: string };
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingExactHybridMetrologyReadoutPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-exact-hybrid-metrology-readout-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingExactHybridMetrologyReadoutPlan(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.selected, current.admittedOnDeclaredModel],
          [claimed.selected, claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier, resource menu or declared Fisher target changed');
      const replay = verifyExactHybridMetrologyReadoutPlan(
        current.model.model,
        claimed.certificate,
      );
      if (
        !current.admittedOnDeclaredModel ||
        !current.selected ||
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Independent readout plan or information target not admitted');
      return {
        status: 'revalidated-current-pending-exact-hybrid-metrology-readout-plan' as const,
        certificate: {
          taskId,
          selected: current.selected,
          artifactDigest: replay.certificate.artifactDigest,
          estimatorVarianceOrHardwareAdvantageEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Exact peak coherent collection memory admission; the final retained
   * state dimension alone is not a valid memory budget. */
  inspectPendingExactCollectionMemoryProfile(
    taskId: string,
    input: {
      readonly model: ExactRelaxationCollectionMemoryRequest;
      readonly maximumMemoryQubits: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Exact coherent collection memory',
      ),
      model = structuredClone(input);
    if (!Number.isSafeInteger(model.maximumMemoryQubits) || model.maximumMemoryQubits < 0)
      throw new SchedulingError('Invalid coherent memory qubit cap');
    const certificate = evaluateExactRelaxationCollectionMemoryProfile(model.model),
      replay = verifyExactRelaxationCollectionMemoryProfile(model.model, certificate);
    const admittedOnDeclaredModel = !!(
      certificate.certificate &&
      replay.certificate &&
      certificate.certificate.minimumQubitCells <= model.maximumMemoryQubits
    );
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-declared-exact-coherent-collection-memory-peak-admission-not-device-allocation' as const,
    };
  }
  revalidatePendingExactCollectionMemoryProfile(
    taskId: string,
    input: {
      readonly model: ExactRelaxationCollectionMemoryRequest;
      readonly maximumMemoryQubits: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingExactCollectionMemoryProfile']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-exact-collection-memory-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingExactCollectionMemoryProfile(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModel],
          [claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier, collection trajectory or memory cap changed');
      const replay = verifyExactRelaxationCollectionMemoryProfile(
        current.model.model,
        claimed.certificate,
      );
      if (
        !current.admittedOnDeclaredModel ||
        !claimed.certificate.certificate ||
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Independent peak memory proof or declared cap not admitted');
      return {
        status: 'revalidated-current-pending-exact-collection-memory-profile' as const,
        certificate: {
          taskId,
          minimumMemoryQubits: claimed.certificate.certificate.minimumQubitCells,
          peakMemoryDimension: claimed.certificate.certificate.maximumCoherentMemoryDimension,
          artifactDigest: replay.certificate.artifactDigest,
          physicalMemoryAllocated: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Exact normalized Pauli label feasibility under declared prime
   * commutation and a hard minimum-dimension cap. */
  inspectPendingPrimePrescribedCommutationLinSat(
    taskId: string,
    input: {
      readonly model: PrimePrescribedCommutationLinSatRequest;
      readonly maximumPauliQudits: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Prime prescribed-commutation operator constraints',
      ),
      model = structuredClone(input);
    if (!Number.isSafeInteger(model.maximumPauliQudits) || model.maximumPauliQudits < 0)
      throw new SchedulingError('Invalid Pauli qudit cap');
    const certificate = solvePrimePrescribedCommutationLinSat(model.model),
      replay = verifyPrimePrescribedCommutationLinSat(model.model, certificate);
    const proof =
      certificate.certificate && 'artifactDigest' in certificate.certificate
        ? certificate.certificate
        : null;
    const admittedOnDeclaredModel = !!(
      proof?.assignment &&
      replay.certificate &&
      'artifactDigest' in replay.certificate &&
      proof.operatorSatisfiable &&
      proof.minimalPauliQudits <= model.maximumPauliQudits
    );
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModel,
      scope:
        'read-only-live-highest-ready-declared-prime-Pauli-constraint-admission-not-hardware-contextuality-or-dispatch' as const,
    };
  }
  revalidatePendingPrimePrescribedCommutationLinSat(
    taskId: string,
    input: {
      readonly model: PrimePrescribedCommutationLinSatRequest;
      readonly maximumPauliQudits: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingPrimePrescribedCommutationLinSat']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-prime-prescribed-commutation-linsat-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPrimePrescribedCommutationLinSat(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModel],
          [claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready tier, operator constraints or Pauli cap changed');
      const replay = verifyPrimePrescribedCommutationLinSat(
          current.model.model,
          claimed.certificate,
        ),
        r = replay.certificate;
      const proof = claimed.certificate.certificate;
      if (
        !current.admittedOnDeclaredModel ||
        !proof ||
        !('artifactDigest' in proof) ||
        !proof.assignment ||
        !r ||
        !('artifactDigest' in r) ||
        !r.operatorSatisfiable ||
        r.artifactDigest !==
          (current.replay.certificate && 'artifactDigest' in current.replay.certificate
            ? current.replay.certificate.artifactDigest
            : null) ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Independent Pauli satisfiability assignment or qudit cap not admitted');
      return {
        status: 'revalidated-current-pending-prime-prescribed-commutation-linsat' as const,
        certificate: {
          taskId,
          minimumPauliQudits: proof.minimalPauliQudits,
          assignment: proof.assignment,
          contextualGap: proof.contextualGap,
          artifactDigest: r.artifactDigest,
          physicalContextualityExperimentExecuted: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Necessary-only full-radius recovery resource exclusion. An
   * unexcluded plan is never a sufficient decoding or dispatch proof. */
  inspectPendingQecMeasurementMagicResourceEnvelope(
    taskId: string,
    input: ExactQecMeasurementMagicResourceRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'QEC measurement-magic necessary resource envelope',
      ),
      model = structuredClone(input),
      certificate = evaluateExactQecMeasurementMagicResourceEnvelope(model),
      replay = verifyExactQecMeasurementMagicResourceEnvelope(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      notExcludedByNecessaryBounds:
        replay.certificate !== null && !replay.certificate.excludedByNecessaryBounds,
      scope:
        'read-only-live-highest-ready-QEC-necessary-resource-exclusion-not-sufficient-recovery-or-dispatch' as const,
    };
  }
  revalidatePendingQecMeasurementMagicResourceEnvelope(
    taskId: string,
    input: ExactQecMeasurementMagicResourceRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingQecMeasurementMagicResourceEnvelope']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-QEC-measurement-magic-resource-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingQecMeasurementMagicResourceEnvelope(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.notExcludedByNecessaryBounds],
          [claimed.notExcludedByNecessaryBounds],
        )
      )
        return withheld('Original ready tier or necessary-resource input changed');
      const replay = verifyExactQecMeasurementMagicResourceEnvelope(
        current.model,
        claimed.certificate,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Independent necessary-resource envelope not verified');
      return {
        status: 'revalidated-current-pending-QEC-necessary-resource-envelope' as const,
        certificate: {
          taskId,
          excludedByNecessaryBounds: replay.certificate.excludedByNecessaryBounds,
          artifactDigest: replay.certificate.artifactDigest,
          sufficientRecoveryEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Exact ideal declared stabilizer recovery and independently proven
   * minimum linear syndrome parity measurement rank at current readiness. */
  inspectPendingFiniteStabilizerCompressedRecoveryPlan(
    taskId: string,
    input: {
      readonly model: FiniteStabilizerCompressedRecoveryRequest;
      readonly maximumReadoutMeasurements: number;
      readonly kernelCaps: Omit<
        ExactSyndromeParityKernelOptimumRequest,
        'syndromeBits' | 'allowedSyndromes'
      >;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Finite stabilizer compressed recovery',
      ),
      model = structuredClone(input);
    if (
      !Number.isSafeInteger(model.maximumReadoutMeasurements) ||
      model.maximumReadoutMeasurements < 0
    )
      throw new SchedulingError('Invalid declared readout cap');
    const certificate = compileFiniteStabilizerCompressedRecovery(model.model),
      replay = verifyFiniteStabilizerCompressedRecovery(model.model, certificate);
    const complete =
      certificate.certificate && 'artifactDigest' in certificate.certificate
        ? certificate.certificate
        : null;
    const kernelInput =
      complete && replay.certificate && 'artifactDigest' in replay.certificate
        ? {
            ...model.kernelCaps,
            syndromeBits: complete.compressionInput.syndromeBits,
            allowedSyndromes: complete.compressionInput.allowedSyndromes,
          }
        : null;
    const kernel = kernelInput ? optimizeExactSyndromeParityKernel(kernelInput) : null,
      kernelReplay =
        kernelInput && kernel ? verifyExactSyndromeParityKernel(kernelInput, kernel) : null;
    const admittedOnExactIdealModel = !!(
      complete &&
      kernelReplay?.certificate &&
      complete.measurements.length <= model.maximumReadoutMeasurements &&
      kernelReplay.certificate.minimumParityRows <= complete.measurements.length
    );
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      kernelInput,
      kernel,
      kernelReplay,
      admittedOnExactIdealModel,
      scope:
        'read-only-live-highest-ready-declared-ideal-stabilizer-recovery-minimum-syndrome-measurement-rank-not-circuit-level-fault-tolerance-or-dispatch' as const,
    };
  }
  revalidatePendingFiniteStabilizerCompressedRecoveryPlan(
    taskId: string,
    input: {
      readonly model: FiniteStabilizerCompressedRecoveryRequest;
      readonly maximumReadoutMeasurements: number;
      readonly kernelCaps: Omit<
        ExactSyndromeParityKernelOptimumRequest,
        'syndromeBits' | 'allowedSyndromes'
      >;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingFiniteStabilizerCompressedRecoveryPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-finite-stabilizer-compressed-recovery-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingFiniteStabilizerCompressedRecoveryPlan(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnExactIdealModel],
          [claimed.admittedOnExactIdealModel],
        )
      )
        return withheld('Original ready tier, correction radius or measurement cap changed');
      const replay = verifyFiniteStabilizerCompressedRecovery(
          current.model.model,
          claimed.certificate,
        ),
        r = replay.certificate,
        proof = claimed.certificate.certificate;
      if (
        !current.admittedOnExactIdealModel ||
        !current.kernelInput ||
        !claimed.kernelInput ||
        !claimed.kernel ||
        !r ||
        !('artifactDigest' in r) ||
        !proof ||
        !('artifactDigest' in proof) ||
        !current.replay.certificate ||
        !('artifactDigest' in current.replay.certificate) ||
        r.artifactDigest !== current.replay.certificate.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay) ||
        JSON.stringify(current.kernelInput) !== JSON.stringify(claimed.kernelInput)
      )
        return withheld('Original ideal recovery proof or resource cap not admitted');
      const kernel = verifyExactSyndromeParityKernel(current.kernelInput, claimed.kernel);
      if (
        !kernel.certificate ||
        kernel.certificate.artifactDigest !== current.kernelReplay?.certificate?.artifactDigest ||
        JSON.stringify(kernel) !== JSON.stringify(claimed.kernelReplay)
      )
        return withheld('Original minimum parity rank proof not verified');
      return {
        status: 'revalidated-current-pending-finite-stabilizer-compressed-recovery-plan' as const,
        certificate: {
          taskId,
          minimumLinearParityMeasurements: kernel.certificate.minimumParityRows,
          selectedSignedMeasurements: proof.measurements,
          artifactDigest: r.artifactDigest,
          kernelArtifactDigest: kernel.certificate.artifactDigest,
          circuitLevelFaultToleranceOrHardwareEstablished: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Plan declared distributed QSM activity against actual ready priority.
   * This does not reserve physical memory, pairs, dispatch or hardware. */
  inspectPendingQsmFixedSiteAuxiliaryPlan(
    taskId: string,
    input: {
      readonly model: FiniteQsmFixedSiteAuxiliaryPlanRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Distributed QSM'),
      request = structuredClone(input);
    if (
      !Number.isSafeInteger(request.maximumIdealDirectBellPairs) ||
      request.maximumIdealDirectBellPairs < 0
    )
      throw new SchedulingError('Invalid declared QSM ideal direct Bell pair cap');
    const certificate = compileFiniteQsmFixedSiteAuxiliaryPlan(request.model),
      replay = verifyFiniteQsmFixedSiteAuxiliaryPlan(request.model, certificate);
    return {
      ...snapshot,
      model: request,
      certificate,
      replay,
      admittedOnDeclaredModel:
        replay.certificate !== null &&
        replay.certificate.idealDirectBellPairs <= request.maximumIdealDirectBellPairs,
      scope:
        'read-only-live-highest-ready-declared-QSM-fixed-site-ideal-Bell-plan-not-reservation-or-dispatch' as const,
    };
  }

  revalidatePendingQsmFixedSiteAuxiliaryPlan(
    taskId: string,
    input: {
      readonly model: FiniteQsmFixedSiteAuxiliaryPlanRequest;
      readonly maximumIdealDirectBellPairs: number;
    },
    claimed: ReturnType<QuantumScheduler['inspectPendingQsmFixedSiteAuxiliaryPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-QSM-fixed-site-auxiliary-plan-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingQsmFixedSiteAuxiliaryPlan(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModel],
          [claimed.admittedOnDeclaredModel],
        )
      )
        return withheld('Original ready priority, spare concurrency or QSM input changed');
      const replay = verifyFiniteQsmFixedSiteAuxiliaryPlan(
          current.model.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !current.admittedOnDeclaredModel ||
        e.idealDirectBellPairs > current.model.maximumIdealDirectBellPairs ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original independently verified QSM trace or ideal Bell cap not admitted');
      return {
        status: 'revalidated-current-pending-QSM-fixed-site-auxiliary-plan' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          idealDirectBellPairs: e.idealDirectBellPairs,
          remoteReadAccesses: e.remoteReadAccesses,
          reusedRemoteReadAccesses: e.reusedRemoteReadAccesses,
          peakDestinationAuxiliaries: e.peakDestinationAuxiliaries,
          physicalNetworkTimingOrFidelityEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Autonomously derive finite original detector bit order alternatives
   * from the exact current declared timing model; no physical execution. */
  inspectPendingPackedDualSpinAutoDetectorOrderFeedback(
    taskId: string,
    input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin automatic detector order'),
      model = structuredClone(input),
      certificate = compilePackedDualSpinAutoDetectorOrderFeedback(model),
      replay = verifyPackedDualSpinAutoDetectorOrderFeedback(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModels: replay.certificate?.admission.admittedOnDeclaredModels === true,
      scope:
        'read-only-live-highest-ready-declared-spin-auto-detector-order-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinAutoDetectorOrderFeedback(
    taskId: string,
    input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinAutoDetectorOrderFeedback']>,
  ) {
    const withheld = (reason: string) => ({
      status:
        'pending-packed-dual-spin-auto-detector-order-feedback-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinAutoDetectorOrderFeedback(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModels],
          [claimed.admittedOnDeclaredModels],
        )
      )
        return withheld('Original live ready tier or declared auto detector order model changed');
      const replay = verifyPackedDualSpinAutoDetectorOrderFeedback(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !e.admission.admittedOnDeclaredModels ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original derived order and declared risk/deadline not independently admitted',
        );
      return {
        status:
          'revalidated-current-pending-packed-dual-spin-auto-detector-order-feedback' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          admission: e.admission,
          globalVariableOrderOptimumEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingPackedDualSpinAutoDetectorOrderFeedbackRecord(
    taskId: string,
    input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinAutoDetectorOrderFeedback']>,
    originalRecord: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinAutoDetectorOrderFeedback(
      taskId,
      input,
      claimed,
    );
    if (!current.certificate)
      return {
        status: 'pending-declared-spin-auto-detector-order-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    return {
      ...resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord(
        input,
        claimed.certificate,
        originalRecord,
      ),
      hardwareExecuted: false as const,
    };
  }

  /** Current highest ready task's finite declared lookup variable-order
   * comparison, preserving original detector word interpretation. */
  inspectPendingPackedDualSpinVariableOrderFeedbackMenu(
    taskId: string,
    input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin variable-order feedback'),
      model = structuredClone(input),
      certificate = compilePackedDualSpinDecoderVariableOrderFeedbackMenu(model),
      replay = verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModels: replay.certificate?.admission.admittedOnDeclaredModels === true,
      scope:
        'read-only-live-highest-ready-declared-spin-variable-order-feedback-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinVariableOrderFeedbackMenu(
    taskId: string,
    input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinVariableOrderFeedbackMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-variable-order-feedback-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinVariableOrderFeedbackMenu(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModels],
          [claimed.admittedOnDeclaredModels],
        )
      )
        return withheld(
          'Original live ready tier or declared variable-order feedback model changed',
        );
      const replay = verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !e.admission.admittedOnDeclaredModels ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original declared risk and finite order deadline not both independently admitted',
        );
      return {
        status:
          'revalidated-current-pending-packed-dual-spin-variable-order-feedback-menu' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          admission: e.admission,
          globalVariableOrderOptimumEstablished: false as const,
          actualPhysicalDecoderLatencyEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingPackedDualSpinVariableOrderFeedbackRecord(
    taskId: string,
    input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinVariableOrderFeedbackMenu']>,
    originalRecord: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinVariableOrderFeedbackMenu(
      taskId,
      input,
      claimed,
    );
    if (!current.certificate)
      return {
        status: 'pending-declared-spin-variable-order-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    return {
      ...resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord(
        input,
        claimed.certificate,
        originalRecord,
      ),
      hardwareExecuted: false as const,
    };
  }

  /** Declared posterior observation model and relaxed robust risk are
   * bound to actual highest-ready task and portable lookup deadline. */
  inspectPendingPackedDualSpinPosteriorFeedbackPlan(
    taskId: string,
    input: PackedDualSpinPosteriorFeedbackArtifactRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(
        taskId,
        'Spin declared posterior feedback',
      ),
      model = structuredClone(input),
      certificate = compilePackedDualSpinPosteriorFeedbackArtifact(model),
      replay = verifyPackedDualSpinPosteriorFeedbackArtifact(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModels: replay.certificate?.admission.admittedOnDeclaredModels === true,
      scope:
        'read-only-live-highest-ready-declared-spin-posterior-feedback-not-dispatch-or-hardware-calibration' as const,
    };
  }
  revalidatePendingPackedDualSpinPosteriorFeedbackPlan(
    taskId: string,
    input: PackedDualSpinPosteriorFeedbackArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinPosteriorFeedbackPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-posterior-feedback-plan-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinPosteriorFeedbackPlan(taskId, input);
      if (
        !sameReadyTaskPlanIdentity(
          current,
          claimed,
          [current.admittedOnDeclaredModels],
          [claimed.admittedOnDeclaredModels],
        )
      )
        return withheld(
          'Original live ready tier, spare concurrency, or declared posterior model changed',
        );
      const replay = verifyPackedDualSpinPosteriorFeedbackArtifact(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !e.admission.admittedOnDeclaredModels ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original declared posterior risk and lookup deadline not both independently admitted',
        );
      return {
        status: 'revalidated-current-pending-packed-dual-spin-posterior-feedback-plan' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          admission: e.admission,
          actualHardwareNoiseCalibrationEstablished: false as const,
          actualPhysicalLogicalFailureRateEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingPackedDualSpinPosteriorFeedbackRecord(
    taskId: string,
    input: PackedDualSpinPosteriorFeedbackArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinPosteriorFeedbackPlan']>,
    record: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinPosteriorFeedbackPlan(
      taskId,
      input,
      claimed,
    );
    if (!current.certificate)
      return {
        status: 'pending-declared-spin-posterior-feedback-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    return {
      ...resolveVerifiedPackedDualSpinPosteriorFeedbackRecord(input, claimed.certificate, record),
      hardwareExecuted: false as const,
    };
  }

  /** Highest ready task's declared same-timing risk plus portable feedback
   * deadline, with independently verified read-only record lookup. */
  inspectPendingPackedDualSpinDecoderFeedbackPlan(
    taskId: string,
    input: PackedDualSpinDecoderFeedbackArtifactRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin decoder feedback'),
      model = structuredClone(input),
      certificate = compilePackedDualSpinDecoderFeedbackArtifact(model),
      replay = verifyPackedDualSpinDecoderFeedbackArtifact(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      admittedOnDeclaredModels: replay.certificate?.admission.admittedOnDeclaredModels === true,
      scope:
        'read-only-live-highest-ready-declared-spin-risk-portable-feedback-deadline-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinDecoderFeedbackPlan(
    taskId: string,
    input: PackedDualSpinDecoderFeedbackArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinDecoderFeedbackPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-decoder-feedback-plan-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinDecoderFeedbackPlan(taskId, input),
        snapshot = (x: typeof current) => [
          x.taskId,
          x.priority,
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.spareConcurrency,
          x.model,
          x.admittedOnDeclaredModels,
          x.scope,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live ready priority, spare concurrency or declared feedback model changed',
        );
      const replay = verifyPackedDualSpinDecoderFeedbackArtifact(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        !e.admission.admittedOnDeclaredModels ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original independently verified declared risk and lookup deadline not both admitted',
        );
      return {
        status: 'revalidated-current-pending-packed-dual-spin-decoder-feedback-plan' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          admission: e.admission,
          actualPhysicalLogicalFailureRateEstablished: false as const,
          actualPhysicalDecoderLatencyEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingPackedDualSpinDecoderFeedbackRecord(
    taskId: string,
    input: PackedDualSpinDecoderFeedbackArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinDecoderFeedbackPlan']>,
    record: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinDecoderFeedbackPlan(taskId, input, claimed),
      c = claimed.certificate.certificate;
    if (!current.certificate || !c)
      return {
        status: 'pending-declared-spin-feedback-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    const result = resolveVerifiedCssDecoderLookupControllerRecord(
      c.lookupRequest,
      c.lookup,
      record,
    );
    return { ...result, hardwareExecuted: false as const };
  }

  /** Materialize a verified canonical recovery frame intent, without
   * applying any frame update or physical correction to a device. */
  materializePendingPackedDualSpinDecoderFeedbackFrameIntent(
    taskId: string,
    input: PackedDualSpinDecoderFeedbackArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinDecoderFeedbackPlan']>,
    record: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinDecoderFeedbackPlan(taskId, input, claimed),
      c = claimed.certificate.certificate;
    if (!current.certificate || !c)
      return {
        status: 'pending-declared-spin-Pauli-frame-intent-withheld' as const,
        certificate: null,
      };
    const request = { controller: c.lookupRequest, record },
      intent = materializeAbstractCssDecoderPauliFrameIntent(request, c.lookup),
      replay = verifyAbstractCssDecoderPauliFrameIntent(request, intent);
    if (!replay.certificate)
      return {
        status: 'pending-declared-spin-Pauli-frame-intent-withheld' as const,
        certificate: null,
      };
    return {
      status: 'materialized-current-pending-declared-spin-Pauli-frame-intent' as const,
      certificate: {
        taskId,
        intent,
        replay,
        physicalCorrectionOrFrameExecuted: false as const,
        hardwareExecuted: false as const,
      },
    };
  }

  /** Highest ready task's finite declared component-H bias menu, not
   * a live device calibration, dispatch decision or physical frame cost. */
  inspectPendingPackedDualSpinComponentHadamardBiasMenu(
    taskId: string,
    input: PackedDualSpinComponentHadamardBiasMenuRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Spin component H bias'),
      model = structuredClone(input),
      certificate = selectPackedDualSpinComponentHadamardBiasMenu(model),
      replay = verifyPackedDualSpinComponentHadamardBiasMenu(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-highest-ready-declared-spin-component-Hadamard-bias-menu-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinComponentHadamardBiasMenu(
    taskId: string,
    input: PackedDualSpinComponentHadamardBiasMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinComponentHadamardBiasMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status:
        'pending-packed-dual-spin-component-Hadamard-bias-menu-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinComponentHadamardBiasMenu(taskId, input),
        snapshot = (x: typeof current) => [
          x.taskId,
          x.priority,
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.spareConcurrency,
          x.model,
          x.scope,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live ready tier, spare concurrency or declared component H model changed',
        );
      const replay = verifyPackedDualSpinComponentHadamardBiasMenu(
          current.model,
          claimed.certificate,
        ),
        e = replay.certificate;
      if (
        !e ||
        e.selectedId === null ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original independently certified declared component H selection unavailable or changed',
        );
      const selected = e.rows.find((row) => row.id === e.selectedId);
      if (
        !selected?.risk ||
        !selected.resources ||
        selected.risk.classification !== 'declared-model-risk-cap-certified'
      )
        return withheld(
          'Selected component H candidate has no certified declared risk and resource bound',
        );
      return {
        status:
          'revalidated-current-pending-packed-dual-spin-component-Hadamard-bias-menu' as const,
        certificate: {
          taskId,
          artifactDigest: e.artifactDigest,
          selectedId: e.selectedId,
          risk: selected.risk,
          resources: selected.resources,
          declaredModelRiskMinimumAmongAllCandidatesEstablished:
            e.declaredModelRiskMinimumAmongAllCandidatesEstablished,
          actualPhysicalLogicalFailureRateEstablished: false as const,
          physicalBasisChangeOverheadEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Conditional expected first-choice model, not a protected pathwise Bell
   * delivery certificate. Bind it to the current actual live highest tier. */
  inspectPendingFiniteRobustBellTicketPlan(
    taskId: string,
    input: FiniteRobustBellChoiceTicketArtifactRequest,
  ) {
    const snapshot = this.prepareHighestReadyTaskSnapshot(taskId, 'Conditional Bell'),
      model = structuredClone(input);
    const certificate = compileFiniteRobustBellChoiceTicketArtifact(model),
      replay = verifyFiniteRobustBellChoiceTicketArtifact(model, certificate);
    return {
      ...snapshot,
      model,
      certificate,
      replay,
      scope:
        'read-only-live-highest-priority-declared-conditional-expected-Bell-ticket-not-pathwise-delivery-dispatch-or-hardware' as const,
    };
  }
  revalidatePendingFiniteRobustBellTicketPlan(
    taskId: string,
    input: FiniteRobustBellChoiceTicketArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingFiniteRobustBellTicketPlan']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-conditional-Bell-ticket-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingFiniteRobustBellTicketPlan(taskId, input);
      const snapshot = (x: typeof current) => [
        x.taskId,
        x.priority,
        x.readyTaskIds,
        x.readyPriorityOrder,
        x.spareConcurrency,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live ready priority population, spare concurrency or conditional model changed',
        );
      const replay = verifyFiniteRobustBellChoiceTicketArtifact(current.model, claimed.certificate);
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original conditional expected Bell ticket proof differs or was withheld');
      return {
        status: 'revalidated-current-pending-conditional-Bell-ticket-plan' as const,
        certificate: {
          taskId,
          artifactDigest: replay.certificate.artifactDigest,
          ticketDenominator: replay.certificate.ticketDenominator,
          pathwiseBellDeliveryEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingFiniteRobustBellTicket(
    taskId: string,
    input: FiniteRobustBellChoiceTicketArtifactRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingFiniteRobustBellTicketPlan']>,
    ticket: number,
  ) {
    const revalidated = this.revalidatePendingFiniteRobustBellTicketPlan(taskId, input, claimed);
    if (!revalidated.certificate)
      return {
        status: 'pending-conditional-Bell-ticket-proof-withheld' as const,
        certificate: null,
      };
    const resolved = resolveVerifiedFiniteRobustBellTicket(input, claimed.certificate, ticket);
    if (!resolved.certificate)
      return {
        status: 'pending-conditional-Bell-ticket-proof-withheld' as const,
        certificate: null,
      };
    return {
      status: 'resolved-current-pending-declared-Bell-ticket' as const,
      certificate: {
        taskId,
        action: resolved.certificate.action,
        ticket,
        artifactDigest: resolved.certificate.artifactDigest,
        physicalActionDispatched: false as const,
      },
    };
  }

  /** Require a complete current highest dependency-ready tier and use
   * actual ready order before comparing declared multi-program spin plans.
   * Aggregate dots are a declared model, not live hardware availability. */
  private prepareCompleteHighestReadySpinMenu<
    T extends {
      readonly tasks: ReadonlyArray<{ readonly id: string }>;
      readonly maximumConcurrentJobs: number;
    },
  >(input: T) {
    const ready = this.lifecycle.collectPendingCandidates(),
      spare = Math.max(
        0,
        (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
          this.lifecycle.activeAssignmentCount,
      );
    return captureCompleteHighestReadyMenu(ready, spare, input);
  }
  inspectPendingPackedDualSpinMultiprogramMenu(
    input: PackedDualSpinMultiprogramMenuRequest,
    maximumIndependentTransitions: number,
  ) {
    const snapshot = this.prepareCompleteHighestReadySpinMenu(input),
      model = snapshot.model;
    const certificate = selectPackedDualSpinMultiprogramMenu(model),
      replay = verifyPackedDualSpinMultiprogramMenu(
        model,
        certificate,
        maximumIndependentTransitions,
      );
    return {
      ...snapshot,
      maximumIndependentTransitions,
      certificate,
      replay,
      scope:
        'read-only-live-complete-highest-ready-priority-declared-spin-multiprogram-dot-menu-not-dispatch-reservation-or-hardware' as const,
    };
  }
  revalidatePendingPackedDualSpinMultiprogramMenu(
    input: PackedDualSpinMultiprogramMenuRequest,
    maximumIndependentTransitions: number,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinMultiprogramMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-multiprogram-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinMultiprogramMenu(
        input,
        maximumIndependentTransitions,
      );
      const snapshot = (x: typeof current) => [
        x.readyTaskIds,
        x.readyPriorityOrder,
        x.highestTierTaskIds,
        x.highestPriority,
        x.spareConcurrency,
        x.maximumIndependentTransitions,
        x.model,
        x.scope,
      ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original complete highest ready priority, spare concurrency or declared multiprogram model changed',
        );
      const replay = verifyPackedDualSpinMultiprogramMenu(
        current.model,
        claimed.certificate,
        maximumIndependentTransitions,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original independently verified spin multiprogram selection changed');
      return {
        status: 'revalidated-current-pending-packed-dual-spin-multiprogram-menu' as const,
        certificate: {
          ledger: replay.certificate.ledger,
          artifactDigest: replay.certificate.artifactDigest,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Same actual complete highest ready tier, with additional original
   * declared decoder upper-risk cap, never actual device dispatch. */
  inspectPendingPackedDualSpinDecoderMultiprogramMenu(
    input: PackedDualSpinDecoderMultiprogramMenuRequest,
  ) {
    const snapshot = this.prepareCompleteHighestReadySpinMenu(input),
      certificate = selectPackedDualSpinDecoderMultiprogramMenu(snapshot.model),
      replay = verifyPackedDualSpinDecoderMultiprogramMenu(snapshot.model, certificate);
    return {
      ...snapshot,
      certificate,
      replay,
      scope:
        'read-only-live-complete-highest-ready-declared-spin-decoder-risk-resource-menu-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinDecoderMultiprogramMenu(
    input: PackedDualSpinDecoderMultiprogramMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinDecoderMultiprogramMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-decoder-multiprogram-menu-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinDecoderMultiprogramMenu(input),
        snapshot = (x: typeof current) => [
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.highestTierTaskIds,
          x.highestPriority,
          x.spareConcurrency,
          x.model,
          x.scope,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld('Original live complete highest tier or declared decoder model changed');
      const replay = verifyPackedDualSpinDecoderMultiprogramMenu(
        current.model,
        claimed.certificate,
      );
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original independent declared risk-qualified resource selection changed');
      return {
        status: 'revalidated-current-pending-packed-dual-spin-decoder-multiprogram-menu' as const,
        certificate: {
          ledger: replay.certificate.ledger,
          artifactDigest: replay.certificate.artifactDigest,
          actualPhysicalLogicalFailureRateEstablished: false as const,
          physicalCoexecutionEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Complete highest-ready task population, actual spare concurrency and
   * declared shared cycle network. This never dispatches, reserves links
   * or interprets declared decoder/network latency as a measurement. */
  inspectPendingPackedDualSpinCycleFeedbackNetwork(
    input: PackedDualSpinCycleFeedbackNetworkRequest,
  ) {
    const snapshot = this.prepareCompleteHighestReadySpinMenu({
        tasks: input.jobs,
        maximumConcurrentJobs: input.jobs.length,
      }),
      model = { ...structuredClone(input), jobs: snapshot.model.tasks },
      certificate = compilePackedDualSpinCycleFeedbackNetwork(model),
      replay = verifyPackedDualSpinCycleFeedbackNetwork(model, certificate),
      liveAdmissionCap = snapshot.model.maximumConcurrentJobs,
      allCurrentTierFitsSpareConcurrency = model.jobs.length <= liveAdmissionCap;
    return {
      readyTaskIds: snapshot.readyTaskIds,
      readyPriorityOrder: snapshot.readyPriorityOrder,
      highestTierTaskIds: snapshot.highestTierTaskIds,
      highestPriority: snapshot.highestPriority,
      spareConcurrency: snapshot.spareConcurrency,
      liveAdmissionCap,
      allCurrentTierFitsSpareConcurrency,
      model,
      certificate,
      replay,
      admittedOnDeclaredCurrentTier:
        allCurrentTierFitsSpareConcurrency &&
        replay.certificate?.admission.admittedOnDeclaredModels === true,
      scope:
        'read-only-live-complete-highest-ready-declared-spin-cycle-feedback-network-not-dispatch-or-physical-timing' as const,
    };
  }

  revalidatePendingPackedDualSpinCycleFeedbackNetwork(
    input: PackedDualSpinCycleFeedbackNetworkRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinCycleFeedbackNetwork']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-cycle-feedback-network-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinCycleFeedbackNetwork(input),
        snapshot = (x: typeof current) => [
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.highestTierTaskIds,
          x.highestPriority,
          x.spareConcurrency,
          x.liveAdmissionCap,
          x.allCurrentTierFitsSpareConcurrency,
          x.model,
          x.admittedOnDeclaredCurrentTier,
          x.scope,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original complete highest ready tier, spare concurrency or cycle network model changed',
        );
      const replay = verifyPackedDualSpinCycleFeedbackNetwork(current.model, claimed.certificate),
        e = replay.certificate;
      if (
        !e ||
        !current.admittedOnDeclaredCurrentTier ||
        !e.admission.admittedOnDeclaredModels ||
        e.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld(
          'Original declared risk, network deadlines or live complete-tier capacity not admitted',
        );
      return {
        status: 'revalidated-current-pending-packed-dual-spin-cycle-feedback-network' as const,
        certificate: {
          artifactDigest: e.artifactDigest,
          admission: e.admission,
          liveAdmissionCap: current.liveAdmissionCap,
          physicalNetworkTimingEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }

  /** Complete actual highest-ready tier with live task admission cap and
   * explicit shared nonpreemptive feedback-engine deadline model. */
  inspectPendingPackedDualSpinFeedbackEngineMenu(input: PackedDualSpinFeedbackEngineMenuRequest) {
    const snapshot = this.prepareCompleteHighestReadySpinMenu(input),
      certificate = selectPackedDualSpinFeedbackEngineMenu(snapshot.model),
      replay = verifyPackedDualSpinFeedbackEngineMenu(snapshot.model, certificate);
    return {
      ...snapshot,
      certificate,
      replay,
      scope:
        'read-only-live-complete-highest-ready-declared-spin-shared-feedback-engine-menu-not-dispatch-or-physical-rate' as const,
    };
  }
  revalidatePendingPackedDualSpinFeedbackEngineMenu(
    input: PackedDualSpinFeedbackEngineMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinFeedbackEngineMenu']>,
  ) {
    const withheld = (reason: string) => ({
      status: 'pending-packed-dual-spin-feedback-engine-menu-revalidation-withheld' as const,
      reason,
      certificate: null,
    });
    try {
      const current = this.inspectPendingPackedDualSpinFeedbackEngineMenu(input),
        snapshot = (x: typeof current) => [
          x.readyTaskIds,
          x.readyPriorityOrder,
          x.highestTierTaskIds,
          x.highestPriority,
          x.spareConcurrency,
          x.model,
          x.scope,
        ];
      if (JSON.stringify(snapshot(current)) !== JSON.stringify(snapshot(claimed)))
        return withheld(
          'Original live complete highest tier or declared feedback engine model changed',
        );
      const replay = verifyPackedDualSpinFeedbackEngineMenu(current.model, claimed.certificate);
      if (
        !replay.certificate ||
        replay.certificate.artifactDigest !== current.replay.certificate?.artifactDigest ||
        JSON.stringify(replay) !== JSON.stringify(claimed.replay)
      )
        return withheld('Original independently verified shared feedback engine schedule differs');
      return {
        status: 'revalidated-current-pending-packed-dual-spin-feedback-engine-menu' as const,
        certificate: {
          artifactDigest: replay.certificate.artifactDigest,
          ledger: replay.certificate.ledger,
          actualPhysicalDecoderLatencyEstablished: false as const,
          physicalCoexecutionEstablished: false as const,
          hardwareExecuted: false as const,
        },
      };
    } catch (error) {
      return withheld(error instanceof Error ? error.message : String(error));
    }
  }
  resolvePendingPackedDualSpinFeedbackEngineRecord(
    taskId: string,
    input: PackedDualSpinFeedbackEngineMenuRequest,
    claimed: ReturnType<QuantumScheduler['inspectPendingPackedDualSpinFeedbackEngineMenu']>,
    record: string,
  ) {
    const current = this.revalidatePendingPackedDualSpinFeedbackEngineMenu(input, claimed),
      c = claimed.certificate.certificate;
    if (
      !current.certificate ||
      !c ||
      !current.certificate.ledger.selected.some((x) => x.jobId === taskId)
    )
      return {
        status: 'pending-declared-shared-spin-feedback-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    const proof = c.proofs.find((x) => x.taskId === taskId)?.feedback.certificate;
    if (!proof)
      return {
        status: 'pending-declared-shared-spin-feedback-record-withheld' as const,
        action: null,
        bitTests: null,
        hardwareExecuted: false as const,
      };
    const result = resolveVerifiedCssDecoderLookupControllerRecord(
      proof.lookupRequest,
      proof.lookup,
      record,
    );
    return { ...result, hardwareExecuted: false as const };
  }

  /** Shared snapshot: both additive and coupled quota audits use exactly the
   * same ready/available hard eligibility population, without dispatch. */
  private preparePendingColoredQuotaAdmission<
    T extends Pick<PendingColoredQuotaAuditRequest, 'taskIds' | 'offers'>,
  >(input: T) {
    const raw: unknown = input;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      throw new SchedulingError('Invalid bounded pending quota audit manifest');
    const r = structuredClone(input);
    const rawTaskIds: unknown = r.taskIds,
      rawOffers: unknown = r.offers;
    if (
      !Array.isArray(rawTaskIds) ||
      r.taskIds.length < 1 ||
      r.taskIds.length > 12 ||
      new Set(r.taskIds).size !== r.taskIds.length ||
      !Array.isArray(rawOffers) ||
      r.offers.length > 240
    )
      throw new SchedulingError('Invalid bounded pending quota audit manifest');
    const pending = new Map(this.lifecycle.collectPendingCandidates().map((t) => [t.id, t]));
    const tasks = r.taskIds.map((id) => {
      const task = pending.get(id);
      if (task === undefined)
        throw new SchedulingError('Declared quota audit task is not dependency-ready pending');
      return task;
    });
    const agents = [...this.agents.values()].filter((a) => this.isAgentAvailable(a.id));
    const limit = Math.max(
      0,
      Math.min(
        agents.length,
        (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
          this.lifecycle.activeAssignmentCount,
      ),
    );
    if (tasks.length > limit || agents.length > 20)
      throw new SchedulingError(
        'Declared quota audit batch exceeds current concurrency or finite agent cap',
      );
    const taskSet = new Set(r.taskIds),
      agentIds = agents.map((a) => a.id),
      agentSet = new Set(agentIds);
    const key = (task: string, agent: string) => JSON.stringify([task, agent]);
    const offers = new Map<string, PendingColoredQuotaAuditRequest['offers'][number]>();
    for (const offer of r.offers) {
      const rawOffer: unknown = offer;
      if (typeof rawOffer !== 'object' || rawOffer === null || Array.isArray(rawOffer))
        throw new SchedulingError('Invalid quota audit offer');
      const id = key(offer.taskId, offer.agentId);
      if (!taskSet.has(offer.taskId) || !agentSet.has(offer.agentId) || offers.has(id))
        throw new SchedulingError('Duplicate or out-of-population quota audit offer');
      offers.set(id, offer);
    }
    let eligiblePairs = 0;
    const edges = tasks.map((task) =>
      agents.map((agent) => {
        const id = key(task.id, agent.id),
          offer = offers.get(id),
          eligible = this.checkCapabilityMatch(agent, task);
        if (!eligible) {
          if (offer !== undefined)
            throw new SchedulingError('Declared quota audit offer contradicts hard eligibility');
          return null;
        }
        eligiblePairs++;
        if (offer === undefined)
          throw new SchedulingError('Missing declared quota audit eligible offer');
        if (
          !Number.isFinite(offer.welfare) ||
          Math.abs(offer.welfare) > 1e12 ||
          !Number.isSafeInteger(offer.quotaUnits) ||
          offer.quotaUnits < 0 ||
          offer.quotaUnits > 100000 ||
          (offer.color === null && offer.quotaUnits !== 0)
        )
          throw new SchedulingError('Invalid declared quota audit eligible offer');
        return {
          welfare: offer.welfare,
          color: offer.color,
          quotaUnits: offer.quotaUnits,
        };
      }),
    );
    return {
      r,
      edges,
      population: {
        taskIds: [...r.taskIds],
        agentIds,
        eligibilityChecks: tasks.length * agents.length,
        eligiblePairs,
        concurrencyLimit: limit,
      },
    };
  }

  /** Read-only point-in-time hard eligibility plus additive declared quotas. */
  inspectPendingColoredQuotaAdmission(input: PendingColoredQuotaAuditRequest) {
    const { r, edges, population } = this.preparePendingColoredQuotaAdmission(input);
    const certificate = optimizeColoredAssignmentQuotas({
      ...r,
      tasks: population.taskIds,
      agents: population.agentIds,
      edges,
    });
    return {
      ...population,
      certificate,
      scope: 'read-only-current-eligibility-declared-additive-quota-audit-not-dispatch' as const,
    };
  }

  /** Shared identity-bound coupled hard objective for census and compiler. */
  private preparePendingCoupledQuotaAdmission<T extends PendingCoupledQuotaAuditRequest>(input: T) {
    const { r, edges, population } = this.preparePendingColoredQuotaAdmission(input);
    const rawCouplings: unknown = r.couplings;
    const { taskIds, agentIds } = population,
      n = agentIds.length,
      m = taskIds.length;
    if (!Array.isArray(rawCouplings) || r.couplings.length > (m * n * (m * n - 1)) / 2)
      throw new SchedulingError('Invalid bounded pending quota couplings');
    const tasks = new Map(taskIds.map((id, i) => [id, i])),
      agents = new Map(agentIds.map((id, i) => [id, i]));
    const couplings = new Map<number, number>();
    for (const c of r.couplings) {
      const raw: unknown = c;
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
        throw new SchedulingError('Invalid pending quota coupling');
      const t = tasks.get(c.firstTaskId),
        u = tasks.get(c.secondTaskId),
        a = agents.get(c.firstAgentId),
        b = agents.get(c.secondAgentId);
      if (
        t === undefined ||
        u === undefined ||
        a === undefined ||
        b === undefined ||
        t === u ||
        a === b ||
        edges[t]![a] === null ||
        edges[u]![b] === null ||
        !Number.isFinite(c.welfare) ||
        Math.abs(c.welfare) > 1e12
      )
        throw new SchedulingError(
          'Pending quota coupling must name two eligible coassignable offers',
        );
      const key = couplingKey(t * n + a, u * n + b, m * n);
      if (couplings.has(key)) throw new SchedulingError('Duplicate pending quota coupling');
      couplings.set(key, c.welfare);
    }
    const model: CoupledColoredAssignmentQuotaRequest = {
      problem: {
        taskIds,
        agentIds,
        weights: edges.map((row) => row.map((e) => e?.welfare ?? 0)),
        ineligible: edges.map((row) => row.map((e) => e === null)),
        couplings,
        penaltyOneHot: 0,
        penaltyCapacity: 0,
      },
      labels: edges.map((row) =>
        row.map((e) =>
          e === null || e.color === null ? null : { color: e.color, units: e.quotaUnits },
        ),
      ),
      quotas: r.quotas,
      objective: r.objective,
      maxNodes: r.maxNodes,
      maxWork: r.maxWork,
    };
    return { r, model, population, declaredCouplings: couplings.size };
  }

  /** Exact signed pair welfare over the same live hard eligibility snapshot.
   * Every coupling must name two eligible, simultaneously selectable offers.
   * No scorer, dispatch, inference of quantum coupling or state mutation. */
  inspectPendingCoupledQuotaAdmission(input: PendingCoupledQuotaAuditRequest) {
    const { model, population, declaredCouplings } =
      this.preparePendingCoupledQuotaAdmission(input);
    return {
      ...population,
      declaredCouplings,
      certificate: optimizeCoupledColoredAssignmentQuotas(model),
      scope: 'read-only-current-eligibility-declared-coupled-quota-audit-not-dispatch' as const,
    };
  }

  /** Read-only, explicit strict quota compiler and conservative all-coefficient
   * robustness check on the current live hard graph. No backend submission. */
  inspectPendingCoupledQuotaIsingAdmission(input: PendingCoupledQuotaIsingAuditRequest) {
    const { r, model, population, declaredCouplings } =
      this.preparePendingCoupledQuotaAdmission(input);
    const certificate = certifyColoredQuotaIsingRobustness({
      ...model,
      maxVariables: r.maxVariables,
      maxCompileWork: r.maxCompileWork,
      declaredUniformRadius: r.declaredUniformRadius,
    });
    return {
      ...population,
      declaredCouplings,
      certificate,
      scope:
        'read-only-current-eligibility-strict-quota-ising-compiler-not-dispatch-or-calibration' as const,
    };
  }

  /** Explicitly request the stronger bounded fixed-reference radius census.
   * This is not a silent fallback from the conservative compiler inspection. */
  inspectPendingCoupledQuotaIsingRadiusCensus(input: PendingCoupledQuotaIsingCensusRequest) {
    const { r, model, population, declaredCouplings } =
      this.preparePendingCoupledQuotaAdmission(input);
    const certificate = certifyColoredQuotaIsingRadiusCensus({
      ...model,
      maxVariables: r.maxVariables,
      maxCompileWork: r.maxCompileWork,
      declaredUniformRadius: r.declaredUniformRadius,
      maxCensusStates: r.maxCensusStates,
      maxCensusWork: r.maxCensusWork,
    });
    return {
      ...population,
      declaredCouplings,
      certificate,
      scope:
        'read-only-current-eligibility-fixed-reference-quota-ising-census-not-dispatch-or-calibration' as const,
    };
  }

  /** Train the certified expanded strict quota objective in the local
   * simulator on a live eligibility snapshot. No actual task admission or
   * backend call. After await, separately recheck the current hard graph;
   * historical evidence must not be mistaken for a live recommendation. */
  async inspectPendingCoupledQuotaQaoa(input: PendingCoupledQuotaQaoaRequest) {
    // Exclude the live AbortSignal from the structured-cloned graph manifest.
    const { optimizer, ...manifest } = input;
    const { r, model, population, declaredCouplings } =
      this.preparePendingCoupledQuotaAdmission(manifest);
    const digest = hardQuadraticAssignmentDigest(model.problem);
    const report = await optimizeCertifiedQuotaIsingBudgeted({
      ...model,
      maxVariables: r.maxVariables,
      maxCompileWork: r.maxCompileWork,
      layers: r.layers,
      maxTotalSimulatorWork: r.maxTotalSimulatorWork,
      optimizer,
    });
    let currentHardGraphMatchesSnapshot = false;
    try {
      const current = this.preparePendingCoupledQuotaAdmission(r);
      currentHardGraphMatchesSnapshot =
        hardQuadraticAssignmentDigest(current.model.problem) === digest &&
        JSON.stringify(current.model.labels) === JSON.stringify(model.labels) &&
        JSON.stringify(current.model.quotas) === JSON.stringify(model.quotas) &&
        current.population.concurrencyLimit === population.concurrencyLimit;
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
    }
    return {
      ...population,
      declaredCouplings,
      hardSnapshotDigest: digest,
      currentHardGraphMatchesSnapshot,
      report,
      scope:
        'read-only-budgeted-local-quota-qaoa-historical-evidence-not-dispatch-or-hardware' as const,
    };
  }

  /** Read-only matching certificate for the current dependency-ready pending
   * order and available agent snapshot. It never runs a scorer or assigns
   * work. A later state mutation invalidates the point-in-time certificate. */
  inspectPendingMatchingAdmission(maxChecks = 100_000) {
    if (!Number.isSafeInteger(maxChecks) || maxChecks < 1 || maxChecks > 20_000_000)
      throw new SchedulingError('Invalid pending matching inspection eligibility budget');
    const tasks = this.lifecycle.collectPendingCandidates(),
      agents = [...this.agents.values()].filter((a) => this.isAgentAvailable(a.id));
    const limit = Math.max(
      0,
      Math.min(
        agents.length,
        (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
          this.lifecycle.activeAssignmentCount,
      ),
    );
    const result = planBoundedPriorityMatching(tasks, agents, limit, maxChecks, (task, agent) =>
      this.checkCapabilityMatch(agent, task),
    );
    const population = {
      pendingCandidates: tasks.length,
      availableAgents: agents.length,
      concurrencyLimit: limit,
      eligibilityChecks: result.checks,
    };
    if (result.status === 'budget-exhausted')
      return {
        status: result.status,
        ...population,
        maximumAdmittedCount: null,
        witnessAssignments: null,
        extendableFirstAgentIds: null,
        firstHallDeficiency: null,
      };
    const plan = result.plan,
      witness = plan.firstDeficiency;
    return {
      status: result.status,
      ...population,
      maximumAdmittedCount: plan.selected.length,
      witnessAssignments: plan.selected.map((task, i) => ({
        taskId: task.id,
        agentId: agents[plan.assignment[i]!]!.id,
      })),
      extendableFirstAgentIds: result.extendableAgentIndices.map((i) => agents[i]!.id),
      firstHallDeficiency:
        witness === null
          ? null
          : {
              taskIds: witness.taskIndices.map((i) => tasks[i]!.id),
              neighborAgentIds: witness.neighborAgentIndices.map((i) => agents[i]!.id),
            },
    };
  }

  private rescheduleMatchingPending(budget: number): number {
    let checks = 0,
      scheduled = 0;
    // Bound this invocation even if a synchronous listener completes work or
    // adds agents/tasks. Replan on live state after each public commit.
    const initialIdle = [...this.agents.values()].filter((agent) =>
      this.isAgentAvailable(agent.id),
    ).length;
    for (let round = 0; round < initialIdle; round++) {
      const agents = [...this.agents.values()].filter((agent) => this.isAgentAvailable(agent.id));
      const limit = Math.min(
        agents.length,
        (this.config.scheduling?.maxConcurrentTasks ?? Infinity) -
          this.lifecycle.activeAssignmentCount,
      );
      if (limit <= 0) break;
      const tasks = this.lifecycle.collectPendingCandidates();
      if (tasks.length === 0) break;
      const result = planBoundedPriorityMatching(
        tasks,
        agents,
        limit,
        budget - checks,
        (task, agent) => this.checkCapabilityMatch(agent, task),
      );
      checks += result.checks;
      if (result.status === 'budget-exhausted') {
        logDebug(
          'QuantumScheduler',
          'Pending matching eligibility budget exhausted; use live greedy fallback',
        );
        return scheduled + this.reschedulePendingGreedy();
      }
      if (result.plan.selected.length === 0) break;
      // Retain the configured scorer, but only choices that preserve the
      // complete admitted matching. No prior-round cache survives a commit.
      const decision = this.tryAssign(
        result.plan.selected[0]!,
        result.extendableAgentIndices.map((a) => agents[a]!),
      );
      if (!decision) break;
      scheduled++;
    }
    // Do not overwrite tasks appended or changed by synchronous listeners.
    for (const priority of PRIORITY_ORDER) {
      const bucket = this.lifecycle.getPendingBucket(priority);
      if (!bucket) continue;
      const pending = [...new Set(bucket)].filter(
        (id) => this.lifecycle.taskMap.get(id)?.status === 'pending',
      );
      if (pending.length === 0) this.lifecycle.deletePendingBucket(priority);
      else this.lifecycle.setPendingBucket(priority, pending);
    }
    return scheduled;
  }

  private reschedulePendingGreedy(): number {
    // 空闲池快照
    const idlePool: Agent[] = [];
    for (const agent of this.agents.values()) {
      if (this.isAgentAvailable(agent.id)) idlePool.push(agent);
    }
    if (idlePool.length === 0) return 0;

    let scheduledCount = 0;

    for (const priority of PRIORITY_ORDER) {
      const bucket = this.lifecycle.getPendingBucket(priority);
      if (!bucket || bucket.length === 0) continue;

      const remaining: string[] = [];
      const scanned = [...bucket];
      const scannedSet = new Set(scanned);

      for (const taskId of scanned) {
        if (idlePool.length === 0) {
          // 空闲池已尽：剩余任务原样留桶，不再逐个尝试
          remaining.push(taskId);
          continue;
        }

        const task = this.lifecycle.taskMap.get(taskId);
        // 惰性清理：已分配/完成/取消的条目直接出桶
        if (task?.status !== 'pending') continue;

        // 依赖未就绪的任务留桶，避免无效的候选匹配
        if (!validTaskSolverFields(task) || !this.lifecycle.dependenciesMet(task)) {
          remaining.push(taskId);
          continue;
        }

        // 在空闲池中筛出能力匹配的候选，保留量子评分质量
        const matches: Agent[] = [];
        for (const agent of idlePool) {
          const live = this.agents.get(agent.id);
          if (live && this.isAgentAvailable(live.id) && this.checkCapabilityMatch(live, task))
            matches.push(live);
        }

        if (matches.length > 0) {
          const decision = this.tryAssign(task, matches);
          if (decision) {
            scheduledCount++;
            // 将已分配agent移出空闲池
            const idx = idlePool.findIndex((a) => a.id === decision.agentId);
            if (idx >= 0) idlePool.splice(idx, 1);
          } else {
            remaining.push(taskId);
          }
        } else {
          // 池中有空闲agent但能力不符：留待agent构成变化
          remaining.push(taskId);
        }
      }

      // Synchronous listeners may have recursively scheduled or submitted
      // tasks while the scan ran. Reconcile with the current bucket instead
      // of overwriting newly appended IDs with a stale snapshot.
      const appended = (this.lifecycle.getPendingBucket(priority) ?? []).filter(
        (id) => !scannedSet.has(id),
      );
      const liveRemaining = [...new Set([...remaining, ...appended])].filter(
        (id) => this.lifecycle.taskMap.get(id)?.status === 'pending',
      );
      if (liveRemaining.length === 0) this.lifecycle.deletePendingBucket(priority);
      else this.lifecycle.setPendingBucket(priority, liveRemaining);
    }

    return scheduledCount;
  }

  // 周期巡检：分配/挂起超时回收 + 已终结任务保留清理。
  // 构造函数即启动（幂等：已存在时早退）——巡检不依赖任何任务提交或
  // 分配成功的调用路径（01#24：簿记本体在 TaskLifecycleManager.sweep）
  private ensureSweepTimer(): void {
    if (this.sweepTimer) return;
    const interval = this.config.scheduling?.sweepInterval ?? 5000;
    this.sweepTimer = setInterval(() => {
      this.lifecycle.sweep();
    }, interval);
    // 不阻止进程退出
    this.sweepTimer.unref();
  }

  /** Restart the bounded sweep timer after a platform stop without losing tasks. */
  resumeSweeps(): void {
    this.ensureSweepTimer();
  }

  // 停止巡检定时器，供平台关闭时调用
  shutdown(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  private generateQuantumState(): QuantumState {
    const rng = this.rngSource.next.bind(this.rngSource);
    return {
      id: randomUUID(),
      amplitude: rng(),
      phase: rng() * 2 * Math.PI,
      collapsed: false,
      position: { x: rng(), y: rng(), z: rng() },
    };
  }

  private initializeQuantumState(agent: Agent): void {
    const quantumState = this.generateQuantumState();
    this.quantumState.set(agent.id, quantumState);
  }

  private makeQuantumDecision(task: Task, agents: Agent[]): SchedulingDecision {
    const algorithm = this.config.scheduling?.quantumAlgorithm ?? 'hybrid';
    if (algorithm === 'quantum-qaoa' || algorithm === 'quantum-annealing') {
      // 01#24：真量子单任务决策与引擎统计迁入 QuantumEngineOrchestrator
      return this.engine.makeTrueQuantumDecision(task, agents, algorithm);
    }
    // 量子波函数调度算法（亲和度求和序与批量路径共用同一实现——
    // 浮点加法不满足结合律，两套手写求和序在近平局处可有 ~1e-17 ULP
    // 分歧并选出不同 agent，属未声明的口径分歧）
    const scores = agents.map((agent) => ({
      agentId: agent.id,
      score: this.affinityScore(SINGLE_TASK_WEIGHTS, this.affinityComponents(agent, task)),
    }));

    if (scores.length === 0) {
      throw new SchedulingError(`makeQuantumDecision: no eligible agent for task '${task.id}'`);
    }
    scores.sort((a, b) => b.score - a.score);

    const bestScore = scores[0]!;
    const totalScoreSum = scores.reduce((sum, s) => sum + s.score, 0);

    return {
      taskId: task.id,
      agentId: bestScore.agentId,
      probability: bestScore.score / totalScoreSum,
      confidence: Math.min(bestScore.score * CONFIDENCE_GAIN, 1),
      reasoning: `Quantum distance optimization with capability matching`,
      alternatives: scores.slice(1, 1 + ALTERNATIVES_COUNT).map((s) => ({
        agentId: s.agentId,
        probability: s.score / totalScoreSum,
      })),
    };
  }

  /** 评分四要素组件（单任务决策与批量打分共用的唯一实现） */
  private affinityComponents(agent: Agent, task: Task): AffinityComponents {
    const agentQuantumState = this.quantumState.get(agent.id)!;
    const distance = this.calculateQuantumDistance(agentQuantumState, task.quantumState);
    return {
      capabilityScore: this.calculateCapabilityScore(agent, task),
      loadScore: 1 / (agent.load + LOAD_EPSILON),
      // O(1)相关性：直接读预置计数，不回扫历史
      correlationScore: (() => {
        const stats = this.agentStats.get(agent.id);
        return stats && stats.total > 0 ? (stats.byType.get(task.type) ?? 0) / stats.total : 0;
      })(),
      distance,
    };
  }

  private calculateQuantumDistance(q1: QuantumState, q2: QuantumState): number {
    const dx = q1.position.x - q2.position.x;
    const dy = q1.position.y - q2.position.y;
    const dz = q1.position.z - q2.position.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  // ============ 真正的量子调度路径 ============
  // 单任务：任务在候选agent集合上建立 one-hot 叠加态，量子演化（QAOA/
  // 绝热退火）放大高福利分支的振幅，测量坍缩得到分配；
  // decision.probability 是所选基态的真实 Born 概率 |ψ(x)|²。
  // （01#24：求解与统计本体在 QuantumEngineOrchestrator，亲和度由本类供给）

  /** agent-任务亲和度：经典评分四要素（能力/负载/相关性/量子距离）的加权和，进入哈密顿量 */
  private agentAffinity(agent: Agent, task: Task): number {
    return this.affinityScore(BATCH_SCORE_WEIGHTS, this.affinityComponents(agent, task));
  }

  /**
   * 亲和度加权和的唯一求值实现（01#10 收口）：固定求和序
   * capability → load → correlation → distance。此前单任务路径
   * distance-first、批量路径 capability-first 两套手写序并存。
   */
  private affinityScore(
    w: {
      capability: number;
      load: number;
      correlation: number;
      distance: number;
    },
    c: AffinityComponents,
  ): number {
    return (
      w.capability * c.capabilityScore +
      w.load * c.loadScore +
      w.correlation * c.correlationScore +
      w.distance * distanceScoreOf(c.distance)
    );
  }

  /**
   * 批量联合量子调度（量子态调度的完整形态）：
   * 把一批挂起任务与空闲agent的**联合分配问题**编码为哈密顿量——
   * 所有分配组合同时存在于叠加态中，纠缠的agent对以耦合项进入能量，
   * 演化后测量坍缩得到联合分配。这是逐任务贪心无法表达的联合最优。
   *
   * 同步契约（08#34）：子空间退火演化经 Atomics.wait 阻塞式驱动，求解
   * 期间主线程事件循环停摆（HTTP/WS 心跳、GC 冻结）——脚本与简单确定性
   * 场景可用；长驻服务进程（WS/HTTP）请优先使用异步孪生
   * {@link QuantumScheduler.scheduleBatchQuantumAsync}（数值逐位一致）。
   *
   * @param taskIds 指定任务（缺省取全部挂起任务，按优先级）
   */
  scheduleBatchQuantum(taskIds?: string[]): QuantumBatchReport {
    return this.engine.scheduleBatchQuantum(taskIds);
  }

  /**
   * 批量联合量子调度的异步孪生（08#34 调度器侧收口）。
   *
   * 与 {@link QuantumScheduler.scheduleBatchQuantum} 完全同一语义、同一
   * dispatch 序列——**数值逐位一致**（同一问题实例、同一种子时两版的
   * QuantumBatchReport 逐字段相同，由回归测试锚定）。唯一区别：子空间
   * 退火演化走 waitAsync 非阻塞驱动（annealSolveSubspaceAsync），求解
   * 期间主线程事件循环全程存活——WS/HTTP 心跳、GC、immediate 队列照常
   * 运转。长驻服务进程应优先使用本入口；同步版保留给脚本/简单确定性场景。
   *
   * 已知不对称（有意为之）：QAOA 分支（qaoaSolveSubspace）没有异步变体，
   * 两版均同步执行——但调度器仅在子空间维度 ≤ SUBSPACE_QAOA_DIMENSION_LIMIT
   * 时选择 QAOA，其变分训练的阻塞时长有界；真正可达分钟级的退火路径
   * （大维度）已全部 async 化。
   *
   * @param taskIds 指定任务（缺省取全部挂起任务，按优先级）
   */
  async scheduleBatchQuantumAsync(taskIds?: string[]): Promise<QuantumBatchReport> {
    return this.engine.scheduleBatchQuantumAsync(taskIds);
  }

  /**
   * 在真实量子硬件上执行批量联合调度（异步——云端 QPU 是网络调用）：
   * 联合分配编码为 Ising → 提交 D-Wave Leap（或其它 QuantumBackend）→
   * 采样 → 合法性校验 → 与本地精确最优对照 → 应用分配。
   * 后端缺省自动选择：有 DWAVE_API_TOKEN 凭据时用真 QPU，否则本地精确引擎。
   * 真实硬件噪声由三道闸门兜底（非法样本丢弃 / 能量核对 / 最优率报告）。
   */
  async scheduleBatchQuantumQpu(
    backend?: QuantumBackend,
    options: QpuSolveOptions = {},
  ): Promise<QuantumBatchReport> {
    return this.engine.scheduleBatchQuantumQpu(backend, options);
  }

  /** 量子引擎运行统计 */
  getQuantumMetrics(): {
    algorithm: QuantumAlgorithm;
    singleDecisions: number;
    batchRuns: number;
    batchAssigned: number;
    meanProbability: number | null;
    lastOptimalityRatio: number | null;
  } {
    return this.engine.getQuantumMetrics();
  }

  private calculateCapabilityScore(agent: Agent, task: Task): number {
    let score = 0;
    let totalWeight = 0;

    task.requirements.forEach((req) => {
      if (req.type === 'capability') {
        const hasCapability = agent.capabilities.includes(req.name);
        if (hasCapability) {
          score += req.weight;
        }
        totalWeight += req.weight;
      }
    });

    return totalWeight > 0 ? score / totalWeight : 0;
  }

  private checkCapabilityMatch(agent: Agent, task: Task): boolean {
    return task.requirements.every((req) => {
      if (req.type === 'capability') {
        return agent.capabilities.includes(req.name);
      }
      return true;
    });
  }

  /**
   * 调试模式不变量校验（Wave 2.1 验收标准①的机制化）：
   * 对比计数器口径与全表扫描派生真值，返回违例列表（空 = 通过）。
   * QUANTUM_ASSERT_INVARIANTS=1 时由 CI 在全套件运行后调用；
   * 生产默认不跑（全表扫描成本与热路径预算冲突）。
   */
  checkInvariants(): InvariantViolation[] {
    return this.lifecycle.checkInvariants();
  }

  /** 不变量断言是否开启（CI 回归开关的查询接口） */
  static invariantAssertionsEnabled(): boolean {
    return taskInvariantAssertionsEnabled();
  }

  // 统计和监控（全部计数器化，无全表扫描）
  getSystemMetrics(): SchedulerSystemMetrics {
    const totalAgents = this.agents.size;
    let activeAgents = 0;
    for (const agent of this.agents.values()) {
      // overloaded 同为在役状态：只统计 working 会在全员过载时
      // 报告零负载，监控口径与实际饱和相反
      if (agent.state === 'working' || agent.state === 'overloaded') activeAgents++;
    }

    return {
      totalAgents,
      activeAgents,
      totalTasks: this.lifecycle.taskMap.size,
      completedTasks: this.lifecycle.completedTaskCount,
      failedTasks: this.lifecycle.failedTaskCount,
      cancelledTasks: this.lifecycle.cancelledTaskCount,
      pendingTasks: this.lifecycle.pendingTaskCount,
      systemLoad: totalAgents > 0 ? activeAgents / totalAgents : 0,
      quantumEfficiency:
        this.totalDecisions > 0 ? this.lifecycle.completedAssignmentCount / this.totalDecisions : 0,
      schedulingHistoryLength: this.totalDecisions,
    };
  }

  // 获取当前状态
  getAgents(): Agent[] {
    return Array.from(this.agents.values());
  }

  getTasks(): Task[] {
    return Array.from(this.lifecycle.taskMap.values());
  }

  getSchedulingHistory(): SchedulingDecision[] {
    // 防御性拷贝：外部 push/splice 会破坏长度封顶不变量并使
    // totalDecisions 与实际历史长度脱钩
    return this.schedulingHistory.map((decision) => this.snapshotDecision(decision));
  }
}
