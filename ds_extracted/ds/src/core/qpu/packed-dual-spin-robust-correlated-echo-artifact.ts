import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  certifyPackedDualSpinCorrelatedPhaseLedger,
  type PackedDualSpinCorrelatedPhaseLedgerRequest,
} from '../../research/packed-dual-spin-correlated-phase-ledger.js';
import { verifyPackedDualSpinCorrelatedPhaseLedger } from '../../research/packed-dual-spin-correlated-phase-ledger-replay.js';
import {
  optimizeRobustCorrelatedExposureEchoes,
  type RobustCorrelatedExposureEchoOptimizationRequest,
} from '../../research/robust-correlated-exposure-echo-optimization.js';
import { verifyRobustCorrelatedExposureEchoes } from '../../research/robust-correlated-exposure-echo-optimization-replay.js';
export interface PackedDualSpinRobustCorrelatedEchoArtifactRequest {
  readonly base: Omit<
    PackedDualSpinCorrelatedPhaseLedgerRequest,
    'rhoPosition' | 'rhoRail' | 'rhoTime' | 'stationarySampleVariance' | 'echoToggles'
  >;
  readonly robust: Omit<
    RobustCorrelatedExposureEchoOptimizationRequest,
    'exposures' | 'contrast' | 'maxRationalBits'
  >;
  readonly maximumIndependentLedgerWork: number;
  readonly maximumIndependentEchoWork: number;
  readonly maximumAggregateDeclaredLedgerWork: number;
  readonly maximumWorstContrastVariance: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
export function compilePackedDualSpinRobustCorrelatedEchoArtifact(
  input: PackedDualSpinRobustCorrelatedEchoArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-same-dual-conveyor-itinerary-declared-robust-commuting-echo-artifact' as const,
    c = r.base,
    n = r.robust.scenarios.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 16) ||
    new Set(r.robust.scenarios.map((x) => x.id)).size !== n ||
    r.robust.scenarios.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    !safe(r.maximumIndependentLedgerWork, 1, 100000000) ||
    !safe(r.maximumIndependentEchoWork, 1, 100000000) ||
    !safe(r.maximumAggregateDeclaredLedgerWork, 1, 10000000000) ||
    !safe(c.maximumIndependentTimingWork, 1, 100000000) ||
    !safe(c.maximumCovarianceWork, 1, 100000000) ||
    2 *
      n *
      (c.maximumIndependentTimingWork + c.maximumCovarianceWork + r.maximumIndependentLedgerWork) >
      r.maximumAggregateDeclaredLedgerWork
  )
    throw new RangeError('Invalid complete dual rail robust echo scenario work caps');
  const a = boundedComplexRational(c.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumWorstContrastVariance);
  if (cap.n < 0n) throw new RangeError('Original worst contrast variance cap negative');
  const baseProofs = [];
  let originalExposures:
      | NonNullable<
          ReturnType<typeof certifyPackedDualSpinCorrelatedPhaseLedger>['certificate']
        >['exposures']
      | null = null,
    originalTiming: string | null = null;
  for (const s of r.robust.scenarios) {
    const request = {
        ...c,
        rhoPosition: s.rhoPosition,
        rhoRail: s.rhoRail,
        rhoTime: s.rhoTime,
        stationarySampleVariance: s.stationarySampleVariance,
        echoToggles: [],
      },
      proof = certifyPackedDualSpinCorrelatedPhaseLedger(request),
      replay = verifyPackedDualSpinCorrelatedPhaseLedger(
        request,
        proof,
        r.maximumIndependentLedgerWork,
      );
    if (!proof.certificate || !replay.certificate)
      return { status: 'dual-robust-echo-base-ledger-withheld' as const, scope, certificate: null };
    const timing = proof.certificate.timingReplay.certificate?.artifactDigest;
    if (
      !timing ||
      (originalTiming !== null && originalTiming !== timing) ||
      (originalExposures !== null &&
        JSON.stringify(originalExposures) !== JSON.stringify(proof.certificate.exposures))
    )
      throw new Error('Original declared scenario exposure geometry or timing differs');
    originalTiming = timing;
    originalExposures = proof.certificate.exposures;
    baseProofs.push({ id: s.id, proof, replay });
  }
  if (!originalExposures || !originalTiming)
    throw new Error('Original verified scenario population missing');
  const model: RobustCorrelatedExposureEchoOptimizationRequest = {
      ...r.robust,
      exposures: originalExposures.map(({ qubitId, tick, scaledPosition, rail }) => ({
        qubitId,
        tick,
        scaledPosition,
        rail,
      })),
      contrast: c.contrast,
      maxRationalBits: c.maxRationalBits,
    },
    echo = optimizeRobustCorrelatedExposureEchoes(model),
    echoReplay = verifyRobustCorrelatedExposureEchoes(model, echo, r.maximumIndependentEchoWork);
  if (!echo.certificate || !echoReplay.certificate)
    return {
      status: 'dual-robust-echo-optimizer-proof-withheld' as const,
      scope,
      certificate: null,
    };
  if (a.sub(f(echoReplay.certificate.minimumWorstVariance), cap).n > 0n)
    return {
      status: 'dual-robust-echo-worst-variance-cap-not-met' as const,
      scope,
      certificate: null,
    };
  const finalProofs = [];
  for (const [i, s] of r.robust.scenarios.entries()) {
    const request = {
        ...c,
        rhoPosition: s.rhoPosition,
        rhoRail: s.rhoRail,
        rhoTime: s.rhoTime,
        stationarySampleVariance: s.stationarySampleVariance,
        echoToggles: echoReplay.certificate.selectedToggles,
      },
      proof = certifyPackedDualSpinCorrelatedPhaseLedger(request),
      replay = verifyPackedDualSpinCorrelatedPhaseLedger(
        request,
        proof,
        r.maximumIndependentLedgerWork,
      );
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'dual-robust-echo-final-ledger-withheld' as const,
        scope,
        certificate: null,
      };
    if (
      proof.certificate.timingReplay.certificate?.artifactDigest !== originalTiming ||
      JSON.stringify(replay.certificate.contrastVariance) !==
        JSON.stringify(echoReplay.certificate.scenarioVariances[i]!.variance)
    )
      throw new Error('Actual independently replayed common selected sign pattern differs');
    finalProofs.push({ id: s.id, proof, replay });
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, originalTiming, baseProofs, model, echo, echoReplay, finalProofs]))
    .digest('hex');
  return {
    status: 'compiled-verified-dual-robust-correlated-echo-artifact' as const,
    scope,
    certificate: {
      sharedTimingDigest: originalTiming,
      baseProofs,
      model,
      echo,
      echoReplay,
      finalProofs,
      selectedToggles: echoReplay.certificate.selectedToggles,
      minimumWorstContrastVariance: echoReplay.certificate.minimumWorstVariance,
      artifactDigest,
      scenarioCompletenessEstablished: false as const,
      actualCircuitNoiseEstablished: false as const,
      physicalEchoPulseScheduleEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
