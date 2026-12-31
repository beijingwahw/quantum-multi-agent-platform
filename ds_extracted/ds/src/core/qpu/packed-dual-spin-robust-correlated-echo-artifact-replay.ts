import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyPackedDualSpinCorrelatedPhaseLedger } from '../../research/packed-dual-spin-correlated-phase-ledger-replay.js';
import { verifyRobustCorrelatedExposureEchoes } from '../../research/robust-correlated-exposure-echo-optimization-replay.js';
import type {
  PackedDualSpinRobustCorrelatedEchoArtifactRequest,
  compilePackedDualSpinRobustCorrelatedEchoArtifact,
} from './packed-dual-spin-robust-correlated-echo-artifact.js';
export type PackedDualSpinRobustCorrelatedEchoArtifactReport = ReturnType<
  typeof compilePackedDualSpinRobustCorrelatedEchoArtifact
>;
export function verifyPackedDualSpinRobustCorrelatedEchoArtifact(
  input: PackedDualSpinRobustCorrelatedEchoArtifactRequest,
  claimed: PackedDualSpinRobustCorrelatedEchoArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    b = r.base,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.robust.scenarios.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 16) ||
      c.baseProofs.length !== n ||
      c.finalProofs.length !== n ||
      new Set(r.robust.scenarios.map((x) => x.id)).size !== n ||
      r.robust.scenarios.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
      !safe(r.maximumIndependentLedgerWork, 1, 100000000) ||
      !safe(r.maximumIndependentEchoWork, 1, 100000000) ||
      !safe(r.maximumAggregateDeclaredLedgerWork, 1, 10000000000) ||
      !safe(b.maximumIndependentTimingWork, 1, 100000000) ||
      !safe(b.maximumCovarianceWork, 1, 100000000) ||
      2 *
        n *
        (b.maximumIndependentTimingWork +
          b.maximumCovarianceWork +
          r.maximumIndependentLedgerWork) >
        r.maximumAggregateDeclaredLedgerWork
    )
      return mismatch('Original complete robust dual scenario/work manifest differs');
    const a = boundedComplexRational(b.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cap = f(r.maximumWorstContrastVariance);
    if (cap.n < 0n) return mismatch('Original declared worst variance cap invalid');
    let timing: string | null = null,
      exposures: typeof c.model.exposures | null = null;
    for (const [i, s] of r.robust.scenarios.entries()) {
      const request = {
          ...b,
          rhoPosition: s.rhoPosition,
          rhoRail: s.rhoRail,
          rhoTime: s.rhoTime,
          stationarySampleVariance: s.stationarySampleVariance,
          echoToggles: [],
        },
        e = c.baseProofs[i]!,
        replay = verifyPackedDualSpinCorrelatedPhaseLedger(
          request,
          e.proof,
          r.maximumIndependentLedgerWork,
        );
      if (
        e.id !== s.id ||
        !replay.certificate ||
        Object.is(e.proof.certificate, null) ||
        JSON.stringify(replay) !== JSON.stringify(e.replay)
      )
        return mismatch('Original zero-echo dual scenario proof differs');
      const digest = e.proof.certificate.timingReplay.certificate?.artifactDigest,
        actual = e.proof.certificate.exposures.map(({ qubitId, tick, scaledPosition, rail }) => ({
          qubitId,
          tick,
          scaledPosition,
          rail,
        }));
      if (
        !digest ||
        (timing !== null && timing !== digest) ||
        (exposures !== null && JSON.stringify(exposures) !== JSON.stringify(actual))
      )
        return mismatch('Original dual scenario timing or exposure geometry differs');
      timing = digest;
      exposures = actual;
    }
    if (!exposures || !timing || timing !== c.sharedTimingDigest)
      return mismatch('Original common dual itinerary missing');
    const model = {
      ...r.robust,
      exposures,
      contrast: b.contrast,
      maxRationalBits: b.maxRationalBits,
    };
    if (JSON.stringify(model) !== JSON.stringify(c.model))
      return mismatch('Original robust optimizer input not bound to actual zero-echo samples');
    const echo = verifyRobustCorrelatedExposureEchoes(model, c.echo, r.maximumIndependentEchoWork);
    if (
      !echo.certificate ||
      JSON.stringify(echo) !== JSON.stringify(c.echoReplay) ||
      a.sub(f(echo.certificate.minimumWorstVariance), cap).n > 0n
    )
      return mismatch('Original robust common echo optimum or worst cap differs');
    for (const [i, s] of r.robust.scenarios.entries()) {
      const request = {
          ...b,
          rhoPosition: s.rhoPosition,
          rhoRail: s.rhoRail,
          rhoTime: s.rhoTime,
          stationarySampleVariance: s.stationarySampleVariance,
          echoToggles: echo.certificate.selectedToggles,
        },
        e = c.finalProofs[i]!,
        replay = verifyPackedDualSpinCorrelatedPhaseLedger(
          request,
          e.proof,
          r.maximumIndependentLedgerWork,
        );
      if (
        e.id !== s.id ||
        !replay.certificate ||
        Object.is(e.proof.certificate, null) ||
        JSON.stringify(replay) !== JSON.stringify(e.replay) ||
        e.proof.certificate.timingReplay.certificate?.artifactDigest !== timing ||
        JSON.stringify(replay.certificate.contrastVariance) !==
          JSON.stringify(echo.certificate.scenarioVariances[i]!.variance)
      )
        return mismatch('Original actual selected signed dual phase scenario differs');
    }
    const digest = createHash('sha256')
      .update(JSON.stringify([r, timing, c.baseProofs, model, c.echo, echo, c.finalProofs]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-dual-robust-correlated-echo-artifact') ||
      !Object.is(
        p.scope,
        'finite-same-dual-conveyor-itinerary-declared-robust-commuting-echo-artifact',
      ) ||
      JSON.stringify([
        c.selectedToggles,
        c.minimumWorstContrastVariance,
        c.artifactDigest,
        c.scenarioCompletenessEstablished,
        c.actualCircuitNoiseEstablished,
        c.physicalEchoPulseScheduleEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          echo.certificate.selectedToggles,
          echo.certificate.minimumWorstVariance,
          digest,
          false,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original robust actual dual echo artifact or declared scope differs');
    return {
      status: 'verified-dual-robust-correlated-echo-artifact' as const,
      certificate: {
        artifactDigest: digest,
        selectedToggles: echo.certificate.selectedToggles,
        minimumWorstContrastVariance: echo.certificate.minimumWorstVariance,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
