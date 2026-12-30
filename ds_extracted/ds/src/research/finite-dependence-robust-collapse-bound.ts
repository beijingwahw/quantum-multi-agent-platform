import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteDependenceRobustCollapseBoundRequest {
  readonly qubitFailureUpperBounds: readonly Fraction[];
  readonly collapseThreshold: number;
  readonly maxIntegerBits: number;
}
/** Strengthen the Appendix A-F dependence-free Markov guarantee. Remove
 * any j<k qubits: at least k-j of the remaining qubits must fail in the
 * collapse event. Markov on that subset is valid without joint assumptions.
 * The j largest marginal bounds minimize the remaining expected count. */
export function certifyFiniteDependenceRobustCollapseBound(
  input: FiniteDependenceRobustCollapseBoundRequest,
) {
  const r = structuredClone(input),
    n = r.qubitFailureUpperBounds.length,
    k = r.collapseThreshold,
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    !Number.isSafeInteger(k) ||
    k < 1 ||
    k > n ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid finite dependence-robust bound request');
  const scope = 'finite-trimmed-marginal-Markov-collapse-bound-no-dependence-assumptions' as const,
    compare = (a: ExactProbability, c: ExactProbability) => a.p * c.q - c.p * a.q,
    probs = r.qubitFailureUpperBounds
      .map((x, i) => ({
        index: i,
        value: parseExactProbabilityFraction(x.numerator, x.denominator, b),
      }))
      .sort((a, c) =>
        compare(a.value, c.value) > 0n
          ? -1
          : compare(a.value, c.value) < 0n
            ? 1
            : a.index - c.index,
      ),
    one = exactProbability(1n, 1n, b);
  const gcd = (a: bigint, d: bigint): bigint => {
    while (d !== 0n) {
      const rem = a % d;
      a = d;
      d = rem;
    }
    return a;
  };
  try {
    let sumN = 0n,
      sumD = 1n;
    for (const { value: x } of probs) {
      sumN = sumN * x.q + x.p * sumD;
      sumD *= x.q;
      const g = gcd(sumN, sumD);
      sumN /= g;
      sumD /= g;
      if (sumD.toString(2).length > b)
        throw new RangeError('Trimmed Markov integer budget exceeded');
    }
    let best = one,
      bestRemoved = 0;
    const rows = [];
    for (let j = 0; j < k; j++) {
      const d = sumD * BigInt(k - j),
        bound = sumN >= d ? one : exactProbability(sumN, d, b);
      rows.push({
        removedCount: j,
        remainingThreshold: k - j,
        bound: serializeExactProbability(bound),
      });
      if (compare(bound, best) < 0n) {
        best = bound;
        bestRemoved = j;
      }
      const x = probs[j]!.value;
      sumN = sumN * x.q - x.p * sumD;
      sumD *= x.q;
      const g = gcd(sumN, sumD);
      sumN /= g;
      sumD /= g;
    }
    const order = probs.map((x) => x.index),
      markov = rows[0]!.bound;
    return {
      status: 'certified-finite-dependence-robust-collapse-bound' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, order, rows]))
          .digest('hex'),
        descendingMarginalOrder: order,
        rows,
        selectedRemovedCount: bestRemoved,
        robustBound: serializeExactProbability(best),
        ordinaryMarkovBound: markov,
        strictImprovement:
          compare(best, parseExactProbabilityFraction(markov.numerator, markov.denominator, b)) <
          0n,
        anyJointLawWithDeclaredMarginalUpperBounds: true as const,
        sharpnessEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'robust-collapse-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
