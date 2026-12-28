/**
 * Budget-bounded single-coordinate search for expectation-valued objectives.
 * The spectral-range commutator bound applies to one or several occurrences
 * of a tied parameter with fixed intervening operations. It does not apply
 * to CVaR or arbitrary nonlinear objectives. The certificate is conditional
 * on the declared generator/observable ranges and deterministic sample bounds.
 */

export interface SpectralCoordinateRequest {
  readonly angleMin: number;
  readonly angleMax: number;
  readonly observableMin: number;
  readonly observableMax: number;
  /** Upper bounds on max eigenvalue - min eigenvalue for every occurrence. */
  readonly generatorRangeUpperBounds: readonly number[];
  readonly maxEvaluations: number;
  readonly gapTolerance: number;
  readonly seedAngle?: number;
}

export interface CoordinateObservation {
  readonly estimate: number;
  /** Declared deterministic absolute error bound, not a sampling standard error. */
  readonly absoluteErrorBound: number;
}

export interface CoordinateSample {
  readonly angle: number;
  readonly lower: number;
  readonly upper: number;
}

export interface SpectralCoordinateResult {
  readonly status: 'gap-within-tolerance' | 'evaluation-budget' | 'precision-limit';
  readonly lipschitzUpperBound: number;
  readonly bestAngle: number;
  readonly globalLowerBound: number;
  readonly bestUpperBound: number;
  readonly absoluteGapUpperBound: number;
  readonly evaluations: number;
  readonly samples: readonly CoordinateSample[];
}

/** Directed adjacent binary64 values. */
function up(x: number): number {
  if (x === Infinity || Number.isNaN(x)) return x;
  if (x === -Infinity) return -Number.MAX_VALUE;
  if (x === 0) return Number.MIN_VALUE;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  view.setBigUint64(0, x > 0 ? bits + 1n : bits - 1n);
  return view.getFloat64(0);
}

function down(x: number): number {
  return -up(-x);
}

function positiveDifferenceUpper(high: number, low: number): number {
  return high === low ? 0 : up(high - low);
}

function nonnegativeProductUpper(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : up(a * b);
}

function positiveSumUpper(a: number, b: number): number {
  return a === 0 || b === 0 ? a + b : up(a + b);
}

/** ||[G,O]|| <= ΔG ΔO / 2 after subtracting spectral midpoints. For tied
 * coordinates the product rule sums the occurrence bounds. */
export function coordinateLipschitzUpperBound(
  observableMin: number,
  observableMax: number,
  generatorRangeUpperBounds: readonly number[],
): number {
  if (
    !Number.isFinite(observableMin) ||
    !Number.isFinite(observableMax) ||
    observableMax < observableMin ||
    !Number.isFinite(observableMax - observableMin) ||
    generatorRangeUpperBounds.length === 0 ||
    Array.from(generatorRangeUpperBounds).some((x) => !Number.isFinite(x) || x < 0)
  ) {
    throw new RangeError('invalid observable or generator spectral range');
  }
  const range = positiveDifferenceUpper(observableMax, observableMin);
  if (!Number.isFinite(range)) throw new RangeError('observable range overflow');
  const sum = generatorRangeUpperBounds.reduce(positiveSumUpper, 0);
  if (!Number.isFinite(sum)) throw new RangeError('generator range sum overflow');
  const half = range === 0 ? 0 : up(range / 2);
  const result = nonnegativeProductUpper(half, sum);
  if (!Number.isFinite(result)) throw new RangeError('coordinate Lipschitz bound overflow');
  return result;
}

/** Branch and bound by nearest-endpoint Lipschitz cones. Every angle in
 * [a,b] lies within half its width of an observed endpoint. Use its lower
 * observation bound minus a conservative upper distance allowance. No
 * periodicity, Fourier reconstruction, or two-eigenvalue assumption needed.
 */
