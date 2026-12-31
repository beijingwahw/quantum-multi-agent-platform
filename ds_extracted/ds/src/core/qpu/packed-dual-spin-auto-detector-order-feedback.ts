import { createHash } from 'node:crypto';
import { compilePackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import { deriveAbstractCssDetectorBitOrderMenu } from '../../research/abstract-css-detector-bit-order-menu.js';
import { verifyAbstractCssDetectorBitOrderMenu } from '../../research/abstract-css-detector-bit-order-menu-replay.js';
import {
  compilePackedDualSpinDecoderVariableOrderFeedbackMenu,
  type PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
} from './packed-dual-spin-decoder-variable-order-feedback-menu.js';
import { verifyPackedDualSpinDecoderVariableOrderFeedbackMenu } from './packed-dual-spin-decoder-variable-order-feedback-menu-replay.js';
export interface PackedDualSpinAutoDetectorOrderFeedbackRequest extends Omit<
  PackedDualSpinDecoderVariableOrderFeedbackMenuRequest,
  'lookup'
> {
  readonly lookup: Omit<
    PackedDualSpinDecoderVariableOrderFeedbackMenuRequest['lookup'],
    'candidates'
  >;
}
/** Derive finite structure-aware candidate permutations autonomously from
 * the exact same original verified timed decoder record, then optimize
 * portable storage under declared risk and feedback deadline. */
export function compilePackedDualSpinAutoDetectorOrderFeedback(
  input: PackedDualSpinAutoDetectorOrderFeedbackRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-auto-structured-detector-order-feedback-model' as const;
  if ('candidates' in r.lookup)
    throw new RangeError('Auto detector-order source cannot override derived candidates');
  const risk = compilePackedDualSpinDecoderEnvelopeArtifact(r.risk),
    riskReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(r.risk, risk);
  if (!risk.certificate || !riskReplay.certificate)
    return {
      status: 'auto-detector-order-original-risk-withheld' as const,
      scope,
      certificate: null,
    };
  const derivationRequest = {
      decoder: risk.certificate.decoderRequest,
      maximumIndependentDecoderWork: r.risk.maximumIndependentDecoderWork,
    },
    derivation = deriveAbstractCssDetectorBitOrderMenu(derivationRequest, risk.certificate.decoder),
    derivationReplay = verifyAbstractCssDetectorBitOrderMenu(derivationRequest, derivation);
  if (!derivationReplay.certificate)
    return {
      status: 'auto-detector-order-original-structure-withheld' as const,
      scope,
      certificate: null,
    };
  const request: PackedDualSpinDecoderVariableOrderFeedbackMenuRequest = {
      ...r,
      lookup: { ...r.lookup, candidates: derivationReplay.certificate.candidates },
    },
    menu = compilePackedDualSpinDecoderVariableOrderFeedbackMenu(request),
    menuReplay = verifyPackedDualSpinDecoderVariableOrderFeedbackMenu(request, menu);
  if (
    !menu.certificate ||
    !menuReplay.certificate ||
    menu.certificate.riskReplay.certificate.artifactDigest !== riskReplay.certificate.artifactDigest
  )
    return {
      status: 'auto-detector-order-same-model-feedback-withheld' as const,
      scope,
      certificate: null,
    };
  const certificate = {
    risk,
    riskReplay,
    derivationRequest,
    derivation,
    derivationReplay,
    request,
    menu,
    menuReplay,
    admission: menuReplay.certificate.admission,
    globalVariableOrderOptimumEstablished: false as const,
    actualPhysicalDecoderLatencyEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-dual-spin-auto-detector-order-feedback' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
