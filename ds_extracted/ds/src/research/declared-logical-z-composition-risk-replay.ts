import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  DeclaredLogicalZCompositionRiskRequest,
  certifyDeclaredLogicalZCompositionRisk,
} from './declared-logical-z-composition-risk.js';
export type DeclaredLogicalZCompositionRiskReport = ReturnType<
  typeof certifyDeclaredLogicalZCompositionRisk
>;
/** Independent exact composition replay via symbolic complex rotation
 * multiplication (imaginary part represented by the common sine factor)
 * and stochastic odd-parity probability recurrence. */
export function verifyDeclaredLogicalZCompositionRisk(
  input: DeclaredLogicalZCompositionRiskRequest,
  claimed: DeclaredLogicalZCompositionRiskReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    safe = (x: number) => Number.isSafeInteger(x) && x >= 1 && x <= 64;
  try {
    const one = A.f(1n),
      zero = A.f(0n),
      cap = f(r.infidelityBudget),
      valid = (x: ReturnType<typeof f>) => x.n >= 0n && x.n <= x.d;
    if (!valid(cap)) throw new RangeError('Invalid logical composition budget');
    if (r.model === 'scalar-only') return mismatch('scalar-only composition cannot be certified');
    let loss, rounds;
    if (r.model === 'coherent-common-angle-Z') {
      const p = f(r.oneRoundInfidelity);
      rounds = r.signs.length;
      if (!safe(rounds) || !valid(p) || r.signs.some((x) => !Object.is(x, 1) && !Object.is(x, -1)))
        throw new RangeError('Invalid coherent common-angle replay');
      const a = A.sub(one, A.scale(p, 2n)),
        sinSquared = A.sub(one, A.mul(a, a));
      let re = one,
        imFactor = zero;
      for (const sign of r.signs) {
        const x = A.sub(A.mul(re, a), A.scale(A.mul(imFactor, sinSquared), BigInt(sign))),
          y = A.add(A.scale(re, BigInt(sign)), A.mul(imFactor, a));
        re = x;
        imFactor = y;
      }
      const norm = A.add(A.mul(re, re), A.mul(sinSquared, A.mul(imFactor, imFactor)));
      if (norm.n !== norm.d) return mismatch('symbolic rotation norm differs');
      loss = A.scale(A.sub(one, re), 1n, 2n);
    } else if (Object.is(r.model, 'independent-stochastic-Z')) {
      rounds = r.errorProbabilities.length;
      const ps = r.errorProbabilities.map(f);
      if (!safe(rounds) || ps.some((x) => !valid(x)))
        throw new RangeError('Invalid stochastic composition replay');
      let odd = zero;
      for (const q of ps) odd = A.add(A.mul(odd, A.sub(one, q)), A.mul(A.sub(one, odd), q));
      loss = odd;
    } else throw new RangeError('Invalid logical composition model');
    const expected = serializeSignedRational(loss),
      met = loss.n * cap.d <= cap.n * loss.d;
    if (
      JSON.stringify([
        c.model,
        c.rounds,
        c.entanglementInfidelity,
        c.budgetMet,
        c.modelDeclaredNotMeasured,
        c.computationalBasisPopulationsPreserved,
        c.encodedFaultToleranceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([r.model, rounds, expected, met, true, true, false, false])
    )
      return mismatch('declared logical composition or scope differs');
    return {
      status: 'verified-declared-logical-Z-composition-risk' as const,
      certificate: {
        entanglementInfidelity: expected,
        budgetMet: met,
        encodedFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'logical-composition-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
