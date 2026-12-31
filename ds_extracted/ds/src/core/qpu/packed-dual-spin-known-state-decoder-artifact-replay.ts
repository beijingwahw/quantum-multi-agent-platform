import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyAbstractCssKnownStabilizerStateDecoderEnvelope } from '../../research/abstract-css-known-stabilizer-state-decoder-envelope-replay.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import type {
  PackedDualSpinKnownStateDecoderArtifactRequest,
  compilePackedDualSpinKnownStateDecoderArtifact,
} from './packed-dual-spin-known-state-decoder-artifact.js';
export type PackedDualSpinKnownStateDecoderArtifactReport = ReturnType<
  typeof compilePackedDualSpinKnownStateDecoderArtifact
>;
export function verifyPackedDualSpinKnownStateDecoderArtifact(
  input: PackedDualSpinKnownStateDecoderArtifactRequest,
  claimed: PackedDualSpinKnownStateDecoderArtifactReport,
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
    const a = boundedComplexRational(r.noise.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({
          realNumerator: x.numerator,
          imaginaryNumerator: 0,
          denominator: x.denominator,
        }).re,
      cap = f(r.maximumDeclaredKnownStateFailure);
    if (cap.n < 0n || cap.n > cap.d) return mismatch('Original declared known-state cap invalid');
    const repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, c.repeated);
    if (
      !repeatedReplay.certificate ||
      Object.is(c.repeated.certificate, null) ||
      Object.is(c.repeated.certificate, undefined) ||
      JSON.stringify(repeatedReplay) !== JSON.stringify(c.repeatedReplay)
    )
      return mismatch('Original timing-bound repeated CSS fault proof differs');
    const request = {
      decoder: {
        ...r.noise,
        census: c.repeated.certificate.faultModel,
        maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
      },
      maximumIndependentDecoderWork: r.maximumIndependentDecoderWork,
      knownLogicalStateGenerators: r.knownLogicalStateGenerators,
      maximumStateWork: r.maximumStateWork,
    };
    if (JSON.stringify(request) !== JSON.stringify(c.request))
      return mismatch('Original timing-bound known state model differs');
    const replay = verifyAbstractCssKnownStabilizerStateDecoderEnvelope(request, c.knownState);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.knownStateReplay))
      return mismatch('Original independent known-state decoder proof differs');
    const d = replay.certificate,
      lo = f(d.knownStateFailureLower),
      hi = f(d.knownStateFailureUpper),
      classification =
        hi.n * cap.d <= cap.n * hi.d
          ? ('declared-known-state-risk-cap-certified' as const)
          : lo.n * cap.d > cap.n * lo.d
            ? ('declared-known-state-risk-cap-excluded' as const)
            : ('declared-known-state-risk-cap-undecided' as const),
      risk = {
        classification,
        cap: serializeSignedRational(cap),
        knownStateLower: d.knownStateFailureLower,
        knownStateUpper: d.knownStateFailureUpper,
        unknownLogicalLower: d.unknownLogicalFailureLower,
        unknownLogicalUpper: d.unknownLogicalFailureUpper,
      },
      expected = {
        repeated: c.repeated,
        repeatedReplay,
        request,
        knownState: c.knownState,
        knownStateReplay: replay,
        risk,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-known-state-decoder-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-known-pure-stabilizer-state-risk-artifact-not-general-logical-admission',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original known-state risk cap or unknown-state admission scope differs');
    return {
      status: 'verified-declared-dual-spin-known-state-decoder-artifact' as const,
      certificate: {
        artifactDigest: digest,
        risk,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
