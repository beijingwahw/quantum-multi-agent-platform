import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface KrylovCrossShotAllocationRequest {
  readonly components: ReadonlyArray<{
    readonly id: string;
    readonly halfWidth: {
      readonly numerator: number | string;
      readonly denominator: number | string;
    };
  }>;
  readonly failureProbability: { readonly numerator: string; readonly denominator: string };
  readonly maxTotalShots: number;
  readonly maxMarginalComparisons: number;
  readonly maxRationalBits: number;
}
/** Minimum integer total shots for the predeclared widths and *specific*
 * union-Chebyshev sufficient confidence condition. Each coordinate has
 * diminishing marginal reduction a_i/[N_i(N_i+1)] above its mandatory
 * baseline N_i> a_i. Not a lower bound on statistical sample complexity. */
export function allocateKrylovCrossShotWidths(r: KrylovCrossShotAllocationRequest) {
  const maxShots = r.maxTotalShots;
  if (
    r.components.length < 1 ||
    r.components.length > 2048 ||
    !Number.isSafeInteger(maxShots) ||
    maxShots < 1 ||
    maxShots > 1_000_000 ||
    !Number.isSafeInteger(r.maxMarginalComparisons) ||
    r.maxMarginalComparisons < 1 ||
    r.maxMarginalComparisons > 10_000_000
  )
    throw new RangeError('Invalid finite cross-Krylov shot allocation bounds');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n);
  const delta = parseExactProbabilityFraction(
    r.failureProbability.numerator,
    r.failureProbability.denominator,
    r.maxRationalBits,
  );
  if (delta.p === 0n || delta.p === delta.q)
    throw new RangeError('Failure probability must be strictly between zero and one');
  const target = a.f(delta.p, delta.q);
  const compare = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const seen = new Set<string>();
  const rows = r.components.map((c) => {
    if (!c.id || seen.has(c.id)) throw new RangeError('Duplicate/empty shot component identity');
    seen.add(c.id);
    const h = a.pc({
      realNumerator: c.halfWidth.numerator,
      imaginaryNumerator: 0,
      denominator: c.halfWidth.denominator,
    }).re;
    if (h.n <= 0n || compare(h, a.f(2n)) > 0n)
      throw new RangeError('Invalid fixed contrast confidence width');
    const weight = a.f(h.d * h.d, h.n * h.n),
      minimum = weight.n / weight.d + 1n;
    return { id: c.id, weight, minimum, n: minimum };
  });
  let total = rows.reduce((sum, c) => sum + c.n, 0n),
    comparisons = 0;
  const common = {
    scope:
      'minimum-shots-for-declared-width-union-chebyshev-bound-not-statistical-optimality' as const,
    mandatoryBaselineShots: total.toString(),
  };
  if (total > BigInt(maxShots))
    return {
      ...common,
      status: 'mandatory-baseline-exceeds-cap' as const,
      comparisons,
      allocation: null,
    };
  const contribution = (z: (typeof rows)[number]) => a.scale(z.weight, 1n, z.n);
  const marginal = (z: (typeof rows)[number]) => a.scale(z.weight, 1n, z.n * (z.n + 1n));
  let tail = rows.reduce((sum, c) => a.add(sum, contribution(c)), zero),
    previous: SignedRational | null = null;
  const summarize = () => ({
    totalShots: total.toString(),
    unionFailureUpper: serializeSignedRational(tail),
    components: rows.map((c) => ({
      id: c.id,
      shots: c.n.toString(),
      failureUpper: serializeSignedRational(contribution(c)),
    })),
  });
  while (compare(tail, target) > 0n) {
    if (total === BigInt(maxShots))
      return {
        ...common,
        status: 'total-shot-cap-exhausted' as const,
        comparisons,
        allocation: summarize(),
      };
    if (comparisons + rows.length > r.maxMarginalComparisons)
      return {
        ...common,
        status: 'marginal-work-exhausted' as const,
        comparisons,
        allocation: null,
      };
    let winner = 0,
      largest = marginal(rows[0]!);
    for (let i = 1; i < rows.length; i++) {
      const value = marginal(rows[i]!);
      if (compare(value, largest) > 0n) {
        winner = i;
        largest = value;
      }
    }
    comparisons += rows.length;
    previous = tail;
    rows[winner]!.n++;
    total++;
    tail = a.sub(tail, largest);
  }
  const replay = rows.reduce((sum, c) => a.add(sum, contribution(c)), zero);
  if (compare(replay, tail) !== 0n)
    throw new Error('Cross-Krylov allocation union bound replay mismatch');
  let greatestNext = zero;
  for (const c of rows) {
    const v = marginal(c);
    if (compare(v, greatestNext) > 0n) greatestNext = v;
  }
  for (const c of rows)
    if (c.n > c.minimum && compare(a.scale(c.weight, 1n, (c.n - 1n) * c.n), greatestNext) < 0n)
      throw new Error('Cross-Krylov allocation marginal exchange invariant violated');
  if (previous !== null && compare(previous, target) <= 0n)
    throw new Error('Cross-Krylov allocation minimal stopping invariant violated');
  return {
    ...common,
    status: 'minimum-total-shots-for-declared-bound' as const,
    comparisons,
    allocation: summarize(),
    previousOptimalFailureUpper: previous === null ? null : serializeSignedRational(previous),
    exchangeOptimalityVerified: true as const,
  };
}
