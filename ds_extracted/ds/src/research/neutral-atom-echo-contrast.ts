import { createHash } from 'node:crypto';
interface EchoPhaseCounts {
  readonly phaseQuarterTurns: 0 | 1 | 2 | 3;
  readonly seriesId: string;
  readonly shots: number;
  readonly returned: number;
  readonly lost: number;
}
export interface NeutralAtomEchoContrastRequest {
  readonly contextId: string;
  readonly deviceId: string;
  readonly echoSequenceDigest: string;
  readonly motionPlanDigest: string;
  readonly echoTimeTicks: number;
  readonly tickUnit: string;
  readonly calibrationEpoch: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly assumption: 'declared-iid-within-phase-series';
  readonly confidenceFailureNumerator: number;
  readonly confidenceFailureDenominator: number;
  readonly minimumRetentionRatioNumerator: number;
  readonly minimumRetentionRatioDenominator: number;
  readonly moving: readonly EchoPhaseCounts[];
  readonly static: readonly EchoPhaseCounts[];
}
const S = 1000000000n;
const isArray = (v: unknown): boolean => Array.isArray(v);
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const good = (n: number) => Number.isSafeInteger(n) && n >= 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const abs = (a: bigint) => (a < 0n ? -a : a);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
function root(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x;
}
const up = (n: bigint) => {
  const x = root(n);
  return x * x === n ? x : x + 1n;
};
const out = (n: bigint) => ({ numerator: n.toString(), denominator: S.toString() });
/** Four orthogonal phase return contrasts at matched echo time, inspired by
 * arXiv:2612.17313v2 Fig.2c. All original shots retained, loss separately
 * bounded. A declared iid assumption is not an attestation of hardware data. */
export function evaluateNeutralAtomEchoContrast(input: NeutralAtomEchoContrastRequest) {
  const r = structuredClone(input);
  const assumption: unknown = r.assumption;
  if (
    ![
      r.contextId,
      r.deviceId,
      r.echoSequenceDigest,
      r.motionPlanDigest,
      r.tickUnit,
      r.calibrationEpoch,
    ].every(id) ||
    !good(r.echoTimeTicks) ||
    r.echoTimeTicks === 0 ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-within-phase-series' ||
    !good(r.confidenceFailureNumerator) ||
    !good(r.confidenceFailureDenominator) ||
    r.confidenceFailureNumerator === 0 ||
    r.confidenceFailureNumerator >= r.confidenceFailureDenominator ||
    !good(r.minimumRetentionRatioNumerator) ||
    !good(r.minimumRetentionRatioDenominator) ||
    r.minimumRetentionRatioDenominator === 0 ||
    !isArray(r.moving) ||
    !isArray(r.static) ||
    r.moving.length !== 4 ||
    r.static.length !== 4
  )
    throw new RangeError('Invalid matched echo contrast cohort');
  let k = 0n;
  while (
    32n * BigInt(r.confidenceFailureDenominator) >
    BigInt(r.confidenceFailureNumerator) * (1n << k)
  )
    k++;
  const seen = new Set<string>();
  function interval(count: number, shots: number) {
    const n = BigInt(shots),
      p = BigInt(count),
      eps = up(ceil(7n * k * S * S, 20n * n));
    return { lo: max(0n, (p * S) / n - eps), hi: min(S, ceil(p * S, n) + eps) };
  }
  function series(rows: readonly EchoPhaseCounts[]) {
    const ordered = [...rows].sort((a, b) => a.phaseQuarterTurns - b.phaseQuarterTurns);
    const probs = ordered.map((x, i) => {
      if (
        x.phaseQuarterTurns !== i ||
        !id(x.seriesId) ||
        seen.has(x.seriesId) ||
        !good(x.shots) ||
        x.shots === 0 ||
        !good(x.returned) ||
        !good(x.lost) ||
        BigInt(x.returned) + BigInt(x.lost) > BigInt(x.shots)
      )
        throw new RangeError('Invalid or duplicate echo phase counts');
      seen.add(x.seriesId);
      return { p: interval(x.returned, x.shots), loss: interval(x.lost, x.shots) };
    });
    const dx = { lo: probs[0]!.p.lo - probs[2]!.p.hi, hi: probs[0]!.p.hi - probs[2]!.p.lo },
      dy = { lo: probs[1]!.p.lo - probs[3]!.p.hi, hi: probs[1]!.p.hi - probs[3]!.p.lo };
    function bounds(x: { lo: bigint; hi: bigint }) {
      const low = x.lo <= 0n && x.hi >= 0n ? 0n : min(abs(x.lo), abs(x.hi)),
        high = max(abs(x.lo), abs(x.hi));
      return { low: low * low, high: high * high };
    }
    const x = bounds(dx),
      y = bounds(dy),
      lo = root(x.low + y.low),
      hi = up(x.high + y.high);
    return {
      lo,
      hi,
      report: {
        contrastInterval: { lower: out(lo), upper: out(hi) },
        phases: ordered.map((x, i) => ({
          phaseQuarterTurns: x.phaseQuarterTurns,
          seriesId: x.seriesId,
          shots: x.shots,
          returned: x.returned,
          lost: x.lost,
          returnInterval: { lower: out(probs[i]!.p.lo), upper: out(probs[i]!.p.hi) },
          lossInterval: { lower: out(probs[i]!.loss.lo), upper: out(probs[i]!.loss.hi) },
        })),
      },
    };
  }
  const m = series(r.moving),
    s = series(r.static);
  const ratio =
    s.lo === 0n ? null : { lower: out((m.lo * S) / s.hi), upper: out(ceil(m.hi * S, s.lo)) };
  const admitted =
    s.lo > 0n &&
    m.lo * BigInt(r.minimumRetentionRatioDenominator) >=
      s.hi * BigInt(r.minimumRetentionRatioNumerator);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    moving: m.report,
    static: s.report,
    ratio,
    admitted,
    simultaneousTailCount: 32,
    dyadicExponent: k.toString(),
    scope: 'unconditional-four-phase-return-contrast-at-matched-echo-time' as const,
    intrinsicCoherenceOrHardwareAdvantageProved: false as const,
  };
}
