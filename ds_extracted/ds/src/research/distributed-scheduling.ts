/** Evidence contract for end-to-end distributed quantum execution choices. */
import {
  evaluateObservableErrorBudget,
  type ObservableErrorBudget,
  type ObservableErrorDecision,
  type ObservableErrorProfile,
} from './observable-error-budget.js';

export type DistributedExecutionMode = 'single-qpu' | 'cut-sequential' | 'distributed';

export interface DistributedExecutionCandidate {
  readonly id: string;
  readonly mode: DistributedExecutionMode;
  /** Number of QPUs occupied concurrently by this candidate. */
  readonly qpuCount: number;
  /** Quantum execution time, not including queueing or host work. */
  readonly quantumRuntimeMs: number;
  readonly queueLatencyMs: number;
  readonly communicationLatencyMs: number;
  readonly reconstructionLatencyMs: number;
  readonly peakQubitsPerQpu: number;
  readonly availableQubitsPerQpu: number;
  /** Optional fixed-shot evidence for which all declared runtimes apply. */
  readonly observableEvidence?: {
    readonly profile: ObservableErrorProfile;
    readonly runtimeShots: number;
  };
}

/** An explicit common output-quality contract; its identity must describe the same program/input/observable. */
export interface DistributedObservableBudget extends ObservableErrorBudget {
  readonly contextId: string;
  readonly observableMin: number;
  readonly observableMax: number;
  readonly requiredStageIds: readonly string[];
}

export interface DistributedSchedulingBudget {
  readonly maxEndToEndLatencyMs?: number;
  readonly maxQpuCount?: number;
  readonly observable?: DistributedObservableBudget;
}

export interface DistributedExecutionRejection {
  readonly id: string;
  readonly reason:
    | 'invalid-candidate'
    | 'duplicate-id'
    | 'qpu-budget'
    | 'qubit-capacity'
    | 'latency-budget'
    | 'missing-observable-evidence'
    | 'incomparable-observable-evidence'
    | 'invalid-observable-evidence'
    | 'observable-error-budget';
}

export interface DistributedSchedulingDecision {
  readonly selectedId: string | null;
  readonly selectedEndToEndLatencyMs: number | null;
  readonly feasibleIds: readonly string[];
  readonly endToEndLatencyMsById: Readonly<Record<string, number>>;
  readonly rejected: readonly DistributedExecutionRejection[];
  /** Present in quality-constrained mode; only resource-feasible, comparable profiles are evaluated. */
  readonly observableEvidenceById?: Readonly<Record<string, ObservableErrorDecision>>;
}

