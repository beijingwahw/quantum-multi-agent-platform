import { createHash } from 'node:crypto';
import {
  addExactProbability,
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteCommonModeCollapseTailRequest {
  readonly qubitFailureUpperBounds: readonly Fraction[];
  readonly beta: Fraction;
  readonly collapseThreshold: number;
  readonly maxIntegerBits: number;
  readonly maxProbabilityCellUpdates: number;
}
/** arXiv:2612.42282 Appendix A-F shared-U plus independent residual model.
 * Integrate the exact conditional Poisson-binomial tail across breakpoints
 * of U, where each interval forces a known set of failures. Compare with the
 * paper's sufficient common-mode union bound. Not a general dependence bound. */
export function certifyFiniteCommonModeCollapseTail(input: FiniteCommonModeCollapseTailRequest) {
  const r = structuredClone(input),
    n = r.qubitFailureUpperBounds.length,
    k = r.collapseThreshold,
    bits = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 32) ||
    !safe(k, 1, n) ||
    !safe(bits, 1, 4096) ||
    !safe(r.maxProbabilityCellUpdates, 1, 2000000)
  )
    throw new RangeError('Invalid bounded common-mode tail request');
  const frac = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits),
    p = (a: bigint, b: bigint) => exactProbability(a, b, bits),
    zero = p(0n, 1n),
    one = p(1n, 1n),
    cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q,
    mul = (a: ExactProbability, b: ExactProbability) => p(a.p * b.p, a.q * b.q),
    add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits),
    sub = (a: ExactProbability, b: ExactProbability) => p(a.p * b.q - b.p * a.q, a.q * b.q),
    scope = 'finite-shared-threshold-independent-residual-common-mode-collapse-tail' as const;
  try {
    const beta = frac(r.beta),
      probs = r.qubitFailureUpperBounds.map(frac),
      common = probs.map((x) => mul(beta, x)),
      residual = probs.map((x) => mul(sub(one, beta), x)),
      points = [zero, ...common, one]
        .sort((a, b) => (cmp(a, b) < 0n ? -1 : cmp(a, b) > 0n ? 1 : 0))
        .filter((x, i, a) => i === 0 || cmp(x, a[i - 1]!) !== 0n);
    const required = (points.length * n + n) * (k + 1);
    if (required > r.maxProbabilityCellUpdates)
      return {
        status: 'common-mode-tail-work-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    let updates = 0;
    function tail(v: readonly ExactProbability[], need: number): ExactProbability {
      if (need <= 0) return one;
      if (need > v.length) return zero;
      let dist = Array<ExactProbability>(need + 1).fill(zero);
      dist[0] = one;
      for (const x of v) {
        const next = Array<ExactProbability>(need + 1).fill(zero),
          q = sub(one, x);
        for (let j = 0; j <= need; j++) {
          updates++;
          if (j === need) next[j] = add(next[j]!, dist[j]!);
          else {
            next[j] = add(next[j]!, mul(dist[j]!, q));
            next[j + 1] = add(next[j + 1]!, mul(dist[j]!, x));
          }
        }
        dist = next;
      }
      return dist[need]!;
    }
    let collapse = zero;
    const intervals = [];
    for (let i = 1; i < points.length; i++) {
      const lo = points[i - 1]!,
        hi = points[i]!,
        width = sub(hi, lo),
        forced = common.map((x) => cmp(x, hi) >= 0n),
        count = forced.filter(Boolean).length,
        conditional = tail(
          residual.filter((_, j) => !forced[j]),
          k - count,
        ),
        mass = mul(width, conditional);
      collapse = add(collapse, mass);
      intervals.push({
        lower: serializeExactProbability(lo),
        upper: serializeExactProbability(hi),
        forcedFailures: count,
        conditionalTail: serializeExactProbability(conditional),
        weightedTail: serializeExactProbability(mass),
      });
    }
    const max = probs.reduce((a, x) => (cmp(a, x) >= 0n ? a : x), zero),
      shared = mul(beta, max),
      rnd = mul(sub(one, beta), max),
      residualBound = tail(Array<ExactProbability>(n).fill(rnd), k),
      rawN = shared.p * residualBound.q + shared.q * residualBound.p,
      rawD = shared.q * residualBound.q,
      bound = rawN >= rawD ? one : p(rawN, rawD);
    if (cmp(collapse, bound) > 0n || updates > required)
      throw new Error('Common-mode upper bound invariant failed');
    return {
      status: 'certified-exact-finite-common-mode-collapse-tail' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, intervals]))
          .digest('hex'),
        intervals,
        probabilityCellUpdates: updates,
        exactCollapseRisk: serializeExactProbability(collapse),
        paperUnionBound: serializeExactProbability(bound),
        strictImprovement: cmp(collapse, bound) < 0n,
        modelSpecificDependence: true as const,
        arbitraryDependenceCovered: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('bit budget exceeded'))
      return {
        status: 'common-mode-tail-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
