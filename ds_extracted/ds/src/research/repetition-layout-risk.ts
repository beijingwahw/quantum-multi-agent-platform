import { createHash } from 'node:crypto';
import { verifyRepetitionLayout, type RepetitionLayoutModel } from './repetition-layout.js';
import {
  exactProbability,
  serializeExactProbability,
  xorExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { RepetitionNoiseProbability } from './repetition-measurement-overhead.js';
type P = ExactProbability;
const p = (v: RepetitionNoiseProbability, bits: number): P => {
  if (
    !Number.isSafeInteger(v.numerator) ||
    !Number.isSafeInteger(v.denominator) ||
    v.numerator < 0 ||
    v.denominator < 1 ||
    v.numerator > v.denominator ||
    v.denominator > 1_000_000_000_000
  )
    throw new RangeError('Invalid rational local bit-flip probability');
  return exactProbability(BigInt(v.numerator), BigInt(v.denominator), bits);
};
const frac = serializeExactProbability;
const gcd = (a: bigint, b: bigint) => {
  if (a < 0n) a = -a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const edge = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
function validateBits(bits: number) {
  if (!Number.isSafeInteger(bits) || bits < 64 || bits > 16384)
    throw new RangeError('Invalid rational layout risk budget');
}
function checkBits(n: bigint, bits: number) {
  if (n.toString(2).length > bits)
    throw new RangeError('Exact probability rational bit budget exceeded');
}
function parityPower(rate: P, count: number, bits: number) {
  let result = exactProbability(0n, 1n, bits),
    power = rate;
  while (count > 0) {
    if (count % 2 === 1) result = xorExactProbability(result, power, bits);
    count = Math.floor(count / 2);
    if (count > 0) power = xorExactProbability(power, power, bits);
  }
  return result;
}
function majority(probabilities: readonly P[], bits: number) {
  let den = 1n,
    weights = [1n];
  for (const v of probabilities) {
    const next = new Array<bigint>(weights.length + 1).fill(0n);
    for (const [i, w] of weights.entries()) {
      next[i] = next[i]! + w * (v.q - v.p);
      next[i + 1] = next[i + 1]! + w * v.p;
    }
    den *= v.q;
    checkBits(den, bits);
    weights = next;
  }
  return exactProbability(
    weights.slice((probabilities.length + 1) / 2).reduce((x, y) => x + y, 0n),
    den,
    bits,
  );
}
export type RepetitionLayoutRiskRequest =
  | { readonly kind: 'depolarizing-calibration-surrogate'; readonly maxRationalBits: number }
  | {
      readonly kind: 'declared-independent-bit-components';
      readonly layoutDigest: string;
      readonly evidenceId: string;
      readonly evidenceOrigin:
        'measured-bit-components' | 'simulated-bit-components' | 'synthetic-bit-components';
      readonly maxRationalBits: number;
      readonly dataReadout: ReadonlyArray<{
        readonly qubitId: string;
        readonly probability: RepetitionNoiseProbability;
      }>;
      readonly edgeDataFlip: ReadonlyArray<{
        readonly a: string;
        readonly b: string;
        readonly probability: RepetitionNoiseProbability;
      }>;
    };
/** arXiv:2612.36532v1 Eq. 20, generalized to declared data-bit component
 * rates per edge. Average CZ fidelity is not a sufficient statistic for the
 * relevant bit-flip rate; the depolarizing conversion is explicitly labeled.
 */
export function evaluateRepetitionLayoutRisk(
  model: RepetitionLayoutModel,
  path: readonly string[],
  request: RepetitionLayoutRiskRequest,
) {
  const layout = verifyRepetitionLayout(model, path),
    bits = request.maxRationalBits;
  validateBits(bits);
  const reads = new Map<string, P>(),
    gates = new Map<string, P>();
  const expected = new Set(path.slice(1).map((v, i) => edge(path[i]!, v)));
  let origin: string;
  const declaredKind: unknown = request.kind;
  if (
    declaredKind !== 'depolarizing-calibration-surrogate' &&
    declaredKind !== 'declared-independent-bit-components'
  )
    throw new RangeError('Unknown layout risk model');
  if (request.kind === 'depolarizing-calibration-surrogate') {
    origin = 'uniform-depolarizing-calibration-surrogate';
    for (const q of model.qubits)
      if (layout.dataQubits.includes(q.id))
        reads.set(q.id, p({ numerator: q.readoutErrorPpm, denominator: 1_000_000 }, bits));
    for (const e of model.couplers) {
      const key = edge(e.a, e.b);
      if (expected.has(key)) {
        if (e.czErrorPpm > 800_000)
          throw new RangeError('Calibration depolarizing surrogate exceeds probability domain');
        gates.set(key, p({ numerator: 2 * e.czErrorPpm, denominator: 3_000_000 }, bits));
      }
    }
  } else {
    if (
      request.layoutDigest !== layout.layoutDigest ||
      typeof request.evidenceId !== 'string' ||
      !request.evidenceId.trim() ||
      request.dataReadout.length !== layout.dataQubits.length ||
      request.edgeDataFlip.length !== path.length - 1
    )
      throw new RangeError('Mismatched bit-component evidence');
    const declaredOrigin: unknown = request.evidenceOrigin;
    if (
      declaredOrigin !== 'measured-bit-components' &&
      declaredOrigin !== 'simulated-bit-components' &&
      declaredOrigin !== 'synthetic-bit-components'
    )
      throw new RangeError('Unknown bit-component evidence origin');
    origin = 'declared-independent-' + declaredOrigin;
    for (const row of request.dataReadout) {
      if (!layout.dataQubits.includes(row.qubitId) || reads.has(row.qubitId))
        throw new RangeError('Invalid duplicate data readout evidence');
      reads.set(row.qubitId, p(row.probability, bits));
    }
    for (const row of request.edgeDataFlip) {
      const key = edge(row.a, row.b);
      if (gates.has(key) || !expected.has(key))
        throw new RangeError('Invalid duplicate edge bit evidence');
      gates.set(key, p(row.probability, bits));
    }
  }
  const terminal: P[] = [];
  for (let i = 0; i < path.length; i += 2) {
    let rate = reads.get(path[i]!)!;
    if (i > 0)
      rate = xorExactProbability(
        rate,
        parityPower(gates.get(edge(path[i - 1]!, path[i]!))!, model.rounds, bits),
        bits,
      );
    if (i + 1 < path.length)
      rate = xorExactProbability(
        rate,
        parityPower(gates.get(edge(path[i]!, path[i + 1]!))!, model.rounds, bits),
        bits,
      );
    terminal.push(rate);
  }
  return {
    layoutDigest: layout.layoutDigest,
    evidenceDigest: createHash('sha256')
      .update(
        JSON.stringify({
          layoutDigest: layout.layoutDigest,
          origin,
          evidenceId:
            request.kind === 'declared-independent-bit-components' ? request.evidenceId : null,
          reads: [...reads.entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([id, v]) => [id, frac(v)]),
          gates: [...gates.entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([id, v]) => [id, frac(v)]),
        }),
      )
      .digest('hex'),
    origin,
    dataQubitOrder: layout.dataQubits,
    terminalBitFlipRates: terminal.map(frac),
    majorityRisk: frac(majority(terminal, bits)),
    scope: 'declared-independent-terminal-bitflip-model-not-hardware-ler' as const,
  };
}
export interface RepetitionTerminalHistogram {
  readonly layoutDigest: string;
  readonly contextId: string;
  readonly logicalInput: 0 | 1;
  readonly counts: ReadonlyArray<{ readonly word: string; readonly count: number }>;
  readonly maxRationalBits: number;
}
/** Compare empirical joint majority errors with the product model fitted
 * from the SAME shot marginals. Descriptive diagnostic only, not a
 * confidence test or an independent validation sample. */
export function diagnoseRepetitionTerminalDependence(
  model: RepetitionLayoutModel,
  path: readonly string[],
  h: RepetitionTerminalHistogram,
) {
  const layout = verifyRepetitionLayout(model, path),
    d = layout.dataQubits.length,
    bits = h.maxRationalBits;
  validateBits(bits);
  const logicalInput: unknown = h.logicalInput;
  if (
    h.layoutDigest !== layout.layoutDigest ||
    typeof h.contextId !== 'string' ||
    !h.contextId.trim() ||
    (logicalInput !== 0 && logicalInput !== 1) ||
    h.counts.length < 1 ||
    h.counts.length > 65536
  )
    throw new RangeError('Invalid terminal shot context');
  let total = 0n,
    failed = 0n;
  const marginal = new Array<bigint>(d).fill(0n),
    seen = new Set<string>();
  for (const row of h.counts) {
    if (
      typeof row.word !== 'string' ||
      row.word.length !== d ||
      !/^[01]+$/.test(row.word) ||
      seen.has(row.word) ||
      !Number.isSafeInteger(row.count) ||
      row.count <= 0
    )
      throw new RangeError('Invalid terminal histogram word or count');
    seen.add(row.word);
    const count = BigInt(row.count);
    total += count;
    let weight = 0;
    for (let i = 0; i < d; i++)
      if (Number(row.word[i]) !== h.logicalInput) {
        weight++;
        marginal[i] = marginal[i]! + count;
      }
    if (weight > d / 2) failed += count;
  }
  const empirical = exactProbability(failed, total, bits),
    rates = marginal.map((x) => exactProbability(x, total, bits)),
    independent = majority(rates, bits);
  const n = empirical.p * independent.q - independent.p * empirical.q,
    den = empirical.q * independent.q,
    g = gcd(n, den);
  return {
    layoutDigest: layout.layoutDigest,
    contextId: h.contextId,
    histogramDigest: createHash('sha256')
      .update(
        JSON.stringify({
          layoutDigest: layout.layoutDigest,
          contextId: h.contextId,
          logicalInput: h.logicalInput,
          counts: [...h.counts]
            .sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0))
            .map((v) => [v.word, v.count]),
        }),
      )
      .digest('hex'),
    dataQubitOrder: layout.dataQubits,
    totalShots: total.toString(),
    logicalErrorShots: failed.toString(),
    terminalBitFlipRates: rates.map(frac),
    empiricalMajorityRisk: frac(empirical),
    sameSampleProductRisk: frac(independent),
    empiricalMinusProduct: { numerator: (n / g).toString(), denominator: (den / g).toString() },
    scope: 'descriptive-same-sample-dependence-diagnostic-not-significance-test' as const,
  };
}
export interface RepetitionHistogramBatch {
  readonly batchId: string;
  readonly startEpochMs: number;
  readonly endEpochMs: number;
  readonly histogram: RepetitionTerminalHistogram;
}
export interface RepetitionDependenceTest {
  readonly fit: RepetitionHistogramBatch;
  readonly test: RepetitionHistogramBatch;
  readonly evidenceOrigin: 'measured-counts' | 'simulated-counts' | 'synthetic-counts';
  readonly samplingAssumption: 'declared-iid-stationary-shots-across-disjoint-batches';
  readonly failureProbability: RepetitionNoiseProbability;
  readonly maxRationalBits: number;
}
const ROOT_SCALE = 1_000_000_000n;
function ceilSqrt(n: bigint) {
  if (n < 0n) throw new RangeError('Cannot bound negative square root');
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
function compareP(a: P, b: P) {
  return a.p * b.q - b.p * a.q;
}
function readFraction(x: { numerator: string; denominator: string }, bits: number) {
  return exactProbability(BigInt(x.numerator), BigInt(x.denominator), bits);
}
/** Held-out test of the independent terminal-bit model. Under declared iid
 * shots and stationary marginals across non-overlapping fit/test batches,
 * use a simultaneous Hoeffding family bound for d fit marginals plus one
 * held-out majority. k satisfies 2(d+1)/2^k <= alpha. Since ln2<7/10,
 * epsilon²>=7k/(20N) ensures 2exp(-2N epsilon²)<=2/2^k.
 * All radii and probability products are directed rational arithmetic;
 * no normal approximation, floating confidence cutoff or same-sample
 * significance claim. Union bound does not assume independent within-shot
 * bits under the alternative. Disjoint bands refute the null conditionally.
 */
export function testRepetitionTerminalIndependence(
  model: RepetitionLayoutModel,
  path: readonly string[],
  r: RepetitionDependenceTest,
) {
  const bits = r.maxRationalBits;
  validateBits(bits);
  const f = r.fit,
    t = r.test;
  const assumption: unknown = r.samplingAssumption,
    origin: unknown = r.evidenceOrigin;
  const validBatch = (b: RepetitionHistogramBatch) =>
    typeof b.batchId === 'string' &&
    b.batchId.trim() &&
    Number.isSafeInteger(b.startEpochMs) &&
    Number.isSafeInteger(b.endEpochMs) &&
    b.startEpochMs >= 0 &&
    b.startEpochMs <= b.endEpochMs;
  if (
    !validBatch(f) ||
    !validBatch(t) ||
    f.batchId === t.batchId ||
    f.endEpochMs >= t.startEpochMs ||
    f.histogram.contextId !== t.histogram.contextId ||
    f.histogram.logicalInput !== t.histogram.logicalInput ||
    assumption !== 'declared-iid-stationary-shots-across-disjoint-batches' ||
    (origin !== 'measured-counts' && origin !== 'simulated-counts' && origin !== 'synthetic-counts')
  )
    throw new RangeError('Unmatched or overlapping held-out shot batches');
  const alpha = p(r.failureProbability, bits);
  if (alpha.p === 0n || alpha.p === alpha.q)
    throw new RangeError('Failure probability must be strictly between zero and one');
  const fit = diagnoseRepetitionTerminalDependence(model, path, f.histogram),
    test = diagnoseRepetitionTerminalDependence(model, path, t.histogram),
    d = fit.dataQubitOrder.length;
  const family = BigInt(d + 1);
  let k = 0;
  while (2n * family * alpha.q > alpha.p * (1n << BigInt(k))) k++;
  const failureUpper = exactProbability(2n * family, 1n << BigInt(k), bits);
  function radius(n: bigint) {
    const num = 7n * BigInt(k) * ROOT_SCALE * ROOT_SCALE,
      den = 20n * n;
    const raw = ceilSqrt((num + den - 1n) / den);
    return exactProbability(raw > ROOT_SCALE ? ROOT_SCALE : raw, ROOT_SCALE, bits);
  }
  const fitRadius = radius(BigInt(fit.totalShots)),
    testRadius = radius(BigInt(test.totalShots));
  function bracket(q: P, e: P): [P, P] {
    const den = q.q * e.q,
      lo = q.p * e.q - e.p * q.q,
      hi = q.p * e.q + e.p * q.q;
    return [
      exactProbability(lo < 0n ? 0n : lo, den, bits),
      exactProbability(hi > den ? den : hi, den, bits),
    ];
  }
  const marginals = fit.terminalBitFlipRates.map((v) => bracket(readFraction(v, bits), fitRadius));
  const independent: [P, P] = [
    majority(
      marginals.map((x) => x[0]),
      bits,
    ),
    majority(
      marginals.map((x) => x[1]),
      bits,
    ),
  ];
  const heldout = bracket(readFraction(test.empiricalMajorityRisk, bits), testRadius);
  const status =
    compareP(heldout[0], independent[1]) > 0n
      ? 'refuted-excess-joint-risk'
      : compareP(independent[0], heldout[1]) > 0n
        ? 'refuted-lower-joint-risk'
        : 'inconclusive';
  return {
    evidenceDigest: createHash('sha256')
      .update(
        JSON.stringify({
          layoutDigest: fit.layoutDigest,
          fit: [f.batchId, f.startEpochMs, f.endEpochMs, fit.histogramDigest],
          test: [t.batchId, t.startEpochMs, t.endEpochMs, test.histogramDigest],
          origin,
          assumption,
          failureProbability: frac(alpha),
        }),
      )
      .digest('hex'),
    layoutDigest: fit.layoutDigest,
    fitHistogramDigest: fit.histogramDigest,
    testHistogramDigest: test.histogramDigest,
    fitBatchId: f.batchId,
    testBatchId: t.batchId,
    evidenceOrigin: origin,
    samplingAssumption: assumption,
    fitShots: fit.totalShots,
    testShots: test.totalShots,
    confidenceFailureUpper: frac(failureUpper),
    fitRadius: frac(fitRadius),
    testRadius: frac(testRadius),
    simultaneousFitMarginals: marginals.map(([lo, hi]) => ({ lower: frac(lo), upper: frac(hi) })),
    independentMajorityBand: { lower: frac(independent[0]), upper: frac(independent[1]) },
    heldoutMajorityBand: { lower: frac(heldout[0]), upper: frac(heldout[1]) },
    status,
    scope:
      'conditional-heldout-independence-refutation-not-proof-of-stationarity-or-independence' as const,
  };
}
