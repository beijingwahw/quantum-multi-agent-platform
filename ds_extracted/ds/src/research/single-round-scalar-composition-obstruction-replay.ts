import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  SingleRoundScalarCompositionObstructionRequest,
  certifySingleRoundScalarCompositionObstruction,
} from './single-round-scalar-composition-obstruction.js';
export type SingleRoundScalarCompositionObstructionReport = ReturnType<
  typeof certifySingleRoundScalarCompositionObstruction
>;
/** Independent replay using single-qubit Pauli-transfer trace identities:
 * same sign doubles the Bloch rotation, opposite cancels, independent
 * stochastic Z squares its transverse contraction. F_e=(1+Tr R)/4. */
export function verifySingleRoundScalarCompositionObstruction(
  input: SingleRoundScalarCompositionObstructionRequest,
  claimed: SingleRoundScalarCompositionObstructionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const q = f(r.oneRoundEntanglementInfidelity),
      cap = f(r.twoRoundInfidelityBudget),
      one = A.f(1n);
    if (q.n < 0n || q.n > q.d || cap.n < 0n || cap.n > cap.d)
      throw new RangeError('Invalid logical scalar or two-round budget');
    const a = A.sub(one, A.scale(q, 2n)),
      square = A.mul(a, a),
      cosDouble = A.sub(A.scale(square, 2n), one),
      traces = [A.add(one, A.scale(cosDouble, 2n)), A.f(3n), A.add(one, A.scale(square, 2n))],
      modes = [
        'same-sign-coherent-Z',
        'opposite-sign-coherent-Z',
        'independent-stochastic-Z',
      ] as const,
      rows = traces.map((trace, i) => {
        const loss = A.sub(one, A.scale(A.add(one, trace), 1n, 4n));
        return {
          composition: modes[i]!,
          oneRoundEntanglementInfidelity: serializeSignedRational(q),
          twoRoundEntanglementInfidelity: serializeSignedRational(loss),
          computationalBasisPopulationsPreserved: true,
          budgetMet: loss.n * cap.d <= cap.n * loss.d,
        };
      }),
      nonidentifiable = new Set(rows.map((x) => x.budgetMet)).size > 1;
    if (
      JSON.stringify([
        c.rows,
        c.budgetDecisionNonidentifiabilityEstablished,
        c.allOneRoundScalarsIdentical,
        c.actualDeviceCompositionEstablished,
        c.repeatedEncodedFaultToleranceEstablished,
      ]) !== JSON.stringify([rows, nonidentifiable, true, false, false])
    )
      return { status: 'proof-mismatch' as const, certificate: null };
    return {
      status: 'verified-single-round-scalar-composition-obstruction' as const,
      certificate: {
        rows,
        budgetDecisionNonidentifiabilityEstablished: nonidentifiable,
        repeatedEncodedFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'scalar-composition-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
