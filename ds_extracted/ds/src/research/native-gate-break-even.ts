/** Controlled finite-shot native-gate logical failure comparison at a fixed operating context. */
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';
export interface LogicalFailureArm {
  readonly contextId: string;
  readonly executionId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly trials: number;
  readonly logicalFailures: number;
  readonly physicalFaultProbability: number;
  readonly entanglingOperations: number;
  readonly auxiliaryOperations: number;
  readonly rydbergExposureTicks: number;
}
export interface NativeGateBreakEvenStudy {
  /** Canonical program/code/distance/rounds/decoder/calibration/erasure and fixed auxiliary-noise context. */
  readonly contextId: string;
  readonly confidence: number;
  readonly reference: LogicalFailureArm;
  readonly nativeCandidates: readonly LogicalFailureArm[];
}
export interface LogicalFailureInterval {
  readonly lower: number;
  readonly upper: number;
}
export interface NativeGateBreakEvenFinding {
  readonly executionId: string;
  readonly physicalFaultRatio: number;
  readonly logicalFailureRate: number;
  readonly interval: LogicalFailureInterval;
  readonly status: 'supported-better' | 'supported-worse' | 'inconclusive';
  /** Candidate minus reference, independent of the statistical quality conclusion. */
  readonly entanglingOperationDelta: number;
  readonly auxiliaryOperationDelta: number;
  readonly exposureTickDelta: number;
}
export interface NativeGateBreakEvenDecision {
  readonly contextId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly trialsPerArm: number;
  readonly referenceExecutionId: string;
  readonly referenceLogicalFailureRate: number;
  readonly referencePhysicalFaultProbability: number;
  readonly confidence: number;
  readonly referenceInterval: LogicalFailureInterval;
  readonly findings: readonly NativeGateBreakEvenFinding[];
  /** Tested ratio bracket, only interpretable as a crossing under monotonicity of the true curve. */
  readonly observedBracket: { readonly betterRatio: number; readonly worseRatio: number } | null;
  readonly inconsistentWithMonotoneOrdering: boolean;
  readonly quantumAdvantageClaimAllowed: false;
}
function nextUp(x: number): number {
  if (x === Infinity) return x;
  if (x === 0) return Number.MIN_VALUE;
  const b = new DataView(new ArrayBuffer(8));
  b.setFloat64(0, x);
  b.setBigUint64(0, b.getBigUint64(0) + (x > 0 ? 1n : -1n));
  return b.getFloat64(0);
}
function nextDown(x: number): number {
  return -nextUp(-x);
}
/** One-sided binomial KL Chernoff bound, inverted on each side with a conservative numeric bracket. */
function failureInterval(
  failures: number,
  trials: number,
  threshold: number,
): LogicalFailureInterval {
  const observed = failures / trials;
  if (failures === 0) return { lower: 0, upper: Math.min(1, nextUp(-Math.expm1(-threshold))) };
  if (failures === trials) return { lower: Math.max(0, nextDown(Math.exp(-threshold))), upper: 1 };
  function outside(p: number): boolean {
    if (p === 0 || p === 1) return true;
    const delta = observed - p;
    const a = observed * Math.log1p(delta / p),
      b = (1 - observed) * Math.log1p(-delta / (1 - p));
    // When rounding uncertainty overlaps the boundary keep the point inside.
    const guard = 32 * Number.EPSILON * (Math.abs(a) + Math.abs(b) + threshold);
    return a + b - guard > threshold;
  }
  let lo = 0,
    hi = observed;
  for (let i = 0; i < 80; i++) {
    const mid = lo + (hi - lo) / 2;
    if (mid === lo || mid === hi) break;
    if (outside(mid)) lo = mid;
    else hi = mid;
  }
  const lower = Math.max(0, nextDown(lo));
  lo = observed;
  hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = lo + (hi - lo) / 2;
    if (mid === lo || mid === hi) break;
    if (outside(mid)) hi = mid;
    else lo = mid;
  }
  return { lower, upper: Math.min(1, nextUp(hi)) };
}
/** Fixed-arm IID Bernoulli failure counts, common logical context and equal trial budgets.
 * Bonferroni across the reference and all native points gives simultaneous intervals;
 * no monotonicity, interpolation, universal physical threshold or hardware advantage
 * is inferred. A native gate's fewer operations alone is not a success criterion. */
