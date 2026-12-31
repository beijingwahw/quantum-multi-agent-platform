import { oddParity } from './binary-linear.js';
import { createHash } from 'node:crypto';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
/** Exact ideal-state overlap in a binary-span compressed state space
 * (up to floating arithmetic), implementing the alternating subspaces
 * of arXiv:2612.20056v2 Proposition 5 and the r=1 metric in Eq. 4.
 * The mean iid overlap floor is not a per-pair lower bound. */
export interface HypergraphPhaseEdge {
  readonly support: readonly number[];
  /** For singletons/pairs this must be 1; triples may use signed real coefficients. */
  readonly coefficient: number;
}
export interface HypergraphKernelRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly edges: readonly HypergraphPhaseEdge[];
  readonly left: readonly number[];
  readonly right: readonly number[];
  readonly bandwidth: number;
  readonly repetitions: number;
  readonly maxRank: number;
  readonly maxWork: number;
  /** Also differentiate the compressed encoder at beta=0 (any repetition count). */
  readonly includeLeadingMetric?: boolean;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const parity = (mask: number) => {
  let x = mask,
    odd = 0;
  while (x) {
    x &= x - 1;
    odd ^= 1;
  }
  return odd;
};
export function evaluateHypergraphKernel(r: HypergraphKernelRequest) {
  const {
    contextId,
    qubits: n,
    edges,
    left,
    right,
    bandwidth: beta,
    repetitions,
    maxRank,
    maxWork,
    includeLeadingMetric = false,
  } = r;
  const input = (x: readonly number[]) =>
    isArray(x) &&
    x.length === n &&
    Array.from(x).every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    !input(left) ||
    !input(right) ||
    !Number.isFinite(beta) ||
    beta < 0 ||
    beta > 64 ||
    !Number.isSafeInteger(repetitions) ||
    repetitions < 1 ||
    repetitions > 8 ||
    !isArray(edges) ||
    edges.length > 4096 ||
    !Number.isSafeInteger(maxRank) ||
    maxRank < 0 ||
    maxRank > 20 ||
    typeof includeLeadingMetric !== 'boolean' ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 50_000_000
  )
    throw new RangeError('Invalid bounded hypergraph kernel model');
  const seen = new Set<bigint>();
  const terms = edges
    .map((e) => {
      if (
        !isArray(e.support) ||
        e.support.length < 1 ||
        e.support.length > 3 ||
        new Set(e.support).size !== e.support.length ||
        !Array.from(e.support).every((q) => Number.isSafeInteger(q) && q >= 0 && q < n) ||
        !Number.isFinite(e.coefficient) ||
        Math.abs(e.coefficient) > 16 ||
        (e.support.length !== 3 && e.coefficient !== 1)
      )
        throw new RangeError('Invalid hypergraph support or phase coefficient');
      const support = [...e.support].sort((a, b) => a - b),
        mask = support.reduce((m, q) => m | (1n << BigInt(q)), 0n);
      if (seen.has(mask)) throw new RangeError('Duplicate hypergraph phase support');
      seen.add(mask);
      return { support, mask, coefficient: e.coefficient };
    })
    .filter((e) => e.coefficient !== 0)
    .sort((a, b) => (a.mask < b.mask ? -1 : a.mask > b.mask ? 1 : 0));
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        n,
        terms.map((e) => [e.support, e.coefficient]),
        beta,
        repetitions,
        left,
        right,
      ]),
    )
    .digest('hex');
  const rows: bigint[] = [],
    pivots = new Map<number, { vector: bigint; coordinate: bigint }>();
  const encoded = terms.map((e) => {
    let value = e.mask,
      coordinate = 0n;
    while (value !== 0n) {
      const bit = value.toString(2).length - 1,
        p = pivots.get(bit);
      if (p === undefined) {
        const newBit = 1n << BigInt(rows.length);
        rows.push(value);
        pivots.set(bit, { vector: value, coordinate: newBit });
        coordinate ^= newBit;
        break;
      }
      value ^= p.vector;
      coordinate ^= p.coordinate;
    }
    let recovered = 0n;
    for (let i = 0; i < rows.length; i++)
      if ((coordinate & (1n << BigInt(i))) !== 0n) recovered ^= rows[i]!;
    if (recovered !== e.mask) throw new Error('Binary hyperedge coordinate replay failed');
    return { ...e, coordinate };
  });
  const rank = rows.length,
    dimension = 1n << BigInt(rank);
  const metric = terms.reduce(
    (s, e) => {
      const k = e.support.length,
        w = k === 1 ? 1 : e.coefficient ** 2 * Math.PI ** (2 * (k - 1));
      const u = e.support.reduce((a, q) => a + left[q]! - right[q]!, 0);
      return { trace: s.trace + k * w, quadratic: s.quadratic + w * u * u };
    },
    { trace: 0, quadratic: 0 },
  );
  const base = {
    contextDigest: digest,
    rank,
    compressedDimension: dimension.toString(),
    meanIidKernelFloor: { numerator: '1', denominator: dimension.toString() },
    r1LeadingMetricTrace: metric.trace,
    r1LeadingMetricQuadratic: metric.quadratic,
    r1StationarySurrogate: repetitions === 1 ? Math.exp(-beta * beta * metric.quadratic) : null,
    scope: 'ideal-binary-span-compressed-fidelity' as const,
  };
  if (rank > maxRank)
    return {
      ...base,
      status: 'rank-budget-exceeded' as const,
      fidelity: null,
      leadingMetricQuadratic: null,
      leadingMetricSurrogate: null,
      work: 0,
    };
  const d = Number(dimension),
    planned =
      2 * repetitions * d * (rank / 2 + encoded.length + 1) +
      d +
      (includeLeadingMetric ? repetitions * d * (rank + 2 * encoded.length + 2) + d : 0);
  // Count butterflies, phase contributions, amplitude multiplications and
  // final inner products. GF(2) preprocessing is separately bounded by terms/n.
  if (!Number.isSafeInteger(planned) || planned > maxWork)
    return {
      ...base,
      status: 'work-budget-exceeded' as const,
      fidelity: null,
      leadingMetricQuadratic: null,
      leadingMetricSurrogate: null,
      work: 0,
    };
  const operations = encoded.map((e) => {
    let evenMask = 0;
    for (let j = 0; j < rank; j++) if (oddParity(e.mask & rows[j]!)) evenMask |= 1 << j;
    return { ...e, oddMask: Number(e.coordinate), evenMask };
  });
  function hadamard(a: Float64Array, b: Float64Array) {
    for (let stride = 1; stride < d; stride *= 2)
      for (let base = 0; base < d; base += 2 * stride)
        for (let j = base; j < base + stride; j++) {
          const k = j + stride,
            ar = a[j]!,
            ai = b[j]!,
            br = a[k]!,
            bi = b[k]!;
          a[j] = (ar + br) * Math.SQRT1_2;
          b[j] = (ai + bi) * Math.SQRT1_2;
          a[k] = (ar - br) * Math.SQRT1_2;
          b[k] = (ai - bi) * Math.SQRT1_2;
        }
  }
  function state(x: readonly number[]) {
    const a = new Float64Array(d),
      b = new Float64Array(d);
    a[0] = 1;
    const theta = operations.map((e) =>
      e.support.length === 1
        ? beta * x[e.support[0]!]!
        : e.support.reduce((v, q) => v * (Math.PI - beta * x[q]!), e.coefficient),
    );
    for (let layer = 1; layer <= repetitions; layer++) {
      // Odd states use a coset-sign coordinate, even states use basis
      // coefficients in B. The restricted Hadamard is the normalized
      // Walsh transform between these two dual bases.
      hadamard(a, b);
      for (let w = 0; w < d; w++) {
        let phi = 0;
        for (let i = 0; i < operations.length; i++) {
          const e = operations[i]!,
            m = layer % 2 === 1 ? e.oddMask : e.evenMask;
          phi += parity(w & m) === 0 ? theta[i]! : -theta[i]!;
        }
        const c = Math.cos(phi),
          s = Math.sin(phi),
          ar = a[w]!,
          ai = b[w]!;
        a[w] = ar * c - ai * s;
        b[w] = ar * s + ai * c;
      }
    }
    return { a, b };
  }
  const x = state(left),
    y = state(right);
  let re = 0,
    im = 0,
    nx = 0,
    ny = 0;
  for (let q = 0; q < d; q++) {
    re += x.a[q]! * y.a[q]! + x.b[q]! * y.b[q]!;
    im += x.b[q]! * y.a[q]! - x.a[q]! * y.b[q]!;
    nx += x.a[q]! ** 2 + x.b[q]! ** 2;
    ny += y.a[q]! ** 2 + y.b[q]! ** 2;
  }
  const fidelity = re * re + im * im;
  if (
    ![fidelity, nx, ny].every(Number.isFinite) ||
    Math.abs(nx - 1) > 1e-8 ||
    Math.abs(ny - 1) > 1e-8 ||
    fidelity > 1 + 1e-8
  )
    throw new Error('Compressed ideal-state kernel normalization failed');
  let quadratic: number | null = null;
  if (includeLeadingMetric) {
    const a = new Float64Array(d),
      b = new Float64Array(d),
      da = new Float64Array(d),
      db = new Float64Array(d);
    a[0] = 1;
    const theta = operations.map((e) =>
      e.support.length === 1 ? 0 : e.coefficient * Math.PI ** e.support.length,
    );
    const tangent = operations.map((e) => {
      const u = e.support.reduce((v, q) => v + left[q]! - right[q]!, 0);
      return e.support.length === 1 ? u : -e.coefficient * Math.PI ** (e.support.length - 1) * u;
    });
    for (let layer = 1; layer <= repetitions; layer++) {
      hadamard(a, b);
      hadamard(da, db);
      for (let w = 0; w < d; w++) {
        let phase = 0,
          derivative = 0;
        for (let j = 0; j < operations.length; j++) {
          const e = operations[j]!,
            mask = layer % 2 === 1 ? e.oddMask : e.evenMask,
            sgn = parity(w & mask) === 0 ? 1 : -1;
          phase += sgn * theta[j]!;
          derivative += sgn * tangent[j]!;
        }
        const c = Math.cos(phase),
          s = Math.sin(phase),
          ar = a[w]!,
          ai = b[w]!,
          dr = da[w]! - derivative * ai,
          di = db[w]! + derivative * ar;
        a[w] = c * ar - s * ai;
        b[w] = s * ar + c * ai;
        da[w] = c * dr - s * di;
        db[w] = s * dr + c * di;
      }
    }
    let norm = 0,
      pr = 0,
      pi = 0;
    for (let w = 0; w < d; w++) {
      norm += da[w]! ** 2 + db[w]! ** 2;
      pr += a[w]! * da[w]! + b[w]! * db[w]!;
      pi += a[w]! * db[w]! - b[w]! * da[w]!;
    }
    const raw = norm - pr * pr - pi * pi;
    if (!Number.isFinite(raw) || raw < -1e-9 * Math.max(1, norm))
      throw new Error('Invalid compressed tangent metric');
    quadratic = Math.max(0, raw);
  }
  return {
    ...base,
    status: 'evaluated' as const,
    fidelity: Math.min(1, Math.max(0, fidelity)),
    leadingMetricQuadratic: quadratic,
    leadingMetricSurrogate: quadratic === null ? null : Math.exp(-beta * beta * quadratic),
    work: planned,
    normalizationError: Math.max(Math.abs(nx - 1), Math.abs(ny - 1)),
  };
}

