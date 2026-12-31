import { createHash } from 'node:crypto';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  certifyFiniteDependenceRobustCollapseBound,
  FiniteDependenceRobustCollapseBoundRequest,
} from './finite-dependence-robust-collapse-bound.js';
export type FiniteDependenceRobustCollapseBoundReport = ReturnType<
  typeof certifyFiniteDependenceRobustCollapseBound
>;
export interface FiniteCollapseAttainmentAtom {
  readonly failedQubits: readonly number[];
  readonly mass: { readonly numerator: string; readonly denominator: string };
}
/** Independently check every removed subset for small instances. Optionally
 * verify a finite joint distribution attaining the bound, demonstrating
 * sharpness only for the declared marginals and threshold. */
export function verifyFiniteDependenceRobustCollapseBound(
  input: FiniteDependenceRobustCollapseBoundRequest,
  claimed: FiniteDependenceRobustCollapseBoundReport,
  maxSubsets: number,
  attainment: readonly FiniteCollapseAttainmentAtom[] | null = null,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubitFailureUpperBounds.length,
    k = r.collapseThreshold,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(k, 1, n) ||
    !safe(b, 1, 4096) ||
    !safe(maxSubsets, 1, 65536) ||
    (attainment !== null && !safe(attainment.length, 1, 65536))
  )
    throw new RangeError('Invalid finite robust-collapse replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (n > 16 || 2 ** n > maxSubsets)
    return { status: 'robust-collapse-replay-subset-budget-exhausted' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    frac = (a: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(a.numerator, a.denominator, b),
    compare = (a: ExactProbability, x: ExactProbability) => a.p * x.q - x.p * a.q,
    one = exactProbability(1n, 1n, b),
    zero = exactProbability(0n, 1n, b);
  try {
    const probs = r.qubitFailureUpperBounds.map(frac),
      gcd = (a: bigint, d: bigint) => {
        while (d !== 0n) {
          const t = a % d;
          a = d;
          d = t;
        }
        return a;
      },
      common = probs.reduce((d, x) => (d / gcd(d, x.q)) * x.q, 1n);
    if (common.toString(2).length > b)
      return {
        status: 'robust-collapse-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    const weights = probs.map((x) => x.p * (common / x.q)),
      mins = Array<ExactProbability>(k).fill(one);
    for (let mask = 0; mask < 2 ** n; mask++) {
      let removed = 0,
        s = 0n;
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) removed++;
        else s += weights[i]!;
      }
      if (removed >= k) continue;
      const d = common * BigInt(k - removed),
        v = s >= d ? one : exactProbability(s, d, b);
      if (compare(v, mins[removed]!) < 0n) mins[removed] = v;
    }
    const order = probs
        .map((_, i) => i)
        .sort((a, x) =>
          compare(probs[a]!, probs[x]!) > 0n ? -1 : compare(probs[a]!, probs[x]!) < 0n ? 1 : a - x,
        ),
      rows = mins.map((x, j) => ({
        removedCount: j,
        remainingThreshold: k - j,
        bound: serializeExactProbability(x),
      }));
    let best = one,
      selected = 0;
    for (const [j, x] of mins.entries())
      if (compare(x, best) < 0n) {
        best = x;
        selected = j;
      }
    const digest = createHash('sha256')
      .update(JSON.stringify([r, order, rows]))
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.descendingMarginalOrder,
        c.rows,
        c.selectedRemovedCount,
        c.robustBound,
        c.ordinaryMarkovBound,
        c.strictImprovement,
        c.anyJointLawWithDeclaredMarginalUpperBounds,
        c.sharpnessEstablished,
      ]) !==
      JSON.stringify([
        digest,
        order,
        rows,
        selected,
        serializeExactProbability(best),
        rows[0]!.bound,
        compare(best, mins[0]!) < 0n,
        true,
        false,
      ])
    )
      return mismatch('independent subset census differs');
    let sharp = false;
    if (attainment !== null) {
      const sum = (a: ExactProbability, x: ExactProbability) =>
          exactProbability(a.p * x.q + x.p * a.q, a.q * x.q, b),
        marg = Array<ExactProbability>(n).fill(zero),
        seen = new Set<string>();
      let total = zero,
        tail = zero;
      for (const atom of attainment) {
        const ids = [...atom.failedQubits].sort((a, x) => a - x);
        if (
          ids.some((x) => !safe(x, 0, n - 1)) ||
          new Set(ids).size !== ids.length ||
          seen.has(JSON.stringify(ids))
        )
          return mismatch('invalid attainment atom');
        seen.add(JSON.stringify(ids));
        const mass = frac(atom.mass);
        total = sum(total, mass);
        for (const i of ids) marg[i] = sum(marg[i]!, mass);
        if (ids.length >= k) tail = sum(tail, mass);
      }
      if (
        compare(total, one) !== 0n ||
        marg.some((x, i) => compare(x, probs[i]!) > 0n) ||
        compare(tail, best) !== 0n
      )
        return mismatch('joint-law attainment conditions failed');
      sharp = true;
    }
    return {
      status: 'verified-finite-dependence-robust-collapse-bound' as const,
      certificate: {
        modelDigest: digest,
        subsetsEnumerated: 2 ** n,
        robustBound: serializeExactProbability(best),
        sharpnessEstablishedForDeclaredInstance: sharp,
        anyJointLawWithDeclaredMarginalUpperBounds: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'robust-collapse-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    if (e instanceof RangeError && e.message === 'Invalid exact probability')
      return mismatch('joint probability mass exceeds one');
    throw e;
  }
}
