import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { verifyFiniteBellPatchFrameLaw } from './finite-bell-patch-frame-law-replay.js';
import { verifyFiniteBinaryFrameOneBitSupportingLine } from './finite-binary-frame-one-bit-converse-replay.js';
import { verifyFiniteSelectiveBinaryFrameDecoder } from './finite-selective-binary-frame-decoder-replay.js';
import type {
  certifyFiniteBellPatchMessageBudget,
  FiniteBellPatchMessageBudgetCertificateRequest,
} from './finite-bell-patch-message-budget-certificate.js';
export type FiniteBellPatchMessageBudgetReport = ReturnType<
  typeof certifyFiniteBellPatchMessageBudget
>;
/** End-to-end independent proof replay of the exact finite bit separation:
 * Walsh patch law, subset-DP one-bit dual and independently reconstructed
 * column parity packet on the same observation law and target. */
export function verifyFiniteBellPatchMessageBudget(
  input: FiniteBellPatchMessageBudgetCertificateRequest,
  claimed: FiniteBellPatchMessageBudgetReport,
  maxWalshWork: number,
  maxConverseReplayCellEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-finite-Bell-message-budget-Walsh-law-dual-and-achievable-packet-replay' as const;
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    ach = c.achievablePacket.certificate;
  if (Object.is(ach, null)) return mismatch('missing achievable packet proof');
  const patch = ach.patch,
    verifiedLaw = verifyFiniteBellPatchFrameLaw(r.patch, patch, maxWalshWork);
  if (verifiedLaw.certificate === null || Object.is(patch.certificate, null))
    return { status: 'patch-law-replay-withheld' as const, scope, certificate: null };
  const law = patch.certificate.law,
    upper = (r.patch.height - 1) / 2,
    width = r.patch.width - 1;
  const dual = verifyFiniteBinaryFrameOneBitSupportingLine(
    {
      law,
      coverage: r.coverage,
      slope: r.supportingSlope,
      maxMasks: r.maxMasks,
      maxCellEvaluations: r.maxCellEvaluations,
      maxAttainmentChecks: r.maxAttainmentChecks,
    },
    c.oneBitPublicMixtureConverse,
    maxConverseReplayCellEvaluations,
  );
  if (dual.certificate === null)
    return { status: 'one-bit-converse-replay-withheld' as const, scope, certificate: null };
  if (r.patch.ownership !== 'bell-shared') return mismatch('column parity requires Bell ownership');
  const encoder = law.senderRecords.map((sender) => {
      const columns = Array.from({ length: width }, (_, j) =>
        Array.from({ length: upper + 1 }, (_, i) => Number(sender[i * width + j])).reduce(
          (z, x) => z ^ x,
          0,
        ),
      );
      return { sender, message: columns.reduce((z, x, j) => z + x * 2 ** j, 0) };
    }),
    req = { law, encoder, bitBudget: width, coverage: r.coverage },
    packet = verifyFiniteSelectiveBinaryFrameDecoder(req, ach.risk);
  if (packet.certificate === null)
    return { status: 'column-packet-replay-withheld' as const, scope, certificate: null };
  const digestPacket = createHash('sha256')
    .update(
      JSON.stringify([
        patch.certificate.modelDigest,
        encoder,
        r.coverage,
        ach.risk.certificate.modelDigest,
      ]),
    )
    .digest('hex');
  if (
    ach.modelDigest !== digestPacket ||
    ach.transmittedBits !== width ||
    JSON.stringify(ach.encoder) !== JSON.stringify(encoder) ||
    JSON.stringify(ach.selectiveRisk) !== JSON.stringify(packet.certificate.selectiveRisk) ||
    JSON.stringify(ach.replay) !== JSON.stringify(packet)
  )
    return mismatch('achievable packet identity differs');
  const bits = r.patch.maxIntegerBits,
    target = parseExactProbabilityFraction(r.riskTarget.numerator, r.riskTarget.denominator, bits),
    lo = parseExactProbabilityFraction(
      dual.certificate.riskLowerBound.numerator,
      dual.certificate.riskLowerBound.denominator,
      bits,
    ),
    hi = parseExactProbabilityFraction(
      packet.certificate.selectiveRisk.numerator,
      packet.certificate.selectiveRisk.denominator,
      bits,
    ),
    lower = lo.p * target.q > target.p * lo.q ? 2 : 0,
    upperBound = hi.p * target.q <= target.p * hi.q ? width : null,
    exact = upperBound !== null && lower === upperBound,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          patch.certificate.modelDigest,
          r.coverage,
          r.riskTarget,
          dual.certificate.modelDigest,
          digestPacket,
        ]),
      )
      .digest('hex');
  if (
    p.status !==
      (exact
        ? 'certified-exact-minimum-finite-message-bits'
        : 'certified-finite-message-budget-bounds') ||
    c.modelDigest !== digest ||
    c.patchLawDigest !== patch.certificate.modelDigest ||
    JSON.stringify(c.coverage) !== JSON.stringify(r.coverage) ||
    JSON.stringify(c.riskTarget) !== JSON.stringify(r.riskTarget) ||
    c.lowerBoundBits !== lower ||
    c.upperBoundBits !== upperBound ||
    c.exactMinimumBits !== (exact ? lower : null) ||
    JSON.stringify([
      c.oneWayPublicCoinModel,
      c.interactiveProtocolsBounded,
      c.asymptoticAreaLawEstablished,
    ]) !== JSON.stringify([true, false, false])
  )
    return mismatch('message budget separation summary differs');
  return {
    status: 'verified-finite-Bell-message-budget-certificate' as const,
    scope,
    certificate: {
      modelDigest: digest,
      exactMinimumBits: c.exactMinimumBits,
      lowerBoundBits: lower,
      upperBoundBits: upperBound,
      patchLawReplay: verifiedLaw,
      oneBitConverseReplay: dual,
      achievablePacketReplay: packet,
      interactiveProtocolsBounded: false as const,
      asymptoticAreaLawEstablished: false as const,
    },
  };
}
