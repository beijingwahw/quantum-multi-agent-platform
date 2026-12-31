import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyHunterEventUnionBound } from './hunter-event-union-bound-replay.js';
import { verifyHunterJointShotConfidence } from './hunter-joint-shot-confidence-replay.js';
import type {
  EventUnionDualMenuRequest,
  certifyEventUnionDualMenu,
} from './event-union-dual-menu.js';
export type EventUnionDualMenuReport = ReturnType<typeof certifyEventUnionDualMenu>;
/** Replay each candidate's pointwise majorization using direct binary
 * monomial vectors, independently authenticate probability endpoints, and
 * recompute the strongest bound in the declared finite dual menu. */
export function verifyEventUnionDualMenu(
  input: EventUnionDualMenuRequest,
  claimed: EventUnionDualMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.candidates.length, 1, 128) ||
    !safe(r.maximumPatterns, 1, 65536) ||
    !safe(r.maximumWork, 1, 10000000) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => !x.id)
  )
    throw new RangeError('Invalid event union dual replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    evidence = c.evidence,
    v =
      evidence.kind === 'exact-declared-population' &&
      r.evidence.kind === 'exact-declared-population'
        ? verifyHunterEventUnionBound(r.evidence.request, evidence.proof)
        : evidence.kind === 'conditional-joint-shots' &&
            r.evidence.kind === 'conditional-joint-shots'
          ? verifyHunterJointShotConfidence(r.evidence.request, evidence.proof)
          : null;
  if (
    !v?.certificate ||
    !evidence.proof.certificate ||
    JSON.stringify(v) !== JSON.stringify(c.independentEvidenceReplay) ||
    c.rows.length !== r.candidates.length
  )
    return mismatch('verified probability endpoint population differs');
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    ids =
      r.evidence.kind === 'exact-declared-population'
        ? r.evidence.request.events.map((x) => x.id)
        : r.evidence.request.eventIds,
    N = ids.length,
    D = BigInt(v.certificate.denominator);
  if (N > 16 || 2 ** N > r.maximumPatterns)
    return mismatch('complete binary pointwise proof cap exceeds budget');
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
  const pairLower = (i: number, j: number) => {
      const x = pairRows.find(
        (x) =>
          (x.firstEventId === ids[i] && x.secondEventId === ids[j]) ||
          (x.firstEventId === ids[j] && x.secondEventId === ids[i]),
      );
      return x ? A.f(BigInt(x.lowerUnits), D) : zero;
    },
    hunter = A.f(BigInt(v.certificate.hunterUpperUnits), D);
  let best = hunter,
    selected: string | null = null,
    work = 0;
  try {
    const rows = [];
    for (const c of r.candidates) {
      const constant = f(c.constant),
        marginal = c.marginalMultipliers.map((x) => ({
          i: ids.indexOf(x.eventId),
          weight: f(x.weight),
        })),
        pairs = c.pairMultipliers.map((x) => ({
          i: ids.indexOf(x.firstEventId),
          j: ids.indexOf(x.secondEventId),
          weight: f(x.weight),
        }));
      if (
        constant.n < 0n ||
        new Set(marginal.map((x) => x.i)).size !== marginal.length ||
        marginal.some((x) => x.i < 0 || x.weight.n < 0n) ||
        new Set(pairs.map((x) => Math.min(x.i, x.j) + ':' + Math.max(x.i, x.j))).size !==
          pairs.length ||
        pairs.some((x) => x.i < 0 || x.j < 0 || x.i === x.j || x.weight.n < 0n)
      )
        throw new RangeError('Invalid replay moment dual coefficients');
      let bad: number | null = null;
      for (let mask = 0; mask < 2 ** N; mask++) {
        work += 1 + marginal.length + pairs.length;
        if (work > r.maximumWork)
          return { status: 'event-union-dual-replay-work-withheld' as const, certificate: null };
        const bits = Array.from({ length: N }, (_, i) => BigInt((mask >> i) & 1)),
          value = A.sub(
            marginal.reduce((s, x) => A.add(s, A.scale(x.weight, bits[x.i]!)), constant),
            pairs.reduce((s, x) => A.add(s, A.scale(x.weight, bits[x.i]! * bits[x.j]!)), zero),
          );
        if (cmp(value, mask === 0 ? zero : one) < 0n) {
          bad = mask;
          break;
        }
      }
      if (bad !== null) {
        rows.push({ id: c.id, valid: false, violatingPattern: bad, upperBound: null });
        continue;
      }
      const raw = A.sub(
        marginal.reduce((s, x) => A.add(s, A.mul(x.weight, upper[x.i]!)), constant),
        pairs.reduce((s, x) => A.add(s, A.mul(x.weight, pairLower(x.i, x.j))), zero),
      );
      if (raw.n < 0n) return mismatch('verified probability evidence inconsistent');
      const bound = cmp(raw, one) > 0n ? one : raw;
      rows.push({
        id: c.id,
        valid: true,
        violatingPattern: null,
        upperBound: serializeSignedRational(bound),
      });
      if (cmp(bound, best) < 0n) {
        best = bound;
        selected = c.id;
      }
    }
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.rows,
        c.hunterUpperBound,
        c.strongestCertifiedUpperBound,
        c.selectedCandidateId,
        c.completeDeclaredDualMenuOptimalityEstablished,
        c.unrestrictedMomentDualOptimalityEstablished,
        c.independenceAssumed,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-finite-event-union-dual-menu',
        'verified-finite-event-union-pointwise-dual-menu',
        rows,
        serializeSignedRational(hunter),
        serializeSignedRational(best),
        selected,
        true,
        false,
        false,
        false,
      ])
    )
      return mismatch('complete finite dual menu proof or scope differs');
    return {
      status: 'verified-finite-event-union-dual-menu' as const,
      certificate: {
        strongestCertifiedUpperBound: serializeSignedRational(best),
        selectedCandidateId: selected,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'event-union-dual-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
