/** Task-specific error accounting over a bounded observable. */
export type ObservableErrorKind =
  'absolute-observable' | 'total-variation' | 'fault-probability' | 'unitary-operator-norm';
export type ObservableErrorEvidence = 'certified' | 'confidence-bound' | 'estimate';

export interface ObservableErrorContribution {
  readonly stageId: string;
  /** Canonical program, initial-state and observable context identity. */
  readonly contextId: string;
  readonly kind: ObservableErrorKind;
  readonly bound: number;
  readonly evidence: ObservableErrorEvidence;
  readonly confidence?: number;
}

/** Declared deterministic bound for every complete signed-weight sampling path. */
export interface SignedObservableSampling {
  readonly contextId: string;
  /** Upper bound on |W| for Y = W * f(z), e.g. maximum branchwise product of coefficient L1 norms. */
  readonly maxAbsoluteWeight: number;
  /** Absolute reconstruction-bias bound relative to the preceding physical observable expectation. */
  readonly reconstructionStageId: string;
}

export interface ObservableErrorProfile {
  readonly contextId: string;
  readonly observableMin: number;
  readonly observableMax: number;
  /** Complete predeclared stage list; every stage must provide evidence. */
  readonly requiredStageIds: readonly string[];
  readonly contributions: readonly ObservableErrorContribution[];
  readonly shots: number;
  readonly samplingConfidence: number;
  /** Omit for direct samples in the observable interval; otherwise use the whole weighted outcome range. */
  readonly signedSampling?: SignedObservableSampling;
}

export interface ObservableErrorBudget {
  readonly maxAbsoluteError: number;
  readonly minConfidence: number;
}

export interface ObservableErrorDecision {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly systematicUpperBound: number;
  readonly samplingUpperBound: number;
  /** Width of the declared IID outcome interval before the final mean is clipped. */
  readonly samplingOutcomeRange: number;
  readonly totalUpperBound: number;
  readonly combinedConfidenceLowerBound: number;
  readonly minimumShotsForRemainingBudget: number | null;
  readonly stageBounds: ReadonlyArray<{ stageId: string; absoluteBound: number }>;
}

function validEvidence(value: unknown): value is ObservableErrorEvidence {
  return value === 'certified' || value === 'confidence-bound' || value === 'estimate';
}

function validConfidence(value: number): boolean {
  return Number.isFinite(value) && value > 0 && value < 1;
}

/**
 * Triangle inequality + bounded-observable range converts TV, fault probability
 * or unitary operator-norm bounds into a task-level absolute error budget.
 * Confidence bounds compose by union bound, not independence. The sampling
 * component assumes fixed IID bounded outcomes. The final estimate must be clipped to the
 * physical observable interval (projection cannot increase error to a target in that interval).
 * Signed outcomes additionally require a reconstruction bias stage addressing the full weighted
 * population mean, including any errors introduced during weighted reconstruction. Estimates do not certify.
 */
