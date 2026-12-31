import { createHash } from 'node:crypto';
type Fraction = { readonly numerator: number; readonly denominator: number };
type ProbabilityInterval = { readonly lower: Fraction; readonly upper: Fraction };
export interface NeutralAtomLogLossBoundsRequest {
  readonly contextId: string;
  readonly costScale: number;
  readonly seriesTerms: number;
  readonly transferFidelity: ProbabilityInterval;
  readonly czFidelity: ProbabilityInterval;
  readonly cczFidelity: ProbabilityInterval;
  readonly coherenceTimeTicks: { readonly lower: number; readonly upper: number };
}
const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
function probability(p: Fraction) {
  if (!positive(p.numerator) || !positive(p.denominator) || p.numerator > p.denominator)
    throw new RangeError('Fidelity probability must lie in (0,1]');
  return [BigInt(p.numerator), BigInt(p.denominator)] as const;
}
type Bounds = { lo: bigint; hi: bigint };
/** Directed integer enclosure for 2 atanh(a/b), 0<=a/b<=1/3.
 * Each omitted term is bounded by the geometric remainder with the first
 * omitted odd denominator. No floating logarithms enter the certificate. */
function logSeries(a: bigint, b: bigint, scale: bigint, m: number): Bounds {
  if (a === 0n) return { lo: 0n, hi: 0n };
  if (a < 0n || 3n * a > b) throw new RangeError('Log series reduction failed');
  let p = a,
    q = b,
    lo = 0n,
    hi = 0n;
  for (let i = 0; i < m; i++) {
    const d = q * BigInt(2 * i + 1),
      n = 2n * p * scale;
    lo += n / d;
    hi += ceil(n, d);
    p *= a * a;
    q *= b * b;
  }
  hi += ceil(2n * p * scale * b * b, q * BigInt(2 * m + 1) * (b * b - a * a));
  return { lo, hi };
}
function negativeLog(p: Fraction, scale: bigint, m: number, ln2: Bounds) {
  const [initial, b] = probability(p);
  let a = initial,
    k = 0n;
  while (2n * a < b) {
    a *= 2n;
    k++;
  }
  const r = logSeries(b - a, b + a, scale, m);
  return { lo: k * ln2.lo + r.lo, hi: k * ln2.hi + r.hi };
}
/** NACA Eq.1 uses -log transfer and native-gate fidelity plus 1/T2.
 * Convert declared rational parameter ranges into outward integer cost boxes;
 * these are model inputs, not new calibration data. */
export function boundNeutralAtomLogLoss(input: NeutralAtomLogLossBoundsRequest) {
  const r = structuredClone(input);
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !positive(r.costScale) ||
    !positive(r.seriesTerms) ||
    r.seriesTerms > 128 ||
    !positive(r.coherenceTimeTicks.lower) ||
    !positive(r.coherenceTimeTicks.upper) ||
    r.coherenceTimeTicks.lower > r.coherenceTimeTicks.upper
  )
    throw new RangeError('Invalid bounded log-loss calibration');
  const s = BigInt(r.costScale),
    ln2 = logSeries(1n, 3n, s, r.seriesTerms);
  const report = (v: Bounds) => ({ lowerUnits: v.lo.toString(), upperUnits: v.hi.toString() });
  function fidelity(x: ProbabilityInterval) {
    const [a, b] = probability(x.lower),
      [c, d] = probability(x.upper);
    if (a * d > c * b) throw new RangeError('Reversed fidelity interval');
    return report({
      lo: negativeLog(x.upper, s, r.seriesTerms, ln2).lo,
      hi: negativeLog(x.lower, s, r.seriesTerms, ln2).hi,
    });
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    costScale: r.costScale,
    transfer: fidelity(r.transferFidelity),
    cz: fidelity(r.czFidelity),
    ccz: fidelity(r.cczFidelity),
    atomTick: report({
      lo: s / BigInt(r.coherenceTimeTicks.upper),
      hi: ceil(s, BigInt(r.coherenceTimeTicks.lower)),
    }),
    scope: 'declared-rational-calibration-to-directed-log-loss-box' as const,
    hardwareCalibrationProved: false as const,
  };
}
