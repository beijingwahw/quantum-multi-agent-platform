import { createHash } from 'node:crypto';
import { verifyExactRbStaticDetuningFilter } from './exact-rb-static-detuning-filter-replay.js';
import type {
  RbFiniteFrequencyDetuningFilterRequest,
  evaluateRbFiniteFrequencyDetuningFilter,
} from './rb-finite-frequency-detuning-filter.js';
export type RbFiniteFrequencyDetuningFilterReport = ReturnType<
  typeof evaluateRbFiniteFrequencyDetuningFilter
>;
type C = { re: number; im: number };
type V = [C, C, C];
type M = [V, V, V];
type R = [number, number, number];
const zero = (): C => ({ re: 0, im: 0 }),
  add = (a: C, b: C): C => ({ re: a.re + b.re, im: a.im + b.im }),
  mul = (a: C, b: C): C => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  scale = (a: C, s: number): C => ({ re: a.re * s, im: a.im * s }),
  conj = (a: C): C => ({ re: a.re, im: -a.im }),
  abs = (a: C) => Math.hypot(a.re, a.im),
  zeroV = (): V => [zero(), zero(), zero()],
  zeroM = (): M => [zeroV(), zeroV(), zeroV()],
  plus = (a: V, b: V): V => [add(a[0], b[0]), add(a[1], b[1]), add(a[2], b[2])],
  scaled = (a: V, x: number): V => [scale(a[0], x), scale(a[1], x), scale(a[2], x)],
  inner = (a: V, b: V) => a.reduce((s, x, i) => add(s, mul(x, conj(b[i]!))), zero()),
  row = (a: V, b: M): V =>
    [0, 1, 2].map((i) => a.reduce((s, x, j) => add(s, mul(x, b[j]![i]!)), zero())) as V,
  dagger = (m: M): M => [0, 1, 2].map((i) => [0, 1, 2].map((j) => conj(m[j]![i]!)) as V) as M,
  matmul = (a: M, b: M): M => a.map((x) => row(x, b)) as M,
  normInf = (m: M) => Math.max(...m.map((v) => v.reduce((s, x) => s + abs(x), 0))),
  negative = (v: R): R => [-v[0], -v[1], -v[2]],
  comb = (x: R, y: R, a: number, b: number): R => [
    a * x[0] + b * y[0],
    a * x[1] + b * y[1],
    a * x[2] + b * y[2],
  ];
/** Numerical independent Simpson quadrature of toggling-frame vectors
 * and first-gate conditional-expectation recurrence. No rigorous
 * quadrature/roundoff interval claimed; tolerance is explicit. */
