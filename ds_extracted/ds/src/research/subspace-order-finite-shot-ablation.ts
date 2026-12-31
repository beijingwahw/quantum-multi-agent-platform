import { createHash } from 'node:crypto';
import {
  compareSubspaceOrderMatchedAblation,
  type SubspaceOrderMatchedAblationRequest,
} from './subspace-order-matched-ablation.js';
import { DecoderDrawBudget } from './frozen-categorical-draws.js';
import { sampleExactNumericalBornProfile } from './exact-numerical-born-profile.js';
export interface SubspaceOrderFiniteShotAblationRequest extends SubspaceOrderMatchedAblationRequest {
  readonly shotsPerOrder: number;
  readonly baselineSeed: number;
  readonly selectedSeed: number;
  readonly maxRandomWords: number;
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
    const { randomWords, ...sample } = sampleExactNumericalBornProfile(
      source,
      id,
      seed,
      r.shotsPerOrder,
      r.maxRandomWords - words,
      digest,
    );
    words += randomWords;
    return sample;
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
