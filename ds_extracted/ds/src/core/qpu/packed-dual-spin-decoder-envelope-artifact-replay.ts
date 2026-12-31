import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from '../../research/abstract-css-repeated-fault-decoder-envelope-replay.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import type {
  PackedDualSpinDecoderEnvelopeArtifactRequest,
  compilePackedDualSpinDecoderEnvelopeArtifact,
} from './packed-dual-spin-decoder-envelope-artifact.js';
export type PackedDualSpinDecoderEnvelopeArtifactReport = ReturnType<
  typeof compilePackedDualSpinDecoderEnvelopeArtifact
>;
export function verifyPackedDualSpinDecoderEnvelopeArtifact(
  input: PackedDualSpinDecoderEnvelopeArtifactRequest,
  claimed: PackedDualSpinDecoderEnvelopeArtifactReport,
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
    if (
      !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
      r.maximumIndependentDecoderWork < 1 ||
      r.maximumIndependentDecoderWork > 100000000
    )
      return mismatch('Original independent decoder work limit invalid');
    const repeated = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, c.repeated);
    if (
      !repeated.certificate ||
      Object.is(c.repeated.certificate, null) ||
      JSON.stringify(repeated) !== JSON.stringify(c.repeatedReplay)
    )
      return mismatch('Original repeated timing and idle location replay differs');
    const decoderRequest = {
      ...r.noise,
      census: c.repeated.certificate.faultModel,
      maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
    };
    if (JSON.stringify(decoderRequest) !== JSON.stringify(c.decoderRequest))
      return mismatch('Original timing-bound decoder model differs');
    const decoder = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      decoderRequest,
      c.decoder,
      r.maximumIndependentDecoderWork,
    );
    if (!decoder.certificate || JSON.stringify(decoder) !== JSON.stringify(c.decoderReplay))
      return mismatch('Original independent detector coset decoder envelope differs');
    const d = decoder.certificate,
      a = boundedComplexRational(r.noise.maxRationalBits),
      f = (x: typeof r.maximumDeclaredOptimalLogicalFailure) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cap = f(r.maximumDeclaredOptimalLogicalFailure),
      lo = f(d.optimalLogicalFailureLower),
      hi = f(d.optimalLogicalFailureUpper);
    if (cap.n < 0n || cap.n > cap.d) return mismatch('Original declared model risk cap invalid');
    const compare = (x: typeof cap, y: typeof cap) => x.n * y.d - y.n * x.d;
    const classification =
      compare(cap, hi) >= 0n
        ? ('declared-model-risk-cap-certified' as const)
        : compare(cap, lo) < 0n
          ? ('declared-model-risk-cap-excluded' as const)
          : ('declared-model-risk-cap-undecided' as const);
    const risk = {
        classification,
        cap: serializeSignedRational(cap),
        lower: d.optimalLogicalFailureLower,
        upper: d.optimalLogicalFailureUpper,
        unexaminedTailMass: d.unexaminedTailMass,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, repeated.certificate, decoderRequest, d, risk]))
        .digest('hex');
    if (
      !Object.is(
        p.status,
        'compiled-verified-packed-dual-spin-declared-decoder-envelope-artifact',
      ) ||
      !Object.is(
        p.scope,
        (r.noise.correlatedLocationPairs?.length ?? 0) > 0
          ? 'finite-packed-dual-spin-original-timing-declared-independent-disjoint-location-group-MAP-risk-cap'
          : 'finite-packed-dual-spin-original-timing-declared-independent-location-MAP-risk-cap',
      ) ||
      JSON.stringify([
        c.risk,
        c.artifactDigest,
        c.physicalNoiseCalibrationEstablished,
        c.actualPhysicalLogicalFailureRateEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([risk, digest, false, false, false])
    )
      return mismatch('Original declared decoder risk cap or model scope differs');
    return {
      status: 'verified-packed-dual-spin-declared-decoder-envelope-artifact' as const,
      certificate: {
        artifactDigest: digest,
        repeatedResources: repeated.certificate.repeatedResources,
        risk,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