export function verifyRbFiniteFrequencyDetuningFilter(
  input: RbFiniteFrequencyDetuningFilterRequest,
  claimed: RbFiniteFrequencyDetuningFilterReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      tol = r.replayAbsoluteTolerance;
    if (
      !safe(r.randomCliffordCount, 1, 100000) ||
      !safe(r.maximumSeriesTerms, 1, 100000) ||
      !safe(r.maximumWork, 1, 100000000) ||
      !safe(r.maximumIndependentReplayWork, 1, 100000000) ||
      !Number.isFinite(tol) ||
      tol <= 0 ||
      tol > 0.0001 ||
      !safe(r.frequencyTimesPulseDuration.length, 1, 1024) ||
      r.frequencyTimesPulseDuration.some((x) => !Number.isFinite(x) || x < 0 || x > 100) ||
      new Set(r.frequencyTimesPulseDuration).size !== r.frequencyTimesPulseDuration.length ||
      c.rows.length !== r.frequencyTimesPulseDuration.length
    )
      return mismatch('Original RB finite frequency controls invalid');
    const staticReplay = verifyExactRbStaticDetuningFilter(r.compilation, c.staticFilter);
    if (
      !staticReplay.certificate ||
      JSON.stringify(staticReplay) !== JSON.stringify(c.staticReplay)
    )
      return mismatch('Original complete Clifford compilation proof differs');
    const total = r.compilation.cliffords.reduce((s, g) => s + g.pulses.length, 0),
      work =
        r.frequencyTimesPulseDuration.length *
        (total * 100 + 100 * (r.randomCliffordCount + r.maximumSeriesTerms + 16)),
      intervals = (f: number) => 2 * Math.ceil(Math.max(128, 256 * f) / 2),
      required = r.frequencyTimesPulseDuration.reduce(
        (s, f) =>
          s +
          total * (intervals(f) + 1) * 30 +
          100 * (r.randomCliffordCount + r.maximumSeriesTerms + 16),
        0,
      );
    if (work > r.maximumWork || required > r.maximumIndependentReplayWork)
      return {
        status: 'RB-finite-frequency-independent-numerical-work-withheld' as const,
        certificate: null,
      };
    let maximumObservedDisagreement = 0;
    const close = (a: number, b: number) => {
      if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
      const d = Math.abs(a - b);
      maximumObservedDisagreement = Math.max(maximumObservedDisagreement, d);
      return d <= tol;
    };
    for (const [fi, f] of r.frequencyTimesPulseDuration.entries()) {
      const w = 2 * Math.PI * f,
        N = intervals(f),
        reported = c.rows[fi]!;
      let mean = zeroV(),
        u = zeroV(),
        lambda = zeroM(),
        single = 0;
      for (const g of r.compilation.cliffords) {
        let x: R = [1, 0, 0],
          y: R = [0, 1, 0],
          z: R = [0, 0, 1],
          Y = zeroV(),
          t = 0;
        for (const gate of g.pulses) {
          if (gate === 'vz+') {
            [x, y] = [negative(y), x];
            continue;
          }
          if (gate === 'vz-') {
            [x, y] = [y, negative(x)];
            continue;
          }
          const axis =
            gate === 'x+' ? y : gate === 'x-' ? negative(y) : gate === 'y+' ? negative(x) : x;
          let local = zeroV();
          for (let q = 0; q <= N; q++) {
            const s = q / N,
              vec = comb(z, axis, Math.cos((Math.PI * s) / 2), Math.sin((Math.PI * s) / 2)),
              weight = q === 0 || q === N ? 1 : q % 2 ? 4 : 2,
              ph = { re: Math.cos(w * (t + s)), im: -Math.sin(w * (t + s)) };
            local = plus(local, vec.map((v) => scale(ph, (v * weight) / (3 * N))) as V);
          }
          Y = plus(Y, local);
          t++;
          switch (gate) {
            case 'x+':
              [y, z] = [negative(z), y];
              break;
            case 'x-':
              [y, z] = [z, negative(y)];
              break;
            case 'y+':
              [x, z] = [z, negative(x)];
              break;
            case 'y-':
              [x, z] = [negative(z), x];
              break;
          }
        }
        const ph = { re: Math.cos(w * t), im: -Math.sin(w * t) },
          Z = [x, y, z].map((v) => v.map((k) => scale(ph, k)) as V) as M;
        mean = plus(mean, scaled(Y, 1 / 24));
        u = plus(u, scaled(row(Y, dagger(Z)), 1 / 24));
        single += inner(Y, Y).re / 24;
        lambda = lambda.map((v, i) => plus(v, scaled(Z[i]!, 1 / 24))) as M;
      }
      // Condition on FIRST gate, treating all remaining gates independent:
      // E||Y_n||² = E||Y_1||² + E||Y_{n-1}||² + 2Re(u E[Y_{n-1}]†).
      let mu = zeroV(),
        moment = 0;
      for (let i = 0; i < r.randomCliffordCount; i++) {
        moment += single + 2 * inner(u, mu).re;
        mu = plus(mean, row(mu, lambda));
      }
      const finite = moment / r.randomCliffordCount;
      if (
        reported.frequencyTimesPulseDuration !== f ||
        !close(reported.normalizedSingleCliffordFilter, single) ||
        !close(reported.rawNormalizedFiniteSequenceFilterPerClifford, finite) ||
        !close(reported.normalizedFiniteSequenceFilterPerClifford, Math.max(0, finite))
      )
        return mismatch('Independent quadrature and finite expectation recurrence differs');
      if (reported.asymptotic === null) {
        const D = dagger(lambda);
        let power = D;
        for (let i = 1; i <= 16; i++) {
          if (normInf(power) < 0.999 - tol)
            return mismatch('Numerically contracting asymptotic series omitted');
          if (i < 16) power = matmul(power, D);
        }
      }
      if (reported.asymptotic !== null) {
        const a = reported.asymptotic,
          powerN = a.contractionPower;
        if (!safe(powerN, 1, 16) || a.seriesTerms !== r.maximumSeriesTerms)
          return mismatch('Original asymptotic contraction population invalid');
        const D = dagger(lambda);
        let power = D,
          prefix = 1;
        for (let i = 1; i < powerN; i++) {
          prefix += normInf(power);
          power = matmul(power, D);
        }
        const rho = normInf(power);
        if (rho >= 0.999 || !close(rho, a.contractionInfinityNorm))
          return mismatch('Original numerical matrix contraction not independently reproduced');
        let meanSum = zeroV(),
          tailU = u;
        for (let i = 0; i < r.maximumSeriesTerms; i++) {
          meanSum = plus(mean, row(meanSum, lambda));
          tailU = row(tailU, D);
        }
        const asym = single + 2 * inner(u, meanSum).re,
          tail =
            (2 * tailU.reduce((s, x) => s + abs(x), 0) * Math.max(...mean.map(abs)) * prefix) /
            (1 - rho);
        if (
          !close(a.normalizedFilter, asym) ||
          !close(a.analyticGeometricTailEstimateExcludingRoundoff, tail)
        )
          return mismatch('Independent numerical asymptotic expectation or geometric tail differs');
      }
    }
    const expected = {
        staticFilter: c.staticFilter,
        staticReplay,
        rows: c.rows,
        requiredWork: work,
        scale: 'multiply-normalized-filter-by-common-physical-pulse-duration-squared' as const,
        numericalOnly: true as const,
        rigorousFloatingPointErrorBoundEstablished: false as const,
        physicalNoiseCalibrationOrHardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'evaluated-declared-RB-finite-frequency-detuning-filter') ||
      !Object.is(
        p.scope,
        'numerical-declared-uniform-Clifford-square-pulse-finite-frequency-RB-filter',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original declared RB numerical filter certificate differs');
    return {
      status: 'independently-reproduced-declared-RB-finite-frequency-filter' as const,
      certificate: {
        artifactDigest: digest,
        maximumObservedDisagreement,
        independentReplayWork: required,
        numericalOnly: true as const,
        rigorousFloatingPointErrorBoundEstablished: false as const,
        physicalNoiseCalibrationOrHardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
