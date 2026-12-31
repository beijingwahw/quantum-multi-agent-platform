import { createHash } from 'node:crypto';
import {
  evaluateHvecRepetition,
  evaluateHvecCorrelatedRepetition,
  type HvecRepetitionRequest,
  type HvecCorrelatedRepetitionRequest,
} from './hvec-repetition-model.js';

type SignedFraction = { readonly numerator: string; readonly denominator: string };
type P = { n: bigint; d: bigint };
export interface HvecJointEvidence {
  readonly modelDigest: string;
  readonly contextId: string;
  readonly cohortId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly samplingAssumption: 'declared-iid-stationary-joint-shots';
  readonly logicalInput: 'X+' | 'X-' | 'Y+' | 'Y-' | 'Z+' | 'Z-';
  readonly observable: 'X' | 'Y' | 'Z';
  /** Counts of syndrome-phase-adjusted control X and logical observable. */
  readonly counts: {
    readonly plusPlus: number;
    readonly plusMinus: number;
    readonly minusPlus: number;
    readonly minusMinus: number;
  };
  readonly confidenceFailure: { readonly numerator: number; readonly denominator: number };
}
const SCALE = 1_000_000_000n;
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return abs(a);
}
function fraction(n: bigint, d: bigint): SignedFraction {
  if (d <= 0n) throw new RangeError('Invalid signed ratio denominator');
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
const parse = (v: SignedFraction): P => ({ n: BigInt(v.numerator), d: BigInt(v.denominator) });
const cmp = (a: P, b: P) => a.n * b.d - b.n * a.d;
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
function sqrtUp(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
/** H-VEC uses a ratio of signed expectations, not accepted physical samples.
 * Two outcomes are retained jointly (shared shot covariance is diagnostic);
 * both simultaneous marginal intervals hold without assuming independent
 * numerator and denominator. A nonpositive denominator lower bound refuses
 * any finite ratio interval, and signed ratios are never clipped to [-1,1].
 */
export function evaluateHvecJointEvidence(
  modelRequest: HvecRepetitionRequest | HvecCorrelatedRepetitionRequest,
  r: HvecJointEvidence,
) {
  const model =
    'outcomes' in modelRequest
      ? evaluateHvecCorrelatedRepetition(modelRequest)
      : evaluateHvecRepetition(modelRequest);
  const assumption: unknown = r.samplingAssumption;
  const c = r.counts,
    a = r.confidenceFailure,
    counts = [c.plusPlus, c.plusMinus, c.minusPlus, c.minusMinus];
  if (
    r.modelDigest !== model.modelDigest ||
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    typeof r.cohortId !== 'string' ||
    !r.cohortId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-stationary-joint-shots' ||
    !['X+', 'X-', 'Y+', 'Y-', 'Z+', 'Z-'].includes(r.logicalInput) ||
    !['X', 'Y', 'Z'].includes(r.observable) ||
    !counts.every(safe) ||
    !safe(a.numerator) ||
    !safe(a.denominator) ||
    a.numerator === 0 ||
    a.numerator >= a.denominator
  )
    throw new RangeError('Invalid or unmatched H-VEC joint evidence');
  const [pp, pm, mp, mm] = counts.map(BigInt) as [bigint, bigint, bigint, bigint];
  const N = pp + pm + mp + mm;
  if (N === 0n || N > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Invalid H-VEC joint shot count');
  const num = pp + mm - pm - mp,
    den = pp + pm - mp - mm,
    obs = pp + mp - pm - mm;
  // For +/-1 variables: P(|mean-mu|>=r)<=2*exp(-N*r²/2).
  // 4*2^-k <= alpha and ln2 < 7/10. Integer-directed radius.
  let k = 0;
  while (4n * BigInt(a.denominator) > BigInt(a.numerator) * (1n << BigInt(k))) k++;
  const radius = sqrtUp(ceil(7n * BigInt(k) * SCALE * SCALE, 5n * N));
  const B = N * SCALE;
  function bracket(v: bigint): [P, P] {
    const lo = v * SCALE - radius * N,
      hi = v * SCALE + radius * N;
    return [
      { n: lo < -B ? -B : lo, d: B },
      { n: hi > B ? B : hi, d: B },
    ];
  }
  const ni = bracket(num),
    di = bracket(den);
  // Model predicts raw signed numerator and denominator on the declared
  // logical Pauli eigenstate. This is only a falsification test of that ideal model.
  const col = model.pauliOrder.indexOf(r.logicalInput[0] as 'X' | 'Y' | 'Z');
  const row = model.pauliOrder.indexOf(r.observable);
  const expectedN = parse(model.signedTransfer[row]![col]!);
  if (r.logicalInput.endsWith('-')) expectedN.n = -expectedN.n;
  const expectedD = parse(model.signedNormalizer);
  const within = (x: P, b: [P, P]) => cmp(b[0], x) <= 0n && cmp(x, b[1]) <= 0n;
  const numeratorCompatible = within(expectedN, ni),
    denominatorCompatible = within(expectedD, di);
  let interval: readonly [SignedFraction, SignedFraction] | null = null;
  let physicalRange: 'inside' | 'overlap' | 'outside' | null = null;
  if (di[0].n > 0n) {
    const corners = ni.flatMap((n) => di.map((d) => ({ n: n.n * d.d, d: n.d * d.n })));
    corners.sort((x, y) => (cmp(x, y) < 0n ? -1 : cmp(x, y) > 0n ? 1 : 0));
    const lo = corners[0]!,
      hi = corners.at(-1)!;
    interval = [fraction(lo.n, lo.d), fraction(hi.n, hi.d)];
    physicalRange =
      lo.n > lo.d || hi.n < -hi.d
        ? 'outside'
        : lo.n >= -lo.d && hi.n <= hi.d
          ? 'inside'
          : 'overlap';
  }
  const as = (v: P) => fraction(v.n, v.d);
  return {
    evidenceDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    modelDigest: model.modelDigest,
    evidenceOrigin: r.evidenceOrigin,
    jointShots: Number(N),
    status:
      interval === null
        ? ('normalizer-not-certified-positive' as const)
        : ('signed-ratio-interval' as const),
    numeratorMean: fraction(num, N),
    denominatorMean: fraction(den, N),
    numeratorInterval: ni.map(as),
    denominatorInterval: di.map(as),
    sharedOutcomeCovariance: fraction(obs * N - num * den, N * N),
    signedRatioPoint: den > 0n ? fraction(num, den) : null,
    signedRatioInterval: interval,
    physicalRangeRelation: physicalRange,
    simultaneousFailureUpper: fraction(4n, 1n << BigInt(k)),
    idealModelComparison: {
      numeratorCompatible,
      denominatorCompatible,
      expectedNumerator: as(expectedN),
      expectedDenominator: as(expectedD),
      status:
        numeratorCompatible && denominatorCompatible
          ? ('not-refuted' as const)
          : ('refuted-by-confidence-interval' as const),
    },
    scope: 'joint-signed-observable-ratio-confidence-not-physical-channel-fidelity' as const,
  };
}
