/** Evidence contract for end-to-end distributed quantum execution choices. */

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
}

export interface DistributedSchedulingBudget {
  readonly maxEndToEndLatencyMs?: number;
  readonly maxQpuCount?: number;
}

export interface DistributedExecutionRejection {
  readonly id: string;
  readonly reason: 'invalid-candidate' | 'qpu-budget' | 'qubit-capacity' | 'latency-budget';
}

export interface DistributedSchedulingDecision {
  readonly selectedId: string | null;
  readonly selectedEndToEndLatencyMs: number | null;
  readonly feasibleIds: readonly string[];
  readonly endToEndLatencyMsById: Readonly<Record<string, number>>;
  readonly rejected: readonly DistributedExecutionRejection[];
}

function isNonNegativeFinite(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function isSafePositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Selects the least-latency feasible execution mode using explicit quantum,
 * communication, queue, and reconstruction costs. This is a scheduling
 * decision contract, not evidence of quantum advantage.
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

  const endToEndLatencyMsById: Record<string, number> = {};
  const feasibleIds: string[] = [];
  const rejected: DistributedExecutionRejection[] = [];
  let selectedId: string | null = null;
  let selectedEndToEndLatencyMs: number | null = null;

  for (const candidate of candidates) {
    const valid =
      candidate.id.length > 0 &&
      isSafePositiveInteger(candidate.qpuCount) &&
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
    endToEndLatencyMsById[candidate.id] = latency;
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
    endToEndLatencyMsById,
    rejected,
  };
}
