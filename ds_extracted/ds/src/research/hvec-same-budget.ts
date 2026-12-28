import { evaluateHvecRepetition, type HvecRepetitionRequest } from './hvec-repetition-model.js';
interface P {
  n: bigint;
  d: bigint;
}
const abs = (n: bigint) => (n < 0n ? -n : n);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return abs(a);
}
function p(n: bigint, d: bigint): P {
  if (d <= 0n) throw new RangeError('Invalid comparison denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const parse = (v: { numerator: string; denominator: string }) =>
  p(BigInt(v.numerator), BigInt(v.denominator));
const show = (v: P) => ({ numerator: v.n.toString(), denominator: v.d.toString() });
const add = (a: P, b: P) => p(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: P, b: P) => p(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: P, b: P) => p(a.n * b.n, a.d * b.d);
const div = (a: P, b: P) => p(a.n * b.d, a.d * b.n);
const cmp = (a: P, b: P) => a.n * b.d - b.n * a.d;
const magnitude = (v: P) => p(abs(v.n), v.d);
const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
const SCALE = 1_000_000_000n;
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
function sqrtUp(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
interface RationalInput {
  readonly numerator: number;
  readonly denominator: number;
}
export interface HvecSameBudgetRequest {
  readonly model: HvecRepetitionRequest;
  /** Same raw execution count for each alternative, not successful postselection count. */
  readonly rawExecutions: number;
  readonly logicalBasis?: 'X' | 'Z';
  readonly maxPhysicalQubits: number;
  readonly maxControlledHadamardsPerRun: number;
  readonly confidenceFailure: RationalInput;
  readonly maxTotalAbsoluteObservableError: RationalInput;
}
function positiveRational(r: RationalInput) {
  if (!safe(r.numerator) || !safe(r.denominator) || r.denominator === 0)
    throw new RangeError('Invalid comparison budget');
  return p(BigInt(r.numerator), BigInt(r.denominator));
}
/** Compare conventional repetition and signed H-VEC for the same logical
 * X+ or Z+ input and matching observable under ideal independent code-capacity noise.
 * Mean baseline and joint-ratio alternatives get a simultaneous 3-endpoint
 * Hoeffding bound. Total error = model bias + finite-sampling radius, rather
 * than treating low logical error or P^-2 alone as a resource advantage. */
export function compareHvecSameRawBudget(r: HvecSameBudgetRequest) {
  const model = evaluateHvecRepetition(r.model);
  const basis = r.logicalBasis ?? 'Z';
  if (!['X', 'Z'].includes(basis)) throw new RangeError('Invalid H-VEC comparison logical basis');
  if (
    !safe(r.rawExecutions) ||
    r.rawExecutions < 1 ||
    !safe(r.maxPhysicalQubits) ||
    !safe(r.maxControlledHadamardsPerRun)
  )
    throw new RangeError('Invalid finite H-VEC shot or resource budget');
  const alpha = positiveRational(r.confidenceFailure),
    tolerance = positiveRational(r.maxTotalAbsoluteObservableError);
  if (alpha.n === 0n || alpha.n >= alpha.d) throw new RangeError('Invalid confidence failure');
  const N = BigInt(r.rawExecutions);
  let k = 0;
  while (6n * alpha.d > alpha.n * (1n << BigInt(k))) k++;
  const e = p(sqrtUp(ceil(7n * BigInt(k) * SCALE * SCALE, 5n * N)), SCALE);
  const baselineBias = mul(
    p(2n, 1n),
    parse(
      basis === 'Z'
        ? model.classical.bitMajorityFailure
        : model.classical.logicalPhaseParityFailure,
    ),
  );
  const baselineTotal = add(baselineBias, e);
  const baselineResource = model.distance <= r.maxPhysicalQubits;
  const baselineEligible = baselineResource && cmp(baselineTotal, tolerance) <= 0n;
  const D = parse(model.signedNormalizer);
  const axis = basis === 'Z' ? 3 : 1;
  const ratio =
    model.normalizedTransfer === null ? null : parse(model.normalizedTransfer[axis]![axis]!);
  const lower = sub(D, e);
  const hvecBias = ratio === null ? null : magnitude(sub(ratio, p(1n, 1n)));
  const hvecSampling =
    ratio === null || lower.n <= 0n ? null : div(mul(e, add(p(1n, 1n), magnitude(ratio))), lower);
  const hvecTotal = hvecBias === null || hvecSampling === null ? null : add(hvecBias, hvecSampling);
  const hvecResources =
    model.distance + 1 <= r.maxPhysicalQubits &&
    2 * model.distance <= r.maxControlledHadamardsPerRun;
  const hvecEligible = hvecResources && hvecTotal !== null && cmp(hvecTotal, tolerance) <= 0n;
  let selected: 'conventional-repetition' | 'hvec' | 'tie' | 'none' = 'none';
  if (baselineEligible && hvecEligible) {
    const c = cmp(baselineTotal, hvecTotal);
    selected = c === 0n ? 'tie' : c < 0n ? 'conventional-repetition' : 'hvec';
  } else if (baselineEligible) selected = 'conventional-repetition';
  else if (hvecEligible) selected = 'hvec';
  return {
    modelDigest: model.modelDigest,
    rawExecutionsPerAlternative: r.rawExecutions,
    confidenceFailureUpper: show(p(6n, 1n << BigInt(k))),
    logicalExperiment:
      basis === 'Z' ? ('Z+ input, Z observable' as const) : ('X+ input, X observable' as const),
    baseline: {
      dataQubits: model.distance,
      controlQubits: 0,
      controlledHadamardsPerRun: 0,
      resourceEligible: baselineResource,
      modelAbsoluteBias: show(baselineBias),
      samplingAbsoluteErrorUpper: show(e),
      totalAbsoluteErrorUpper: show(baselineTotal),
      eligible: baselineEligible,
    },
    hvec: {
      dataQubits: model.distance,
      controlQubits: 1,
      controlledHadamardsPerRun: 2 * model.distance,
      resourceEligible: hvecResources,
      signedNormalizer: show(D),
      denominatorLower: show(lower),
      modelAbsoluteBias: hvecBias === null ? null : show(hvecBias),
      samplingAbsoluteErrorUpper: hvecSampling === null ? null : show(hvecSampling),
      totalAbsoluteErrorUpper: hvecTotal === null ? null : show(hvecTotal),
      eligible: hvecEligible,
    },
    selected,
    scope: 'ideal-declared-noise-equal-raw-budget-bound-not-hardware-performance' as const,
  };
}
