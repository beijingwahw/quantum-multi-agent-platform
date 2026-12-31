import { parseExactProbabilityFraction } from './exact-probability.js';
import type { CategoricalShotEndpointBracket } from './categorical-shot-confidence-box.js';
import type {
  CategoricalConfidenceWidthDesignRequest,
  optimizeCategoricalConfidenceWidthDesign,
} from './categorical-confidence-width-design.js';
export type CategoricalConfidenceWidthDesignReport = ReturnType<
  typeof optimizeCategoricalConfidenceWidthDesign
>;
/** Direct exact binomial tail replay across the complete prospective count
 * and sample-size menu. No observed shots are synthesized. */
export function verifyCategoricalConfidenceWidthDesign(
  input: CategoricalConfidenceWidthDesignRequest,
  claimed: CategoricalConfidenceWidthDesignReport,
  maximumReplayTerms: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(r.outcomeCount, 2, 32) ||
    !safe(r.candidateShotCounts.length, 1, 32) ||
    new Set(r.candidateShotCounts).size !== r.candidateShotCounts.length ||
    r.candidateShotCounts.some((N) => !safe(N, 1, 2048)) ||
    !safe(r.gridBits, 8, 19) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maximumWork, 1, 5000000) ||
    !safe(r.targetWidthUnits, 0, 2 ** r.gridBits) ||
    !safe(maximumReplayTerms, 1, 1000000)
  )
    throw new RangeError('Invalid bounded categorical width design replay');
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
    throw new RangeError('Categorical replay design family allocation exceeded');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const D = 1n << BigInt(r.gridBits),
    c = p.certificate,
    sizes = [...r.candidateShotCounts].sort((a, b) => a - b);
  const totalTerms = sizes.reduce((s, N) => s + 2 * (N + 1) * (2 * Math.floor(N / 2) + 1), 0);
  if (totalTerms > maximumReplayTerms)
    return {
      status: 'independent-categorical-width-design-term-cap-withheld' as const,
      certificate: null,
    };
  if (
    c.denominator !== Number(D) ||
    c.targetWidthUnits !== r.targetWidthUnits ||
    c.rows.length !== sizes.length ||
    !Object.is(c.hardwareExecuted, false) ||
    !Object.is(c.scope, 'prospective-exact-binomial-marginal-width-menu-not-observed-shots')
  )
    return mismatch('prospective design scope or sample-size menu differs');
  let work = 0,
    terms = 0,
    selected: number | null = null;
  const wire = (s: string) =>
    typeof s === 'string' && s.length <= r.maxIntegerBits + 1 && /^(0|[1-9][0-9]*)$/.test(s)
      ? BigInt(s)
      : null;
  for (const [i, N] of sizes.entries()) {
    const row = c.rows[i]!,
      denom = D ** BigInt(N);
    if (row.shots !== N || row.countBrackets.length !== Math.floor(N / 2) + 1)
      return mismatch('complete possible count population differs');
    const tail = (x: number, q: bigint) => {
      let choose = 1n,
        sum = 0n;
      for (let j = 0; j <= N; j++) {
        terms++;
        if (j >= x) sum += choose * q ** BigInt(j) * (D - q) ** BigInt(N - j);
        if (j < N) choose = (choose * BigInt(N - j)) / BigInt(j + 1);
      }
      return sum;
    };
    const endpoint = (x: number, b: CategoricalShotEndpointBracket) => {
      const required =
        x === 0 ? 0 : (r.gridBits + 2) * (Math.min(x, N - x + 1) + 2) + (x < N - x + 1 ? 0 : x);
      const intermediate =
        N * r.gridBits +
        Math.max(alpha.q.toString(2).length, r.gridBits + Math.ceil(Math.log2(N + 1)) + 2) +
        2;
      if (
        work >= r.maximumWork ||
        work + required > r.maximumWork ||
        intermediate > r.maxIntegerBits ||
        b.requiredWork !== required ||
        b.denominator !== String(D)
      )
        return false;
      work += required;
      if (x === 0)
        return (
          b.lower === '0' &&
          b.adjacentUpper === '0' &&
          b.lowerTailNumerator === null &&
          b.upperTailNumerator === null &&
          b.tailDenominator === null
        );
      const lo = wire(b.lower),
        hi = wire(b.adjacentUpper);
      if (
        lo === null ||
        hi === null ||
        hi > D ||
        hi - lo !== 1n ||
        b.tailDenominator !== String(denom)
      )
        return false;
      const a = tail(x, lo),
        z = tail(x, hi);
      return (
        b.lowerTailNumerator === String(a) &&
        b.upperTailNumerator === String(z) &&
        a * alpha.q <= denom * alpha.p &&
        z * alpha.q > denom * alpha.p
      );
    };
    let worst = -1,
      worstCount = 0;
    for (const [count, b] of row.countBrackets.entries()) {
      if (b.count !== count || !endpoint(count, b.lower) || !endpoint(N - count, b.complement))
        return mismatch('independent hypothetical count bracket differs');
      const width = Number(D) - Number(b.lower.lower) - Number(b.complement.lower);
      if (b.widthUnits !== width) return mismatch('outward interval width differs');
      if (width > worst) {
        worst = width;
        worstCount = count;
      }
    }
    if (row.worstWidthUnits !== worst || row.worstCount !== worstCount)
      return mismatch('independent worst width differs');
    if (selected === null && worst <= r.targetWidthUnits) selected = N;
  }
  if (
    terms !== totalTerms ||
    p.work !== work ||
    c.selectedShots !== selected ||
    p.status !==
      (selected === null
        ? 'categorical-confidence-width-target-unproved'
        : 'verified-categorical-confidence-width-design')
  )
    return mismatch('independent complete design selection or work accounting differs');
  return {
    status: 'verified-categorical-confidence-width-design-replay' as const,
    certificate: {
      selectedShots: selected,
      denominator: Number(D),
      targetWidthUnits: r.targetWidthUnits,
      replayTerms: terms,
      hardwareExecuted: false as const,
    },
  };
}
