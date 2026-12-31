import { parseExactProbabilityFraction } from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
import { createHash } from 'node:crypto';
export interface CategoricalShotConfidenceBoxRequest {
  readonly modelId: string;
  readonly outcomes: readonly string[];
  readonly shots: ReadonlyArray<{ readonly id: string; readonly outcomeId: string }>;
  readonly assumption: 'fixed-iid-categorical-outcome-shots';
  readonly alphaPerEndpoint: { readonly numerator: string; readonly denominator: string };
  readonly maximumFamilyAlpha: { readonly numerator: string; readonly denominator: string };
  readonly gridBits: number;
  readonly maxIntegerBits: number;
  readonly maximumWork: number;
}
export interface CategoricalShotEndpointBracket {
  readonly lower: string;
  readonly adjacentUpper: string;
  readonly denominator: string;
  readonly lowerTailNumerator: string | null;
  readonly upperTailNumerator: string | null;
  readonly tailDenominator: string | null;
  readonly requiredWork: number;
}
/** Simultaneous exact marginal intervals from complete categorical shots.
 * Bonferroni over both endpoints of every binomial marginal needs no
 * independence between outcomes within a shot; fixed IID across shots assumed. */
export function certifyCategoricalShotConfidenceBox(input: CategoricalShotConfidenceBoxRequest) {
  const r = structuredClone(input),
    n = r.outcomes.length,
    N = r.shots.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !r.modelId ||
    !Object.is(r.assumption, 'fixed-iid-categorical-outcome-shots') ||
    !safe(n, 2, 32) ||
    !safe(N, 1, 2048) ||
    !safe(r.gridBits, 8, 19) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maximumWork, 1, 5000000) ||
    new Set(r.outcomes).size !== n ||
    r.outcomes.some((x) => !x) ||
    new Set(r.shots.map((s) => s.id)).size !== N ||
    r.shots.some((s) => !s.id || !r.outcomes.includes(s.outcomeId))
  )
    throw new RangeError('Invalid bounded complete categorical shot confidence request');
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
    BigInt(2 * n) * alpha.p * family.q > family.p * alpha.q
  )
    throw new RangeError('Categorical family confidence budget exceeded');
  const D = 2 ** r.gridBits,
    counts = new Map(r.outcomes.map((x) => [x, 0])),
    scope = 'simultaneous-outward-categorical-marginals-conditional-on-fixed-iid-shots' as const;
  let work = N;
  const withheld = () => ({
    status: 'categorical-shot-confidence-work-withheld' as const,
    scope,
    certificate: null,
  });
  if (work > r.maximumWork) return withheld();
  for (const s of r.shots) counts.set(s.outcomeId, counts.get(s.outcomeId)! + 1);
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
  const rows = [];
  for (const id of r.outcomes) {
    const count = counts.get(id)!,
      lowerBracket = bracket(count),
      complementBracket = bracket(N - count);
    if (!lowerBracket || !complementBracket) return withheld();
    rows.push({
      id,
      count,
      lowerBracket,
      complementBracket,
      lowerNumerator: Number(lowerBracket.lower),
      upperNumerator: D - Number(complementBracket.lower),
    });
  }
  const box = {
    denominator: D,
    outcomes: rows.map((x) => ({
      id: x.id,
      lowerNumerator: x.lowerNumerator,
      upperNumerator: x.upperNumerator,
    })),
  };
  if (
    box.outcomes.reduce((s, x) => s + x.lowerNumerator, 0) > D ||
    box.outcomes.reduce((s, x) => s + x.upperNumerator, 0) < D
  )
    throw new Error('Categorical marginal confidence box has empty simplex');
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify([
        r.modelId,
        r.outcomes,
        r.shots,
        r.assumption,
        r.alphaPerEndpoint,
        r.maximumFamilyAlpha,
        r.gridBits,
      ]),
    )
    .digest('hex');
  return {
    status: 'certified-categorical-shot-confidence-box' as const,
    scope,
    certificate: {
      modelDigest,
      shots: N,
      endpointCount: 2 * n,
      rows,
      box,
      work,
      hardwareExecuted: false as const,
    },
  };
}
