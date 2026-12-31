/**
 * Held-out, frozen-policy mirror-circuit comparison. This is a verification
 * contract for existing outcomes, not a trainer or QPU executor. It models
 * IID Bernoulli ideal-outcome counts on a preregistered set; it does not
 * treat arbitrary fidelity estimators as Bernoulli measurements.
 */
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';

export interface MirrorCircuitFixture {
  readonly circuitDigest: string;
  /** Complete mirror-circuit ideal bitstring; not a forward-circuit claim. */
  readonly idealOutcome: string;
  readonly evaluationShots: number;
}

export interface LearnedCompilerProtocol {
  readonly protocolId: string;
  readonly frozenModelDigest: string;
  readonly backendId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly planFrozenAtMs: number;
  readonly modelFrozenAtMs: number;
  readonly trainCircuitDigests: readonly string[];
  readonly validationCircuitDigests: readonly string[];
  readonly fixtures: readonly MirrorCircuitFixture[];
  /** Include all training/selection shots attributed to each arm. */
  readonly baselineTrainingShots: number;
  readonly correctedTrainingShots: number;
  readonly maxTotalShotsPerArm: number;
  readonly maxPairGapMs: number;
  readonly maxProbeAgeMs: number;
  readonly confidence: number;
  readonly minMeanGain: number;
  readonly independentFixedShots: boolean;
}

export interface MirrorArmOutcome {
  readonly executionId: string;
  readonly backendId: string;
  readonly calibrationEpoch: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly observedAtMs: number;
  readonly evaluationShots: number;
  readonly idealHits: number;
  /** Extra execution/calibration shots, excluding the separately listed probe. */
  readonly extraShots: number;
}

export interface LearnedProbeCost {
  readonly artifactId: string;
  readonly circuitDigest: string;
  readonly backendId: string;
  readonly calibrationEpoch: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly observedAtMs: number;
  readonly shots: number;
}

export interface MirrorStudyPair {
  readonly circuitDigest: string;
  readonly idealOutcome: string;
  readonly modelDigest: string;
  readonly baseline: MirrorArmOutcome;
  readonly corrected: MirrorArmOutcome;
  readonly probe: LearnedProbeCost;
}

export interface LearnedCompilerStudyDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly pairedCircuits: number;
  readonly baselineTotalShots: number;
  readonly correctedTotalShots: number;
  readonly equalTotalShots: boolean;
  readonly meanGain: number | null;
  /** One-sided Hoeffding lower bound for the prespecified tested mean. */
  readonly gainLowerBound: number | null;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  /** This statistical/evidence gate alone cannot establish quantum advantage. */
  readonly advantageClaimAllowed: false;
}

function text(value: unknown): void {
  if (typeof value !== 'string' || value.trim().length === 0)
    throw new RangeError('nonempty study identity required');
}

function explicitlyTrue(value: unknown): boolean {
  return value === true;
}

function origin(value: unknown): void {
  if (value !== 'synthetic' && value !== 'simulated' && value !== 'measured') {
    throw new RangeError('invalid study evidence origin');
  }
}

function counts(value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError('invalid study shot count or time');
}

function bits(value: unknown): void {
  if (typeof value !== 'string' || !/^[01]+$/.test(value))
    throw new RangeError('invalid ideal bitstring');
}

function sumCount(a: number, b: number): number {
  const total = a + b;
  counts(total);
  return total;
}

function validateArm(arm: MirrorArmOutcome): void {
  text(arm.executionId);
  text(arm.backendId);
  text(arm.calibrationEpoch);
  origin(arm.evidenceOrigin);
  counts(arm.observedAtMs);
  counts(arm.evaluationShots, 1);
  counts(arm.idealHits);
  counts(arm.extraShots);
  if (arm.idealHits > arm.evaluationShots) throw new RangeError('ideal hits exceed shots');
}

/** Report gains only when the complete frozen experiment is comparable.
 * Both arms must use identical predeclared measurement counts; total shot
 * accounting additionally includes attributed training and probe costs.
 */
