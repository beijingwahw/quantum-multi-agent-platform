import { createHash } from 'node:crypto';

export type GaussianIntegerEntry = readonly [number, number];
export interface RecordKrausOperator {
  readonly id: string;
  readonly branchId: string;
  /** Row-major Gaussian integers, divided by sqrt(channel.denominator). */
  readonly matrix: ReadonlyArray<readonly GaussianIntegerEntry[]>;
}
export interface RecordChannel {
  readonly id: string;
  readonly denominator: number;
  readonly kraus: readonly RecordKrausOperator[];
}
export interface QuantumRecordModel {
  readonly recordId: string;
  readonly dimension: number;
  /** Fixed operational computational-basis projector, not a covariantly relabeled one. */
  readonly recordBasis: readonly number[];
  readonly pureState: readonly GaussianIntegerEntry[];
}
export interface ExactRecordFraction {
  readonly numerator: string;
  readonly denominator: string;
}
type C = readonly [bigint, bigint];
type M = C[][];
type Density = { matrix: M; den: bigint };
const Z: C = [0n, 0n];
const isArray = (v: unknown): boolean => Array.isArray(v);
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const hasLength = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n;
const id = (x: unknown): x is string =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
const validInt = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const conj = (a: C): C => [a[0], -a[1]];
const abs2 = (a: C) => a[0] * a[0] + a[1] * a[1];
const zero = (a: C) => a[0] === 0n && a[1] === 0n;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const matrix = (d: number): M => Array.from({ length: d }, () => new Array<C>(d).fill(Z));
function parseEntry(v: GaussianIntegerEntry): C {
  if (!hasLength(v, 2) || Array.from(v).some((x) => !validInt(x, -1_000_000, 1_000_000)))
    throw new RangeError('Invalid bounded Gaussian integer');
  return [BigInt(v[0]), BigInt(v[1])];
}
function dagger(m: M): M {
  return m.map((row, i) => row.map((_, j) => conj(m[j]![i]!)));
}
function product(a: M, b: M): M {
  const d = a.length,
    out = matrix(d);
  for (let i = 0; i < d; i++)
    for (let k = 0; k < d; k++) {
      const v = a[i]![k]!;
      if (!zero(v))
        for (let j = 0; j < d; j++)
          if (!zero(b[k]![j]!)) out[i]![j] = add(out[i]![j]!, mul(v, b[k]![j]!));
    }
  return out;
}
function accumulate(target: M, source: M): void {
  for (let i = 0; i < target.length; i++)
    for (let j = 0; j < target.length; j++) target[i]![j] = add(target[i]![j]!, source[i]![j]!);
}
function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint): ExactRecordFraction {
  if (d <= 0n) throw new Error('Nonpositive exact record fraction denominator');
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
function compact(density: Density): Density {
  let common = density.den;
  for (const row of density.matrix)
    for (const entry of row) {
      common = gcd(common, entry[0]);
      common = gcd(common, entry[1]);
    }
  const den = density.den / common;
  if (den.toString(2).length > 4096)
    throw new RangeError('Quantum record rational bit budget exceeded');
  return {
    den,
    matrix: density.matrix.map((row) => row.map((e) => [e[0] / common, e[1] / common] as C)),
  };
}
function probability(d: Density, support: Set<number>): bigint {
  let numerator = 0n;
  for (const i of support) {
    const e = d.matrix[i]![i]!;
    if (e[1] !== 0n || e[0] < 0n) throw new Error('Nonphysical record diagonal');
    numerator += e[0];
  }
  if (numerator > d.den) throw new Error('Record probability exceeds normalized density');
  return numerator;
}
function validateModel(m: QuantumRecordModel) {
  const { dimension: d, recordBasis, pureState } = m;
  if (
    !id(m.recordId) ||
    !validInt(d, 1, 16) ||
    !isArray(recordBasis) ||
    recordBasis.length < 1 ||
    recordBasis.length > d ||
    !hasLength(pureState, d)
  )
    throw new RangeError('Invalid bounded quantum record model');
  const support = new Set<number>();
  for (const i of recordBasis) {
    if (!validInt(i, 0, d - 1) || support.has(i))
      throw new RangeError('Invalid or duplicate record basis');
    support.add(i);
  }
  const state = Array.from(pureState, parseEntry),
    den = state.reduce((n, v) => n + abs2(v), 0n);
  if (den === 0n) throw new RangeError('Cannot normalize zero record state');
  const density = compact({ matrix: state.map((a) => state.map((b) => mul(a, conj(b)))), den });
  const modelDigest = hash({
    recordId: m.recordId,
    dimension: d,
    recordBasis: [...support].sort((a, b) => a - b),
    pureState: m.pureState,
  });
  return { d, support, density, modelDigest };
}
function validateChannel(c: RecordChannel, d: number, support: Set<number>) {
  if (
    !id(c.id) ||
    !validInt(c.denominator, 1, 1_000_000_000_000) ||
    !isArray(c.kraus) ||
    c.kraus.length < 1 ||
    c.kraus.length > 16
  )
    throw new RangeError('Invalid bounded CPTP record channel');
  const ids = new Set<string>(),
    total = matrix(d),
    inside = matrix(d),
    list: Array<{ branchId: string; m: M; dag: M }> = [];
  const denominator = BigInt(c.denominator);
  let directLeak = false;
  for (const k of c.kraus) {
    if (!hasObject(k) || !id(k.id) || ids.has(k.id) || !id(k.branchId) || !hasLength(k.matrix, d))
      throw new RangeError('Invalid Kraus record identity or dimensions');
    ids.add(k.id);
    const m = Array.from(k.matrix, (row) => {
      if (!hasLength(row, d)) throw new RangeError('Invalid Kraus matrix dimensions');
      return Array.from(row, parseEntry);
    });
    const dag = dagger(m);
    accumulate(total, product(dag, m));
    const projected = m.map((row, i) => row.map((v) => (support.has(i) ? v : Z)));
    accumulate(inside, product(dag, projected));
    for (let i = 0; i < d; i++)
      if (!support.has(i)) for (const j of support) if (!zero(m[i]![j]!)) directLeak = true;
    list.push({ branchId: k.branchId, m, dag });
  }
  let fixedPoint = true;
  for (let i = 0; i < d; i++)
    for (let j = 0; j < d; j++) {
      const e = total[i]![j]!;
      if (e[0] !== (i === j ? denominator : 0n) || e[1] !== 0n)
        throw new RangeError('Kraus operators do not sum to a trace-preserving channel');
      const r = inside[i]![j]!;
      if (r[0] !== (i === j && support.has(i) ? denominator : 0n) || r[1] !== 0n)
        fixedPoint = false;
    }
  // PSD leakage operator P(I-E†P)P: maximum diagonal <= spectral norm <= trace.
  let lower = 0n,
    upper = 0n;
  for (const i of support) {
    const x = denominator - inside[i]![i]![0];
    if (x < 0n) throw new Error('Negative leakage operator diagonal');
    lower = lower > x ? lower : x;
    upper += x;
  }
  if ((upper === 0n) !== !directLeak) throw new Error('Exact subspace leakage invariant violated');
  const channelDigest = hash({
    id: c.id,
    denominator: c.denominator,
    kraus: c.kraus.map((k) => ({ id: k.id, branchId: k.branchId, matrix: k.matrix })),
  });
  return {
    list,
    denominator,
    channelDigest,
    worstCaseZero: !directLeak,
    fixedPointZero: fixedPoint,
    worstLeakageLower: frac(lower, denominator),
    worstLeakageUpper: frac(upper > denominator ? denominator : upper, denominator),
  };
}
function applyChannel(
  input: Density,
  channel: ReturnType<typeof validateChannel>,
  support: Set<number>,
) {
  const d = input.matrix.length,
    den = input.den * channel.denominator,
    output = matrix(d),
    branches = new Map<string, M>();
  for (const k of channel.list) {
    const m = product(product(k.m, input.matrix), k.dag);
    accumulate(output, m);
    let branch = branches.get(k.branchId);
    if (!branch) {
      branch = matrix(d);
      branches.set(k.branchId, branch);
    }
    accumulate(branch, m);
  }
  function trace(a: M) {
    let sum = 0n;
    for (let i = 0; i < d; i++) {
      const x = a[i]![i]!;
      if (x[1] !== 0n || x[0] < 0n) throw new Error('Nonphysical channel trace');
      sum += x[0];
    }
    return sum;
  }
  if (trace(output) !== den) throw new Error('Exact CPTP trace invariant violated');
  const branchEvidence = [...branches].map(([branchId, m]) => {
    const prob = trace(m),
      kept = probability({ matrix: m, den }, support);
    if (kept > prob) throw new Error('Invalid selective branch probability');
    return {
      branchId,
      branchProbability: frac(prob, den),
      weightedDeficit: frac(prob - kept, den),
      conditionalDeficit: prob === 0n ? null : frac(prob - kept, prob),
    };
  });
  return { density: compact({ matrix: output, den }), branches: branchEvidence };
}
/** arXiv:2612.39952v1 Sec. II.2 Eq. 4–6 and Supplement S4: exact fixed
 * readout record leakage under finite rational-amplitude CPTP channels.
 * Distinguish state-specific certainty, one-sided subspace preservation,
 * and two-sided fixed projector. Branch-conditioned deficit is normalized
 * by actual branch mass, never an unconditional or zero-probability claim.
 * Matrix and state declarations are exact mathematical models, not QPU evidence. */
export function evaluateQuantumRecordChain(
  model: QuantumRecordModel,
  channels: readonly RecordChannel[],
) {
  const { d, support, density: initial, modelDigest } = validateModel(model);
  if (!isArray(channels) || channels.length > 16)
    throw new RangeError('Invalid bounded record channel chain');
  let state = initial;
  const initialP = probability(initial, support),
    initialDeficit = frac(initial.den - initialP, initial.den);
  const steps = [];
  const channelIds = new Set<string>();
  for (const spec of channels) {
    if (!hasObject(spec) || channelIds.has(spec.id))
      throw new RangeError('Duplicate record channel occurrence identity');
    channelIds.add(spec.id);
    const channel = validateChannel(spec, d, support),
      before = probability(state, support),
      applied = applyChannel(state, channel, support),
      next = applied.density,
      after = probability(next, support);
    const decrement = frac(before * next.den - after * state.den, state.den * next.den);
    steps.push({
      channelId: spec.id,
      channelDigest: channel.channelDigest,
      preRecordProbability: frac(before, state.den),
      postRecordProbability: frac(after, next.den),
      signedDecrement: decrement,
      deficit: frac(next.den - after, next.den),
      stateSpecificCertainPreserved: before === state.den && after === next.den,
      worstCaseZero: channel.worstCaseZero,
      fixedPointZero: channel.fixedPointZero,
      worstLeakageLower: channel.worstLeakageLower,
      worstLeakageUpper: channel.worstLeakageUpper,
      branches: applied.branches,
    });
    state = next;
  }
  const finalP = probability(state, support);
  return {
    modelDigest,
    chainDigest: hash({ modelDigest, channels: steps.map((s) => s.channelDigest) }),
    initialDeficit,
    finalDeficit: frac(state.den - finalP, state.den),
    guaranteedPostRecordProbability: frac(finalP, state.den),
    signedTotalDecrement: frac(
      initialP * state.den - finalP * initial.den,
      initial.den * state.den,
    ),
    finalCertaintyTransferStatus:
      initialP !== initial.den
        ? ('initially-not-certain' as const)
        : finalP === state.den
          ? ('record-preserved' as const)
          : ('record-leaked' as const),
    allIntermediateTransfersPreserveCertainRecord:
      initialP === initial.den && steps.every((s) => s.stateSpecificCertainPreserved),
    firstLeakyChannelId:
      initialP === initial.den
        ? (steps.find((s) => s.deficit.numerator !== '0')?.channelId ?? null)
        : null,
    steps,
    scope: 'exact-declared-CPTP-model-not-hardware-measurement' as const,
  };
}
/** Same fixed state and readout, worst over a declared finite menu of cuts. */
export function evaluateQuantumRecordCuts(
  model: QuantumRecordModel,
  cuts: readonly RecordChannel[],
) {
  if (!isArray(cuts) || cuts.length < 1 || cuts.length > 16)
    throw new RangeError('Invalid candidate cut menu');
  const seen = new Set<string>();
  let worst: ExactRecordFraction | null = null,
    worstCutId = '';
  const reports = cuts.map((c) => {
    if (!hasObject(c) || seen.has(c.id)) throw new RangeError('Duplicate cut identity');
    seen.add(c.id);
    const r = evaluateQuantumRecordChain(model, [c]),
      p = r.finalDeficit;
    if (
      worst === null ||
      BigInt(p.numerator) * BigInt(worst.denominator) >
        BigInt(worst.numerator) * BigInt(p.denominator)
    ) {
      worst = p;
      worstCutId = c.id;
    }
    return { cutId: c.id, report: r };
  });
  const w = worst as ExactRecordFraction | null;
  if (w === null) throw new Error('No cut');
  return {
    worstCutId,
    worstDeficit: w,
    allCutsPreserveCertainRecord: reports.every(
      (x) => x.report.finalCertaintyTransferStatus === 'record-preserved',
    ),
    reports,
  };
}
