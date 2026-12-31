import { createHash } from 'node:crypto';
import {
  certifyExactRbStaticDetuningFilter,
  type ExactRbStaticDetuningFilterRequest,
  type RbSquareQuarterTurn,
} from './exact-rb-static-detuning-filter.js';
import { verifyExactRbStaticDetuningFilter } from './exact-rb-static-detuning-filter-replay.js';
export interface RbFiniteFrequencyDetuningFilterRequest {
  readonly compilation: ExactRbStaticDetuningFilterRequest;
  /** Frequency times common physical pulse duration, not Hz alone. */
  readonly frequencyTimesPulseDuration: readonly number[];
  readonly randomCliffordCount: number;
  readonly maximumSeriesTerms: number;
  readonly maximumWork: number;
  readonly maximumIndependentReplayWork: number;
  readonly replayAbsoluteTolerance: number;
}
type C = readonly [number, number];
type V = readonly [C, C, C];
type M = readonly [V, V, V];
type R = readonly [number, number, number];
type RM = readonly [R, R, R];
const z: C = [0, 0],
  one: C = [1, 0],
  add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]],
  neg = (a: C): C => [-a[0], -a[1]],
  mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
  scale = (a: C, b: number): C => [a[0] * b, a[1] * b],
  conj = (a: C): C => [a[0], -a[1]],
  abs = (a: C) => Math.hypot(a[0], a[1]),
  phase = (theta: number): C => [Math.cos(theta), Math.sin(theta)],
  zeroV: V = [z, z, z],
  zeroM: M = [zeroV, zeroV, zeroV],
  identity: RM = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
const plusV = (a: V, b: V): V => [add(a[0], b[0]), add(a[1], b[1]), add(a[2], b[2])],
  scaleV = (a: V, s: number): V => [scale(a[0], s), scale(a[1], s), scale(a[2], s)],
  dot = (a: V, b: V): C => add(add(mul(a[0], b[0]), mul(a[1], b[1])), mul(a[2], b[2])),
  normSq = (a: V) => a.reduce((s, v) => s + v[0] ** 2 + v[1] ** 2, 0),
  conjV = (a: V): V => [conj(a[0]), conj(a[1]), conj(a[2])],
  row = (a: V, b: M): V => [
    dot(a, [b[0][0], b[1][0], b[2][0]]),
    dot(a, [b[0][1], b[1][1], b[2][1]]),
    dot(a, [b[0][2], b[1][2], b[2][2]]),
  ],
  matmul = (a: M, b: M): M => [row(a[0], b), row(a[1], b), row(a[2], b)],
  dagger = (a: M): M => [
    [conj(a[0][0]), conj(a[1][0]), conj(a[2][0])],
    [conj(a[0][1]), conj(a[1][1]), conj(a[2][1])],
    [conj(a[0][2]), conj(a[1][2]), conj(a[2][2])],
  ],
  plusM = (a: M, b: M): M => [plusV(a[0], b[0]), plusV(a[1], b[1]), plusV(a[2], b[2])],
  scaleM = (a: M, s: number): M => [scaleV(a[0], s), scaleV(a[1], s), scaleV(a[2], s)],
  matrixPhase = (a: RM, f: C): M =>
    a.map((v) => v.map((x) => scale(f, x)) as unknown as V) as unknown as M,
  realRow = (a: V, b: RM): V => row(a, matrixPhase(b, one));
