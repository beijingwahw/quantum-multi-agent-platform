/** Fixed-shot binary-logical QEDO headroom confidence bound.
 * Under a frozen syndrome-only search and IID simulated faults with
 * independent conservative marks, unmarked failures conditional on the
 * observed failure count are binomial (arXiv:2612.45429v1 Eq. 4).
 * Invert the exact binomial CDF on a dyadic grid with outward rounding. */
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface DecoderAuditCounts {
  readonly planDigest: string;
  readonly samplingModel: 'fixed-iid-simulated-faults-frozen-plan';
  readonly attemptedShots: number;
  readonly failures: number;
  readonly markedFailures: number;
  readonly alpha: Fraction;
  readonly gridBits: number;
}
function atMostCount(n: number, k: number, p: bigint, d: bigint): bigint {
  if (k === n) return d ** BigInt(n);
  if (p === d) return 0n;
  const q = d - p;
  let term = q ** BigInt(n),
    sum = term;
  for (let j = 0; j < k; j++) {
    term = (term * BigInt(n - j) * p) / (BigInt(j + 1) * q);
    sum += term;
  }
  return sum;
}
export function boundDecoderAuditHeadroom(r: DecoderAuditCounts) {
  const { attemptedShots: n, failures: f, markedFailures: m, gridBits: b } = r;
  const model: unknown = r.samplingModel;
  if (
    model !== 'fixed-iid-simulated-faults-frozen-plan' ||
    typeof r.planDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.planDigest) ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(f) ||
    f < 0 ||
    f > n ||
    f > 1024 ||
    !Number.isSafeInteger(m) ||
    m < 0 ||
    m > f ||
    !Number.isSafeInteger(b) ||
    b < 8 ||
    b > 48
  )
    throw new RangeError('Invalid fixed-shot audit counts or bounded work domain');
  const a = parseExactProbabilityFraction(r.alpha.numerator, r.alpha.denominator, 4096);
  if (a.p === 0n || a.p === a.q)
    throw new RangeError('Audit alpha must be strictly between zero and one');
  const u = f - m;
  const scope = 'declared-iid-simulated-faults-conditional-headroom' as const;
  if (f === 0 || u === f)
    return {
      scope,
      planDigest: r.planDigest,
      upper: serializeExactProbability({ p: 1n, q: 1n }),
      informative: false,
    };
  const d = 1n << BigInt(b),
    all = d ** BigInt(f);
  const rejects = (p: bigint) => atMostCount(f, u, p, d) * a.q <= all * a.p;
  let lo = 0n,
    hi = d;
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    if (rejects(mid)) hi = mid;
    else lo = mid;
  }
  // Reject at hi and not at the adjacent lower grid point, so hi is an
  // outward enclosure of the exact one-sided Clopper–Pearson endpoint.
  if (!rejects(hi) || rejects(lo)) throw new Error('Binomial audit bracket inconsistent');
  return {
    scope,
    planDigest: r.planDigest,
    upper: serializeExactProbability(exactProbability(hi, d, 64)),
    informative: true,
    previousGridPoint: serializeExactProbability(exactProbability(lo, d, 64)),
    confidence: serializeExactProbability(exactProbability(a.q - a.p, a.q, 4096)),
  };
}