export function evaluateLearnedCompilerStudy(
  protocol: LearnedCompilerProtocol,
  pairs: readonly MirrorStudyPair[],
): LearnedCompilerStudyDecision {
  text(protocol.protocolId);
  text(protocol.frozenModelDigest);
  text(protocol.backendId);
  origin(protocol.evidenceOrigin);
  counts(protocol.planFrozenAtMs);
  counts(protocol.modelFrozenAtMs);
  counts(protocol.baselineTrainingShots);
  counts(protocol.correctedTrainingShots);
  counts(protocol.maxTotalShotsPerArm, 1);
  counts(protocol.maxPairGapMs);
  counts(protocol.maxProbeAgeMs);
  if (
    !Number.isFinite(protocol.confidence) ||
    protocol.confidence <= 0 ||
    protocol.confidence >= 1 ||
    !Number.isFinite(protocol.minMeanGain) ||
    protocol.minMeanGain < 0 ||
    protocol.minMeanGain >= 1
  ) {
    throw new RangeError('invalid study confidence or minimum gain');
  }
  if (protocol.fixtures.length === 0) throw new RangeError('empty test fixture set');
  const reasons = new Set<string>();
  if (protocol.trainCircuitDigests.length === 0 || protocol.validationCircuitDigests.length === 0)
    reasons.add('missing-training-or-validation-split');
  const split = new Set<string>();
  for (const digests of [protocol.trainCircuitDigests, protocol.validationCircuitDigests]) {
    for (const digest of digests) {
      text(digest);
      if (split.has(digest)) reasons.add('split-leakage');
      split.add(digest);
    }
  }
  const fixtures = new Map<string, MirrorCircuitFixture>();
  for (const fixture of protocol.fixtures) {
    text(fixture.circuitDigest);
    bits(fixture.idealOutcome);
    counts(fixture.evaluationShots, 1);
    if (split.has(fixture.circuitDigest)) reasons.add('split-leakage');
    if (fixtures.has(fixture.circuitDigest)) reasons.add('duplicate-fixture');
    fixtures.set(fixture.circuitDigest, fixture);
  }
  if (!explicitlyTrue(protocol.independentFixedShots)) reasons.add('fixed-iid-assumption-missing');

  const seen = new Set<string>();
  const executions = new Set<string>();
  const probes = new Set<string>();
  let baselineTotal = protocol.baselineTrainingShots;
  let correctedTotal = protocol.correctedTrainingShots;
  let gain = 0;
  let sumSquares = 0;
  for (const pair of pairs) {
    text(pair.circuitDigest);
    bits(pair.idealOutcome);
    text(pair.modelDigest);
    validateArm(pair.baseline);
    validateArm(pair.corrected);
    const { baseline, corrected, probe } = pair;
    text(probe.artifactId);
    text(probe.circuitDigest);
    text(probe.backendId);
    text(probe.calibrationEpoch);
    origin(probe.evidenceOrigin);
    counts(probe.observedAtMs);
    counts(probe.shots, 1);
    for (const id of [baseline.executionId, corrected.executionId]) {
      if (executions.has(id)) reasons.add('duplicate-execution');
      executions.add(id);
    }
    if (probes.has(probe.artifactId)) reasons.add('reused-probe-artifact');
    probes.add(probe.artifactId);
    if (seen.has(pair.circuitDigest)) reasons.add('duplicate-pair');
    seen.add(pair.circuitDigest);
    const fixture = fixtures.get(pair.circuitDigest);
    if (!fixture) reasons.add('unexpected-test-circuit');
    else if (
      fixture.idealOutcome !== pair.idealOutcome ||
      baseline.evaluationShots !== fixture.evaluationShots ||
      corrected.evaluationShots !== fixture.evaluationShots
    ) {
      reasons.add('fixture-or-shot-mismatch');
    }
    if (pair.modelDigest !== protocol.frozenModelDigest) reasons.add('model-not-frozen');
    if (
      baseline.backendId !== protocol.backendId ||
      corrected.backendId !== protocol.backendId ||
      probe.backendId !== protocol.backendId
    )
      reasons.add('backend-mismatch');
    if (
      baseline.evidenceOrigin !== protocol.evidenceOrigin ||
      corrected.evidenceOrigin !== protocol.evidenceOrigin ||
      probe.evidenceOrigin !== protocol.evidenceOrigin
    )
      reasons.add('evidence-origin-mismatch');
    if (
      baseline.calibrationEpoch !== corrected.calibrationEpoch ||
      probe.calibrationEpoch !== corrected.calibrationEpoch
    ) {
      reasons.add('calibration-epoch-mismatch');
    }
    if (
      Math.min(baseline.observedAtMs, corrected.observedAtMs, probe.observedAtMs) <
      Math.max(protocol.planFrozenAtMs, protocol.modelFrozenAtMs)
    )
      reasons.add('observed-before-freeze');
    if (Math.abs(baseline.observedAtMs - corrected.observedAtMs) > protocol.maxPairGapMs)
      reasons.add('pair-time-gap');
    if (probe.circuitDigest !== pair.circuitDigest) reasons.add('probe-circuit-mismatch');
    const age = corrected.observedAtMs - probe.observedAtMs;
    if (age < 0 || age > protocol.maxProbeAgeMs) reasons.add('probe-not-fresh');
    baselineTotal = sumCount(
      sumCount(baselineTotal, baseline.evaluationShots),
      baseline.extraShots,
    );
    correctedTotal = sumCount(
      sumCount(sumCount(correctedTotal, corrected.evaluationShots), corrected.extraShots),
      probe.shots,
    );
    gain +=
      corrected.idealHits / corrected.evaluationShots -
      baseline.idealHits / baseline.evaluationShots;
    sumSquares += 1 / baseline.evaluationShots + 1 / corrected.evaluationShots;
  }
  if ([...probes].some((id) => executions.has(id))) reasons.add('overlapping-execution-artifact');
  if ([...fixtures.keys()].some((id) => !seen.has(id))) reasons.add('missing-test-circuit');
  if (
    baselineTotal > protocol.maxTotalShotsPerArm ||
    correctedTotal > protocol.maxTotalShotsPerArm
  ) {
    reasons.add('total-shot-budget');
  }
  if (baselineTotal !== correctedTotal) reasons.add('unequal-total-shots');
  const common = {
    pairedCircuits: seen.size,
    baselineTotalShots: baselineTotal,
    correctedTotalShots: correctedTotal,
    equalTotalShots: baselineTotal === correctedTotal,
    evidenceOrigin: protocol.evidenceOrigin,
    advantageClaimAllowed: false as const,
  };
  if (reasons.size > 0) {
    return {
      ...common,
      eligible: false,
      reasons: [...reasons],
      meanGain: null,
      gainLowerBound: null,
    };
  }

  // Equal weighting over the fixed finite test set; independent Bernoulli
  // samples have range lengths 1/(m*n_i). Hoeffding's bound uses the sum of
  // squared ranges across both independent arms, not a fitted normal CI.
  const m = protocol.fixtures.length;
  const meanGain = gain / m;
  const radius = Math.sqrt((sumSquares * Math.log(1 / (1 - protocol.confidence))) / 2) / m;
  const gainLowerBound = Math.max(-1, meanGain - radius);
  if (!(gainLowerBound > protocol.minMeanGain)) reasons.add('gain-not-established');
  return {
    ...common,
    eligible: reasons.size === 0,
    reasons: [...reasons],
    meanGain,
    gainLowerBound,
  };
}
