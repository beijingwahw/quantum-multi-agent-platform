import { createHash } from 'node:crypto';
import { groverQueryPlanDigest } from './grover-plan-identity.js';
import {
  rationalPiTrigIntervals,
  TRIG_INTERVAL_SCALE as S,
} from '../utils/rational-trig-interval.js';
/** Fixed ideal Grover-depth experiment, arXiv:2405.14697v3 Eq. 1–4.
 * Conservative simultaneous confidence set, not an implementation of ESPRIT
 * or a hardware/noise guarantee. */
export interface GroverAmplitudeConfidenceRequest {
  readonly contextId: string;
  readonly programDigest: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly records: ReadonlyArray<{
    readonly depth: number;
    readonly shots: number;
    readonly successes: number;
  }>;
  /** Union failure probability at most 2^-confidenceBits under the model. */
  readonly confidenceBits: number;
  readonly resolutionBits: number;
  readonly maxCellDepthEvaluations: number;
  readonly maxOracleQueries: number;
  readonly processors: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const sqrtFloor = (x: bigint) => {
  if (x < 2n) return x;
  let v = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const y = (v + x / v) >> 1n;
    if (y >= v) return v;
    v = y;
  }
};
const sqrtCeil = (x: bigint) => {
  const y = sqrtFloor(x);
  return y * y === x ? y : y + 1n;
};
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
interface Cell {
  index: bigint;
  level: number;
}
interface Interval {
  lower: bigint;
  upper: bigint;
}
function probabilityRange(l: bigint, u: bigint, d: bigint, depth: bigint): Interval {
  const f = 2n * depth + 1n,
    lo = f * l,
    hi = f * u;
  const a = rationalPiTrigIntervals(lo, d).cos,
    b = rationalPiTrigIntervals(hi, d).cos;
  let cmin = min(a.lower, b.lower),
    cmax = max(a.upper, b.upper);
  const first = ceil(lo, d),
    last = hi / d;
  if (first <= last) {
    if (first % 2n === 0n || last > first) cmax = S;
    if (first % 2n === 1n || last > first) cmin = -S;
  }
  return { lower: (S - cmax) / 2n, upper: ceil(S - cmin, 2n) };
}
export function certifyGroverAmplitudeConfidence(r: GroverAmplitudeConfidenceRequest) {
  const {
    contextId,
    programDigest,
    evidenceOrigin,
    records,
    confidenceBits,
    resolutionBits,
    maxCellDepthEvaluations,
    maxOracleQueries,
    processors,
  } = r;
  const pos = (x: number) => Number.isSafeInteger(x) && x > 0,
    nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof programDigest !== 'string' ||
    !programDigest.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(evidenceOrigin) ||
    !isArray(records) ||
    records.length < 1 ||
    records.length > 64 ||
    !pos(confidenceBits) ||
    confidenceBits > 64 ||
    !pos(resolutionBits) ||
    resolutionBits > 24 ||
    !pos(maxCellDepthEvaluations) ||
    maxCellDepthEvaluations > 200000 ||
    !nonneg(maxOracleQueries) ||
    !pos(processors) ||
    processors > 1024
  )
    throw new RangeError('Invalid bounded Grover experiment');
  const runs = Array.from(records, (x) => {
    const raw: unknown = x;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !nonneg(x.depth) ||
      !pos(x.shots) ||
      !nonneg(x.successes) ||
      x.successes > x.shots
    )
      throw new RangeError('Invalid Grover depth or counting record');
    return { depth: x.depth, shots: x.shots, successes: x.successes };
  }).sort((a, b) => a.depth - b.depth);
  if (new Set(runs.map((x) => x.depth)).size !== runs.length)
    throw new RangeError('Duplicate Grover depth setting');
  let queries = 0n,
    uCalls = 0n,
    shots = 0n,
    maxDepth = 0n;
  const L = BigInt(confidenceBits + Math.ceil(Math.log2(2 * runs.length)));
  const bands = runs.map((x) => {
    const d = BigInt(x.depth),
      n = BigInt(x.shots),
      k = BigInt(x.successes);
    shots += n;
    queries += max(1n, d) * n;
    uCalls += (2n * d + 1n) * n;
    maxDepth = max(maxDepth, d);
    // ln 2 < 7/10, so this outward dyadic radius gives the requested union bound.
    const radius = sqrtCeil(ceil(7n * L * S * S, 20n * n));
    return {
      depth: d,
      lower: max(0n, (k * S) / n - radius),
      upper: min(S, ceil(k * S, n) + radius),
    };
  });
  if (queries > BigInt(maxOracleQueries)) throw new RangeError('Grover query budget exceeded');
  const pending: Cell[] = [{ index: 0n, level: 0 }],
    kept: Cell[] = [];
  let evaluations = 0,
    pruned = 0,
    exhausted = false;
  while (pending.length > 0) {
    const c = pending.pop()!,
      den = 1n << BigInt(c.level);
    let incompatible = false;
    for (const band of bands) {
      if (evaluations === maxCellDepthEvaluations) {
        exhausted = true;
        break;
      }
      evaluations++;
      const model = probabilityRange(c.index, c.index + 1n, den, band.depth);
      if (model.upper < band.lower || model.lower > band.upper) {
        incompatible = true;
        break;
      }
    }
    if (incompatible) {
      pruned++;
      continue;
    }
    if (exhausted) {
      kept.push(c, ...pending);
      pending.length = 0;
      break;
    }
    if (c.level === resolutionBits) kept.push(c);
    else
      pending.push(
        { index: 2n * c.index + 1n, level: c.level + 1 },
        { index: 2n * c.index, level: c.level + 1 },
      );
  }
  const common = 1n << BigInt(resolutionBits);
  const raw = kept
    .map((c) => ({
      lower: c.index << BigInt(resolutionBits - c.level),
      upper: (c.index + 1n) << BigInt(resolutionBits - c.level),
    }))
    .sort((a, b) => (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0));
  const merged: Interval[] = [];
  for (const c of raw) {
    const p = merged.at(-1);
    if (p !== undefined && c.lower <= p.upper) p.upper = max(p.upper, c.upper);
    else merged.push({ ...c });
  }
  const intervals = merged.map((c) => {
    const prob = probabilityRange(c.lower, c.upper, common, 0n);
    return {
      twiceThetaOverPi: {
        lowerNumerator: c.lower.toString(),
        upperNumerator: c.upper.toString(),
        denominator: common.toString(),
      },
      successProbability: {
        lowerNumerator: prob.lower.toString(),
        upperNumerator: prob.upper.toString(),
        denominator: S.toString(),
      },
      amplitude: {
        lowerNumerator: sqrtFloor(prob.lower * S).toString(),
        upperNumerator: sqrtCeil(prob.upper * S).toString(),
        denominator: S.toString(),
      },
    };
  });
  return {
    planDigest: groverQueryPlanDigest(contextId, programDigest, runs),
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          programDigest,
          evidenceOrigin,
          runs,
          confidenceBits,
          resolutionBits,
        }),
      )
      .digest('hex'),
    status: exhausted
      ? ('budget-exceeded' as const)
      : intervals.length === 0
        ? ('inconsistent' as const)
        : ('complete' as const),
    intervals,
    cellDepthEvaluations: evaluations,
    prunedCells: pruned,
    confidenceFailureUpper: {
      numerator: '1',
      denominator: (1n << BigInt(confidenceBits)).toString(),
    },
    observationBands: bands.map((b) => ({
      depth: Number(b.depth),
      lowerNumerator: b.lower.toString(),
      upperNumerator: b.upper.toString(),
      denominator: S.toString(),
    })),
    resources: {
      shots: shots.toString(),
      paperQueryCount: queries.toString(),
      preparationAndInverseCalls: uCalls.toString(),
      maximumGroverDepth: maxDepth.toString(),
      parallelQueryLowerBound: max(max(1n, maxDepth), ceil(queries, BigInt(processors))).toString(),
      processors,
    },
  };
}
