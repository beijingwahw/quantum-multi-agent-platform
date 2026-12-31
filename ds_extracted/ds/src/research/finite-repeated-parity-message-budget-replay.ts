import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { verifyFiniteBinaryFrameOneBitSupportingLine } from './finite-binary-frame-one-bit-converse-replay.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import type { FiniteBinaryFrameLaw } from './finite-selective-binary-frame-decoder.js';
import type { certifyFiniteRepeatedParityMessageBudget } from './finite-repeated-parity-message-budget.js';

export type FiniteRepeatedParityMessageBudgetReport = ReturnType<
  typeof certifyFiniteRepeatedParityMessageBudget
>;

/** Independent posterior mass formula: condition on Bob's flip and sum over
 * Alice's flip using the observed word's Hamming distance to constant parity,
 * then replay the all-encoder dual and the fixed count packet. */
export function verifyFiniteRepeatedParityMessageBudget(
  claimed: FiniteRepeatedParityMessageBudgetReport,
) {
  const p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    senderRecords = ['00', '01', '10', '11'],
    receiverRecords = ['0', '1'],
    atoms: Array<FiniteBinaryFrameLaw['atoms'][number]> = [];
  for (const sender of senderRecords)
    for (const receiver of receiverRecords)
      for (const hiddenBit of [0, 1] as const) {
        const ones = [...sender, receiver].reduce((s, x) => s + Number(x), 0);
        const whenZero = 7n ** BigInt(3 - ones),
          whenOne = 7n ** BigInt(ones);
        const n =
          (hiddenBit === 0 ? 11n : 1n) *
          (hiddenBit === 0 ? 399n * whenZero + whenOne : 399n * whenOne + whenZero);
        atoms.push({ sender, receiver, hiddenBit, numerator: n.toString() });
      }
  const law: FiniteBinaryFrameLaw = {
      senderRecords,
      receiverRecords,
      denominator: '2457600',
      atoms,
      maxIntegerBits: 128,
    },
    digest = createHash('sha256').update(JSON.stringify(law)).digest('hex'),
    coverage = { numerator: '9', denominator: '10' },
    riskTarget = { numerator: '1', denominator: '100' },
    slope = { numerator: '77', denominator: '544' },
    encoder = senderRecords.map((sender, i) => ({ sender, message: [0, 1, 1, 2][i]! })),
    req = { law, bitBudget: 2, coverage: { numerator: '38419', denominator: '40960' }, encoder };
  if (
    JSON.stringify(c.frame.certificate.law) !== JSON.stringify(law) ||
    c.frame.certificate.modelDigest !== digest ||
    c.frame.certificate.latentConfigurations !== 32 ||
    JSON.stringify(c.coverage) !== JSON.stringify(coverage) ||
    JSON.stringify(c.riskTarget) !== JSON.stringify(riskTarget) ||
    JSON.stringify(c.slope) !== JSON.stringify(slope) ||
    JSON.stringify(c.twoBitRequest) !== JSON.stringify(req) ||
    JSON.stringify([
      c.exactMinimumBits,
      c.oneWayPublicCoinModel,
      c.interactiveProtocolsBounded,
      c.asymptoticRateExponentEstablished,
      c.frame.certificate.actualHardwareModelEstablished,
    ]) !== JSON.stringify([2, true, false, false, false])
  )
    return mismatch('law, scope or packet mismatch');
  const dual = verifyFiniteBinaryFrameOneBitSupportingLine(
      { law, coverage, slope, maxMasks: 8, maxCellEvaluations: 32, maxAttainmentChecks: 8 },
      c.oneBit,
      32,
    ),
    packet = verifyFiniteSelectiveBinaryFrameDecoder(req, c.twoBit);
  if (!dual.certificate || !packet.certificate || Object.is(c.oneBit.certificate, null))
    return mismatch('dual or packet replay failed');
  const f = (p: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(p.numerator, p.denominator, 128),
    lower = f(c.oneBit.certificate.riskLowerBound),
    upper = f(c.twoBit.certificate.selectiveRisk),
    target = f(riskTarget),
    min = f(coverage),
    actual = f(req.coverage);
  if (
    lower.p * target.q <= target.p * lower.q ||
    upper.p * target.q > target.p * upper.q ||
    actual.p * min.q < min.p * actual.q
  )
    return mismatch('message budget inequalities do not separate');
  return {
    status: 'verified-exact-repeated-parity-message-budget' as const,
    certificate: {
      modelDigest: digest,
      exactMinimumBits: 2 as const,
      oneWayPublicCoinModel: true as const,
    },
  };
}
