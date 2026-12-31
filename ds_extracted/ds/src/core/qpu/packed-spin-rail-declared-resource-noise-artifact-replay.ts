import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyPackedSpinRailFaultScreenArtifact } from './packed-spin-rail-fault-screen-artifact-replay.js';
import { verifyPackedSpinRailCorrelatedEchoes } from '../../research/packed-spin-rail-correlated-echo-optimization-replay.js';
import type {
  PackedSpinRailDeclaredResourceNoiseArtifactRequest,
  compilePackedSpinRailDeclaredResourceNoiseArtifact,
} from './packed-spin-rail-declared-resource-noise-artifact.js';
export type PackedSpinRailDeclaredResourceNoiseArtifactReport = ReturnType<
  typeof compilePackedSpinRailDeclaredResourceNoiseArtifact
>;
export function verifyPackedSpinRailDeclaredResourceNoiseArtifact(
  input: PackedSpinRailDeclaredResourceNoiseArtifactRequest,
  claimed: PackedSpinRailDeclaredResourceNoiseArtifactReport,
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
      !Number.isSafeInteger(r.maximumIndependentEchoWork) ||
      r.maximumIndependentEchoWork < 1 ||
      r.maximumIndependentEchoWork > 100000000 ||
      JSON.stringify(r.faultScreen.census.observable.timing) !==
        JSON.stringify(r.echoOptimization.base.timing)
    )
      return mismatch('Original two component timing manifests differ');
    const a = boundedComplexRational(r.echoOptimization.base.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cap = f(r.maximumDeclaredContrastVariance);
    if (cap.n < 0n) return mismatch('Original declared contrast cap negative');
    const fault = verifyPackedSpinRailFaultScreenArtifact(r.faultScreen, c.fault),
      echo = verifyPackedSpinRailCorrelatedEchoes(
        r.echoOptimization,
        c.echo,
        r.maximumIndependentEchoWork,
      );
    if (
      !fault.certificate ||
      !echo.certificate ||
      JSON.stringify(fault) !== JSON.stringify(c.independentFaultReplay) ||
      JSON.stringify(echo) !== JSON.stringify(c.independentEchoReplay) ||
      Object.is(c.fault.certificate, null) ||
      Object.is(c.echo.certificate, null)
    )
      return mismatch('Original component fault or echo proof fails independent replay');
    const originalTiming =
        c.fault.certificate.proof.certificate.observableProof.certificate.timingReplay.certificate
          ?.artifactDigest,
      baseTiming =
        c.echo.certificate.baseProof.certificate.timingReplay.certificate?.artifactDigest,
      finalTiming =
        c.echo.certificate.finalProof.certificate.timingReplay.certificate?.artifactDigest;
    if (
      !originalTiming ||
      originalTiming !== baseTiming ||
      originalTiming !== finalTiming ||
      a.sub(f(echo.certificate.minimumContrastVariance), cap).n > 0n
    )
      return mismatch('Original shared concrete timing or declared contrast cap differs');
    const resource = fault.certificate.resources,
      restrictedLower = fault.certificate.restrictedSilentLogicalFaultWeightLowerBound,
      final = c.echo.certificate.finalReplay.certificate;
    if (Object.is(final, null))
      return mismatch('Original final signed commuting phase evidence missing');
    const phase = {
      variance: echo.certificate.minimumContrastVariance,
      gaussianCommutingPlusInfidelityLower: final.gaussianCommutingPlusInfidelityLower,
      gaussianCommutingPlusInfidelityUpper: final.gaussianCommutingPlusInfidelityUpper,
      toggles: echo.certificate.selectedToggles,
    };
    const digest = createHash('sha256')
      .update(
        JSON.stringify([
          r,
          fault.certificate,
          echo.certificate,
          originalTiming,
          resource,
          restrictedLower,
          phase,
        ]),
      )
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-packed-spin-rail-declared-resource-noise-artifact') ||
      !Object.is(
        p.scope,
        'same-timing-packed-spin-rail-restricted-fault-and-declared-commuting-phase-resource-artifact',
      ) ||
      JSON.stringify([
        c.sharedTimingDigest,
        c.resources,
        c.restrictedSilentLogicalFaultWeightLowerBound,
        c.declaredCommutingPhase,
        c.artifactDigest,
        c.jointPhysicalLogicalErrorRateEstablished,
        c.fullCircuitDistanceEstablished,
        c.physicalEchoPulseScheduleEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          originalTiming,
          resource,
          restrictedLower,
          phase,
          digest,
          false,
          false,
          false,
          false,
        ])
    )
      return mismatch(
        'Original same-timing resource/phase envelope or separated model scope differs',
      );
    return {
      status: 'verified-packed-spin-rail-declared-resource-noise-artifact' as const,
      certificate: {
        artifactDigest: digest,
        resources: resource,
        restrictedSilentLogicalFaultWeightLowerBound: restrictedLower,
        declaredCommutingPhase: phase,
        jointPhysicalLogicalErrorRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
