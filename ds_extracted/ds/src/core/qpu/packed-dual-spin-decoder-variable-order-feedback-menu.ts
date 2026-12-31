import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './packed-dual-spin-decoder-envelope-artifact.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import {
  selectFiniteBinaryPolicyVariableOrderMenu,
  type FiniteBinaryPolicyVariableOrderMenuRequest,
} from '../../research/finite-binary-policy-variable-order-menu.js';
import { verifyFiniteBinaryPolicyVariableOrderMenu } from '../../research/finite-binary-policy-variable-order-menu-replay.js';
export interface PackedDualSpinDecoderVariableOrderFeedbackMenuRequest {
  readonly risk: PackedDualSpinDecoderEnvelopeArtifactRequest;
  readonly lookup: Omit<
    FiniteBinaryPolicyVariableOrderMenuRequest,
    'original' | 'completeRecordAvailableTick' | 'latestLookupCompleteTick'
  > & { readonly maximumDagNodes: number; readonly maximumDagWork: number };
  readonly declaredTerminalDetectorReadyDelayTicks: number;
  readonly latestDeclaredFeedbackCompleteTick: number;
}
/** Same actual timed declared MAP envelope, finite original detector-bit
 * permutations optimize portable policy storage within declared deadline.
 * Reordered test words are compiler representation, not changed QEC data. */
export function compilePackedDualSpinDecoderVariableOrderFeedbackMenu(
  input: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-declared-MAP-risk-variable-order-feedback-menu' as const,
    safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    !safe(r.declaredTerminalDetectorReadyDelayTicks) ||
    !safe(r.latestDeclaredFeedbackCompleteTick)
  )
    throw new RangeError('Invalid declared variable-order feedback timing');
  const risk = compilePackedDualSpinDecoderEnvelopeArtifact(r.risk),
    riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, risk);
  if (!risk.certificate?.decoder.certificate || !riskReplay.certificate)
    return {
      status: 'dual-spin-variable-order-feedback-original-risk-withheld' as const,
      scope,
      certificate: null,
    };
  const d = risk.certificate.decoder.certificate,
    total = riskReplay.certificate.repeatedResources.totalRepeatedCycleTicks,
    available = total + r.declaredTerminalDetectorReadyDelayTicks,
    inputBitCount = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
  if (!safe(available) || inputBitCount > 1024)
    return {
      status: 'dual-spin-variable-order-feedback-original-record-bound-withheld' as const,
      scope,
      certificate: null,
    };
  const request: FiniteBinaryPolicyVariableOrderMenuRequest = {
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
    },
    menu = selectFiniteBinaryPolicyVariableOrderMenu(request),
    menuReplay = verifyFiniteBinaryPolicyVariableOrderMenu(request, menu);
  if (!menuReplay.certificate)
    return {
      status: 'dual-spin-variable-order-feedback-original-menu-withheld' as const,
      scope,
      certificate: null,
    };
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
    certificate = {
      risk,
      riskReplay,
      request,
      menu,
      menuReplay,
      admission,
      globalVariableOrderOptimumEstablished: false as const,
      actualPhysicalDecoderLatencyEstablished: false as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-declared-dual-spin-variable-order-feedback-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