export function evaluateNativeGateBreakEven(
  study: NativeGateBreakEvenStudy,
): NativeGateBreakEvenDecision {
  if (
    typeof study.contextId !== 'string' ||
    !study.contextId.trim() ||
    !Number.isFinite(study.confidence) ||
    study.confidence <= 0 ||
    study.confidence >= 1 ||
    study.nativeCandidates.length === 0 ||
    study.nativeCandidates.length > 10_000
  )
    throw new RangeError('Invalid native gate study context, confidence or size');
  const ref = study.reference;
  const ids = new Set<string>();
  for (const arm of [ref, ...study.nativeCandidates]) {
    if (
      arm.contextId !== study.contextId ||
      arm.evidenceOrigin !== ref.evidenceOrigin ||
      !['measured', 'simulated', 'synthetic'].includes(arm.evidenceOrigin)
    )
      throw new RangeError('Unmatched native gate study context or evidence origin');
    if (typeof arm.executionId !== 'string' || !arm.executionId.trim() || ids.has(arm.executionId))
      throw new RangeError('Duplicate or invalid native gate execution identity');
    ids.add(arm.executionId);
    if (
      !Number.isSafeInteger(arm.trials) ||
      arm.trials < 1 ||
      arm.trials > 1_000_000_000 ||
      arm.trials !== ref.trials ||
      !Number.isSafeInteger(arm.logicalFailures) ||
      arm.logicalFailures < 0 ||
      arm.logicalFailures > arm.trials
    )
      throw new RangeError('Logical failure trials must be fixed equal positive safe counts');
    if (
      !Number.isFinite(arm.physicalFaultProbability) ||
      arm.physicalFaultProbability < 0 ||
      arm.physicalFaultProbability > 1
    )
      throw new RangeError('Invalid native gate fault probability');
    if (
      ![arm.entanglingOperations, arm.auxiliaryOperations, arm.rydbergExposureTicks].every(
        (x) => Number.isSafeInteger(x) && x >= 0,
      )
    )
      throw new RangeError('Invalid native gate resource counts');
  }
  if (ref.physicalFaultProbability <= 0)
    throw new RangeError('Reference physical fault probability must be positive');
  const alpha = nextDown(1 - study.confidence);
  const threshold = nextUp(
    nextUp(Math.log(nextUp((2 * (study.nativeCandidates.length + 1)) / alpha))) / ref.trials,
  );
  const referenceInterval = failureInterval(ref.logicalFailures, ref.trials, threshold);
  const ratios = new Set<number>();
  const findings = study.nativeCandidates
    .map((arm) => {
      const physicalFaultRatio = arm.physicalFaultProbability / ref.physicalFaultProbability;
      if (!Number.isFinite(physicalFaultRatio) || ratios.has(physicalFaultRatio))
        throw new RangeError('Duplicate or unrepresentable physical fault ratio');
      ratios.add(physicalFaultRatio);
      const interval = failureInterval(arm.logicalFailures, arm.trials, threshold);
      const status: NativeGateBreakEvenFinding['status'] =
        interval.upper < referenceInterval.lower
          ? 'supported-better'
          : interval.lower > referenceInterval.upper
            ? 'supported-worse'
            : 'inconclusive';
      return {
        executionId: arm.executionId,
        physicalFaultRatio,
        logicalFailureRate: arm.logicalFailures / arm.trials,
        interval,
        status,
        entanglingOperationDelta: arm.entanglingOperations - ref.entanglingOperations,
        auxiliaryOperationDelta: arm.auxiliaryOperations - ref.auxiliaryOperations,
        exposureTickDelta: arm.rydbergExposureTicks - ref.rydbergExposureTicks,
      };
    })
    .sort((a, b) => a.physicalFaultRatio - b.physicalFaultRatio);
  let betterRatio: number | null = null,
    worseRatio: number | null = null;
  for (const f of findings) {
    if (f.status === 'supported-better') betterRatio = f.physicalFaultRatio;
    if (f.status === 'supported-worse' && worseRatio === null) worseRatio = f.physicalFaultRatio;
  }
  const inconsistentWithMonotoneOrdering =
    betterRatio !== null && worseRatio !== null && betterRatio >= worseRatio;
  const observedBracket =
    betterRatio !== null && worseRatio !== null && !inconsistentWithMonotoneOrdering
      ? { betterRatio, worseRatio }
      : null;
  return {
    contextId: study.contextId,
    evidenceOrigin: ref.evidenceOrigin,
    trialsPerArm: ref.trials,
    referenceExecutionId: ref.executionId,
    referenceLogicalFailureRate: ref.logicalFailures / ref.trials,
    referencePhysicalFaultProbability: ref.physicalFaultProbability,
    confidence: study.confidence,
    referenceInterval,
    findings,
    observedBracket,
    inconsistentWithMonotoneOrdering,
    quantumAdvantageClaimAllowed: false,
  };
}
