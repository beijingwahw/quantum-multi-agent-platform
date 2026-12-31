import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import { verifyAbstractCssDecoderLookupControllerArtifact } from '../../research/abstract-css-decoder-lookup-controller-artifact-replay.js';
import type {
  PackedDualSpinDecoderFeedbackArtifactRequest,
  compilePackedDualSpinDecoderFeedbackArtifact,
} from './packed-dual-spin-decoder-feedback-artifact.js';
export type PackedDualSpinDecoderFeedbackArtifactReport = ReturnType<
  typeof compilePackedDualSpinDecoderFeedbackArtifact
>;
export function verifyPackedDualSpinDecoderFeedbackArtifact(
  input: PackedDualSpinDecoderFeedbackArtifactRequest,
  claimed: PackedDualSpinDecoderFeedbackArtifactReport,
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
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
    if (
      !safe(r.declaredTerminalDetectorReadyDelayTicks, 0) ||
      !safe(r.latestDeclaredFeedbackCompleteTick, 0)
    )
      return mismatch('Original declared terminal or feedback delay invalid');
    const riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, c.risk);
    if (
      !riskReplay.certificate ||
      Object.is(c.risk.certificate, null) ||
      JSON.stringify(riskReplay) !== JSON.stringify(c.riskReplay)
    )
      return mismatch('Original dual-spin timing and declared risk proof differs');
    const total = riskReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
      available = total + r.declaredTerminalDetectorReadyDelayTicks;
    if (!safe(available, 0))
      return mismatch('Original declared record ready tick exceeds exact integer input');
    const lookupRequest = {
      ...r.lookup,
      decoder: c.risk.certificate.decoderRequest,
      maximumIndependentDecoderWork: r.risk.maximumIndependentDecoderWork,
      completeRecordAvailableTick: available,
      latestLookupCompleteTick: r.latestDeclaredFeedbackCompleteTick,
    };
    if (JSON.stringify(lookupRequest) !== JSON.stringify(c.lookupRequest))
      return mismatch('Original timing-bound decoder lookup input differs');
    const lookupReplay = verifyAbstractCssDecoderLookupControllerArtifact(lookupRequest, c.lookup);
    if (
      !lookupReplay.certificate ||
      Object.is(c.lookup.certificate, null) ||
      JSON.stringify(lookupReplay) !== JSON.stringify(c.lookupReplay) ||
      c.lookup.certificate.decoderReplay.certificate.artifactDigest !==
        c.risk.certificate.decoderReplay.certificate.artifactDigest
    )
      return mismatch('Original lookup bytecode does not bind identical independent decoder proof');
    const riskCapCertified =
        riskReplay.certificate.risk.classification === 'declared-model-risk-cap-certified',
      declaredFeedbackDeadlineMet = lookupReplay.certificate.timing.declaredDeadlineMet,
      admission = {
        riskCapCertified,
        declaredFeedbackDeadlineMet,
        admittedOnDeclaredModels: riskCapCertified && declaredFeedbackDeadlineMet,
        recordAvailableTick: String(available),
        totalRepeatedCycleTicks: String(total),
        lookupTiming: lookupReplay.certificate.timing,
        risk: riskReplay.certificate.risk,
      },
      expected = {
        risk: c.risk,
        riskReplay,
        lookupRequest,
        lookup: c.lookup,
        lookupReplay,
        admission,
        physicalTerminalDetectorTimingEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-decoder-feedback-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-declared-MAP-risk-portable-feedback-deadline-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original declared joint risk/deadline admission or scope differs');
    return {
      status: 'verified-declared-dual-spin-decoder-feedback-artifact' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        physicalTerminalDetectorTimingEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
