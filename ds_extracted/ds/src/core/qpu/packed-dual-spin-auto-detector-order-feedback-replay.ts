import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import { verifyAbstractCssDetectorBitOrderMenu } from '../../research/abstract-css-detector-bit-order-menu-replay.js';
import {
  verifyPackedDualSpinDecoderVariableOrderFeedbackMenu,
  resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord,
} from './packed-dual-spin-decoder-variable-order-feedback-menu-replay.js';
import type {
  PackedDualSpinAutoDetectorOrderFeedbackRequest,
  compilePackedDualSpinAutoDetectorOrderFeedback,
} from './packed-dual-spin-auto-detector-order-feedback.js';
export type PackedDualSpinAutoDetectorOrderFeedbackReport = ReturnType<
  typeof compilePackedDualSpinAutoDetectorOrderFeedback
>;
export function verifyPackedDualSpinAutoDetectorOrderFeedback(
  input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
  claimed: PackedDualSpinAutoDetectorOrderFeedbackReport,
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
    if ('candidates' in r.lookup)
      return mismatch('Original auto order source may not override derived candidates');
    const riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, c.risk);
    if (
      !riskReplay.certificate ||
      Object.is(c.risk.certificate, null) ||
      Object.is(c.risk.certificate, undefined) ||
      JSON.stringify(riskReplay) !== JSON.stringify(c.riskReplay)
    )
      return mismatch('Original verified risk decoder differs');
    const derivationRequest = {
      decoder: c.risk.certificate.decoderRequest,
      maximumIndependentDecoderWork: r.risk.maximumIndependentDecoderWork,
    };
    if (JSON.stringify(derivationRequest) !== JSON.stringify(c.derivationRequest))
      return mismatch('Original detector structure derivation request differs');
    const derivationReplay = verifyAbstractCssDetectorBitOrderMenu(derivationRequest, c.derivation);
    if (
      !derivationReplay.certificate ||
      JSON.stringify(derivationReplay) !== JSON.stringify(c.derivationReplay)
    )
      return mismatch('Original independent detector candidate derivation differs');
    const request = {
      ...r,
      lookup: { ...r.lookup, candidates: derivationReplay.certificate.candidates },
    };
    if (JSON.stringify(request) !== JSON.stringify(c.request))
      return mismatch('Original auto-derived finite order menu input differs');
    const menuReplay = verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(request, c.menu);
    if (
      !menuReplay.certificate ||
      Object.is(c.menu.certificate, null) ||
      Object.is(c.menu.certificate, undefined) ||
      JSON.stringify(menuReplay) !== JSON.stringify(c.menuReplay) ||
      c.menu.certificate.riskReplay.certificate.artifactDigest !==
        riskReplay.certificate.artifactDigest
    )
      return mismatch('Original same decoder finite order storage/deadline proof differs');
    const expected = {
        risk: c.risk,
        riskReplay,
        derivationRequest,
        derivation: c.derivation,
        derivationReplay,
        request,
        menu: c.menu,
        menuReplay,
        admission: menuReplay.certificate.admission,
        globalVariableOrderOptimumEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-auto-detector-order-feedback') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-auto-structured-detector-order-feedback-model',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original auto detector order selection or model scope differs');
    return {
      status: 'verified-declared-dual-spin-auto-detector-order-feedback' as const,
      certificate: {
        artifactDigest: digest,
        admission: expected.admission,
        globalVariableOrderOptimumEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedPackedDualSpinAutoDetectorOrderFeedbackRecord(
  input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
  claimed: PackedDualSpinAutoDetectorOrderFeedbackReport,
  originalRecord: string,
) {
  const v = verifyPackedDualSpinAutoDetectorOrderFeedback(input, claimed);
  if (!v.certificate?.admission.admittedOnDeclaredModels || !claimed.certificate)
    return {
      status: 'declared-dual-spin-auto-order-feedback-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedPackedDualSpinVariableOrderFeedbackRecord(
    claimed.certificate.request,
    claimed.certificate.menu,
    originalRecord,
  );
}
