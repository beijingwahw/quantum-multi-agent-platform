/** Exact joint categorical erasure/Pauli outcomes: no site-independence approximation. */
import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface JointPauliSite {
  readonly site: string;
  readonly axis: 'X' | 'Y' | 'Z';
}
export interface JointErasurePauliOutcome {
  readonly id: string;
  readonly numerator: number;
  readonly denominator: number;
  readonly erasedSites: readonly string[];
  /** Conditional Pauli faults on surviving sites only. */
  readonly pauliErrors: readonly JointPauliSite[];
}
export interface JointErasurePauliRequest {
  readonly contextId: string;
  readonly sites: readonly string[];
  readonly outcomes: readonly JointErasurePauliOutcome[];
  readonly screenedSites: readonly string[];
  readonly parityObservable: readonly JointPauliSite[];
  readonly maxRationalBits: number;
}
export interface ExactProbabilityRecord {
  readonly numerator: string;
  readonly denominator: string;
}
export interface JointPauliSiteMarginal {
  readonly site: string;
  readonly erased: ExactProbabilityRecord;
  readonly X: ExactProbabilityRecord;
  readonly Y: ExactProbabilityRecord;
  readonly Z: ExactProbabilityRecord;
  readonly clean: ExactProbabilityRecord;
}
export interface JointErasurePauliReport {
  readonly contextId: string;
  /** Canonical digest of the declared joint channel, distinct from the parity query. */
  readonly channelDigest: string;
  readonly siteMarginals: readonly JointPauliSiteMarginal[];
  readonly anyFault: ExactProbabilityRecord;
  readonly anyErasure: ExactProbabilityRecord;
  readonly multiSiteErasure: ExactProbabilityRecord;
  readonly anySurvivingPauli: ExactProbabilityRecord;
  readonly multiSitePauli: ExactProbabilityRecord;
  readonly jointErasureAndPauli: ExactProbabilityRecord;
  readonly screeningAcceptance: ExactProbabilityRecord;
  readonly acceptedFlaggedParity: ExactProbabilityRecord;
  readonly acceptedUnflaggedParity: ExactProbabilityRecord;
  readonly acceptedUnflaggedFlip: ExactProbabilityRecord;
  readonly flipConditionalOnAcceptedUnflagged: ExactProbabilityRecord | null;
}
function uniqueSites(
  values: readonly string[],
  label: string,
  declared?: Set<string>,
): Set<string> {
  const s = new Set<string>();
  for (const q of values) {
    if (typeof q !== 'string' || !q.trim() || s.has(q) || (declared && !declared.has(q)))
      throw new RangeError(`Invalid or duplicate ${label} site`);
    s.add(q);
  }
  return s;
}
function pauliMap(
  terms: readonly JointPauliSite[],
  declared: Set<string>,
  label: string,
): Map<string, JointPauliSite['axis']> {
  const result = new Map<string, JointPauliSite['axis']>();
  for (const t of terms) {
    if (!declared.has(t.site) || result.has(t.site) || !['X', 'Y', 'Z'].includes(t.axis))
      throw new RangeError(`Invalid or duplicate ${label} Pauli site`);
    result.set(t.site, t.axis);
  }
  return result;
}
/** For flagged joint outcomes the parity is unavailable if an observable site is
 * erased; otherwise each surviving Pauli anticommutes iff its axis differs from
 * the measured Pauli. XOR this parity BEFORE aggregating probability. Treat all
 * listed outcomes as mutually exclusive; never multiply their site marginals.
 * No physical channel reconstruction, decoder correctness or logical error is inferred. */
