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
import { invertExactBinomialLowerBracket } from './exact-binomial-confidence.js';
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
  // The complement of an unmarked failure is a marked failure.
  // Reflect its certified lower endpoint to obtain the upper headroom bracket.
  const bracket = invertExactBinomialLowerBracket(f, m, a, b, 65536, 1000000);
  if (bracket === null) throw new RangeError('Decoder exact confidence budget exceeded');
  const d = bracket.denominator,
    hi = d - bracket.lower,
    lo = d - bracket.adjacentUpper;
  return {
    scope,
    planDigest: r.planDigest,
    upper: serializeExactProbability(exactProbability(hi, d, 64)),
    informative: true,
    previousGridPoint: serializeExactProbability(exactProbability(lo, d, 64)),
    confidence: serializeExactProbability(exactProbability(a.q - a.p, a.q, 4096)),
  };
}
