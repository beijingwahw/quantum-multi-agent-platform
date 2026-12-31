/** Classical-controller feasibility gate for cycle-level FTQC resource plans. */

export interface FaultTolerantCycleProfile {
  readonly qecCycles: number;
  readonly quantumCycleMs: number;
  readonly decoderMs: number;
  readonly classicalControlMs: number;
  readonly hostQueueDepth: number;
}

export interface FaultTolerantCycleBudget {
  readonly maxClassicalLatencyMs: number;
  readonly maxHostQueueDepth: number;
  readonly maxTotalRuntimeMs: number;
}

export interface FaultTolerantCycleDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly classicalLatencyMs: number;
  readonly latencySlackMs: number;
  readonly totalRuntimeMs: number;
}

function validateCycleInputs(
  profile: FaultTolerantCycleProfile,
  budget: FaultTolerantCycleBudget,
): void {
  if (!Number.isSafeInteger(profile.qecCycles) || profile.qecCycles <= 0) {
    throw new RangeError('FT cycle qecCycles must be a positive safe integer');
  }
  if (!Number.isSafeInteger(profile.hostQueueDepth) || profile.hostQueueDepth < 0) {
    throw new RangeError('FT cycle hostQueueDepth must be a safe non-negative integer');
  }
  for (const [name, value] of Object.entries({
    quantumCycleMs: profile.quantumCycleMs,
    decoderMs: profile.decoderMs,
    classicalControlMs: profile.classicalControlMs,
    maxClassicalLatencyMs: budget.maxClassicalLatencyMs,
    maxTotalRuntimeMs: budget.maxTotalRuntimeMs,
  })) {
    if (!Number.isFinite(value) || value < 0 || (name === 'quantumCycleMs' && value === 0)) {
      throw new RangeError(`FT cycle ${name} must be finite and non-negative`);
    }
  }
  if (!Number.isSafeInteger(budget.maxHostQueueDepth) || budget.maxHostQueueDepth < 0) {
    throw new RangeError('FT cycle maxHostQueueDepth must be a safe non-negative integer');
  }
}

/**
 * Require the classical decoder/control path to keep up with QEC cycles.
 * This is a cycle-capacity gate, not a decoder-correctness or logical-error model.
 */
export function evaluateFaultTolerantCycleBudget(
  profile: FaultTolerantCycleProfile,
  budget: FaultTolerantCycleBudget,
): FaultTolerantCycleDecision {
  validateCycleInputs(profile, budget);
  const classicalLatencyMs = profile.decoderMs + profile.classicalControlMs;
  const latencySlackMs = profile.quantumCycleMs - classicalLatencyMs;
  const totalRuntimeMs = profile.qecCycles * Math.max(profile.quantumCycleMs, classicalLatencyMs);
  if (!Number.isFinite(classicalLatencyMs) || !Number.isFinite(totalRuntimeMs)) {
    throw new RangeError('FT cycle derived latency or runtime exceeds finite numeric range');
  }
  const checks: Array<[boolean, string]> = [
    [classicalLatencyMs <= profile.quantumCycleMs, 'classical-cycle-overrun'],
    [classicalLatencyMs <= budget.maxClassicalLatencyMs, 'classical-latency-budget'],
    [profile.hostQueueDepth <= budget.maxHostQueueDepth, 'host-queue-depth'],
    [totalRuntimeMs <= budget.maxTotalRuntimeMs, 'total-runtime'],
  ];
  const reasons = checks.filter(([ok]) => !ok).map(([, reason]) => reason);
  return {
    eligible: reasons.length === 0,
    reasons,
    classicalLatencyMs,
    latencySlackMs,
    totalRuntimeMs,
  };
}
