import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyShorCoherentRecoveryOrderComparison } from './shor-coherent-recovery-order-comparison-replay.js';
import type {
  ShorCoherentRecoveryOrderFiniteRiskRequest,
  certifyShorCoherentRecoveryOrderFiniteRisk,
} from './shor-coherent-recovery-order-finite-risk.js';
export type ShorCoherentRecoveryOrderFiniteRiskReport = ReturnType<
  typeof certifyShorCoherentRecoveryOrderFiniteRisk
>;
/** Replay finite risk via actual location-response recurrence, not the
 * aggregate first-order coefficient. Certify strict ordering only when
 * the independently reconstructed intervals are disjoint. */
export function verifyShorCoherentRecoveryOrderFiniteRisk(
  input: ShorCoherentRecoveryOrderFiniteRiskRequest,
  claimed: ShorCoherentRecoveryOrderFiniteRiskReport,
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
    v = verifyShorCoherentRecoveryOrderComparison(r.comparisonRequest, r.comparisonProof),
    cp = r.comparisonProof.certificate;
  if (!v.certificate || !cp?.conventionalProof.certificate || !cp.decodeFirstProof.certificate)
    return mismatch('matched source proof withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    ser = serializeSignedRational;
  try {
    const prob = f(r.uniformLocationFaultProbability);
    if (prob.n < 0n || prob.n > prob.d)
      throw new RangeError('Invalid uniform location probability');
    const q = A.sub(one, prob);
    const recur = (
      rows: ReadonlyArray<{
        meanSingleFaultInfidelity: { numerator: string; denominator: string };
      }>,
    ) => {
      let zero = one,
        single = A.f(0n),
        multi = A.f(0n),
        loss = A.f(0n);
      for (const row of rows) {
        const response = f(row.meanSingleFaultInfidelity);
        loss = A.add(A.mul(loss, q), A.mul(A.mul(zero, prob), response));
        multi = A.add(multi, A.mul(single, prob));
        single = A.add(A.mul(single, q), A.mul(zero, prob));
        zero = A.mul(zero, q);
      }
      return {
        locations: rows.length,
        zeroFaultProbability: ser(zero),
        exactlyOneFaultProbability: ser(single),
        multipleFaultProbability: ser(multi),
        logicalInfidelityLower: ser(loss),
        logicalInfidelityUpper: ser(A.add(loss, multi)),
      };
    };
    const conventional = recur(cp.conventionalProof.certificate.recoveryFaultRows),
      decodeFirst = recur(cp.decodeFirstProof.certificate.recoveryFaultRows),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      ordering =
        cmp(f(decodeFirst.logicalInfidelityUpper), f(conventional.logicalInfidelityLower)) < 0n
          ? ('decode-first-strictly-lower' as const)
          : cmp(f(conventional.logicalInfidelityUpper), f(decodeFirst.logicalInfidelityLower)) < 0n
            ? ('conventional-strictly-lower' as const)
            : ('intervals-overlap' as const);
    if (
      JSON.stringify([
        c.conventional,
        c.decodeFirst,
        c.ordering,
        c.hardwareRiskMeasured,
        c.multipleFaultResponsesEvaluated,
      ]) !== JSON.stringify([conventional, decodeFirst, ordering, false, false])
    )
      return mismatch('finite source-risk recurrence or ordering differs');
    return {
      status: 'verified-matched-Shor-finite-risk-comparison' as const,
      certificate: { conventional, decodeFirst, ordering, hardwareRiskMeasured: false as const },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-order-finite-risk-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
