/**
 * Fresh-probe, sign-safe correction for a declared aligned coherent rotation.
 * An analytical admission model inspired by measurement-conditioned compiler
 * research, not a learned probe selector or hardware-trained compiler.
 */
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';

export interface CoherentCorrectionContext {
  readonly backendId: string;
  /** Canonical mapped gate/support and aligned Pauli-frame identity. */
  readonly mappedContextDigest: string;
  readonly calibrationEpoch: string;
  readonly generator: 'Z' | 'ZZ';
  readonly evidenceOrigin: QuantumEvidenceOrigin;
}

export interface CoherentProbeEvidence extends CoherentCorrectionContext {
  readonly probeArtifactId: string;
  readonly measuredAtMs: number;
  readonly shots: number;
  /** Declared confidence interval of the signed per-occurrence angle. */
  readonly lowerRadians: number;
  readonly upperRadians: number;
  readonly confidence: number;
}

export interface CoherentCorrectionRequest extends CoherentCorrectionContext {
  readonly executionAtMs: number;
  readonly alignedOccurrences: number;
  readonly maxProbeAgeMs: number;
  readonly maxProbeShots: number;
  readonly minConfidence: number;
  readonly maxCorrectionRadians: number;
  /** Declared implementation trace-distance bound, separate from coherent error. */
  readonly addedCorrectionTvBound: number;
}

export interface CoherentCorrectionDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly probeAgeMs: number;
  readonly correctionRadians: number | null;
  readonly modeledUncorrectedTvUpper: number | null;
  readonly modeledCorrectedTvUpper: number | null;
  readonly declaredConfidence: number;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly probeArtifactId: string;
}

function identifier(value: unknown): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new RangeError('coherent correction context IDs must be nonempty');
  }
}

function generator(value: unknown): void {
  if (value !== 'Z' && value !== 'ZZ') throw new RangeError('unsupported coherent generator');
}

function count(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError('invalid correction count or timestamp');
}

function unitInterval(value: number, positive = false): void {
  if (!Number.isFinite(value) || value < 0 || value > 1 || (positive && value === 0)) {
    throw new RangeError('invalid correction probability');
  }
}

function validateOrigin(value: unknown): void {
  if (value !== 'measured' && value !== 'simulated' && value !== 'synthetic') {
    throw new RangeError('unsupported coherent probe evidence origin');
  }
}

function validateContext(value: CoherentCorrectionContext): void {
  identifier(value.backendId);
  identifier(value.mappedContextDigest);
  identifier(value.calibrationEpoch);
  generator(value.generator);
  validateOrigin(value.evidenceOrigin);
}

/**
 * When all declared occurrences align in the same Pauli frame, their angles
 * add. Use the smallest declared signed magnitude to avoid overshoot across
 * every angle in the interval. No correction is authorized if its sign is
 * uncertain or the interval is not in the unwrapped [-π, π] domain.
 * The linear TV bound is a floating-point model, conditional on supplied
 * evidence, not a certified numerical interval or hardware fidelity claim.
 */
export function evaluateCoherentProbeCorrection(
  request: CoherentCorrectionRequest,
  probe: CoherentProbeEvidence,
): CoherentCorrectionDecision {
  validateContext(request);
  validateContext(probe);
  identifier(probe.probeArtifactId);
  count(request.executionAtMs);
  count(probe.measuredAtMs);
  count(request.alignedOccurrences, 1);
  count(request.maxProbeAgeMs);
  count(request.maxProbeShots);
  count(probe.shots, 1);
  unitInterval(request.minConfidence, true);
  unitInterval(probe.confidence, true);
  unitInterval(request.addedCorrectionTvBound);
  if (
    !Number.isFinite(request.maxCorrectionRadians) ||
    request.maxCorrectionRadians < 0 ||
    request.maxCorrectionRadians > Math.PI ||
    !Number.isFinite(probe.lowerRadians) ||
    !Number.isFinite(probe.upperRadians) ||
    probe.lowerRadians < -Math.PI ||
    probe.upperRadians > Math.PI ||
    probe.lowerRadians > probe.upperRadians
  ) {
    throw new RangeError('invalid correction angle or confidence interval');
  }

  const reasons: string[] = [];
  const probeAgeMs = request.executionAtMs - probe.measuredAtMs;
  if (request.backendId !== probe.backendId) reasons.push('backend-mismatch');
  if (request.evidenceOrigin !== probe.evidenceOrigin) reasons.push('evidence-origin-mismatch');
  if (
    request.mappedContextDigest !== probe.mappedContextDigest ||
    request.generator !== probe.generator
  ) {
    reasons.push('mapped-context-mismatch');
  }
  if (request.calibrationEpoch !== probe.calibrationEpoch)
    reasons.push('calibration-epoch-mismatch');
  if (probeAgeMs < 0 || probeAgeMs > request.maxProbeAgeMs) reasons.push('stale-or-future-probe');
  if (probe.shots > request.maxProbeShots) reasons.push('probe-shot-budget');
  if (
    probe.confidence < request.minConfidence ||
    (probe.evidenceOrigin === 'measured' && probe.confidence === 1)
  ) {
    reasons.push('probe-confidence');
  }

  const reject = (): CoherentCorrectionDecision => ({
    eligible: false,
    reasons,
    probeAgeMs,
    correctionRadians: null,
    modeledUncorrectedTvUpper: null,
    modeledCorrectedTvUpper: null,
    declaredConfidence: probe.confidence,
    evidenceOrigin: probe.evidenceOrigin,
    probeArtifactId: probe.probeArtifactId,
  });
  if (reasons.length > 0) return reject();

  const lo = request.alignedOccurrences * probe.lowerRadians;
  const hi = request.alignedOccurrences * probe.upperRadians;
  if (lo < -Math.PI || hi > Math.PI) {
    reasons.push('unwrapped-angle-domain');
    return reject();
  }
  if (lo <= 0 && hi >= 0) {
    reasons.push('sign-uncertain');
    return reject();
  }
  const minMagnitude = Math.min(Math.abs(lo), Math.abs(hi));
  const magnitude = Math.min(minMagnitude, request.maxCorrectionRadians);
  if (magnitude === 0) {
    reasons.push('correction-budget');
    return reject();
  }
  const correction = lo > 0 ? -magnitude : magnitude;
  const raw = Math.min(1, Math.max(Math.abs(lo), Math.abs(hi)) / 2);
  const corrected = Math.min(
    1,
    Math.max(Math.abs(lo + correction), Math.abs(hi + correction)) / 2 +
      request.addedCorrectionTvBound,
  );
  if (!(corrected < raw)) reasons.push('no-bound-improvement');

  return {
    eligible: reasons.length === 0,
    reasons,
    probeAgeMs,
    correctionRadians: reasons.length === 0 ? correction : null,
    modeledUncorrectedTvUpper: raw,
    modeledCorrectedTvUpper: corrected,
    declaredConfidence: probe.confidence,
    evidenceOrigin: probe.evidenceOrigin,
    probeArtifactId: probe.probeArtifactId,
  };
}
