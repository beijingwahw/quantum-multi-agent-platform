import { createHash } from 'node:crypto';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  compareSubspaceOrderMatchedAblation,
  type SubspaceOrderMatchedAblationRequest,
} from './subspace-order-matched-ablation.js';
import { createBoundedDecoderDraws, DecoderDrawBudget } from './frozen-categorical-draws.js';
export interface SubspaceOrderFiniteShotAblationRequest extends SubspaceOrderMatchedAblationRequest {
  readonly shotsPerOrder: number;
  readonly baselineSeed: number;
  readonly selectedSeed: number;
  readonly maxRandomWords: number;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Sample the actual numerically simulated binary64 Born weights as exact
 * integer categorical ratios. Every fixed-count shot is retained; the
 * structural bound is not used as a surrogate for observed success. */
export function simulateSubspaceOrderFiniteShotAblation(
  input: SubspaceOrderFiniteShotAblationRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.shotsPerOrder, 1, 2048) ||
    !safe(r.baselineSeed, 0, 0xffffffff) ||
    !safe(r.selectedSeed, 0, 0xffffffff) ||
    r.baselineSeed === r.selectedSeed ||
    !safe(r.maxRandomWords, 1, 10000000)
  )
    throw new RangeError('Invalid bounded finite-shot order ablation');
  const comparison = compareSubspaceOrderMatchedAblation(r),
    scope =
      'fixed-count-actual-simulated-binary64-born-weight-exact-categorical-shot-ablation-not-hardware' as const;
  if (comparison.evidence === null)
    return { status: 'matched-simulation-withheld' as const, scope, evidence: null };
  if (comparison.evidence.baseline.probabilities.length * r.shotsPerOrder > 2000000)
    throw new RangeError('Finite-shot declared population exceeds work bound');
  let words = 0;
  const digest = createHash('sha256');
  function sample(
    id: string,
    seed: number,
    source: NonNullable<
      ReturnType<typeof compareSubspaceOrderMatchedAblation>['evidence']
    >['baseline'],
  ) {
    if (words === r.maxRandomWords) throw new DecoderDrawBudget();
    const raw = source.probabilities.map(exactBinary64Units),
      divisor = raw.reduce((a, b) => gcd(a, b), 0n);
    if (divisor <= 0n) throw new Error('Empty exact binary64 Born mass');
    let total = 0n;
    const cumulative = raw.map((w) => {
      if (w < 0n) throw new Error('Negative exact Born weight');
      total += w / divisor;
      return total;
    });
    const rng = createBoundedDecoderDraws(
      seed,
      (seed ^ 0x9e3779b9) >>> 0,
      r.maxRandomWords - words,
    );
    const optimal = new Set(source.globalOptimalBasisIndices),
      counts = new Map<number, number>();
    let successes = 0;
    for (let shot = 0; shot < r.shotsPerOrder; shot++) {
      const ticket = rng.drawFault(total);
      let lo = 0,
        hi = cumulative.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (ticket < cumulative[m]!) hi = m;
        else lo = m + 1;
      }
      const index = lo,
        success = optimal.has(index);
      counts.set(index, (counts.get(index) ?? 0) + 1);
      if (success) successes++;
      digest.update(JSON.stringify([id, shot, index, success]));
      digest.update('\n');
    }
    words += rng.words;
    return {
      id,
      seed,
      shots: r.shotsPerOrder,
      optimalSuccesses: successes,
      counts: [...counts]
        .sort(([a], [b]) => a - b)
        .map(([basisIndex, count]) => ({ basisIndex, count })),
    };
  }
  try {
    const baseline = sample('baseline', r.baselineSeed, comparison.evidence.baseline),
      selected = sample('selected', r.selectedSeed, comparison.evidence.selected);
    return {
      status: 'simulated-complete-shot-populations' as const,
      scope,
      evidence: {
        modelDigest: comparison.evidence.modelDigest,
        selectedLayerGroups: comparison.evidence.selectedLayerGroups,
        baseline,
        selected,
        recordDigest: digest.digest('hex'),
        randomWords: words,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof DecoderDrawBudget)
      return { status: 'sampling-budget-exhausted' as const, scope, evidence: null };
    throw e;
  }
}
