import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from './shor-decode-first-coherent-fault-audit-replay.js';
import type {
  ShorCoherentFaultProbabilityEnvelopeRequest,
  certifyShorCoherentFaultProbabilityEnvelope,
} from './shor-coherent-fault-probability-envelope.js';
export type ShorCoherentFaultProbabilityEnvelopeReport = ReturnType<
  typeof certifyShorCoherentFaultProbabilityEnvelope
>;
/** Replay finite risk via a zero/one/multiple-fault probability recurrence
 * and weighted first-fault recurrence, not direct leave-one-out products.
 * Prefix/suffix products bind each location contribution, including p=1. */
export function verifyShorCoherentFaultProbabilityEnvelope(
  input: ShorCoherentFaultProbabilityEnvelopeRequest,
  claimed: ShorCoherentFaultProbabilityEnvelopeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits;
  if (
    r.locationFaultProbabilities.length !== 15 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    !Number.isSafeInteger(r.faultAuditMaxIntegerBits) ||
    r.faultAuditMaxIntegerBits < 1 ||
    r.faultAuditMaxIntegerBits > 4096
  )
    throw new RangeError('Invalid bounded Shor fault probability envelope replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyShorDecodeFirstCoherentFaultAudit(
      { maxFaultPatterns: 381, maxIntegerBits: r.faultAuditMaxIntegerBits },
      r.faultAudit,
    );
  if (!v.certificate || !r.faultAudit.certificate || c.rows.length !== 15)
    return mismatch('complete single-fault proof withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    zero = A.f(0n),
    ser = serializeSignedRational;
  try {
    const ps = r.locationFaultProbabilities.map(f);
    if (ps.some((x) => x.n < 0n || x.n > x.d))
      throw new RangeError('Invalid Shor location probability');
    const qs = ps.map((x) => A.sub(one, x)),
      responses = r.faultAudit.certificate.recoveryFaultRows.map((x) =>
        f(x.meanSingleFaultInfidelity),
      ),
      prefix = [one],
      suffix = Array.from({ length: 16 }, () => one);
    for (const q of qs) prefix.push(A.mul(prefix.at(-1)!, q));
    for (let i = 14; i >= 0; i--) suffix[i] = A.mul(qs[i]!, suffix[i + 1]!);
    let p0 = one,
      p1 = zero,
      p2 = zero,
      loss = zero;
    for (const [i, x] of ps.entries()) {
      const q = qs[i]!,
        response = responses[i]!,
        event = A.mul(A.mul(prefix[i]!, x), suffix[i + 1]!);
      const row = {
        operationIndex: i,
        exactlyOneFaultProbability: ser(event),
        conditionalMeanInfidelity: ser(response),
        infidelityContribution: ser(A.mul(event, response)),
      };
      if (JSON.stringify(c.rows[i]) !== JSON.stringify(row))
        return mismatch('location probability contribution differs');
      loss = A.add(A.mul(loss, q), A.mul(A.mul(p0, x), response));
      p2 = A.add(p2, A.mul(p1, x));
      p1 = A.add(A.mul(p1, q), A.mul(p0, x));
      p0 = A.mul(p0, q);
    }
    const upper = A.add(loss, p2);
    if (
      JSON.stringify([
        c.zeroFaultProbability,
        c.exactlyOneFaultProbability,
        c.multipleFaultProbability,
        c.logicalInfidelityLower,
        c.logicalInfidelityUpper,
        c.logicalFidelityLower,
        c.logicalFidelityUpper,
        c.multipleFaultResponsesEvaluated,
        c.hardwareRiskMeasured,
      ]) !==
      JSON.stringify([
        ser(p0),
        ser(p1),
        ser(p2),
        ser(loss),
        ser(upper),
        ser(A.sub(one, upper)),
        ser(A.sub(one, loss)),
        false,
        false,
      ])
    )
      return mismatch('finite risk interval or scope differs');
    return {
      status: 'verified-Shor-coherent-finite-risk-envelope' as const,
      certificate: {
        logicalInfidelityLower: ser(loss),
        logicalInfidelityUpper: ser(upper),
        multipleFaultProbability: ser(p2),
        hardwareRiskMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-risk-envelope-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
