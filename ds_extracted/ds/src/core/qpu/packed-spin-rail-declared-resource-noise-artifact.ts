import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  compilePackedSpinRailFaultScreenArtifact,
  type PackedSpinRailFaultScreenArtifactRequest,
} from './packed-spin-rail-fault-screen-artifact.js';
import { verifyPackedSpinRailFaultScreenArtifact } from './packed-spin-rail-fault-screen-artifact-replay.js';
import {
  optimizePackedSpinRailCorrelatedEchoes,
  type PackedSpinRailCorrelatedEchoOptimizationRequest,
} from '../../research/packed-spin-rail-correlated-echo-optimization.js';
import { verifyPackedSpinRailCorrelatedEchoes } from '../../research/packed-spin-rail-correlated-echo-optimization-replay.js';
export interface PackedSpinRailDeclaredResourceNoiseArtifactRequest {
  readonly faultScreen: PackedSpinRailFaultScreenArtifactRequest;
  readonly echoOptimization: PackedSpinRailCorrelatedEchoOptimizationRequest;
  readonly maximumIndependentEchoWork: number;
  readonly maximumDeclaredContrastVariance: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Combine separately verified, same-original-timing resource and noise
 * model evidence. Do not combine restricted Pauli census and commuting
 * phase proxy into a logical error probability or physical pulse plan. */
export function compilePackedSpinRailDeclaredResourceNoiseArtifact(
  input: PackedSpinRailDeclaredResourceNoiseArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'same-timing-packed-spin-rail-restricted-fault-and-declared-commuting-phase-resource-artifact' as const;
  if (
    !Number.isSafeInteger(r.maximumIndependentEchoWork) ||
    r.maximumIndependentEchoWork < 1 ||
    r.maximumIndependentEchoWork > 100000000 ||
    JSON.stringify(r.faultScreen.census.observable.timing) !==
      JSON.stringify(r.echoOptimization.base.timing)
  )
    throw new RangeError(
      'Original resource/fault and phase model must use identical timing manifest',
    );
  const a = boundedComplexRational(r.echoOptimization.base.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumDeclaredContrastVariance);
  if (cap.n < 0n) throw new RangeError('Original declared contrast variance cap negative');
  const fault = compilePackedSpinRailFaultScreenArtifact(r.faultScreen),
    faultReplay = verifyPackedSpinRailFaultScreenArtifact(r.faultScreen, fault);
  if (!fault.certificate || !faultReplay.certificate)
    return {
      status: 'packed-spin-resource-fault-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const echo = optimizePackedSpinRailCorrelatedEchoes(r.echoOptimization),
    echoReplay = verifyPackedSpinRailCorrelatedEchoes(
      r.echoOptimization,
      echo,
      r.maximumIndependentEchoWork,
    );
  if (!echo.certificate || !echoReplay.certificate)
    return {
      status: 'packed-spin-correlated-phase-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const originalTiming =
      fault.certificate.proof.certificate.observableProof.certificate.timingReplay.certificate
        ?.artifactDigest,
    baseTiming = echo.certificate.baseProof.certificate.timingReplay.certificate?.artifactDigest,
    finalTiming = echo.certificate.finalProof.certificate.timingReplay.certificate?.artifactDigest;
  if (!originalTiming || originalTiming !== baseTiming || originalTiming !== finalTiming)
    throw new Error(
      'Original independent timing identities differ across resource and phase models',
    );
  if (a.sub(f(echoReplay.certificate.minimumContrastVariance), cap).n > 0n)
    return {
      status: 'packed-spin-declared-contrast-variance-cap-not-met' as const,
      scope,
      certificate: null,
    };
  const resource = faultReplay.certificate.resources,
    restrictedLower = faultReplay.certificate.restrictedSilentLogicalFaultWeightLowerBound,
    variance = echoReplay.certificate.minimumContrastVariance,
    toggles = echoReplay.certificate.selectedToggles,
    final = echo.certificate.finalReplay.certificate;
  if (Object.is(final, null)) throw new Error('Original final signed phase evidence missing');
  const phase = {
    variance,
    gaussianCommutingPlusInfidelityLower: final.gaussianCommutingPlusInfidelityLower,
    gaussianCommutingPlusInfidelityUpper: final.gaussianCommutingPlusInfidelityUpper,
    toggles,
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        r,
        faultReplay.certificate,
        echoReplay.certificate,
        originalTiming,
        resource,
        restrictedLower,
        phase,
      ]),
    )
    .digest('hex');
  return {
    status: 'compiled-verified-packed-spin-rail-declared-resource-noise-artifact' as const,
    scope,
    certificate: {
      fault,
      independentFaultReplay: faultReplay,
      echo,
      independentEchoReplay: echoReplay,
      sharedTimingDigest: originalTiming,
      resources: resource,
      restrictedSilentLogicalFaultWeightLowerBound: restrictedLower,
      declaredCommutingPhase: phase,
      artifactDigest: digest,
      jointPhysicalLogicalErrorRateEstablished: false as const,
      fullCircuitDistanceEstablished: false as const,
      physicalEchoPulseScheduleEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