/** Label-free, first-order-in-bandwidth fit of the r=1 stationary surrogate
 * from a frozen empirical input distribution. Not a finite-bandwidth
 * concentration-window guarantee or a held-out accuracy estimate. */
export interface HypergraphBandwidthFitRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly edges: readonly HypergraphPhaseEdge[];
  readonly training: ReadonlyArray<{ readonly id: string; readonly values: readonly number[] }>;
  readonly targetMeanLoss: number;
  readonly maxWork: number;
}
export function fitHypergraphBandwidthReference(r: HypergraphBandwidthFitRequest) {
  const { contextId, qubits, edges, training, targetMeanLoss, maxWork } = r;
  if (
    !Number.isSafeInteger(qubits) ||
    qubits < 1 ||
    qubits > 256 ||
    !isArray(training) ||
    training.length < 2 ||
    training.length > 4096 ||
    !Number.isFinite(targetMeanLoss) ||
    targetMeanLoss <= 0 ||
    targetMeanLoss > 0.1 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 50_000_000
  )
    throw new RangeError('Invalid bounded hypergraph bandwidth fit');
  const ids = new Set<string>();
  for (const row of training) {
    if (
      typeof row.id !== 'string' ||
      !row.id.trim() ||
      ids.has(row.id) ||
      !isArray(row.values) ||
      row.values.length !== qubits ||
      !Array.from(row.values).every((x) => Number.isFinite(x) && x >= 0 && x <= 1)
    )
      throw new RangeError('Invalid or duplicate frozen training vector');
    ids.add(row.id);
  }
  // Reuse the exact hyperedge and context validation, even if rank is large.
  const probe = evaluateHypergraphKernel({
    contextId,
    qubits,
    edges,
    left: Array<number>(qubits).fill(0),
    right: Array<number>(qubits).fill(0),
    bandwidth: 0,
    repetitions: 1,
    maxRank: 0,
    maxWork: 1,
  });
  const canonical = [...training].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const work = canonical.length * edges.length;
  const fitDigest = createHash('sha256')
    .update(
      JSON.stringify([probe.contextDigest, targetMeanLoss, canonical.map((t) => [t.id, t.values])]),
    )
    .digest('hex');
  const scope = 'frozen-empirical-r1-small-bandwidth-metric' as const;
  if (work > maxWork)
    return {
      status: 'work-budget-exceeded' as const,
      fitDigest,
      scope,
      traceMetricCovariance: null,
      logTraceMetricCovariance: null,
      bandwidth: null,
      logBandwidth: null,
      work: 0,
    };
  let trace = 0;
  const logTerms: number[] = [];
  const count = BigInt(canonical.length),
    unitDenominator = (count * count) << 1074n;
  const logBigInt = (v: bigint) => {
    const shift = Math.max(0, v.toString(2).length - 53);
    return Math.log(Number(v >> BigInt(shift))) + shift * Math.LN2;
  };
  const canonicalEdges = edges
    .map((e) => ({ ...e, support: [...e.support].sort((a, b) => a - b) }))
    .sort((a, b) => {
      const x = a.support.join(','),
        y = b.support.join(',');
      return x < y ? -1 : x > y ? 1 : 0;
    });
  for (const e of canonicalEdges) {
    if (e.coefficient === 0) continue;
    // The empirical variance numerator N*sum(s²)-sum(s)² is exact
    // in binary64 units. Unlike Welford alone this distinguishes genuinely
    // flat metrics from tiny nonzero differences lost in coordinate sums.
    let sum = 0n,
      squares = 0n;
    for (const row of canonical) {
      const x = e.support.reduce((v, q) => v + exactBinary64Units(row.values[q]!), 0n);
      sum += x;
      squares += x * x;
    }
    const numerator = count * squares - sum * sum;
    if (numerator < 0n) throw new Error('Exact empirical variance invariant');
    if (numerator === 0n) continue;
    const variance = roundExactBinary64Units(numerator, unitDenominator);
    if (variance === null) throw new Error('Empirical variance outside finite domain');
    const logWeight =
      e.support.length === 1
        ? 0
        : 2 * Math.log(Math.abs(e.coefficient)) + 2 * (e.support.length - 1) * Math.log(Math.PI);
    const logVariance = logBigInt(numerator) - 2 * Math.log(canonical.length) - 2148 * Math.LN2;
    logTerms.push(logWeight + logVariance);
    const w =
      e.support.length === 1 ? 1 : e.coefficient ** 2 * Math.PI ** (2 * (e.support.length - 1));
    trace += w * variance;
  }
  if (!Number.isFinite(trace) || trace < 0)
    throw new Error('Invalid empirical hypergraph metric covariance');
  if (logTerms.length === 0)
    return {
      status: 'flat-leading-metric' as const,
      fitDigest,
      scope,
      traceMetricCovariance: 0,
      logTraceMetricCovariance: null,
      bandwidth: null,
      logBandwidth: null,
      work,
    };
  const largest = Math.max(...logTerms);
  const logTrace =
    trace >= 2 ** -1022
      ? Math.log(trace)
      : largest + Math.log(logTerms.reduce((total, v) => total + Math.exp(v - largest), 0));
  const represented = trace >= 2 ** -1022 ? trace : Math.exp(logTrace);
  const logBandwidth = (Math.log(targetMeanLoss) - Math.LN2 - logTrace) / 2;
  // The exact leading metric is a reference, not permission to evaluate
  // a feature-map bandwidth outside the bounded supported domain.
  const bandwidth = Math.exp(logBandwidth);
  const outside = logBandwidth > Math.log(64);
  if (
    !Number.isFinite(logTrace) ||
    !Number.isFinite(logBandwidth) ||
    (!outside && (!Number.isFinite(bandwidth) || bandwidth <= 0))
  )
    throw new Error('Invalid log-domain hypergraph bandwidth');
  return {
    status: outside ? ('outside-evaluator-bandwidth-domain' as const) : ('estimated' as const),
    fitDigest,
    scope,
    traceMetricCovariance: represented === 0 ? null : represented,
    logTraceMetricCovariance: logTrace,
    bandwidth: outside ? null : bandwidth,
    logBandwidth,
    work,
  };
}