const G: Record<RbSquareQuarterTurn, RM> = {
  'x+': [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  'x-': [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
  'y+': [
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
  ],
  'y-': [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
  'vz+': [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  'vz-': [
    [0, 1, 0],
    [-1, 0, 0],
    [0, 0, 1],
  ],
};
const realMul = (a: RM, b: RM): RM =>
  a.map(
    (v) =>
      [
        v[0] * b[0][0] + v[1] * b[1][0] + v[2] * b[2][0],
        v[0] * b[0][1] + v[1] * b[1][1] + v[2] * b[2][1],
        v[0] * b[0][2] + v[1] * b[1][2] + v[2] * b[2][2],
      ] as R,
  ) as unknown as RM;
const integral = (w: number): C => {
  const x = w / 2,
    sinc = Math.abs(x) < 1e-5 ? 1 - (x * x) / 6 + x ** 4 / 120 : Math.sin(x) / x;
  return scale(phase(-x), sinc);
};
const matrixInfinity = (m: M) => Math.max(...m.map((v) => v.reduce((s, x) => s + abs(x), 0)));
/** Analytic square-pulse Fourier integrals and finite random Clifford
 * correlation sum. Numerical floating evaluation, not certified error
 * intervals. Asymptotic series only reported with a declared-model
 * numerical contraction check and an analytical truncation estimate
 * that excludes floating roundoff. */
export function evaluateRbFiniteFrequencyDetuningFilter(
  input: RbFiniteFrequencyDetuningFilterRequest,
) {
  const r = structuredClone(input),
    scope = 'numerical-declared-uniform-Clifford-square-pulse-finite-frequency-RB-filter' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.randomCliffordCount, 1, 100000) ||
    !safe(r.maximumSeriesTerms, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !safe(r.maximumIndependentReplayWork, 1, 100000000) ||
    !Number.isFinite(r.replayAbsoluteTolerance) ||
    r.replayAbsoluteTolerance <= 0 ||
    r.replayAbsoluteTolerance > 0.0001 ||
    !safe(r.frequencyTimesPulseDuration.length, 1, 1024) ||
    r.frequencyTimesPulseDuration.some((x) => !Number.isFinite(x) || x < 0 || x > 100) ||
    new Set(r.frequencyTimesPulseDuration).size !== r.frequencyTimesPulseDuration.length
  )
    throw new RangeError('Invalid declared RB finite frequency controls');
  const work =
    r.frequencyTimesPulseDuration.length *
    (r.compilation.cliffords.reduce((s, c) => s + c.pulses.length, 0) * 100 +
      100 * (r.randomCliffordCount + r.maximumSeriesTerms + 16));
  if (work > r.maximumWork)
    return { status: 'RB-finite-frequency-work-withheld' as const, scope, certificate: null };
  const staticFilter = certifyExactRbStaticDetuningFilter(r.compilation),
    staticReplay = verifyExactRbStaticDetuningFilter(r.compilation, staticFilter);
  if (!staticReplay.certificate)
    return {
      status: 'RB-finite-frequency-original-Clifford-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = r.frequencyTimesPulseDuration.map((f) => {
    const w = 2 * Math.PI * f,
      minus = integral(w - Math.PI / 2),
      plus = integral(w + Math.PI / 2),
      cos = scale(add(minus, plus), 0.5),
      sin = mul(add(minus, neg(plus)), [0, -0.5]);
    const local: Record<RbSquareQuarterTurn, V> = {
      'x+': [z, sin, cos],
      'x-': [z, neg(sin), cos],
      'y+': [neg(sin), z, cos],
      'y-': [sin, z, cos],
      'vz+': zeroV,
      'vz-': zeroV,
    };
    let ybar = zeroV,
      u = zeroV,
      lambda = zeroM,
      single = 0;
    for (const c of r.compilation.cliffords) {
      let P = identity,
        Y = zeroV,
        t = 0;
      for (const g of c.pulses) {
        if (g !== 'vz+' && g !== 'vz-') {
          Y = plusV(Y, realRow(local[g].map((x) => mul(x, phase(-w * t))) as unknown as V, P));
          t++;
        }
        P = realMul(G[g], P);
      }
      const Z = matrixPhase(P, phase(-w * t));
      ybar = plusV(ybar, Y);
      u = plusV(u, row(Y, dagger(Z)));
      lambda = plusM(lambda, Z);
      single += normSq(Y);
    }
    ybar = scaleV(ybar, 1 / 24);
    u = scaleV(u, 1 / 24);
    lambda = scaleM(lambda, 1 / 24);
    single /= 24;
    const A = dagger(lambda),
      b = conjV(ybar),
      m = r.randomCliffordCount;
    let term = u,
      crossFinite = 0,
      crossAsym = 0;
    for (let d = 1; d < m; d++) {
      crossFinite += (1 - d / m) * dot(term, b)[0];
      term = row(term, A);
    }
    const finite = single + 2 * crossFinite;
    if (finite < -1e-8 * (1 + single))
      throw new Error('Declared finite RB filter violates numerical positivity');
    // Find a power b with strict numerical induced-infinity contraction.
    let power = A,
      block = 1,
      rho = matrixInfinity(power),
      prefixNormSum = 1;
    while (rho >= 0.999 && block < 16) {
      prefixNormSum += rho;
      power = matmul(power, A);
      block++;
      rho = matrixInfinity(power);
    }
    let asymptotic: null | {
      normalizedFilter: number;
      seriesTerms: number;
      analyticGeometricTailEstimateExcludingRoundoff: number;
      contractionPower: number;
      contractionInfinityNorm: number;
    } = null;
    if (rho < 0.999) {
      term = u;
      for (let i = 0; i < r.maximumSeriesTerms; i++) {
        crossAsym += dot(term, b)[0];
        term = row(term, A);
      }
      const u1 = term.reduce((s, x) => s + abs(x), 0),
        bInf = Math.max(...b.map(abs)),
        tail = (2 * u1 * bInf * prefixNormSum) / (1 - rho);
      asymptotic = {
        normalizedFilter: single + 2 * crossAsym,
        seriesTerms: r.maximumSeriesTerms,
        analyticGeometricTailEstimateExcludingRoundoff: tail,
        contractionPower: block,
        contractionInfinityNorm: rho,
      };
    }
    return {
      frequencyTimesPulseDuration: f,
      normalizedSingleCliffordFilter: single,
      normalizedFiniteSequenceFilterPerClifford: Math.max(0, finite),
      rawNormalizedFiniteSequenceFilterPerClifford: finite,
      asymptotic,
    };
  });
  if (
    rows.some(
      (x) =>
        !Number.isFinite(x.rawNormalizedFiniteSequenceFilterPerClifford) ||
        (x.asymptotic &&
          (!Number.isFinite(x.asymptotic.normalizedFilter) ||
            !Number.isFinite(x.asymptotic.analyticGeometricTailEstimateExcludingRoundoff))),
    )
  )
    throw new Error('Declared RB numerical filter evaluation nonfinite');
  const certificate = {
    staticFilter,
    staticReplay,
    rows,
    requiredWork: work,
    scale: 'multiply-normalized-filter-by-common-physical-pulse-duration-squared' as const,
    numericalOnly: true as const,
    rigorousFloatingPointErrorBoundEstablished: false as const,
    physicalNoiseCalibrationOrHardwareExecuted: false as const,
  };
  return {
    status: 'evaluated-declared-RB-finite-frequency-detuning-filter' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
