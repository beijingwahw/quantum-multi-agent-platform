/** arXiv:2612.47138v1: symmetry projection may raise conditional ground
 * probability without increasing unconditional target probability. This
 * exact declared diagonal-eigenlevel model charges every attempted prefix,
 * rejected preparation and final phase-estimation stage. */
import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ProjectiveQpeResources {
  readonly ticks: number;
  readonly physicalQubits: number;
}
export interface ProjectiveQpeRequest {
  readonly contextId: string;
  readonly modelDigest: string;
  readonly assumptions: 'diagonal-commuting-filters-iid-restarts';
  readonly levels: ReadonlyArray<{
    readonly id: string;
    readonly initialMass: Fraction;
    readonly target: boolean;
    /** Probability that phase estimation produces a qualified result given target eigenlevel. */
    readonly qpeTargetReadout: Fraction;
  }>;
  readonly preparation: ProjectiveQpeResources;
  readonly phaseEstimation: ProjectiveQpeResources;
  readonly filters: ReadonlyArray<{
    readonly id: string;
    readonly resources: ProjectiveQpeResources;
    readonly survival: ReadonlyArray<{ readonly levelId: string; readonly probability: Fraction }>;
  }>;
  readonly maxRationalBits: number;
}
const label = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 256;
const res = (r: ProjectiveQpeResources) =>
  Number.isSafeInteger(r.ticks) &&
  r.ticks > 0 &&
  Number.isSafeInteger(r.physicalQubits) &&
  r.physicalQubits > 0;
export function evaluateProjectiveQpeCost(r: ProjectiveQpeRequest) {
  const assumptions: unknown = r.assumptions;
  if (
    ![r.contextId, r.modelDigest].every(label) ||
    assumptions !== 'diagonal-commuting-filters-iid-restarts' ||
    r.levels.length < 1 ||
    r.levels.length > 512 ||
    r.filters.length > 128 ||
    !res(r.preparation) ||
    !res(r.phaseEstimation)
  )
    throw new RangeError('Invalid projective QPE ledger context or resources');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n);
  function p(input: Fraction) {
    const v = parseExactProbabilityFraction(input.numerator, input.denominator, r.maxRationalBits);
    return a.f(v.p, v.q);
  }
  const divide = (x: SignedRational, y: SignedRational) =>
    y.n === 0n ? null : a.mul(x, a.f(y.d, y.n));
  const show = (x: SignedRational | null) => (x === null ? null : serializeSignedRational(x));
  const ids = new Set<string>(),
    original = new Map<string, SignedRational>(),
    target = new Map<string, SignedRational>();
  let originalMass = zero;
  for (const level of r.levels) {
    if (!label(level.id) || ids.has(level.id) || typeof level.target !== 'boolean')
      throw new RangeError('Invalid or duplicate QPE eigenlevel');
    ids.add(level.id);
    const mass = p(level.initialMass),
      readout = p(level.qpeTargetReadout);
    originalMass = a.add(originalMass, mass);
    original.set(level.id, mass);
    target.set(level.id, level.target ? readout : zero);
  }
  if (a.sub(originalMass, one).n !== 0n)
    throw new RangeError('Initial eigenlevel mass must sum to one');
  const sum = (weights: ReadonlyMap<string, SignedRational>) =>
    [...weights.values()].reduce((x, y) => a.add(x, y), zero);
  const hit = (weights: ReadonlyMap<string, SignedRational>) =>
    [...weights.entries()].reduce((x, [id, m]) => a.add(x, a.mul(m, target.get(id)!)), zero);
  const baselineHit = hit(original);
  let weights = new Map(original),
    ticks = a.f(BigInt(r.preparation.ticks)),
    volume = a.f(BigInt(r.preparation.ticks) * BigInt(r.preparation.physicalQubits)),
    peak = r.preparation.physicalQubits;
  const charge = (m: SignedRational, c: ProjectiveQpeResources) => {
    ticks = a.add(ticks, a.mul(m, a.f(BigInt(c.ticks))));
    volume = a.add(volume, a.mul(m, a.f(BigInt(c.ticks) * BigInt(c.physicalQubits))));
  };
  const seen = new Set<string>(),
    stages = [];
  for (const filter of r.filters) {
    if (
      !label(filter.id) ||
      seen.has(filter.id) ||
      !res(filter.resources) ||
      filter.survival.length !== ids.size
    )
      throw new RangeError('Invalid projective filter identity or complete survival table');
    seen.add(filter.id);
    const table = new Map<string, SignedRational>();
    for (const entry of filter.survival) {
      if (!ids.has(entry.levelId) || table.has(entry.levelId))
        throw new RangeError('Unknown or duplicate survival level');
      table.set(entry.levelId, p(entry.probability));
    }
    const reach = sum(weights);
    charge(reach, filter.resources);
    if (reach.n > 0n) peak = Math.max(peak, filter.resources.physicalQubits);
    weights = new Map([...weights].map(([id, m]) => [id, a.mul(m, table.get(id)!)]));
    stages.push({
      id: filter.id,
      reach: show(reach),
      acceptedJoint: show(sum(weights)),
      qualifiedJoint: show(hit(weights)),
    });
  }
  const pass = sum(weights),
    qualified = hit(weights);
  charge(pass, r.phaseEstimation);
  if (pass.n > 0n) peak = Math.max(peak, r.phaseEstimation.physicalQubits);
  const baselineTicks = a.f(BigInt(r.preparation.ticks) + BigInt(r.phaseEstimation.ticks));
  const baselineVolume = a.f(
    BigInt(r.preparation.ticks) * BigInt(r.preparation.physicalQubits) +
      BigInt(r.phaseEstimation.ticks) * BigInt(r.phaseEstimation.physicalQubits),
  );
  const projectedCost = divide(ticks, qualified),
    baseCost = divide(baselineTicks, baselineHit);
  return {
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    stages,
    baseline: {
      jointQualifiedProbability: show(baselineHit),
      ticksPerAttempt: show(baselineTicks),
      expectedTicksPerQualified: show(baseCost),
      expectedVolumePerQualified: show(divide(baselineVolume, baselineHit)),
      peakPhysicalQubits: Math.max(r.preparation.physicalQubits, r.phaseEstimation.physicalQubits),
    },
    projected: {
      passProbability: show(pass),
      conditionalQualifiedProbability: show(divide(qualified, pass)),
      jointQualifiedProbability: show(qualified),
      ticksPerAttempt: show(ticks),
      expectedTicksPerQualified: show(projectedCost),
      expectedVolumePerQualified: show(divide(volume, qualified)),
      peakPhysicalQubits: peak,
    },
    preservesUnconditionalQualifiedMass: a.sub(qualified, baselineHit).n === 0n,
    unconditionalMassIncreased: false as const,
    preferredExpectedTickRoute:
      projectedCost === null
        ? baseCost === null
          ? 'neither'
          : 'baseline'
        : baseCost === null
          ? 'projected'
          : a.sub(projectedCost, baseCost).n < 0n
            ? 'projected'
            : a.sub(projectedCost, baseCost).n > 0n
              ? 'baseline'
              : 'tie',
    scope: 'declared-commuting-diagonal-filters-and-iid-restarts-not-hardware' as const,
  };
}
