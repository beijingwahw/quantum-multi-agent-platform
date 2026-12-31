import { parseExactProbabilityFraction } from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
import type { CategoricalShotEndpointBracket } from './categorical-shot-confidence-box.js';
export interface CategoricalConfidenceWidthDesignRequest {
  readonly outcomeCount: number;
  readonly candidateShotCounts: readonly number[];
  readonly alphaPerEndpoint: { readonly numerator: string; readonly denominator: string };
  readonly maximumFamilyAlpha: { readonly numerator: string; readonly denominator: string };
  readonly gridBits: number;
  readonly maxIntegerBits: number;
  readonly maximumWork: number;
  readonly targetWidthUnits: number;
}
export interface CategoricalConfidenceWidthDesignRow {
  readonly shots: number;
  readonly countBrackets: ReadonlyArray<{
    readonly count: number;
    readonly lower: CategoricalShotEndpointBracket;
    readonly complement: CategoricalShotEndpointBracket;
    readonly widthUnits: number;
  }>;
  readonly worstWidthUnits: number;
  readonly worstCount: number;
}
/** Prospective exact worst marginal width over every possible count.
 * Uses symmetry of two-sided identical alpha endpoints; no fabricated shots.
 * Candidate sample sizes are a declared finite menu. */
export function optimizeCategoricalConfidenceWidthDesign(
  input: CategoricalConfidenceWidthDesignRequest,
) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.outcomeCount, 2, 32) ||
    !safe(r.candidateShotCounts.length, 1, 32) ||
    new Set(r.candidateShotCounts).size !== r.candidateShotCounts.length ||
    r.candidateShotCounts.some((N) => !safe(N, 1, 2048)) ||
    !safe(r.gridBits, 8, 19) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maximumWork, 1, 5000000) ||
    !safe(r.targetWidthUnits, 0, 2 ** r.gridBits)
  )
    throw new RangeError('Invalid bounded categorical confidence design');
  const alpha = parseExactProbabilityFraction(
      r.alphaPerEndpoint.numerator,
      r.alphaPerEndpoint.denominator,
      r.maxIntegerBits,
    ),
    family = parseExactProbabilityFraction(
      r.maximumFamilyAlpha.numerator,
      r.maximumFamilyAlpha.denominator,
      r.maxIntegerBits,
    );
  if (
    alpha.p <= 0n ||
    alpha.p >= alpha.q ||
    family.p <= 0n ||
    family.p >= family.q ||
    BigInt(2 * r.outcomeCount) * alpha.p * family.q > family.p * alpha.q
  )
    throw new RangeError('Categorical design family allocation exceeded');
  const D = 2 ** r.gridBits,
    rows: CategoricalConfidenceWidthDesignRow[] = [];
  let work = 0;
  for (const N of [...r.candidateShotCounts].sort((a, b) => a - b)) {
    const bracket = (x: number): CategoricalShotEndpointBracket | null => {
      if (work >= r.maximumWork) return null;
      const b = invertExactBinomialLowerBracket(
        N,
        x,
        alpha,
        r.gridBits,
        r.maxIntegerBits,
        r.maximumWork - work,
      );
      if (!b) return null;
      work += b.requiredWork;
      return {
        lower: String(b.lower),
        adjacentUpper: String(b.adjacentUpper),
        denominator: String(b.denominator),
        lowerTailNumerator: b.lowerTailNumerator === null ? null : String(b.lowerTailNumerator),
        upperTailNumerator: b.upperTailNumerator === null ? null : String(b.upperTailNumerator),
        tailDenominator: b.tailDenominator === null ? null : String(b.tailDenominator),
        requiredWork: b.requiredWork,
      };
    };
    const countBrackets = [];
    let worstWidth = -1,
      worstCount = 0;
    for (let count = 0; count <= Math.floor(N / 2); count++) {
      const lower = bracket(count),
        complement = bracket(N - count);
      if (!lower || !complement)
        return {
          status: 'categorical-confidence-width-design-withheld' as const,
          work,
          certificate: null,
        };
      const width = D - Number(lower.lower) - Number(complement.lower);
      if (width > worstWidth) {
        worstWidth = width;
        worstCount = count;
      }
      countBrackets.push({ count, lower, complement, widthUnits: width });
    }
    rows.push({ shots: N, countBrackets, worstWidthUnits: worstWidth, worstCount });
  }
  const selected = rows.find((x) => x.worstWidthUnits <= r.targetWidthUnits);
  return {
    status: selected
      ? ('verified-categorical-confidence-width-design' as const)
      : ('categorical-confidence-width-target-unproved' as const),
    work,
    certificate: {
      denominator: D,
      rows,
      selectedShots: selected?.shots ?? null,
      targetWidthUnits: r.targetWidthUnits,
      scope: 'prospective-exact-binomial-marginal-width-menu-not-observed-shots' as const,
      hardwareExecuted: false as const,
    },
  };
}
