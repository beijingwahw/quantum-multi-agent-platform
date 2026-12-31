import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
type RationalInput = { readonly numerator: number | string; readonly denominator: number | string };
export type DeclaredLogicalZCompositionRiskRequest = {
  readonly maxIntegerBits: number;
  readonly infidelityBudget: RationalInput;
} & (
  | {
      readonly model: 'scalar-only';
      readonly oneRoundInfidelity: RationalInput;
      readonly rounds: number;
    }
  | {
      readonly model: 'coherent-common-angle-Z';
      readonly oneRoundInfidelity: RationalInput;
      readonly signs: ReadonlyArray<1 | -1>;
    }
  | {
      readonly model: 'independent-stochastic-Z';
      readonly errorProbabilities: readonly RationalInput[];
    }
);
/** Exact finite risk under an explicitly declared logical Z composition.
 * Scalar-only evidence cannot identify the composition. Common-angle
 * coherent signs add angles (Chebyshev evaluation); independent stochastic
 * errors multiply transverse contractions. This is a logical model, not
 * evidence of encoded reinitialization, decoder state, or hardware. */
export function certifyDeclaredLogicalZCompositionRisk(
  input: DeclaredLogicalZCompositionRiskRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'declared-logical-Z-composition-exact-risk' as const,
    f = (x: RationalInput) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    safe = (n: number) => Number.isSafeInteger(n) && n >= 1 && n <= 64;
  try {
    const cap = f(r.infidelityBudget),
      one = A.f(1n),
      valid = (p: ReturnType<typeof f>) => p.n >= 0n && p.n <= p.d;
    if (!valid(cap)) throw new RangeError('Invalid logical composition budget');
    if (r.model === 'scalar-only') {
      if (!safe(r.rounds) || !valid(f(r.oneRoundInfidelity)))
        throw new RangeError('Invalid scalar-only logical risk');
      return {
        status: 'logical-composition-model-evidence-required' as const,
        scope,
        certificate: null,
      };
    }
    let contraction, rounds;
    if (r.model === 'coherent-common-angle-Z') {
      const p = f(r.oneRoundInfidelity);
      rounds = r.signs.length;
      if (!safe(rounds) || !valid(p) || r.signs.some((x) => !Object.is(x, 1) && !Object.is(x, -1)))
        throw new RangeError('Invalid coherent common-angle model');
      const k = Math.abs(r.signs.reduce((s, x) => s + x, 0)),
        a = A.sub(one, A.scale(p, 2n));
      let prev = one,
        cur = a;
      for (let i = 2; i <= k; i++) {
        const next = A.sub(A.scale(A.mul(a, cur), 2n), prev);
        prev = cur;
        cur = next;
      }
      contraction = k === 0 ? one : cur;
    } else if (Object.is(r.model, 'independent-stochastic-Z')) {
      rounds = r.errorProbabilities.length;
      if (!safe(rounds)) throw new RangeError('Invalid stochastic logical composition rounds');
      const ps = r.errorProbabilities.map(f);
      if (ps.some((x) => !valid(x)))
        throw new RangeError('Invalid stochastic logical error probability');
      contraction = ps.reduce((s, x) => A.mul(s, A.sub(one, A.scale(x, 2n))), one);
    } else throw new RangeError('Invalid logical composition model');
    const loss = A.scale(A.sub(one, contraction), 1n, 2n);
    return {
      status: 'certified-declared-logical-Z-composition-risk' as const,
      scope,
      certificate: {
        model: r.model,
        rounds,
        entanglementInfidelity: serializeSignedRational(loss),
        budgetMet: loss.n * cap.d <= cap.n * loss.d,
        modelDeclaredNotMeasured: true as const,
        computationalBasisPopulationsPreserved: true as const,
        encodedFaultToleranceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'logical-composition-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
