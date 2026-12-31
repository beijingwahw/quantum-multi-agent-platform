import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Probability = { readonly numerator: string; readonly denominator: string };
export interface ProductSupportUniformConfidenceRequest {
  readonly assumptions: 'iid-raw-shots-fixed-declared-assignment-universe';
  readonly agentCount: number;
  readonly firstTaskCount: number;
  readonly secondTaskCount: number;
  readonly rowLimit: number;
  readonly columnLimit: number;
  /** Raw denominator also includes every invalid shot. */
  readonly totalReads: number;
  /** Certified lower/upper empirical rectangle optimum counts. */
  readonly empiricalLowerCount: number;
  readonly empiricalUpperCount: number;
  readonly radius: Probability;
  readonly failureTarget: Probability;
  readonly maxRationalBits: number;
}
/** Uniform finite-family Hoeffding confidence over the entire declared
 * possible assignment rectangle family, including unobserved labels.
 * It can bound an adaptively selected empirical best rectangle without
 * treating observed support as the full physical outcome universe. */
export function certifyProductSupportUniformConfidence(r: ProductSupportUniformConfidenceRequest) {
  const assumptions: unknown = r.assumptions;
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
  const count = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    assumptions !== 'iid-raw-shots-fixed-declared-assignment-universe' ||
    ![
      r.agentCount,
      r.firstTaskCount,
      r.secondTaskCount,
      r.rowLimit,
      r.columnLimit,
      r.totalReads,
    ].every(positive) ||
    BigInt(r.firstTaskCount) + BigInt(r.secondTaskCount) > BigInt(r.agentCount) ||
    r.rowLimit > 64 ||
    r.columnLimit > 64 ||
    !count(r.empiricalLowerCount) ||
    !count(r.empiricalUpperCount) ||
    r.empiricalLowerCount > r.empiricalUpperCount ||
    r.empiricalUpperCount > r.totalReads
  )
    throw new RangeError('Invalid complete product-support confidence universe');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n);
  const parse = (p: Probability) =>
    parseExactProbabilityFraction(p.numerator, p.denominator, r.maxRationalBits);
  const radius = parse(r.radius),
    target = parse(r.failureTarget);
  if (radius.p === 0n || target.p === 0n || target.p === target.q)
    throw new RangeError('Invalid product-support confidence radius or target');
  // All possible injective partial assignments fit inside n^k labels.
  // A subset of at most L labels admits a sorted padded sequence of L slots
  // over that alphabet plus blank. Bound its log2 cardinality WITHOUT
  // materializing the full huge assignment universe.
  const n = BigInt(r.agentCount),
    logAgent = n === 1n ? 0n : BigInt((n - 1n).toString(2).length);
  const logFamily =
    BigInt(r.rowLimit) * (BigInt(r.firstTaskCount) * logAgent + 1n) +
    BigInt(r.columnLimit) * (BigInt(r.secondTaskCount) * logAgent + 1n);
  // P(failure) <= 2*|F|*exp(-2*N*r²) <= 2^(1+logFamily-floor(2*N*r²)).
  // Bound comparison uses integer exponents, never underflows a float.
  const magnitude = (2n * BigInt(r.totalReads) * radius.p * radius.p) / (radius.q * radius.q);
  const exponent = 1n + logFamily - magnitude;
  const cappedExponent = exponent > 0n ? 0n : exponent;
  const k = -cappedExponent;
  const confident = k >= BigInt(target.q.toString(2).length) || target.q <= target.p * (1n << k);
  const common = {
    log2FamilyCardinalityUpper: logFamily.toString(),
    failureUpperExponent2: cappedExponent.toString(),
    scope: 'declared-iid-raw-assignment-shot-rectangle-family-not-device-fidelity' as const,
  };
  if (!confident)
    return { ...common, status: 'confidence-target-not-certified' as const, interval: null };
  const compare = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const w = a.f(radius.p, radius.q),
    N = BigInt(r.totalReads);
  const lo = a.sub(a.f(BigInt(r.empiricalLowerCount), N), w),
    hi = a.add(a.f(BigInt(r.empiricalUpperCount), N), w);
  return {
    ...common,
    status: 'uniform-product-support-confidence-certified' as const,
    interval: {
      lower: serializeSignedRational(compare(lo, zero) < 0n ? zero : lo),
      upper: serializeSignedRational(compare(hi, one) > 0n ? one : hi),
    },
  };
}