export function evaluateObservableErrorBudget(
  profile: ObservableErrorProfile,
  budget: ObservableErrorBudget,
): ObservableErrorDecision {
  const range = profile.observableMax - profile.observableMin;
  if (
    !profile.contextId.trim() ||
    !Number.isFinite(profile.observableMin) ||
    !Number.isFinite(profile.observableMax) ||
    !Number.isFinite(range) ||
    range < 0 ||
    !Number.isFinite(budget.maxAbsoluteError) ||
    budget.maxAbsoluteError < 0 ||
    !validConfidence(profile.samplingConfidence) ||
    !validConfidence(budget.minConfidence) ||
    !Number.isSafeInteger(profile.shots) ||
    profile.shots < 1
  ) {
    throw new RangeError('Invalid observable error profile or budget');
  }
  const required = new Set(profile.requiredStageIds);
  if (
    required.size === 0 ||
    required.size !== profile.requiredStageIds.length ||
    profile.requiredStageIds.some((id) => !id.trim())
  )
    throw new RangeError('Require unique declared observable stages');
  const ids = new Set<string>();
  const reasons = new Set<string>();
  let outcomeRange = range;
  const signed = profile.signedSampling;
  if (signed !== undefined) {
    if (
      !Number.isFinite(signed.maxAbsoluteWeight) ||
      signed.maxAbsoluteWeight < 1 ||
      typeof signed.reconstructionStageId !== 'string' ||
      !signed.reconstructionStageId.trim()
    ) {
      throw new RangeError('Invalid signed sampling weight envelope');
    }
    outcomeRange =
      2 *
      Math.max(Math.abs(profile.observableMin), Math.abs(profile.observableMax)) *
      signed.maxAbsoluteWeight;
    if (!Number.isFinite(outcomeRange))
      throw new RangeError('Signed sampling outcome range overflow');
    if (signed.contextId !== profile.contextId) reasons.add('sampling-context-mismatch');
    if (!required.has(signed.reconstructionStageId)) reasons.add('missing-reconstruction-bound');
  }
  let systematicUpperBound = 0;
  let failureProbability = 1 - profile.samplingConfidence;
  const stageBounds = profile.contributions.map((stage) => {
    if (
      !stage.stageId.trim() ||
      ids.has(stage.stageId) ||
      !Number.isFinite(stage.bound) ||
      stage.bound < 0
    ) {
      throw new RangeError('Observable stage IDs must be unique and bounds finite and nonnegative');
    }
    ids.add(stage.stageId);
    if (!required.has(stage.stageId)) reasons.add('unexpected-stage');
    if (stage.contextId !== profile.contextId) reasons.add('context-mismatch');
    if (!validEvidence(stage.evidence)) throw new RangeError('Invalid observable evidence kind');
    if (stage.evidence === 'confidence-bound') {
      if (stage.confidence === undefined || !validConfidence(stage.confidence))
        throw new RangeError('Invalid stage confidence');
      failureProbability += 1 - stage.confidence;
    } else if (stage.evidence === 'estimate') {
      reasons.add('uncertified-stage');
    } else if (stage.confidence !== undefined && stage.confidence !== 1) {
      throw new RangeError('Certified bounds must not claim fractional confidence');
    }
    let absoluteBound: number;
    switch (stage.kind) {
      case 'absolute-observable':
        absoluteBound = Math.min(range, stage.bound);
        break;
      case 'total-variation':
      case 'fault-probability':
        if (stage.bound > 1) throw new RangeError('Probability or TV bound must be in [0, 1]');
        absoluteBound = range * stage.bound;
        break;
      case 'unitary-operator-norm':
        if (stage.bound > 2)
          throw new RangeError('Unitary operator norm distance must be in [0, 2]');
        absoluteBound = range * Math.min(1, stage.bound);
        break;
      default:
        throw new RangeError('Invalid observable error kind');
    }
    systematicUpperBound = Math.min(range, systematicUpperBound + absoluteBound);
    return { stageId: stage.stageId, absoluteBound };
  });
  if ([...required].some((id) => !ids.has(id))) reasons.add('missing-stage');
  if (
    signed &&
    !profile.contributions.some(
      (stage) =>
        stage.stageId === signed.reconstructionStageId && stage.kind === 'absolute-observable',
    )
  )
    reasons.add('missing-reconstruction-bound');
  const logTerm = Math.log(2 / (1 - profile.samplingConfidence));
  const samplingRadius = (shots: number) =>
    Math.min(range, outcomeRange * Math.sqrt(logTerm / (2 * shots)));
  const errorAtShots = (shots: number) =>
    Math.min(range, systematicUpperBound + samplingRadius(shots));
  const samplingUpperBound = samplingRadius(profile.shots);
  const totalUpperBound = errorAtShots(profile.shots);
  const combinedConfidenceLowerBound = Math.max(0, 1 - failureProbability);
  if (totalUpperBound > budget.maxAbsoluteError) reasons.add('absolute-error-budget');
  if (combinedConfidenceLowerBound < budget.minConfidence) reasons.add('confidence-budget');
  let minimumShotsForRemainingBudget: number | null = null;
  // Search the same monotone numeric gate used by eligibility, rather than relying
  // on an inverse formula that can round to an insufficient shot count.
  if (
    [...reasons].every((reason) => reason === 'absolute-error-budget') &&
    errorAtShots(Number.MAX_SAFE_INTEGER) <= budget.maxAbsoluteError
  ) {
    let lo = 1;
    let hi = Number.MAX_SAFE_INTEGER;
    while (lo < hi) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (errorAtShots(mid) <= budget.maxAbsoluteError) hi = mid;
      else lo = mid + 1;
    }
    minimumShotsForRemainingBudget = lo;
  }
  return {
    eligible: reasons.size === 0,
    reasons: [...reasons],
    systematicUpperBound,
    samplingUpperBound,
    samplingOutcomeRange: outcomeRange,
    totalUpperBound,
    combinedConfidenceLowerBound,
    minimumShotsForRemainingBudget,
    stageBounds,
  };
}

export interface BoundedObservableSample {
  readonly observableValue: number;
  /** Required for a signed reconstruction profile; forbidden for direct sampling. */
  readonly signedWeight?: number;
}

export interface BoundedObservableEstimate {
  readonly rawMean: number;
  readonly estimate: number;
  readonly sampleCount: number;
  readonly decision: ObservableErrorDecision;
}

