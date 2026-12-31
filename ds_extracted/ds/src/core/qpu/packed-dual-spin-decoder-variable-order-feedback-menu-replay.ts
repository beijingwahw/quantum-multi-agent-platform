import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import {
  verifyFiniteBinaryPolicyVariableOrderMenu,
  resolveVerifiedFiniteBinaryPolicyVariableOrderRecord,
} from '../../research/finite-binary-policy-variable-order-menu-replay.js';
import type {
  PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
  compilePackedDualSpinDecoderVariableOrderFeedbackMenu,
} from './packed-dual-spin-decoder-variable-order-feedback-menu.js';
export type PackedDualSpinDecoderVariableOrderFeedbackMenuReport = ReturnType<
  typeof compilePackedDualSpinDecoderVariableOrderFeedbackMenu
>;
export function verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(
  input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
  claimed: PackedDualSpinDecoderVariableOrderFeedbackMenuReport,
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
    const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
    if (
      !safe(r.declaredTerminalDetectorReadyDelayTicks) ||
      !safe(r.latestDeclaredFeedbackCompleteTick)
    )
      return mismatch('Original declared variable-order feedback timing invalid');
    const riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, c.risk),
      d = c.risk.certificate.decoder.certificate;
    if (
      !riskReplay.certificate ||
      Object.is(d, null) ||
      Object.is(d, undefined) ||
      JSON.stringify(riskReplay) !== JSON.stringify(c.riskReplay)
    )
      return mismatch('Original exact timing-risk and detector policy proof differs');
    const total = riskReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
      available = total + r.declaredTerminalDetectorReadyDelayTicks,
      inputBitCount = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
    if (!safe(available) || inputBitCount > 1024)
      return mismatch('Original timing-bound detector width exceeds cap');
    const request = {
      original: {
        inputBitCount,
        entries: d.rows.map((row) => ({ record: row.detector, action: row.selectedCoset })),
        maximumNodes: r.lookup.maximumDagNodes,
        maximumWork: r.lookup.maximumDagWork,
      },
      maximumEncodedBytes: r.lookup.maximumEncodedBytes,
      completeRecordAvailableTick: available,
      bitTestTicks: r.lookup.bitTestTicks,
      terminalServiceTicks: r.lookup.terminalServiceTicks,
      latestLookupCompleteTick: r.latestDeclaredFeedbackCompleteTick,
      candidates: r.lookup.candidates,
      maximumAggregateDeclaredWork: r.lookup.maximumAggregateDeclaredWork,
    };
    if (JSON.stringify(request) !== JSON.stringify(c.request))
      return mismatch('Original canonical detector policy and candidate permutations differ');
    const menuReplay = verifyFiniteBinaryPolicyVariableOrderMenu(request, c.menu);
    if (!menuReplay.certificate || JSON.stringify(menuReplay) !== JSON.stringify(c.menuReplay))
      return mismatch('Original verified finite order storage/deadline menu differs');
    const riskCapCertified =
        riskReplay.certificate.risk.classification === 'declared-model-risk-cap-certified',
      selected = menuReplay.certificate.selectedId,
      admission = {
        riskCapCertified,
        declaredLookupCandidateSelected: selected !== null,
        admittedOnDeclaredModels: riskCapCertified && selected !== null,
        selectedId: selected,
        recordAvailableTick: String(available),
        risk: riskReplay.certificate.risk,
      },
      expected = {
        risk: c.risk,
        riskReplay,
        request,
        menu: c.menu,
        menuReplay,
        admission,
        globalVariableOrderOptimumEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-variable-order-feedback-menu') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-declared-MAP-risk-variable-order-feedback-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact variable-order feedback admission or scope differs');
    return {
      status: 'verified-declared-dual-spin-variable-order-feedback-menu' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        globalVariableOrderOptimumEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord(
  input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
  claimed: PackedDualSpinDecoderVariableOrderFeedbackMenuReport,
  originalRecord: string,
) {
  const v = verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(input, claimed);
  if (!v.certificate?.admission.admittedOnDeclaredModels || !claimed.certificate)
    return {
      status: 'declared-dual-spin-variable-order-feedback-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedFiniteBinaryPolicyVariableOrderRecord(
    claimed.certificate.request,
    claimed.certificate.menu,
    originalRecord,
  );
}
