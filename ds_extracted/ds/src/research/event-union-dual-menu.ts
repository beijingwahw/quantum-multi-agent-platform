import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyHunterEventUnionBound,
  type HunterEventUnionBoundRequest,
} from './hunter-event-union-bound.js';
import { verifyHunterEventUnionBound } from './hunter-event-union-bound-replay.js';
import {
  certifyHunterJointShotConfidence,
  type HunterJointShotConfidenceRequest,
} from './hunter-joint-shot-confidence.js';
import { verifyHunterJointShotConfidence } from './hunter-joint-shot-confidence-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface EventUnionDualMenuRequest {
  readonly evidence:
    | { readonly kind: 'exact-declared-population'; readonly request: HunterEventUnionBoundRequest }
    | {
        readonly kind: 'conditional-joint-shots';
        readonly request: HunterJointShotConfidenceRequest;
      };
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly constant: Fraction;
    readonly marginalMultipliers: ReadonlyArray<{
      readonly eventId: string;
      readonly weight: Fraction;
    }>;
    readonly pairMultipliers: ReadonlyArray<{
      readonly firstEventId: string;
      readonly secondEventId: string;
      readonly weight: Fraction;
    }>;
  }>;
  readonly maximumPatterns: number;
  readonly maximumWork: number;
  readonly maxRationalBits: number;
}
/** Improve an authenticated Hunter bound with a finite menu of rational
 * probability-moment dual witnesses: c+sum a_i x_i-sum b_ij x_i x_j >=
 * 1_{any x_i=1}. Nonnegative multipliers permit certified upper marginals
 * and lower pair intersections without independence. */
export function certifyEventUnionDualMenu(input: EventUnionDualMenuRequest) {
  const r = structuredClone(input),
    scope = 'verified-finite-event-union-pointwise-dual-menu' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.candidates.length, 1, 128) ||
    !safe(r.maximumPatterns, 1, 65536) ||
    !safe(r.maximumWork, 1, 10000000) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => !x.id)
  )
    throw new RangeError('Invalid finite union dual menu');
  const evidence =
    r.evidence.kind === 'exact-declared-population'
      ? ({
          kind: r.evidence.kind,
          proof: certifyHunterEventUnionBound(r.evidence.request),
        } as const)
      : ({
          kind: r.evidence.kind,
          proof: certifyHunterJointShotConfidence(r.evidence.request),
        } as const);
  const replay =
    evidence.kind === 'exact-declared-population' && r.evidence.kind === 'exact-declared-population'
      ? verifyHunterEventUnionBound(r.evidence.request, evidence.proof)
      : evidence.kind === 'conditional-joint-shots' && r.evidence.kind === 'conditional-joint-shots'
        ? verifyHunterJointShotConfidence(r.evidence.request, evidence.proof)
        : null;
  if (!evidence.proof.certificate || !replay?.certificate)
    return { status: 'event-union-dual-evidence-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: Fraction) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  const eventIds =
      r.evidence.kind === 'exact-declared-population'
        ? r.evidence.request.events.map((x) => x.id)
        : r.evidence.request.eventIds,
    N = eventIds.length;
  if (N > 16 || 2 ** N > r.maximumPatterns)
    return { status: 'event-union-dual-pattern-cap-withheld' as const, scope, certificate: null };
  const D = BigInt(replay.certificate.denominator),
    ids = new Map(eventIds.map((x, i) => [x, i])),
    key = (x: number, y: number) => (x < y ? x + ':' + y : y + ':' + x),
    lower = new Map<string, SignedRational>();
  const upper =
    evidence.kind === 'exact-declared-population' && r.evidence.kind === 'exact-declared-population'
      ? r.evidence.request.events.map((x) => A.f(BigInt(x.marginalUpperUnits), D))
      : evidence.kind === 'conditional-joint-shots'
        ? evidence.proof.certificate.marginals.map((x) => A.f(BigInt(x.upperUnits), D))
        : [];
  const pairRows =
    evidence.kind === 'exact-declared-population' && r.evidence.kind === 'exact-declared-population'
      ? r.evidence.request.pairLowerBounds
      : evidence.kind === 'conditional-joint-shots'
        ? evidence.proof.certificate.pairBounds
        : [];
  for (const x of pairRows)
    lower.set(
      key(ids.get(x.firstEventId)!, ids.get(x.secondEventId)!),
      A.f(BigInt(x.lowerUnits), D),
    );
  const hunter = A.f(BigInt(replay.certificate.hunterUpperUnits), D),
    rows = [];
  let best = hunter,
    selected: string | null = null,
    work = 0;
  try {
    for (const candidate of r.candidates) {
      const constant = f(candidate.constant),
        marginal = new Map<number, SignedRational>(),
        pairs = new Map<string, { i: number; j: number; weight: SignedRational }>();
      if (constant.n < 0n) throw new RangeError('Invalid negative dual constant');
      for (const x of candidate.marginalMultipliers) {
        const i = ids.get(x.eventId),
          weight = f(x.weight);
        if (i === undefined || marginal.has(i) || weight.n < 0n)
          throw new RangeError('Invalid dual marginal multiplier');
        marginal.set(i, weight);
      }
      for (const x of candidate.pairMultipliers) {
        const i = ids.get(x.firstEventId),
          j = ids.get(x.secondEventId),
          weight = f(x.weight);
        if (i === undefined || j === undefined || i === j || pairs.has(key(i, j)) || weight.n < 0n)
          throw new RangeError('Invalid dual pair multiplier');
        pairs.set(key(i, j), { i, j, weight });
      }
      let violatingPattern: number | null = null;
      for (let pattern = 0; pattern < 2 ** N; pattern++) {
        work += 1 + marginal.size + pairs.size;
        if (work > r.maximumWork)
          return { status: 'event-union-dual-work-withheld' as const, scope, certificate: null };
        let value = constant;
        for (const [i, w] of marginal) if ((pattern & (1 << i)) !== 0) value = A.add(value, w);
        for (const x of pairs.values())
          if ((pattern & (1 << x.i)) !== 0 && (pattern & (1 << x.j)) !== 0)
            value = A.sub(value, x.weight);
        if (cmp(value, pattern === 0 ? zero : one) < 0n) {
          violatingPattern = pattern;
          break;
        }
      }
      if (violatingPattern !== null) {
        rows.push({ id: candidate.id, valid: false as const, violatingPattern, upperBound: null });
        continue;
      }
      let bound = constant;
      for (const [i, w] of marginal) bound = A.add(bound, A.mul(w, upper[i]!));
      for (const [k, x] of pairs) bound = A.sub(bound, A.mul(x.weight, lower.get(k) ?? zero));
      if (bound.n < 0n)
        return {
          status: 'event-union-dual-inconsistent-evidence-withheld' as const,
          scope,
          certificate: null,
        };
      bound = cmp(bound, one) > 0n ? one : bound;
      rows.push({
        id: candidate.id,
        valid: true as const,
        violatingPattern: null,
        upperBound: serializeSignedRational(bound),
      });
      if (cmp(bound, best) < 0n) {
        best = bound;
        selected = candidate.id;
      }
    }
    return {
      status: 'certified-finite-event-union-dual-menu' as const,
      scope,
      certificate: {
        evidence,
        independentEvidenceReplay: replay,
        rows,
        hunterUpperBound: serializeSignedRational(hunter),
        strongestCertifiedUpperBound: serializeSignedRational(best),
        selectedCandidateId: selected,
        completeDeclaredDualMenuOptimalityEstablished: true as const,
        unrestrictedMomentDualOptimalityEstablished: false as const,
        independenceAssumed: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'event-union-dual-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
