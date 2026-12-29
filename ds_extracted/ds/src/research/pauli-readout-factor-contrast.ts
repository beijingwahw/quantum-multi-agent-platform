import { createHash } from 'node:crypto';
/** Exact rational special-case readout factor contrast, arXiv:2603.16321v2
 * Eq.5–7, Theorem S2 and Proposition S2. Supplied spectral and marginal
 * data describe an admissible mathematical envelope, not authenticated states. */
export interface RationalPauliReadoutState {
  readonly spectrumNumerators: readonly [number, number, number, number];
  readonly spectrumDenominator: number;
  readonly blochNumerators: readonly [number, number, number];
  readonly blochDenominator: number;
  readonly radiusNumerator: number;
  readonly radiusDenominator: number;
}
export interface PauliReadoutContrastRequest {
  readonly contextId: string;
  readonly label: 0 | 1;
  readonly baseline: RationalPauliReadoutState;
  readonly candidate: RationalPauliReadoutState;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n },
  ONE: F = { n: 1n, d: 1n },
  HALF: F = { n: 1n, d: 2n };
const abs = (x: bigint) => (x < 0n ? -x : x);
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function f(n: bigint, d = 1n): F {
  if (d <= 0n) throw new RangeError('Invalid readout rational denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: F, b: F) => f(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
const div = (a: F, b: F) => f(a.n * b.d, a.d * b.n);
const eq = (a: F, b: F) => a.n * b.d === b.n * a.d;
const s = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
export function evaluatePauliReadoutContrast(r: PauliReadoutContrastRequest) {
  const label: unknown = r.label;
  if (typeof r.contextId !== 'string' || !r.contextId.trim() || (label !== 0 && label !== 1))
    throw new RangeError('Invalid readout contrast context or label');
  function state(x: RationalPauliReadoutState) {
    const raw: unknown = x;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(x.spectrumDenominator) ||
      x.spectrumDenominator <= 0 ||
      !Number.isSafeInteger(x.blochDenominator) ||
      x.blochDenominator <= 0 ||
      !Number.isSafeInteger(x.radiusNumerator) ||
      x.radiusNumerator < 0 ||
      !Number.isSafeInteger(x.radiusDenominator) ||
      x.radiusDenominator <= 0 ||
      !isArray(x.spectrumNumerators) ||
      Array.from(x.spectrumNumerators).length !== 4 ||
      !Array.from(x.spectrumNumerators).every((n) => Number.isSafeInteger(n) && n >= 0) ||
      !isArray(x.blochNumerators) ||
      Array.from(x.blochNumerators).length !== 3 ||
      !Array.from(x.blochNumerators).every(Number.isSafeInteger)
    )
      throw new RangeError('Invalid rational readout state');
    const spectrum = Array.from(x.spectrumNumerators, BigInt),
      D = BigInt(x.spectrumDenominator);
    if (
      spectrum.reduce((a, b) => a + b, 0n) !== D ||
      spectrum.some((n, i) => i > 0 && n > spectrum[i - 1]!)
    )
      throw new RangeError('Readout spectrum must be normalized and descending');
    const lambda = f(spectrum[0]! + spectrum[1]! - spectrum[2]! - spectrum[3]!, D),
      radius = f(BigInt(x.radiusNumerator), BigInt(x.radiusDenominator));
    const B = BigInt(x.blochDenominator),
      bloch = Array.from(x.blochNumerators, BigInt),
      square = f(
        bloch.reduce((a, b) => a + b * b, 0n),
        B * B,
      );
    if (!eq(mul(radius, radius), square) || radius.n * lambda.d > lambda.n * radius.d)
      throw new RangeError('Bloch radius contradicts exact spectral envelope or supplied norm');
    const z = f((r.label === 0 ? 1n : -1n) * bloch[2]!, B),
      outcome = mul(HALF, add(ONE, z));
    const factors =
      radius.n === 0n || lambda.n === 0n ? null : [lambda, div(radius, lambda), div(z, radius)];
    return {
      lambda,
      radius,
      z,
      outcome,
      factors,
      report: {
        spectralEnvelope: s(lambda),
        readoutRadius: s(radius),
        correctLabelOutcome: s(outcome),
        focusing: factors === null ? null : s(factors[1]!),
        orientation: factors === null ? null : s(factors[2]!),
        minimumOutcome: s(mul(HALF, sub(ONE, lambda))),
        maximumOutcome: s(mul(HALF, add(ONE, lambda))),
      },
    };
  }
  const a = state(r.baseline),
    b = state(r.candidate),
    delta = sub(b.outcome, a.outcome);
  let attribution: {
    spectralEnvelope: ReturnType<typeof s>;
    focusing: ReturnType<typeof s>;
    orientation: ReturnType<typeof s>;
  } | null = null;
  if (a.factors !== null && b.factors !== null) {
    const product = (v: F[]) => mul(HALF, v.reduce(mul, ONE)),
      contributions = [Z, Z, Z];
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    for (const order of perms) {
      const v = [...a.factors];
      let before = product(v);
      for (const j of order) {
        v[j] = b.factors[j]!;
        const after = product(v);
        contributions[j] = add(contributions[j]!, sub(after, before));
        before = after;
      }
    }
    const averaged = contributions.map((x) => f(x.n, x.d * 6n));
    if (!eq(averaged.reduce(add, Z), delta))
      throw new Error('Readout contribution conservation failed');
    attribution = {
      spectralEnvelope: s(averaged[0]!),
      focusing: s(averaged[1]!),
      orientation: s(averaged[2]!),
    };
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    baseline: a.report,
    candidate: b.report,
    totalOutcomeChange: s(delta),
    attribution,
    attributionStatus:
      attribution === null
        ? ('undefined-zero-radius-factor' as const)
        : ('exact-symmetric-factor-contrast' as const),
    scope: 'declared-rational-spectrum-and-bloch-envelope' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