export function analyzeJointErasurePauliChannel(
  request: JointErasurePauliRequest,
): JointErasurePauliReport {
  if (
    typeof request.contextId !== 'string' ||
    !request.contextId.trim() ||
    request.sites.length < 1 ||
    request.sites.length > 256 ||
    request.outcomes.length < 1 ||
    request.outcomes.length > 4096 ||
    !Number.isSafeInteger(request.maxRationalBits) ||
    request.maxRationalBits < 1 ||
    request.maxRationalBits > 16_384
  )
    throw new RangeError('Invalid bounded joint channel context or dimensions');
  const sites = uniqueSites(request.sites, 'declared');
  const screen = uniqueSites(request.screenedSites, 'screened', sites);
  const observable = pauliMap(request.parityObservable, sites, 'observable');
  const ids = new Set<string>(),
    zero = { p: 0n, q: 1n };
  let total: ExactProbability = zero,
    anyFault = zero,
    anyErasure = zero,
    multiSiteErasure = zero,
    anySurvivingPauli = zero,
    multiSitePauli = zero,
    jointErasureAndPauli = zero,
    screeningAcceptance = zero,
    acceptedFlaggedParity = zero,
    acceptedUnflaggedParity = zero,
    acceptedUnflaggedFlip = zero;
  const add = (a: ExactProbability, b: ExactProbability) =>
    addExactProbability(a, b, request.maxRationalBits);
  const siteIds = [...sites].sort();
  const marginals = new Map(
    siteIds.map((site) => [site, { erased: zero, X: zero, Y: zero, Z: zero }]),
  );
  const canonicalOutcomes: Array<{
    id: string;
    probability: ExactProbabilityRecord;
    erasedSites: string[];
    pauliErrors: JointPauliSite[];
  }> = [];
  // Sort mutually exclusive category identities to make the arithmetic work budget deterministic.
  const outcomes = request.outcomes
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const outcome of outcomes) {
    if (
      typeof outcome.id !== 'string' ||
      !outcome.id.trim() ||
      ids.has(outcome.id) ||
      !Number.isSafeInteger(outcome.numerator) ||
      !Number.isSafeInteger(outcome.denominator)
    )
      throw new RangeError('Invalid joint channel outcome identity or probability');
    ids.add(outcome.id);
    const p = exactProbability(
      BigInt(outcome.numerator),
      BigInt(outcome.denominator),
      request.maxRationalBits,
    );
    total = add(total, p);
    const erased = uniqueSites(outcome.erasedSites, 'erased', sites),
      errors = pauliMap(outcome.pauliErrors, sites, 'error');
    if ([...errors.keys()].some((q) => erased.has(q)))
      throw new RangeError('Pauli error must be on a surviving site');
    canonicalOutcomes.push({
      id: outcome.id,
      probability: serializeExactProbability(p),
      erasedSites: [...erased].sort(),
      pauliErrors: [...errors]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([site, axis]) => ({ site, axis })),
    });
    for (const q of erased) {
      const marginal = marginals.get(q)!;
      marginal.erased = add(marginal.erased, p);
    }
    for (const [q, axis] of errors) {
      const marginal = marginals.get(q)!;
      marginal[axis] = add(marginal[axis], p);
    }
    if (erased.size || errors.size) anyFault = add(anyFault, p);
    if (erased.size > 0) anyErasure = add(anyErasure, p);
    if (erased.size > 1) multiSiteErasure = add(multiSiteErasure, p);
    if (errors.size > 0) anySurvivingPauli = add(anySurvivingPauli, p);
    if (errors.size > 1) multiSitePauli = add(multiSitePauli, p);
    if (erased.size > 0 && errors.size > 0) jointErasureAndPauli = add(jointErasureAndPauli, p);
    if ([...screen].some((q) => erased.has(q))) continue;
    screeningAcceptance = add(screeningAcceptance, p);
    if ([...observable.keys()].some((q) => erased.has(q))) {
      acceptedFlaggedParity = add(acceptedFlaggedParity, p);
      continue;
    }
    acceptedUnflaggedParity = add(acceptedUnflaggedParity, p);
    let odd = false;
    for (const [q, axis] of errors) {
      const measured = observable.get(q);
      if (measured !== undefined && measured !== axis) odd = !odd;
    }
    if (odd) acceptedUnflaggedFlip = add(acceptedUnflaggedFlip, p);
  }
  if (total.p !== total.q) throw new RangeError('Joint outcomes must sum exactly to one');
  const conditional = conditionalExactProbability(
      acceptedUnflaggedFlip,
      acceptedUnflaggedParity,
      request.maxRationalBits,
    ),
    s = serializeExactProbability;
  return {
    contextId: request.contextId,
    channelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: request.contextId,
          sites: siteIds,
          outcomes: canonicalOutcomes,
        }),
      )
      .digest('hex'),
    siteMarginals: siteIds.map((site) => {
      const marginal = marginals.get(site)!;
      const fault = add(add(marginal.erased, marginal.X), add(marginal.Y, marginal.Z));
      return {
        site,
        erased: s(marginal.erased),
        X: s(marginal.X),
        Y: s(marginal.Y),
        Z: s(marginal.Z),
        clean: s(exactProbability(fault.q - fault.p, fault.q, request.maxRationalBits)),
      };
    }),
    anyFault: s(anyFault),
    anyErasure: s(anyErasure),
    multiSiteErasure: s(multiSiteErasure),
    anySurvivingPauli: s(anySurvivingPauli),
    multiSitePauli: s(multiSitePauli),
    jointErasureAndPauli: s(jointErasureAndPauli),
    screeningAcceptance: s(screeningAcceptance),
    acceptedFlaggedParity: s(acceptedFlaggedParity),
    acceptedUnflaggedParity: s(acceptedUnflaggedParity),
    acceptedUnflaggedFlip: s(acceptedUnflaggedFlip),
    flipConditionalOnAcceptedUnflagged: conditional ? s(conditional) : null,
  };
}