/** Execute the declared clipped-mean estimator on a complete fixed-shot sample batch.
 * Observed samples can refute the declared envelope, but cannot prove the unseen branch bound or IID.
 */
export function estimateBoundedObservable(
  profile: ObservableErrorProfile,
  budget: ObservableErrorBudget,
  samples: readonly BoundedObservableSample[],
): BoundedObservableEstimate {
  const decision = evaluateObservableErrorBudget(profile, budget);
  if (samples.length !== profile.shots)
    throw new RangeError('Observable sample count must match fixed shots');
  let rawMean = 0;
  let sampleCount = 0;
  let low = Infinity;
  let high = -Infinity;
  const runtimeSamples: ReadonlyArray<BoundedObservableSample | undefined> = samples;
  for (const sample of runtimeSamples) {
    if (
      !sample ||
      !Number.isFinite(sample.observableValue) ||
      sample.observableValue < profile.observableMin ||
      sample.observableValue > profile.observableMax
    )
      throw new RangeError('Sample lies outside the declared physical observable interval');
    const weight = sample.signedWeight;
    if (profile.signedSampling) {
      if (
        weight === undefined ||
        !Number.isFinite(weight) ||
        Math.abs(weight) > profile.signedSampling.maxAbsoluteWeight
      ) {
        throw new RangeError('Sample contradicts the declared signed weight envelope');
      }
    } else if (weight !== undefined)
      throw new RangeError('Direct sampling must not include signed weights');
    const value = sample.observableValue * (weight ?? 1);
    if (!Number.isFinite(value)) throw new RangeError('Nonfinite weighted sample');
    sampleCount++;
    low = Math.min(low, value);
    high = Math.max(high, value);
    // Running mean avoids overflow from summing many large bounded observations.
    rawMean = sampleCount === 1 ? value : rawMean + (value - rawMean) / sampleCount;
    rawMean = Math.min(high, Math.max(low, rawMean));
  }
  return {
    rawMean,
    estimate: Math.min(profile.observableMax, Math.max(profile.observableMin, rawMean)),
    sampleCount,
    decision,
  };
}

export interface ObservableResourceCandidate {
  readonly id: string;
  readonly profile: ObservableErrorProfile;
  readonly physicalQubits: number;
  readonly cyclesPerShot: number;
}

export interface ObservableResourceFinding {
  readonly id: string;
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly errorDecision: ObservableErrorDecision;
  /** Exact integer physical-qubit cycles across all shots, encoded for JSON. */
  readonly spaceTimeVolume: string;
}

export interface ObservableResourcePlanDecision {
  readonly selectedId: string | null;
  readonly findings: readonly ObservableResourceFinding[];
}

/**
 * Choose the least declared space-time volume among admissible error plans.
 * All plans must target the same predeclared context, range and stage set.
 * This is a comparison over provided candidates, not an optimizer over all
 * circuits or a measurement of hardware performance.
 */
export function selectObservableResourcePlan(
  candidates: readonly ObservableResourceCandidate[],
  budget: ObservableErrorBudget,
): ObservableResourcePlanDecision {
  if (candidates.length === 0) return { selectedId: null, findings: [] };
  const reference = candidates[0]!.profile;
  const required = new Set(reference.requiredStageIds);
  const ids = new Set<string>();
  let best: bigint | null = null;
  let selectedId: string | null = null;
  const findings = candidates.map((candidate) => {
    if (
      !candidate.id.trim() ||
      ids.has(candidate.id) ||
      !Number.isSafeInteger(candidate.physicalQubits) ||
      candidate.physicalQubits < 1 ||
      !Number.isSafeInteger(candidate.cyclesPerShot) ||
      candidate.cyclesPerShot < 1
    ) {
      throw new RangeError(
        'Observable resource plan requires unique IDs and positive safe resource counts',
      );
    }
    ids.add(candidate.id);
    const p = candidate.profile;
    const errorDecision = evaluateObservableErrorBudget(p, budget);
    const reasons = [...errorDecision.reasons];
    if (
      p.contextId !== reference.contextId ||
      p.observableMin !== reference.observableMin ||
      p.observableMax !== reference.observableMax ||
      p.requiredStageIds.length !== required.size ||
      p.requiredStageIds.some((stage) => !required.has(stage))
    )
      reasons.push('incomparable-plan');
    const volume =
      BigInt(candidate.physicalQubits) * BigInt(candidate.cyclesPerShot) * BigInt(p.shots);
    const eligible = reasons.length === 0;
    if (eligible && (best === null || volume < best)) {
      best = volume;
      selectedId = candidate.id;
    }
    return {
      id: candidate.id,
      eligible,
      reasons,
      errorDecision,
      spaceTimeVolume: volume.toString(),
    };
  });
  return { selectedId, findings };
}
