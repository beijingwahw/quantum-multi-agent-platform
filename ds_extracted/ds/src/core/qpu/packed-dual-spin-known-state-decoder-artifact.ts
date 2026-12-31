import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyAbstractCssKnownStabilizerStateDecoderEnvelope,
  type AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
} from '../../research/abstract-css-known-stabilizer-state-decoder-envelope.js';
import { verifyAbstractCssKnownStabilizerStateDecoderEnvelope } from '../../research/abstract-css-known-stabilizer-state-decoder-envelope-replay.js';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import type { PackedDualSpinDecoderEnvelopeArtifactRequest } from './packed-dual-spin-decoder-envelope-artifact.js';
export interface PackedDualSpinKnownStateDecoderArtifactRequest {
  readonly repeated: PackedDualSpinRepeatedFaultArtifactRequest;
  readonly noise: PackedDualSpinDecoderEnvelopeArtifactRequest['noise'];
  readonly maximumIndependentDecoderWork: number;
  readonly maximumStateWork: number;
  readonly knownLogicalStateGenerators: AbstractCssKnownStabilizerStateDecoderEnvelopeRequest['knownLogicalStateGenerators'];
  readonly maximumDeclaredKnownStateFailure: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Actual original timed dual-spin model with an explicitly declared known
 * pure stabilizer target. Report unknown logical risk separately; never
 * use known-state cap as generic unknown-logical admission. */
export function compilePackedDualSpinKnownStateDecoderArtifact(
  input: PackedDualSpinKnownStateDecoderArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-known-pure-stabilizer-state-risk-artifact-not-general-logical-admission' as const,
    a = boundedComplexRational(r.noise.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({
        realNumerator: x.numerator,
        imaginaryNumerator: 0,
        denominator: x.denominator,
      }).re,
    cap = f(r.maximumDeclaredKnownStateFailure);
  if (cap.n < 0n || cap.n > cap.d) throw new RangeError('Invalid declared known-state failure cap');
  const repeated = compilePackedDualSpinRepeatedFaultArtifact(r.repeated),
    repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, repeated);
  if (!repeated.certificate || !repeatedReplay.certificate)
    return {
      status: 'dual-spin-known-state-original-timing-withheld' as const,
      scope,
      certificate: null,
    };
  const request: AbstractCssKnownStabilizerStateDecoderEnvelopeRequest = {
      decoder: {
        ...r.noise,
        census: repeated.certificate.faultModel,
        maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
      },
      maximumIndependentDecoderWork: r.maximumIndependentDecoderWork,
      knownLogicalStateGenerators: r.knownLogicalStateGenerators,
      maximumStateWork: r.maximumStateWork,
    },
    knownState = certifyAbstractCssKnownStabilizerStateDecoderEnvelope(request),
    knownStateReplay = verifyAbstractCssKnownStabilizerStateDecoderEnvelope(request, knownState);
  if (!knownStateReplay.certificate)
    return {
      status: 'dual-spin-known-state-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const d = knownStateReplay.certificate,
    lo = f(d.knownStateFailureLower),
    hi = f(d.knownStateFailureUpper),
    classification =
      a.sub(hi, cap).n <= 0n
        ? ('declared-known-state-risk-cap-certified' as const)
        : a.sub(lo, cap).n > 0n
          ? ('declared-known-state-risk-cap-excluded' as const)
          : ('declared-known-state-risk-cap-undecided' as const),
    risk = {
      classification,
      cap: serializeSignedRational(cap),
      knownStateLower: d.knownStateFailureLower,
      knownStateUpper: d.knownStateFailureUpper,
      unknownLogicalLower: d.unknownLogicalFailureLower,
      unknownLogicalUpper: d.unknownLogicalFailureUpper,
    };
  const certificate = {
    repeated,
    repeatedReplay,
    request,
    knownState,
    knownStateReplay,
    risk,
    knownPureStabilizerStateOnly: true as const,
    generalUnknownLogicalStateAdmissionEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-dual-spin-known-state-decoder-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
