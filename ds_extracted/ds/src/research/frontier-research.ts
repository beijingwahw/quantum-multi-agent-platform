/**
 * Frontier research control plane.
 *
 * This module keeps theoretical claims separate from production scheduling
 * policy.  Every new idea must be stated as a falsifiable hypothesis and
 * updated only by a reproducible observation.  The engine is deliberately
 * classical and deterministic: it is a research ledger, not a claim of
 * quantum advantage.
 */

export type FrontierTrackId =
  | 'error-aware-qaoa'
  | 'counterdiabatic-annealing'
  | 'quantum-natural-gradient'
  | 'tensor-network-certificates'
  | 'advantage-boundaries';

export type HypothesisStatus = 'proposed' | 'supported' | 'refuted' | 'inconclusive';

export interface FrontierHypothesis {
  readonly id: string;
  readonly track: FrontierTrackId;
  readonly title: string;
  readonly claim: string;
  /** Declared prior score that the claim survives a preregistered test. */
  readonly prior: number;
  /** Heuristic score threshold for supported. */
  readonly supportThreshold?: number;
  /** Heuristic score threshold for refuted. */
  readonly refutationThreshold?: number;
  readonly status?: HypothesisStatus;
}

export interface ResearchObservation {
  readonly id: string;
  readonly hypothesisId: string;
  readonly success: boolean;
  /** Standardised effect size; positive supports the claim, negative opposes it. */
  readonly effectSize: number;
  /** Positive uncertainty estimate. */
  readonly standardError: number;
  readonly sampleSize: number;
  readonly provenance: string;
  readonly observedAt?: string;
}

export interface HypothesisSnapshot extends FrontierHypothesis {
  /** Bounded heuristic probability-like score (not a calibrated statistical posterior). */
  readonly posterior: number;
  /** Log odds are retained independently of the rounded score. */
  readonly logOdds: number;
  readonly evidenceLogOdds: number;
  readonly scoreModel: 'bounded-z-log-odds-v2';
  readonly observations: number;
  readonly status: HypothesisStatus;
}

export interface ResearchUpdate {
  readonly hypothesis: HypothesisSnapshot;
  readonly observation: ResearchObservation;
  /** Compatibility field: exp(logEvidence), not a calibrated likelihood ratio. */
  readonly likelihoodRatio: number;
  readonly logEvidence: number;
}

export interface ResearchExperiment {
  readonly hypothesisId: string;
  readonly track: FrontierTrackId;
  readonly rationale: string;
  readonly priority: number;
}

const DEFAULT_HYPOTHESES: readonly FrontierHypothesis[] = [
  {
    id: 'qaoa-noise-aware-selection',
    track: 'error-aware-qaoa',
    title: 'Noise-aware parameter selection',
    claim:
      'Readout-aware CVaR selection improves feasible-solution probability at equal shot budget.',
    prior: 0.55,
  },
  {
    id: 'counterdiabatic-gap-protection',
    track: 'counterdiabatic-annealing',
    title: 'Gap-aware counterdiabatic schedule',
    claim:
      'A gap-estimated counterdiabatic correction reduces diabatic loss without violating constraints.',
    prior: 0.45,
  },
  {
    id: 'natural-gradient-trainability',
    track: 'quantum-natural-gradient',
    title: 'Metric-preconditioned trainability',
    claim:
      'Fubini–Study preconditioning delays barren-plateau-like gradient collapse on this instance family.',
    prior: 0.5,
  },
  {
    id: 'tensor-certificate',
    track: 'tensor-network-certificates',
    title: 'Compressed optimum certificate',
    claim:
      'A tensor-network bound can certify the reported optimum for structured low-treewidth schedules.',
    prior: 0.35,
  },
  {
    id: 'advantage-boundary',
    track: 'advantage-boundaries',
    title: 'Honest advantage boundary',
    claim:
      'Any claimed quantum gain remains after matched classical baselines and end-to-end cost accounting.',
    prior: 0.7,
  },
  {
    id: 'zne-observable-stability',
    track: 'error-aware-qaoa',
    title: 'Observable-specific mitigation under matched work',
    claim:
      'Under a preregistered stationary-noise model, a folding protocol that reduces aggregate MSE at the same circuit-pass budget also improves the declared individual observables.',
    prior: 0.45,
  },
];

