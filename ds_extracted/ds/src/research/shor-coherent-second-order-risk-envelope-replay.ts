import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyShorCoherentFaultProbabilityEnvelope } from './shor-coherent-fault-probability-envelope-replay.js';
import { verifyShorCoherentDoubleFaultAudit } from './shor-coherent-double-fault-audit-replay.js';
import type {
  ShorCoherentSecondOrderRiskEnvelopeRequest,
  certifyShorCoherentSecondOrderRiskEnvelope,
} from './shor-coherent-second-order-risk-envelope.js';
export type ShorCoherentSecondOrderRiskEnvelopeReport = ReturnType<
  typeof certifyShorCoherentSecondOrderRiskEnvelope
>;
/** Independently reconstruct the first two exact event orders using a
 * forward zero/one/two/three-plus probability recurrence. For each newly
 * processed location accumulate double-fault loss from the prior exactly
 * one-fault states; separately bind all final pair contributions. */
export function verifyShorCoherentSecondOrderRiskEnvelope(
  input: ShorCoherentSecondOrderRiskEnvelopeRequest,
  claimed: ShorCoherentSecondOrderRiskEnvelopeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    firstRequest = {
      faultAudit: r.faultAudit,
      faultAuditMaxIntegerBits: r.faultAuditMaxIntegerBits,
      locationFaultProbabilities: r.locationFaultProbabilities,
      maxIntegerBits: r.maxIntegerBits,
    },
    fv = verifyShorCoherentFaultProbabilityEnvelope(firstRequest, c.firstOrderRiskProof),
    dv = verifyShorCoherentDoubleFaultAudit(
      { maxPairPatterns: 63729, maxIntegerBits: r.doubleFaultAuditMaxIntegerBits },
      r.doubleFaultAudit,
    );
  if (
    !fv.certificate ||
    !dv.certificate ||
    !r.doubleFaultAudit.certificate ||
    c.pairRows.length !== 105
  )
    return mismatch('complete zero/one/two event evidence withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    zero = A.f(0n),
    ser = serializeSignedRational;
  try {
    const ps = r.locationFaultProbabilities.map(f),
      qs = ps.map((x) => A.sub(one, x)),
      response = new Map<string, SignedRational>();
    const prefix = [one],
      suffix = Array.from({ length: 16 }, () => one);
    for (const q of qs) prefix.push(A.mul(prefix.at(-1)!, q));
    for (let i = 14; i >= 0; i--) suffix[i] = A.mul(suffix[i + 1]!, qs[i]!);
    for (const [k, row] of r.doubleFaultAudit.certificate.pairRows.entries()) {
      const i = row.firstOperation,
        j = row.secondOperation,
        v = f(row.meanDoubleFaultInfidelity);
      response.set(i + ':' + j, v);
      let middle = one;
      for (let t = i + 1; t < j; t++) middle = A.mul(middle, qs[t]!);
      const prob = A.mul(A.mul(A.mul(A.mul(prefix[i]!, ps[i]!), middle), ps[j]!), suffix[j + 1]!);
      const expected = {
        firstOperation: i,
        secondOperation: j,
        exactlyTwoFaultProbability: ser(prob),
        conditionalMeanInfidelity: ser(v),
        lossContribution: ser(A.mul(prob, v)),
      };
      if (JSON.stringify(c.pairRows[k]) !== JSON.stringify(expected))
        return mismatch('pair event contribution differs');
    }
    let p0 = one,
      p1 = zero,
      p2 = zero,
      p3 = zero,
      loss2 = zero;
    const singleStates: SignedRational[] = [];
    for (const [j, prob] of ps.entries()) {
      const q = qs[j]!;
      let newLoss = zero;
      for (const [i, mass] of singleStates.entries())
        newLoss = A.add(newLoss, A.mul(mass, response.get(i + ':' + j)!));
      loss2 = A.add(A.mul(loss2, q), A.mul(prob, newLoss));
      for (let i = 0; i < singleStates.length; i++) singleStates[i] = A.mul(singleStates[i]!, q);
      singleStates.push(A.mul(p0, prob));
      p3 = A.add(p3, A.mul(p2, prob));
      p2 = A.add(A.mul(p2, q), A.mul(p1, prob));
      p1 = A.add(A.mul(p1, q), A.mul(p0, prob));
      p0 = A.mul(p0, q);
    }
    const lower = A.add(f(fv.certificate.logicalInfidelityLower), loss2),
      upper = A.add(lower, p3);
    if (
      JSON.stringify([
        c.independentFirstOrderReplay,
        c.independentDoubleFaultReplay,
        c.exactlyTwoFaultProbability,
        c.atLeastThreeFaultProbability,
        c.exactlyTwoFaultLoss,
        c.logicalInfidelityLower,
        c.logicalInfidelityUpper,
        c.higherFaultResponsesEvaluated,
        c.hardwareRiskMeasured,
      ]) !==
      JSON.stringify([fv, dv, ser(p2), ser(p3), ser(loss2), ser(lower), ser(upper), false, false])
    )
      return mismatch('second-order risk interval or recurrence differs');
    return {
      status: 'verified-Shor-finite-second-order-risk-envelope' as const,
      certificate: {
        logicalInfidelityLower: ser(lower),
        logicalInfidelityUpper: ser(upper),
        atLeastThreeFaultProbability: ser(p3),
        exactlyTwoFaultLoss: ser(loss2),
        hardwareRiskMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-second-order-risk-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
