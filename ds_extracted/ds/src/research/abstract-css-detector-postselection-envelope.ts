import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface AbstractCssDetectorPostselectionEnvelopeRequest {
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeRequest;
  readonly maximumIndependentDecoderWork: number;
  readonly maximumConditionalModelFailure: Fraction;
  readonly minimumGuaranteedAcceptance: Fraction;
  readonly maximumObservedDetectorRecords: number;
  readonly maximumSubsetWork: number;
}
/** Select a finite deterministic accept set of observed detector records.
 * Treat all missing mass as potentially accepted and wrong, rather than
 * estimating it. An empty accept set cannot certify conditional fidelity. */
export function optimizeAbstractCssDetectorPostselectionEnvelope(
  input: AbstractCssDetectorPostselectionEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-repeated-CSS-detector-postselection-robust-over-unexamined-mass' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
    !safe(r.maximumObservedDetectorRecords, 1, 18) ||
    !safe(r.maximumSubsetWork, 1, 100000000)
  )
    throw new RangeError('Invalid exact postselection work caps');
  const a = boundedComplexRational(r.decoder.maxRationalBits),
    zero = a.f(0n),
    f = (p: Fraction) =>
      a.pc({ realNumerator: p.numerator, imaginaryNumerator: 0, denominator: p.denominator }).re,
    cap = f(r.maximumConditionalModelFailure),
    floor = f(r.minimumGuaranteedAcceptance);
  if (cap.n < 0n || cap.n > cap.d || floor.n <= 0n || floor.n > floor.d)
    throw new RangeError(
      'Original postselection probability cap or nonzero acceptance floor invalid',
    );
  const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(r.decoder),
    decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      decoder,
      r.maximumIndependentDecoderWork,
    );
  if (!decoder.certificate || !decoderReplay.certificate)
    return {
      status: 'postselection-original-decoder-envelope-withheld' as const,
      scope,
      certificate: null,
    };
  const d = decoder.certificate,
    rows = d.rows,
    n = rows.length,
    total = 1n << BigInt(n),
    work = total * BigInt(n + 10);
  if (n > r.maximumObservedDetectorRecords || work > BigInt(r.maximumSubsetWork))
    return {
      status: 'postselection-original-detector-subset-work-withheld' as const,
      scope,
      certificate: null,
    };
  const tail = f(d.unexaminedTailMass),
    mass = rows.map((x) => f(x.totalMass)),
    error = rows.map((x, i) => a.sub(mass[i]!, f(x.selectedMass)));
  const greater = (x: SignedRational, y: SignedRational) => a.sub(x, y).n > 0n;
  type Selected = {
    mask: number;
    accepted: SignedRational;
    error: SignedRational;
    lower: SignedRational;
    upper: SignedRational;
  };
  let visits = 0,
    eligible = 0,
    best: Selected | null = null;
  const visit = (i: number, mask: number, accepted: SignedRational, err: SignedRational) => {
    if (i < n) {
      visit(i + 1, mask, accepted, err);
      visit(i + 1, mask + (1 << i), a.add(accepted, mass[i]!), a.add(err, error[i]!));
      return;
    }
    visits++;
    if (accepted.n === 0n || greater(floor, accepted)) return;
    const denom = a.add(accepted, tail),
      lower = a.f(err.n * denom.d, err.d * denom.n),
      upper = a.f(a.add(err, tail).n * denom.d, a.add(err, tail).d * denom.n);
    if (greater(upper, cap)) return;
    eligible++;
    if (
      !best ||
      greater(accepted, best.accepted) ||
      (!greater(best.accepted, accepted) &&
        (greater(best.upper, upper) || (!greater(upper, best.upper) && mask < best.mask)))
    )
      best = { mask, accepted, error: err, lower, upper };
  };
  visit(0, 0, zero, zero);
  const b = best as Selected | null,
    selected = b
      ? {
          acceptedDetectorRecords: rows
            .filter((_, i) => (b.mask & (1 << i)) !== 0)
            .map((x) => x.detector),
          selectedTruncatedCosetByRecord: rows
            .filter((_, i) => (b.mask & (1 << i)) !== 0)
            .map((x) => ({ detector: x.detector, coset: x.selectedCoset })),
          guaranteedAcceptance: serializeSignedRational(b.accepted),
          possibleAcceptanceUpper: serializeSignedRational(a.add(b.accepted, tail)),
          optimalConditionalModelFailureLower: serializeSignedRational(b.lower),
          optimalConditionalModelFailureUpper: serializeSignedRational(b.upper),
          enumeratedUnconditionalAcceptedErrorMass: serializeSignedRational(b.error),
        }
      : null;
  const certificate = {
    decoder,
    decoderReplay,
    observedDetectorRecords: n,
    requiredSubsetWork: String(work),
    subsetsExamined: visits,
    certifiedEligibleSubsets: eligible,
    selected,
    unexaminedTailMass: serializeSignedRational(tail),
    maximumGuaranteedAcceptanceAmongCertifiedObservedSubsetsEstablished: selected !== null,
    physicalPostselectionPerformanceEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-observed-detector-postselection-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
