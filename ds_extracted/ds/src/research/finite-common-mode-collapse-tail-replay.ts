import { createHash } from 'node:crypto';
import {
  addExactProbability,
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  certifyFiniteCommonModeCollapseTail,
  FiniteCommonModeCollapseTailRequest,
} from './finite-common-mode-collapse-tail.js';
export type FiniteCommonModeCollapseTailReport = ReturnType<
  typeof certifyFiniteCommonModeCollapseTail
>;
/** Independent residual-pattern replay: for a fixed residual fault set,
 * the collapse event is precisely U below the required-ranked shared
 * threshold among the remaining qubits. Integrate this directly rather
 * than recomputing producer's conditional count convolution. */
export function verifyFiniteCommonModeCollapseTail(
  input: FiniteCommonModeCollapseTailRequest,
  claimed: FiniteCommonModeCollapseTailReport,
  maxResidualPatterns: number,
) {
  const r = structuredClone(input),
    report = structuredClone(claimed),
    n = r.qubitFailureUpperBounds.length,
    k = r.collapseThreshold,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 32) ||
    !safe(k, 1, n) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxProbabilityCellUpdates, 1, 2000000) ||
    !safe(maxResidualPatterns, 1, 65536)
  )
    throw new RangeError('Invalid bounded common-mode replay request');
  if (!report.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (n > 16 || 2 ** n > maxResidualPatterns)
    return { status: 'common-mode-replay-pattern-budget-exhausted' as const, certificate: null };
  const c = report.certificate,
    p = (a: bigint, d: bigint) => exactProbability(a, d, b),
    zero = p(0n, 1n),
    one = p(1n, 1n),
    cmp = (a: ExactProbability, x: ExactProbability) => a.p * x.q - x.p * a.q,
    add = (a: ExactProbability, x: ExactProbability) => addExactProbability(a, x, b),
    mul = (a: ExactProbability, x: ExactProbability) => p(a.p * x.p, a.q * x.q),
    sub = (a: ExactProbability, x: ExactProbability) => p(a.p * x.q - x.p * a.q, a.q * x.q),
    parse = (x: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const probs = r.qubitFailureUpperBounds.map(parse),
      beta = parse(r.beta),
      limits = probs.map((x) => mul(x, beta)),
      residual = probs.map((x) => mul(x, sub(one, beta))),
      points = [zero, ...limits, one]
        .sort((a, x) => (cmp(a, x) < 0n ? -1 : cmp(a, x) > 0n ? 1 : 0))
        .filter((x, i, a) => i === 0 || cmp(x, a[i - 1]!) !== 0n);
    if ((points.length * n + n) * (k + 1) > r.maxProbabilityCellUpdates)
      return mismatch('producer budget exceeded');
    const intervalTails = Array<ExactProbability>(points.length - 1).fill(zero);
    let exact = zero;
    for (let mask = 0; mask < 2 ** n; mask++) {
      let mass = one,
        count = 0;
      const remaining: ExactProbability[] = [];
      for (let i = 0; i < n; i++) {
        const q = residual[i]!;
        if ((mask & (1 << i)) !== 0) {
          mass = mul(mass, q);
          count++;
        } else {
          mass = mul(mass, sub(one, q));
          remaining.push(limits[i]!);
        }
      }
      remaining.sort((a, x) => (cmp(a, x) > 0n ? -1 : cmp(a, x) < 0n ? 1 : 0));
      const cutoff = count >= k ? one : remaining[k - count - 1]!;
      exact = add(exact, mul(mass, cutoff));
      for (let i = 1; i < points.length; i++)
        if (cmp(cutoff, points[i]!) >= 0n) intervalTails[i - 1] = add(intervalTails[i - 1]!, mass);
    }
    const intervals = intervalTails.map((conditional, i) => {
      const lo = points[i]!,
        hi = points[i + 1]!,
        count = limits.filter((x) => cmp(x, hi) >= 0n).length;
      return {
        lower: serializeExactProbability(lo),
        upper: serializeExactProbability(hi),
        forcedFailures: count,
        conditionalTail: serializeExactProbability(conditional),
        weightedTail: serializeExactProbability(mul(sub(hi, lo), conditional)),
      };
    });
    const max = probs.reduce((a, x) => (cmp(a, x) >= 0n ? a : x), zero),
      common = mul(max, beta),
      q = mul(max, sub(one, beta)),
      denom = q.q ** BigInt(n);
    let choose = 1n,
      num = 0n;
    for (let j = 0; j <= n; j++) {
      if (j >= k) num += choose * q.p ** BigInt(j) * (q.q - q.p) ** BigInt(n - j);
      if (j < n) choose = (choose * BigInt(n - j)) / BigInt(j + 1);
    }
    const bin = p(num, denom),
      bn = common.p * bin.q + common.q * bin.p,
      bd = common.q * bin.q,
      bound = bn >= bd ? one : p(bn, bd),
      updates =
        n * (k + 1) +
        intervals.reduce((sum, x) => {
          const need = k - x.forcedFailures,
            remaining = n - x.forcedFailures;
          return sum + (need > 0 && need <= remaining ? remaining * (need + 1) : 0);
        }, 0),
      digest = createHash('sha256')
        .update(JSON.stringify([r, intervals]))
        .digest('hex');
    if (
      cmp(exact, bound) > 0n ||
      JSON.stringify([
        c.modelDigest,
        c.intervals,
        c.probabilityCellUpdates,
        c.exactCollapseRisk,
        c.paperUnionBound,
        c.strictImprovement,
        c.modelSpecificDependence,
        c.arbitraryDependenceCovered,
      ]) !==
        JSON.stringify([
          digest,
          intervals,
          updates,
          serializeExactProbability(exact),
          serializeExactProbability(bound),
          cmp(exact, bound) < 0n,
          true,
          false,
        ])
    )
      return mismatch('exact residual threshold integration or bound mismatch');
    return {
      status: 'verified-exact-finite-common-mode-collapse-tail' as const,
      certificate: {
        modelDigest: digest,
        residualPatterns: 2 ** n,
        exactCollapseRisk: serializeExactProbability(exact),
        paperUnionBound: serializeExactProbability(bound),
        arbitraryDependenceCovered: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('bit budget exceeded'))
      return { status: 'common-mode-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
