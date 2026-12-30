import {
  simulateSubspaceOrderFiniteShotAblation,
  type SubspaceOrderFiniteShotAblationRequest,
} from './subspace-order-finite-shot-ablation.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface SubspaceOrderShotConfidenceRequest {
  readonly ablation: SubspaceOrderFiniteShotAblationRequest;
  readonly samplingModel: 'fixed-n-iid-numerical-born-weight-simulator';
  readonly alphaBaselineLower: Fraction;
  readonly alphaBaselineUpper: Fraction;
  readonly alphaSelectedLower: Fraction;
  readonly alphaSelectedUpper: Fraction;
  readonly maximumFamilyAlpha: Fraction;
  readonly gridBits: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
function gcd(a: bigint, b: bigint) {
  if (a < 0n) a = -a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Exact simultaneous fixed-n rate interval and signed rate difference for
 * the complete matched numerical simulation shot populations. Bonferroni
 * needs no independence between the two estimated rates. */
export function certifySubspaceOrderShotConfidence(input: SubspaceOrderShotConfidenceRequest) {
  const r = structuredClone(input),
    model: unknown = r.samplingModel;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    model !== 'fixed-n-iid-numerical-born-weight-simulator' ||
    !safe(r.gridBits, 8, 64) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxWork, 1, 5000000)
  )
    throw new RangeError('Invalid bounded matched-order shot confidence model');
  const bits = r.maxIntegerBits,
    parse = (f: Fraction) => parseExactProbabilityFraction(f.numerator, f.denominator, bits),
    family = parse(r.maximumFamilyAlpha);
  const allocations = [
    r.alphaBaselineLower,
    r.alphaBaselineUpper,
    r.alphaSelectedLower,
    r.alphaSelectedUpper,
  ].map(parse);
  if (family.p <= 0n || family.p >= family.q || allocations.some((x) => x.p <= 0n || x.p >= x.q))
    throw new RangeError('Invalid matched-order confidence allocation');
  let spent = exactProbability(0n, 1n, bits);
  for (const a of allocations) {
    const n = spent.p * a.q + a.p * spent.q,
      d = spent.q * a.q;
    if (n * family.q > family.p * d)
      throw new RangeError('Matched-order allocations exceed family confidence budget');
    spent = addExactProbability(spent, a, bits);
  }
  const shot = simulateSubspaceOrderFiniteShotAblation(r.ablation),
    scope =
      'simultaneous-declared-fixed-n-numerical-born-weight-shot-interval-not-hardware-or-advantage' as const;
  if (shot.evidence === null)
    return { status: 'shot-population-withheld' as const, scope, certificate: null };
  let work = 0;
  const lower = (n: number, x: number, a: ExactProbability) => {
    if (work === r.maxWork) return null;
    const e = invertExactBinomialLowerBracket(n, x, a, r.gridBits, bits, r.maxWork - work);
    if (e === null) return null;
    work += e.requiredWork;
    return exactProbability(e.lower, e.denominator, bits);
  };
  const interval = (n: number, x: number, a: ExactProbability, b: ExactProbability) => {
    const lo = lower(n, x, a),
      complement = lower(n, n - x, b);
    if (lo === null || complement === null) return null;
    const hi = exactProbability(complement.q - complement.p, complement.q, bits);
    if (lo.p * hi.q > hi.p * lo.q)
      throw new Error('Matched-order rate confidence interval reversed');
    return { lo, hi };
  };
  const b = interval(
      shot.evidence.baseline.shots,
      shot.evidence.baseline.optimalSuccesses,
      allocations[0]!,
      allocations[1]!,
    ),
    s = interval(
      shot.evidence.selected.shots,
      shot.evidence.selected.optimalSuccesses,
      allocations[2]!,
      allocations[3]!,
    );
  if (b === null || s === null)
    return { status: 'confidence-budget-exhausted' as const, scope, certificate: null };
  const diff = (a: ExactProbability, b: ExactProbability) => {
    const n = a.p * b.q - b.p * a.q,
      d = a.q * b.q,
      g = gcd(n, d);
    return { numerator: (n / g).toString(), denominator: (d / g).toString() };
  };
  return {
    status: 'certified-conditional-simulation-confidence' as const,
    scope,
    certificate: {
      recordDigest: shot.evidence.recordDigest,
      modelDigest: shot.evidence.modelDigest,
      baseline: {
        shots: shot.evidence.baseline.shots,
        optimalSuccesses: shot.evidence.baseline.optimalSuccesses,
        lower: serializeExactProbability(b.lo),
        upper: serializeExactProbability(b.hi),
      },
      selected: {
        shots: shot.evidence.selected.shots,
        optimalSuccesses: shot.evidence.selected.optimalSuccesses,
        lower: serializeExactProbability(s.lo),
        upper: serializeExactProbability(s.hi),
      },
      differenceInterval: { lower: diff(s.lo, b.hi), upper: diff(s.hi, b.lo) },
      simultaneousConfidenceLower: serializeExactProbability(
        exactProbability(spent.q - spent.p, spent.q, bits),
      ),
      positiveDifferenceCorroborated: s.lo.p * b.hi.q > b.hi.p * s.lo.q,
      work,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
