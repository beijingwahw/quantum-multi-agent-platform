import {
  compareCssFiniteShadowMatchedMemory,
  type CssFiniteShadowMatchedMemoryRequest,
} from './css-finite-shadow-matched-memory.js';
export interface CssFiniteShadowMemoryTradeoffRequest extends CssFiniteShadowMatchedMemoryRequest {
  readonly maxExactCostBits: number;
}
type Rational = { p: bigint; q: bigint };
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
};
const compare = (a: Rational, b: Rational) =>
  a.p * b.q < b.p * a.q ? -1 : a.p * b.q > b.p * a.q ? 1 : 0;
/** Preserve both logical quality and actual declared physical correction
 * count. Compare final failure and total expected correction Hamming cost
 * as a two-dimensional Pareto diagnostic, not an assumed weighted score. */
export function compareCssFiniteShadowMemoryTradeoff(input: CssFiniteShadowMemoryTradeoffRequest) {
  const r = structuredClone(input),
    scope = 'exact-finite-matched-memory-final-failure-versus-expected-correction-count' as const;
  if (
    !Number.isSafeInteger(r.maxExactCostBits) ||
    r.maxExactCostBits < 1 ||
    r.maxExactCostBits > 65536
  )
    throw new RangeError('Invalid exact memory tradeoff arithmetic bound');
  const p = compareCssFiniteShadowMatchedMemory(r);
  if (p.certificate === null)
    return { status: 'matched-memory-withheld' as const, scope, certificate: null };
  const parse = (f: { numerator: string; denominator: string }) => ({
    p: BigInt(f.numerator),
    q: BigInt(f.denominator),
  });
  class Exhausted extends Error {}
  const sum = (a: Rational, b: Rational) => {
    const x = a.p * b.q + b.p * a.q,
      y = a.q * b.q,
      d = gcd(x, y),
      z = { p: x / d, q: y / d };
    if (z.p.toString(2).length > r.maxExactCostBits || z.q.toString(2).length > r.maxExactCostBits)
      throw new Exhausted();
    return z;
  };
  try {
    const arms = p.certificate.arms.map((a) => {
      const rows = a.memory.certificate!.rounds,
        final = parse(rows.at(-1)!.logicalFailure),
        correction = rows.reduce((s, x) => sum(s, parse(x.expectedCorrectionWeight)), {
          p: 0n,
          q: 1n,
        });
      return { name: a.name, final, correction };
    });
    const a = arms[0]!,
      b = arms[1]!,
      failure = compare(b.final, a.final),
      cost = compare(b.correction, a.correction);
    const outcome =
      failure === 0 && cost === 0
        ? 'equal'
        : failure <= 0 && cost <= 0
          ? 'shadow-dominates'
          : failure >= 0 && cost >= 0
            ? 'reference-dominates'
            : 'tradeoff';
    const ser = (x: Rational) => ({ numerator: x.p.toString(), denominator: x.q.toString() });
    return {
      status: 'compared-exact-finite' as const,
      scope,
      certificate: {
        outcome,
        arms: arms.map((x) => ({
          name: x.name,
          finalFailure: ser(x.final),
          totalExpectedCorrectionWeight: ser(x.correction),
        })),
        familyThresholdClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'cost-arithmetic-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
