import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from '../../research/abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from '../../research/abstract-css-repeated-fault-decoder-envelope-replay.js';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
export interface PackedDualSpinDecoderEnvelopeArtifactRequest {
  readonly repeated: PackedDualSpinRepeatedFaultArtifactRequest;
  readonly noise: Omit<
    AbstractCssRepeatedFaultDecoderEnvelopeRequest,
    'census' | 'maximumIndependentCensusWork'
  >;
  readonly maximumIndependentDecoderWork: number;
  readonly maximumDeclaredOptimalLogicalFailure: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Bind a model-only independent-location decoder risk interval to the same
 * original timed rail schedule and explicit idle locations. Certify a cap
 * only from its upper bound; exclude only from the lower bound. */
export function compilePackedDualSpinDecoderEnvelopeArtifact(
  input: PackedDualSpinDecoderEnvelopeArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      (r.noise.correlatedLocationPairs?.length ?? 0) > 0
        ? ('finite-packed-dual-spin-original-timing-declared-independent-disjoint-location-group-MAP-risk-cap' as const)
        : ('finite-packed-dual-spin-original-timing-declared-independent-location-MAP-risk-cap' as const);
  if (
    !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
    r.maximumIndependentDecoderWork < 1 ||
    r.maximumIndependentDecoderWork > 100000000
  )
    throw new RangeError('Invalid independent decoder work limit');
  const a = boundedComplexRational(r.noise.maxRationalBits),
    f = (x: typeof r.maximumDeclaredOptimalLogicalFailure) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumDeclaredOptimalLogicalFailure);
  if (cap.n < 0n || cap.n > cap.d)
    throw new RangeError('Declared logical failure cap outside [0,1]');
  const repeated = compilePackedDualSpinRepeatedFaultArtifact(r.repeated),
    repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, repeated);
  if (!repeated.certificate || !repeatedReplay.certificate)
    return {
      status: 'packed-dual-spin-original-repeated-fault-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const decoderRequest: AbstractCssRepeatedFaultDecoderEnvelopeRequest = {
    ...r.noise,
    census: repeated.certificate.faultModel,
    maximumIndependentCensusWork: r.repeated.maximumIndependentFaultWork,
  };
  const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(decoderRequest),
    decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      decoderRequest,
      decoder,
      r.maximumIndependentDecoderWork,
    );
  if (!decoder.certificate || !decoderReplay.certificate)
    return {
      status: 'packed-dual-spin-declared-decoder-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const d = decoderReplay.certificate,
    lower = f(d.optimalLogicalFailureLower),
    upper = f(d.optimalLogicalFailureUpper);
  const classification =
    a.sub(upper, cap).n <= 0n
      ? ('declared-model-risk-cap-certified' as const)
      : a.sub(lower, cap).n > 0n
        ? ('declared-model-risk-cap-excluded' as const)
        : ('declared-model-risk-cap-undecided' as const);
  const risk = {
    classification,
    cap: serializeSignedRational(cap),
    lower: d.optimalLogicalFailureLower,
    upper: d.optimalLogicalFailureUpper,
    unexaminedTailMass: d.unexaminedTailMass,
  };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, repeatedReplay.certificate, decoderRequest, d, risk]))
    .digest('hex');
  return {
    status: 'compiled-verified-packed-dual-spin-declared-decoder-envelope-artifact' as const,
    scope,
    certificate: {
      repeated,
      repeatedReplay,
      decoderRequest,
      decoder,
      decoderReplay,
      risk,
      artifactDigest,
      physicalNoiseCalibrationEstablished: false as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
