import { createHash } from 'node:crypto';
import {
  piFixedInterval,
  rationalPiTrigIntervals,
  TRIG_INTERVAL_SCALE as S,
} from '../utils/rational-trig-interval.js';

/** A finite real, symmetrized spectral measure in common rational units.
 * A PSD local/cross matrix is required at each distinct frequency.
 * This is the hopping-OFF thermal Gaussian pure-dephasing reference,
 * not the electronic return or detector visibility. */
export interface BathDephasingRequest {
  readonly contextId: string;
  readonly frequencyDenominator: number;
  readonly massDenominator: number;
  readonly holdPiNumerator: number;
  readonly holdPiDenominator: number;
  readonly lines: ReadonlyArray<{
    readonly frequencyNumerator: number;
    readonly upperMass: number;
    readonly lowerMass: number;
    readonly crossMass: number;
  }>;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;

export function evaluateBathDephasingVisibility(r: BathDephasingRequest) {
  const {
    contextId,
    frequencyDenominator: fd,
    massDenominator: md,
    holdPiNumerator: tn,
    holdPiDenominator: td,
    lines: input,
  } = r;
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
  const nonnegative = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !positive(fd) ||
    !positive(md) ||
    !positive(td) ||
    !nonnegative(tn) ||
    !isArray(input) ||
    input.length < 1 ||
    input.length > 256
  )
    throw new RangeError('Invalid bounded spectral measure');
  const lines = Array.from(input, (line) => {
    const raw: unknown = line;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !nonnegative(line.frequencyNumerator) ||
      !nonnegative(line.upperMass) ||
      !nonnegative(line.lowerMass) ||
      !Number.isSafeInteger(line.crossMass)
    )
      throw new RangeError('Invalid spectral line');
    const a = BigInt(line.upperMass),
      b = BigInt(line.lowerMass),
      c = BigInt(line.crossMass);
    if (c * c > a * b)
      throw new RangeError('Spectral line mass matrix is not positive semidefinite');
    return {
      frequencyNumerator: line.frequencyNumerator,
      upperMass: line.upperMass,
      lowerMass: line.lowerMass,
      crossMass: line.crossMass,
    };
  }).sort((a, b) => a.frequencyNumerator - b.frequencyNumerator);
  if (new Set(lines.map((l) => l.frequencyNumerator)).size !== lines.length)
    throw new RangeError('Duplicate spectral frequency');
  const F = BigInt(fd),
    M = BigInt(md),
    T = BigInt(tn),
    D = BigInt(td),
    pi = piFixedInterval();
  let lower = 0n,
    upper = 0n,
    cross0 = 0n,
    cross2 = 0n,
    differential0 = 0n,
    differential2 = 0n,
    perfectRevival = true;
  for (const line of lines) {
    const omega = BigInt(line.frequencyNumerator),
      a = BigInt(line.upperMass),
      b = BigInt(line.lowerMass),
      c = BigInt(line.crossMass),
      delta = a + b - 2n * c;
    cross0 += c;
    cross2 += c * omega * omega;
    differential0 += delta;
    differential2 += delta * omega * omega;
    if (delta === 0n || T === 0n) continue;
    if (omega === 0n) {
      perfectRevival = false;
      const num = delta * T * T,
        d = 2n * M * D * D * S;
      lower += (num * pi.lower * pi.lower) / d;
      upper += ceil(num * pi.upper * pi.upper, d);
    } else {
      const angleNum = omega * T,
        angleDen = F * D;
      if (angleNum % (2n * angleDen) !== 0n) perfectRevival = false;
      const { cos } = rationalPiTrigIntervals(angleNum, angleDen);
      const num = delta * F * F,
        d = M * omega * omega;
      lower += (num * (S - cos.upper)) / d;
      upper += ceil(num * (S - cos.lower), d);
    }
  }
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, fd, md, tn, td, lines }))
      .digest('hex'),
    chiInterval: {
      lowerNumerator: lower.toString(),
      upperNumerator: upper.toString(),
      denominator: S.toString(),
    },
    exactUnitVisibility: perfectRevival,
    positiveHoldPerfectRevival: tn !== 0 && perfectRevival,
    equalTimeCrossMoment: { numerator: cross0.toString(), denominator: M.toString() },
    derivativeCrossMoment: { numerator: cross2.toString(), denominator: (M * F * F).toString() },
    equalTimeDifferentialMoment: { numerator: differential0.toString(), denominator: M.toString() },
    derivativeDifferentialMoment: {
      numerator: differential2.toString(),
      denominator: (M * F * F).toString(),
    },
  };
}
