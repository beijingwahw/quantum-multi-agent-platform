import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
export interface SingleRoundScalarCompositionObstructionRequest {
  readonly oneRoundEntanglementInfidelity: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly twoRoundInfidelityBudget: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxIntegerBits: number;
}
/** Three channels with identical one-round scalar entanglement infidelity
 * p and unchanged computational-basis populations can compose differently.
 * For same-angle coherent Z rotations (same/opposite signs) and an
 * independent stochastic Z channel, two-round infidelities are 4p(1-p),
 * zero and 2p(1-p). A scalar cannot select the composition model. */
export function certifySingleRoundScalarCompositionObstruction(
  input: SingleRoundScalarCompositionObstructionRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'exact-two-round-logical-Z-composition-scalar-nonidentifiability' as const,
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const p = f(r.oneRoundEntanglementInfidelity),
      cap = f(r.twoRoundInfidelityBudget),
      one = A.f(1n);
    if (p.n < 0n || p.n > p.d || cap.n < 0n || cap.n > cap.d)
      throw new RangeError('Invalid logical scalar or two-round budget');
    const product = A.mul(p, A.sub(one, p)),
      values = [A.scale(product, 4n), A.f(0n), A.scale(product, 2n)],
      modes = [
        'same-sign-coherent-Z',
        'opposite-sign-coherent-Z',
        'independent-stochastic-Z',
      ] as const,
      rows = values.map((x, i) => ({
        composition: modes[i]!,
        oneRoundEntanglementInfidelity: serializeSignedRational(p),
        twoRoundEntanglementInfidelity: serializeSignedRational(x),
        computationalBasisPopulationsPreserved: true as const,
        budgetMet: x.n * cap.d <= cap.n * x.d,
      }));
    const disagreement = new Set(rows.map((x) => x.budgetMet)).size > 1;
    return {
      status: 'certified-single-round-scalar-composition-obstruction' as const,
      scope,
      certificate: {
        rows,
        budgetDecisionNonidentifiabilityEstablished: disagreement,
        allOneRoundScalarsIdentical: true as const,
        actualDeviceCompositionEstablished: false as const,
        repeatedEncodedFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'scalar-composition-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
