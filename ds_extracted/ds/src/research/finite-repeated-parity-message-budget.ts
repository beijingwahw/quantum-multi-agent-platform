import { compileFiniteRepeatedParityFrameLaw } from './finite-repeated-parity-frame-law.js';
import { certifyFiniteBinaryFrameOneBitSupportingLine } from './finite-binary-frame-one-bit-supporting-line.js';
import { evaluateFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

/** Exact finite one-way communication separation at minimum acceptance 9/10,
 * risk threshold 1/100. A universal one-bit supporting line excludes all
 * public mixtures; a two-bit count encoder has an independently checked
 * feasible decoder at the paper's higher coverage. */
export function certifyFiniteRepeatedParityMessageBudget() {
  const frame = compileFiniteRepeatedParityFrameLaw(),
    law = frame.certificate.law,
    coverage = { numerator: '9', denominator: '10' },
    riskTarget = { numerator: '1', denominator: '100' },
    slope = { numerator: '77', denominator: '544' },
    oneBit = certifyFiniteBinaryFrameOneBitSupportingLine({
      law,
      coverage,
      slope,
      maxMasks: 8,
      maxCellEvaluations: 32,
      maxAttainmentChecks: 8,
    }),
    twoBitRequest = {
      law,
      bitBudget: 2,
      coverage: { numerator: '38419', denominator: '40960' },
      encoder: law.senderRecords.map((sender) => ({
        sender,
        message: Number(sender[0]) + Number(sender[1]),
      })),
    },
    twoBit = evaluateFiniteSelectiveBinaryFrameDecoder(twoBitRequest),
    check = verifyFiniteSelectiveBinaryFrameDecoder(twoBitRequest, twoBit);
  if (!oneBit.certificate || !check.certificate)
    return { status: 'repeated-parity-message-budget-withheld' as const, certificate: null };
  const f = (p: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(p.numerator, p.denominator, 128),
    lower = f(oneBit.certificate.riskLowerBound),
    upper = f(twoBit.certificate.selectiveRisk),
    actual = f(twoBit.certificate.coverage),
    minimum = f(coverage),
    target = f(riskTarget);
  if (!(
    lower.p * target.q > target.p * lower.q &&
    upper.p * target.q <= target.p * upper.q &&
    actual.p * minimum.q >= minimum.p * actual.q
  ))
    return { status: 'repeated-parity-message-separation-withheld' as const, certificate: null };
  return {
    status: 'certified-exact-minimum-repeated-parity-message-bits' as const,
    certificate: {
      frame,
      coverage,
      riskTarget,
      slope,
      oneBit,
      twoBitRequest,
      twoBit,
      exactMinimumBits: 2 as const,
      oneWayPublicCoinModel: true as const,
      interactiveProtocolsBounded: false as const,
      asymptoticRateExponentEstablished: false as const,
    },
  };
}