function clampProbability(value: number): number {
  return Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, value));
}

function validateProbability(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0 || value >= 1) {
    throw new RangeError(`${label} must be finite and in (0, 1)`);
  }
}

function logOddsOf(p: number): number {
  return Math.log(p) - Math.log1p(-p);
}

function probabilityOf(logOdds: number): number {
  const exp = Math.exp(-Math.abs(logOdds));
  return clampProbability(logOdds >= 0 ? 1 / (1 + exp) : exp / (1 + exp));
}

/**
 * This is an explicitly uncalibrated evidence score. Standard error already
 * encodes sampling uncertainty; don't multiply z by sqrt(n) a second time.
 * Instead sample size caps the contribution from a small evidence record.
 * A positive effect that fails its preregistered criterion is inconclusive,
 * not strong counter-evidence solely because it did not meet that criterion.
 */
function signedLogEvidence(observation: ResearchObservation): number {
  if (!Number.isFinite(observation.effectSize) || !Number.isFinite(observation.standardError)) {
    throw new RangeError('effectSize and standardError must be finite');
  }
  if (
    observation.standardError <= 0 ||
    !Number.isSafeInteger(observation.sampleSize) ||
    observation.sampleSize < 1
  ) {
    throw new RangeError('standardError must be positive and sampleSize a safe integer >= 1');
  }
  if (
    typeof observation.success !== 'boolean' ||
    (observation.success && observation.effectSize < 0)
  )
    throw new RangeError('Observation success contradicts the signed effect');
  if (observation.effectSize === 0 || (!observation.success && observation.effectSize > 0))
    return 0;
  const z = Math.abs(observation.effectSize) / observation.standardError;
  const strength = Math.min(12, z, Math.sqrt(observation.sampleSize));
  return observation.success ? strength : -strength;
}

const validTrack = new Set<FrontierTrackId>([
  'error-aware-qaoa',
  'counterdiabatic-annealing',
  'quantum-natural-gradient',
  'tensor-network-certificates',
  'advantage-boundaries',
]);
const nonempty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/**
 * Deterministic ledger for theory-to-experiment evolution.
 * The scheduler may consume `nextExperiment`, but must not silently promote a
 * hypothesis into production without an observation and provenance.
 */
export class FrontierResearchEngine {
  private readonly hypotheses = new Map<string, FrontierHypothesis>();
  private readonly evidenceLogOdds = new Map<string, number>();
  private readonly observations = new Map<string, Map<string, ResearchObservation>>();

  public constructor(hypotheses: readonly FrontierHypothesis[] = DEFAULT_HYPOTHESES) {
    for (const hypothesis of hypotheses) this.register(hypothesis);
  }

  public register(hypothesis: FrontierHypothesis): void {
    if (
      !nonempty(hypothesis.id) ||
      !nonempty(hypothesis.claim) ||
      !nonempty(hypothesis.title) ||
      !validTrack.has(hypothesis.track)
    ) {
      throw new TypeError('A hypothesis requires id, title, and claim');
    }
    validateProbability(hypothesis.prior, 'prior');
    if (hypothesis.supportThreshold !== undefined)
      validateProbability(hypothesis.supportThreshold, 'supportThreshold');
    if (hypothesis.refutationThreshold !== undefined)
      validateProbability(hypothesis.refutationThreshold, 'refutationThreshold');
    if ((hypothesis.refutationThreshold ?? 0.2) >= (hypothesis.supportThreshold ?? 0.8))
      throw new RangeError('refutationThreshold must be lower than supportThreshold');
    if (this.hypotheses.has(hypothesis.id))
      throw new Error(`Hypothesis '${hypothesis.id}' already exists`);
    this.hypotheses.set(hypothesis.id, { ...hypothesis });
    this.evidenceLogOdds.set(hypothesis.id, 0);
    this.observations.set(hypothesis.id, new Map());
  }

