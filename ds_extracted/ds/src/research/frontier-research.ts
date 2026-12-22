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
  /** Prior probability that the claim survives a preregistered test. */
  readonly prior: number;
  /** Posterior probability at which a claim is promoted to supported. */
  readonly supportThreshold?: number;
  /** Posterior probability below which a claim is marked refuted. */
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
  readonly posterior: number;
  readonly observations: number;
  readonly status: HypothesisStatus;
}

export interface ResearchUpdate {
  readonly hypothesis: HypothesisSnapshot;
  readonly observation: ResearchObservation;
  readonly likelihoodRatio: number;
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
];

function clampProbability(value: number): number {
  return Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, value));
}

function validateProbability(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0 || value >= 1) {
    throw new RangeError(`${label} must be finite and in (0, 1)`);
  }
}

function likelihoodRatio(observation: ResearchObservation): number {
  if (!Number.isFinite(observation.effectSize) || !Number.isFinite(observation.standardError)) {
    throw new RangeError('effectSize and standardError must be finite');
  }
  if (observation.standardError <= 0 || observation.sampleSize < 1) {
    throw new RangeError('standardError must be positive and sampleSize must be >= 1');
  }
  const z = Math.abs(observation.effectSize) / observation.standardError;
  // A conservative Bayes-factor proxy.  It rewards reproducible signal but
  // never turns a single small sample into certainty.
  const evidence = Math.min(12, (z * Math.sqrt(Math.min(observation.sampleSize, 10_000))) / 10);
  const supporting = observation.success && observation.effectSize >= 0;
  return supporting ? Math.exp(evidence) : Math.exp(-evidence);
}

/**
 * Deterministic ledger for theory-to-experiment evolution.
 * The scheduler may consume `nextExperiment`, but must not silently promote a
 * hypothesis into production without an observation and provenance.
 */
export class FrontierResearchEngine {
  private readonly hypotheses = new Map<string, FrontierHypothesis>();
  private readonly posteriors = new Map<string, number>();
  private readonly observations = new Map<string, ResearchObservation[]>();

  public constructor(hypotheses: readonly FrontierHypothesis[] = DEFAULT_HYPOTHESES) {
    for (const hypothesis of hypotheses) this.register(hypothesis);
  }

  public register(hypothesis: FrontierHypothesis): void {
    if (!hypothesis.id || !hypothesis.claim || !hypothesis.title) {
      throw new TypeError('A hypothesis requires id, title, and claim');
    }
    validateProbability(hypothesis.prior, 'prior');
    if (this.hypotheses.has(hypothesis.id))
      throw new Error(`Hypothesis '${hypothesis.id}' already exists`);
    this.hypotheses.set(hypothesis.id, { ...hypothesis });
    this.posteriors.set(hypothesis.id, hypothesis.prior);
    this.observations.set(hypothesis.id, []);
  }

  public observe(observation: ResearchObservation): ResearchUpdate {
    const hypothesis = this.hypotheses.get(observation.hypothesisId);
    if (!hypothesis) throw new Error(`Unknown hypothesis '${observation.hypothesisId}'`);
    if (!observation.id || !observation.provenance)
      throw new TypeError('Observation id and provenance are required');
    const history = this.observations.get(observation.hypothesisId);
    if (!history || history.some((item) => item.id === observation.id)) {
      throw new Error(`Observation '${observation.id}' already exists`);
    }
    const prior = this.posteriors.get(observation.hypothesisId) ?? hypothesis.prior;
    const ratio = likelihoodRatio(observation);
    const priorOdds = prior / (1 - prior);
    const posterior = clampProbability((priorOdds * ratio) / (1 + priorOdds * ratio));
    history.push({
      ...observation,
      observedAt: observation.observedAt ?? new Date().toISOString(),
    });
    this.posteriors.set(observation.hypothesisId, posterior);
    return {
      hypothesis: this.snapshot(observation.hypothesisId),
      observation,
      likelihoodRatio: ratio,
    };
  }

  public snapshot(hypothesisId: string): HypothesisSnapshot {
    const hypothesis = this.hypotheses.get(hypothesisId);
    if (!hypothesis) throw new Error(`Unknown hypothesis '${hypothesisId}'`);
    const posterior = this.posteriors.get(hypothesisId) ?? hypothesis.prior;
    const support = hypothesis.supportThreshold ?? 0.8;
    const refutation = hypothesis.refutationThreshold ?? 0.2;
    const status: HypothesisStatus =
      posterior >= support
        ? 'supported'
        : posterior <= refutation
          ? 'refuted'
          : this.observations.get(hypothesisId)?.length
            ? 'inconclusive'
            : 'proposed';
    return {
      ...hypothesis,
      posterior,
      observations: this.observations.get(hypothesisId)?.length ?? 0,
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
