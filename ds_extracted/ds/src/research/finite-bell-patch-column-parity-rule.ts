import { createHash } from 'node:crypto';
import {
  compileFiniteBellPatchFrameLaw,
  type FiniteBellPatchFrameLawRequest,
} from './finite-bell-patch-frame-law.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
export interface FiniteBellPatchColumnParityRuleRequest {
  readonly patch: FiniteBellPatchFrameLawRequest;
  readonly coverage: { readonly numerator: string; readonly denominator: string };
}
/** Exact declared Bell-shared columnwise packet of Appendix B.1: XOR all
 * upper interior checks in each column with the local seam share, then
 * transmit one parity per check column. Receiver uses exact selective MAP. */
export function evaluateFiniteBellPatchColumnParityRule(
  input: FiniteBellPatchColumnParityRuleRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-finite-Bell-patch-columnwise-XOR-boundary-message-selective-risk' as const;
  if (r.patch.ownership !== 'bell-shared')
    throw new RangeError('Column parity packet requires Bell-shared ownership');
  const p = compileFiniteBellPatchFrameLaw(r.patch);
  if (p.certificate === null)
    return { status: 'patch-law-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    width = r.patch.width - 1,
    upper = (r.patch.height - 1) / 2,
    encoder = c.law.senderRecords.map((sender) => {
      let message = 0;
      if (sender.length !== (upper + 1) * width) throw new Error('Bell sender record dimension');
      for (let j = 0; j < width; j++) {
        let parity = 0;
        for (let i = 0; i <= upper; i++) parity ^= Number(sender[i * width + j]);
        message |= parity << j;
      }
      return { sender, message };
    }),
    req = { law: c.law, encoder, bitBudget: width, coverage: r.coverage },
    risk = evaluateFiniteSelectiveBinaryFrameDecoder(req),
    replay = verifyFiniteSelectiveBinaryFrameDecoder(req, risk);
  if (replay.certificate === null)
    return { status: 'selective-risk-replay-withheld' as const, scope, certificate: null };
  return {
    status: 'verified-finite-Bell-column-parity-rule' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, encoder, r.coverage, risk.certificate.modelDigest]))
        .digest('hex'),
      patch: p,
      encoder,
      transmittedBits: width,
      risk,
      replay,
      selectiveRisk: risk.certificate.selectiveRisk,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