  public observe(observation: ResearchObservation): ResearchUpdate {
    const hypothesis = this.hypotheses.get(observation.hypothesisId);
    if (!hypothesis) throw new Error(`Unknown hypothesis '${observation.hypothesisId}'`);
    if (!nonempty(observation.id) || !nonempty(observation.provenance))
      throw new TypeError('Observation id and provenance are required');
    const history = this.observations.get(observation.hypothesisId);
    if (!history || history.has(observation.id)) {
      throw new Error(`Observation '${observation.id}' already exists`);
    }
    if (
      observation.observedAt !== undefined &&
      (!nonempty(observation.observedAt) || !Number.isFinite(Date.parse(observation.observedAt)))
    )
      throw new RangeError('Observation timestamp is invalid');
    const logEvidence = signedLogEvidence(observation);
    const total = (this.evidenceLogOdds.get(observation.hypothesisId) ?? 0) + logEvidence;
    if (!Number.isFinite(total)) throw new RangeError('Evidence log odds exceeded finite range');
    const recorded = {
      ...observation,
      observedAt: observation.observedAt ?? new Date().toISOString(),
    };
    history.set(observation.id, recorded);
    this.evidenceLogOdds.set(observation.hypothesisId, total);
    return {
      hypothesis: this.snapshot(observation.hypothesisId),
      observation: recorded,
      likelihoodRatio: Math.exp(logEvidence),
      logEvidence,
    };
  }

  public snapshot(hypothesisId: string): HypothesisSnapshot {
    const hypothesis = this.hypotheses.get(hypothesisId);
    if (!hypothesis) throw new Error(`Unknown hypothesis '${hypothesisId}'`);
    const evidenceLogOdds = this.evidenceLogOdds.get(hypothesisId) ?? 0;
    const logOdds = logOddsOf(hypothesis.prior) + evidenceLogOdds;
    const posterior = probabilityOf(logOdds);
    const support = logOddsOf(hypothesis.supportThreshold ?? 0.8);
    const refutation = logOddsOf(hypothesis.refutationThreshold ?? 0.2);
    const observations = this.observations.get(hypothesisId)?.size ?? 0;
    const status: HypothesisStatus =
      observations === 0
        ? 'proposed'
        : evidenceLogOdds > 0 && logOdds >= support
          ? 'supported'
          : evidenceLogOdds < 0 && logOdds <= refutation
            ? 'refuted'
            : 'inconclusive';
    return {
      ...hypothesis,
      posterior,
      logOdds,
      evidenceLogOdds,
      scoreModel: 'bounded-z-log-odds-v2',
      observations,
      status,
    };
  }

  public snapshots(): HypothesisSnapshot[] {
    return [...this.hypotheses.keys()].map((id) => this.snapshot(id));
  }

  public nextExperiment(): ResearchExperiment {
    const candidates = this.snapshots().filter(
      (item) => item.status !== 'supported' && item.status !== 'refuted',
    );
    if (candidates.length === 0) throw new Error('No unresolved frontier hypothesis remains');
    const selected = candidates.sort((a, b) => {
      const uncertaintyA = 1 - Math.abs(a.posterior - 0.5) * 2;
      const uncertaintyB = 1 - Math.abs(b.posterior - 0.5) * 2;
      return uncertaintyB - uncertaintyA || a.observations - b.observations;
    })[0];
    if (!selected) throw new Error('No unresolved frontier hypothesis remains');
    const priority = 1 - Math.abs(selected.posterior - 0.5) * 2;
    return {
      hypothesisId: selected.id,
      track: selected.track,
      rationale: `Highest information value: posterior=${selected.posterior.toFixed(3)}, observations=${selected.observations}`,
      priority,
    };
  }
}

export { DEFAULT_HYPOTHESES };
