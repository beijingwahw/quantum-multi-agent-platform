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

export interface ObservableErrorProfile {
  readonly contextId: string;
  readonly observableMin: number;
  readonly observableMax: number;
  /** Complete predeclared stage list; every stage must provide evidence. */
  readonly requiredStageIds: readonly string[];
  readonly contributions: readonly ObservableErrorContribution[];
  readonly shots: number;
  readonly samplingConfidence: number;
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
 * component assumes fixed IID bounded outcomes. Estimates do not certify.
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
  const logTerm = Math.log(2 / (1 - profile.samplingConfidence));
  const samplingUpperBound = Math.min(range, range * Math.sqrt(logTerm / (2 * profile.shots)));
  const totalUpperBound = Math.min(range, systematicUpperBound + samplingUpperBound);
  const combinedConfidenceLowerBound = Math.max(0, 1 - failureProbability);
  if (totalUpperBound > budget.maxAbsoluteError) reasons.add('absolute-error-budget');
  if (combinedConfidenceLowerBound < budget.minConfidence) reasons.add('confidence-budget');
  const remaining = budget.maxAbsoluteError - systematicUpperBound;
  let minimumShotsForRemainingBudget: number | null = null;
  if (budget.maxAbsoluteError >= range) minimumShotsForRemainingBudget = 1;
  else if (remaining > 0) {
    const required = Math.max(1, Math.ceil(((range / remaining) ** 2 * logTerm) / 2));
    if (Number.isSafeInteger(required)) {
      const actualRadius = Math.min(range, range * Math.sqrt(logTerm / (2 * required)));
      const checked =
        systematicUpperBound + actualRadius <= budget.maxAbsoluteError ? required : required + 1;
      if (Number.isSafeInteger(checked)) minimumShotsForRemainingBudget = checked;
    }
  }
  // An unverified bound or insufficient confidence cannot justify a shot plan.
  if (
    reasons.has('context-mismatch') ||
    reasons.has('uncertified-stage') ||
    reasons.has('confidence-budget') ||
    reasons.has('missing-stage') ||
    reasons.has('unexpected-stage')
  ) {
    minimumShotsForRemainingBudget = null;
  }
  return {
    eligible: reasons.size === 0,
    reasons: [...reasons],
    systematicUpperBound,
    samplingUpperBound,
    totalUpperBound,
    combinedConfidenceLowerBound,
    minimumShotsForRemainingBudget,
    stageBounds,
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
