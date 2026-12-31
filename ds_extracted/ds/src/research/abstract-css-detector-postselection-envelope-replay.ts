import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssDetectorPostselectionEnvelopeRequest,
  optimizeAbstractCssDetectorPostselectionEnvelope,
} from './abstract-css-detector-postselection-envelope.js';
export type AbstractCssDetectorPostselectionEnvelopeReport = ReturnType<
  typeof optimizeAbstractCssDetectorPostselectionEnvelope
>;
export function verifyAbstractCssDetectorPostselectionEnvelope(
  input: AbstractCssDetectorPostselectionEnvelopeRequest,
  claimed: AbstractCssDetectorPostselectionEnvelopeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
      !safe(r.maximumObservedDetectorRecords, 1, 18) ||
      !safe(r.maximumSubsetWork, 1, 100000000)
    )
      return mismatch('Original postselection work caps invalid');
    const a = boundedComplexRational(r.decoder.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cap = f(r.maximumConditionalModelFailure),
      floor = f(r.minimumGuaranteedAcceptance);
    if (cap.n < 0n || cap.n > cap.d || floor.n <= 0n || floor.n > floor.d)
      return mismatch('Original postselection risk or positive acceptance invalid');
    const decoder = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      c.decoder,
      r.maximumIndependentDecoderWork,
    );
    if (
      !decoder.certificate ||
      Object.is(c.decoder.certificate, null) ||
      JSON.stringify(decoder) !== JSON.stringify(c.decoderReplay)
    )
      return mismatch('Original independent decoder envelope invalid');
    const d = c.decoder.certificate,
      rows = d.rows,
      n = rows.length;
    if (n > r.maximumObservedDetectorRecords)
      return mismatch('Original observed detector record cap exceeded');
    const subsets = 2 ** n,
      work = BigInt(subsets) * BigInt(n + 10);
    if (work > BigInt(r.maximumSubsetWork)) return mismatch('Original subset search cap exceeded');
    const tail = f(d.unexaminedTailMass),
      rowsWithMass = rows.map((x) => ({
        row: x,
        accepted: f(x.totalMass),
        correct: f(x.selectedMass),
      }));
    const cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      ratio = (x: SignedRational, y: SignedRational) => a.f(x.n * y.d, x.d * y.n);
    let eligible = 0,
      best: {
        mask: number;
        A: SignedRational;
        E: SignedRational;
        lower: SignedRational;
        upper: SignedRational;
      } | null = null;
    for (let mask = 1; mask < subsets; mask++) {
      const selected = rowsWithMass.filter((_, i) => (mask & (1 << i)) !== 0),
        A = selected.reduce((s, x) => a.add(s, x.accepted), a.f(0n)),
        C = selected.reduce((s, x) => a.add(s, x.correct), a.f(0n));
      if (A.n === 0n || cmp(A, floor) < 0n) continue;
      const E = a.sub(A, C),
        maximumAccepted = a.add(A, tail),
        lower = ratio(E, maximumAccepted),
        upper = ratio(a.add(E, tail), maximumAccepted);
      if (cmp(upper, cap) > 0n) continue;
      eligible++;
      if (
        !best ||
        cmp(A, best.A) > 0n ||
        (cmp(A, best.A) === 0n &&
          (cmp(upper, best.upper) < 0n || (cmp(upper, best.upper) === 0n && mask < best.mask)))
      )
        best = { mask, A, E, lower, upper };
    }
    const chosen = best ? rows.filter((_, i) => (best.mask & (1 << i)) !== 0) : [],
      selected = best
        ? {
            acceptedDetectorRecords: chosen.map((x) => x.detector),
            selectedTruncatedCosetByRecord: chosen.map((x) => ({
              detector: x.detector,
              coset: x.selectedCoset,
            })),
            guaranteedAcceptance: serializeSignedRational(best.A),
            possibleAcceptanceUpper: serializeSignedRational(a.add(best.A, tail)),
            optimalConditionalModelFailureLower: serializeSignedRational(best.lower),
            optimalConditionalModelFailureUpper: serializeSignedRational(best.upper),
            enumeratedUnconditionalAcceptedErrorMass: serializeSignedRational(best.E),
          }
        : null;
    const expected = {
        decoder: c.decoder,
        decoderReplay: decoder,
        observedDetectorRecords: n,
        requiredSubsetWork: String(work),
        subsetsExamined: subsets,
        certifiedEligibleSubsets: eligible,
        selected,
        unexaminedTailMass: serializeSignedRational(tail),
        maximumGuaranteedAcceptanceAmongCertifiedObservedSubsetsEstablished: selected !== null,
        physicalPostselectionPerformanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-observed-detector-postselection-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-repeated-CSS-detector-postselection-robust-over-unexamined-mass',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original exact deterministic observed detector subset or robust tail scope differs',
      );
    return {
      status: 'verified-declared-observed-detector-postselection-envelope' as const,
      certificate: {
        artifactDigest: digest,
        selected,
        physicalPostselectionPerformanceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