export function searchSpectralCoordinate(
  request: SpectralCoordinateRequest,
  evaluate: (angle: number) => CoordinateObservation,
): SpectralCoordinateResult {
  const { angleMin, angleMax, observableMin, observableMax } = request;
  if (
    !Number.isFinite(angleMin) ||
    !Number.isFinite(angleMax) ||
    angleMax < angleMin ||
    !Number.isFinite(angleMax - angleMin) ||
    !Number.isSafeInteger(request.maxEvaluations) ||
    request.maxEvaluations < 2 ||
    request.maxEvaluations > 4096 ||
    !Number.isFinite(request.gapTolerance) ||
    request.gapTolerance < 0
  ) {
    throw new RangeError('invalid coordinate search domain or evaluation budget');
  }
  if (
    request.seedAngle !== undefined &&
    (!Number.isFinite(request.seedAngle) ||
      request.seedAngle < angleMin ||
      request.seedAngle > angleMax)
  ) {
    throw new RangeError('seed angle outside search interval');
  }
  if (
    request.seedAngle !== undefined &&
    request.seedAngle !== angleMin &&
    request.seedAngle !== angleMax &&
    request.maxEvaluations < 3
  ) {
    throw new RangeError('evaluation budget cannot include both endpoints and the interior seed');
  }
  const lipschitz = coordinateLipschitzUpperBound(
    observableMin,
    observableMax,
    request.generatorRangeUpperBounds,
  );
  const observableRange = positiveDifferenceUpper(observableMax, observableMin);
  const samples: CoordinateSample[] = [];
  const byAngle = new Map<number, CoordinateSample>();

  function observe(angle: number): void {
    if (byAngle.has(angle)) return;
    const value = evaluate(angle);
    if (
      !Number.isFinite(value.estimate) ||
      !Number.isFinite(value.absoluteErrorBound) ||
      value.absoluteErrorBound < 0
    )
      throw new RangeError('invalid deterministic coordinate observation');
    const lower = Math.max(observableMin, down(value.estimate - value.absoluteErrorBound));
    const upper = Math.min(observableMax, up(value.estimate + value.absoluteErrorBound));
    if (lower > upper) throw new Error('observation contradicts declared observable bounds');
    for (const previous of samples) {
      const distance = positiveDifferenceUpper(
        Math.max(angle, previous.angle),
        Math.min(angle, previous.angle),
      );
      const allowance = Math.min(observableRange, nonnegativeProductUpper(lipschitz, distance));
      if (lower > up(previous.upper + allowance) || previous.lower > up(upper + allowance)) {
        throw new Error('observations contradict declared spectral Lipschitz bound');
      }
    }
    const sample = { angle, lower, upper };
    byAngle.set(angle, sample);
    samples.push(sample);
    samples.sort((a, b) => a.angle - b.angle);
  }

  observe(angleMin);
  observe(angleMax);
  if (request.seedAngle !== undefined && samples.length < request.maxEvaluations)
    observe(request.seedAngle);

  for (;;) {
    let best = samples[0]!;
    for (const point of samples) {
      if (point.upper < best.upper) best = point;
    }
    let lower = samples.length === 1 ? samples[0]!.lower : Infinity;
    let split: { left: number; right: number; width: number } | null = null;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1]!;
      const b = samples[i]!;
      const width = positiveDifferenceUpper(b.angle, a.angle);
      const halfWidth = up(width / 2);
      const allowance = Math.min(observableRange, nonnegativeProductUpper(lipschitz, halfWidth));
      const intervalLower = Math.max(observableMin, down(Math.min(a.lower, b.lower) - allowance));
      if (
        intervalLower < lower ||
        (intervalLower === lower && (split === null || width > split.width))
      ) {
        lower = intervalLower;
        split = { left: a.angle, right: b.angle, width };
      }
    }
    if (lower > best.upper) throw new Error('coordinate bound contradiction');
    const gap = positiveDifferenceUpper(best.upper, lower);
    const result = (status: SpectralCoordinateResult['status']): SpectralCoordinateResult => ({
      status,
      lipschitzUpperBound: lipschitz,
      bestAngle: best.angle,
      globalLowerBound: lower,
      bestUpperBound: best.upper,
      absoluteGapUpperBound: gap,
      evaluations: samples.length,
      samples: [...samples],
    });
    if (gap <= request.gapTolerance) return result('gap-within-tolerance');
    if (samples.length >= request.maxEvaluations) return result('evaluation-budget');
    if (split === null) return result('precision-limit');
    const middle = split.left + (split.right - split.left) / 2;
    if (middle <= split.left || middle >= split.right) return result('precision-limit');
    observe(middle);
  }
}