function isNonNegativeFinite(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function isSafePositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function isDistributedExecutionMode(value: unknown): value is DistributedExecutionMode {
  return value === 'single-qpu' || value === 'cut-sequential' || value === 'distributed';
}

/**
 * Selects the least-latency feasible execution mode using explicit quantum,
 * communication, queue, and reconstruction costs. Quality-constrained mode also requires
 * matched observable evidence for the exact fixed-shot runtime; latency-only mode does not
 * establish output quality. This is a scheduling contract, not evidence of quantum advantage.
 */
export function selectDistributedExecutionPlan(
  candidates: readonly DistributedExecutionCandidate[],
  budget: DistributedSchedulingBudget = {},
): DistributedSchedulingDecision {
  if (
    budget.maxEndToEndLatencyMs !== undefined &&
    !isNonNegativeFinite(budget.maxEndToEndLatencyMs)
  ) {
    throw new RangeError('maxEndToEndLatencyMs must be a finite nonnegative number');
  }
  if (budget.maxQpuCount !== undefined && !isSafePositiveInteger(budget.maxQpuCount)) {
    throw new RangeError('maxQpuCount must be a safe positive integer');
  }

  const observable = budget.observable;
  const required = new Set(observable?.requiredStageIds ?? []);
  if (
    observable &&
    (typeof observable.contextId !== 'string' ||
      !observable.contextId.trim() ||
      !Number.isFinite(observable.observableMin) ||
      !Number.isFinite(observable.observableMax) ||
      !isNonNegativeFinite(observable.observableMax - observable.observableMin) ||
      !isNonNegativeFinite(observable.maxAbsoluteError) ||
      !Number.isFinite(observable.minConfidence) ||
      observable.minConfidence <= 0 ||
      observable.minConfidence >= 1 ||
      required.size === 0 ||
      required.size !== observable.requiredStageIds.length ||
      observable.requiredStageIds.some((id) => typeof id !== 'string' || !id.trim()))
  )
    throw new RangeError('Invalid distributed observable budget');

  const latencyById = new Map<string, number>();
  const qualityById = new Map<string, ObservableErrorDecision>();
  const idCounts = new Map<string, number>();
  for (const candidate of candidates) {
    idCounts.set(candidate.id, (idCounts.get(candidate.id) ?? 0) + 1);
  }
  const feasibleIds: string[] = [];
  const rejected: DistributedExecutionRejection[] = [];
  let selectedId: string | null = null;
  let selectedEndToEndLatencyMs: number | null = null;

  for (const candidate of candidates) {
    // Ambiguous IDs may never appear in the selected or evidence tables, even when the first row is valid.
    if ((idCounts.get(candidate.id) ?? 0) > 1) {
      rejected.push({ id: candidate.id, reason: 'duplicate-id' });
      continue;
    }
    const valid =
      typeof candidate.id === 'string' &&
      candidate.id.length > 0 &&
      isDistributedExecutionMode(candidate.mode) &&
      isSafePositiveInteger(candidate.qpuCount) &&
      (candidate.mode === 'distributed' ? candidate.qpuCount >= 2 : candidate.qpuCount === 1) &&
      isNonNegativeFinite(candidate.quantumRuntimeMs) &&
      isNonNegativeFinite(candidate.queueLatencyMs) &&
      isNonNegativeFinite(candidate.communicationLatencyMs) &&
      isNonNegativeFinite(candidate.reconstructionLatencyMs) &&
      isSafePositiveInteger(candidate.peakQubitsPerQpu) &&
      isSafePositiveInteger(candidate.availableQubitsPerQpu);
    if (!valid) {
      rejected.push({ id: candidate.id, reason: 'invalid-candidate' });
      continue;
    }
    const latency =
      candidate.quantumRuntimeMs +
      candidate.queueLatencyMs +
      candidate.communicationLatencyMs +
      candidate.reconstructionLatencyMs;
    if (!Number.isFinite(latency)) {
      rejected.push({ id: candidate.id, reason: 'invalid-candidate' });
      continue;
    }
    latencyById.set(candidate.id, latency);
    if (budget.maxQpuCount !== undefined && candidate.qpuCount > budget.maxQpuCount) {
      rejected.push({ id: candidate.id, reason: 'qpu-budget' });
      continue;
    }
    if (candidate.peakQubitsPerQpu > candidate.availableQubitsPerQpu) {
      rejected.push({ id: candidate.id, reason: 'qubit-capacity' });
      continue;
    }
    if (budget.maxEndToEndLatencyMs !== undefined && latency > budget.maxEndToEndLatencyMs) {
      rejected.push({ id: candidate.id, reason: 'latency-budget' });
      continue;
    }
    if (observable) {
      const evidence = candidate.observableEvidence;
      if (!evidence) {
        rejected.push({ id: candidate.id, reason: 'missing-observable-evidence' });
        continue;
      }
      try {
        const p = evidence.profile;
        if (
          p.contextId !== observable.contextId ||
          p.observableMin !== observable.observableMin ||
          p.observableMax !== observable.observableMax ||
          p.requiredStageIds.length !== required.size ||
          new Set(p.requiredStageIds).size !== required.size ||
          p.requiredStageIds.some((id) => !required.has(id)) ||
          !isSafePositiveInteger(evidence.runtimeShots) ||
          evidence.runtimeShots !== p.shots
        ) {
          rejected.push({ id: candidate.id, reason: 'incomparable-observable-evidence' });
          continue;
        }
        const quality = evaluateObservableErrorBudget(p, observable);
        qualityById.set(candidate.id, quality);
        if (!quality.eligible) {
          rejected.push({ id: candidate.id, reason: 'observable-error-budget' });
          continue;
        }
      } catch (error) {
        if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
        rejected.push({ id: candidate.id, reason: 'invalid-observable-evidence' });
        continue;
      }
    }
    feasibleIds.push(candidate.id);
    if (selectedEndToEndLatencyMs === null || latency < selectedEndToEndLatencyMs) {
      selectedId = candidate.id;
      selectedEndToEndLatencyMs = latency;
    }
  }

  return {
    selectedId,
    selectedEndToEndLatencyMs,
    feasibleIds,
    endToEndLatencyMsById: Object.fromEntries(latencyById),
    rejected,
    ...(observable ? { observableEvidenceById: Object.fromEntries(qualityById) } : {}),
  };
}
