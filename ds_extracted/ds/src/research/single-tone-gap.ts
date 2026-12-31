/** Two-time-point, fixed-shot single-tone gap evidence; not a spectral estimator for mixed tones. */
export interface QuadratureShotCounts {
  readonly contextId: string;
  readonly executionId: string;
  readonly seriesId: string;
  readonly quadrature: 'real' | 'imaginary';
  readonly time: number;
  readonly plus: number;
  readonly minus: number;
}
export interface ComplexShotSample {
  readonly real: QuadratureShotCounts;
  readonly imaginary: QuadratureShotCounts;
}
export interface SingleToneTimePair {
  readonly seriesId: string;
  /** Samples at zero and at the shared positive timeStep, with the same complex amplitude. */
  readonly zero: ComplexShotSample;
  readonly later: ComplexShotSample;
}
interface CommonGapRequest {
  readonly contextId: string;
  /** Units with hbar=1. The true signed gap times timeStep must be strictly inside (-pi,pi). */
  readonly timeStep: number;
  readonly confidence: number;
  /** The caller must independently justify one frequency in each series and the gap prior. */
  readonly assumeSingleToneAndNyquistGap: boolean;
}
export type SingleToneGapRequest = CommonGapRequest &
  (
    | { readonly mode: 'direct'; readonly direct: SingleToneTimePair }
    | {
        readonly mode: 'independent';
        readonly first: SingleToneTimePair;
        readonly second: SingleToneTimePair;
      }
  );
export interface SingleToneGapReport {
  readonly status: 'bounded' | 'amplitude-unresolved' | 'alias-boundary' | 'inconsistent-evidence';
  readonly mode: SingleToneGapRequest['mode'];
  readonly contextId: string;
  readonly confidence: number;
  readonly shots: string;
  readonly phaseInterval: readonly [number, number] | null;
  readonly gapInterval: readonly [number, number] | null;
}
interface PhaseDisk {
  readonly phase: number;
  readonly radius: number;
  readonly magnitudeInterval: readonly [number, number];
  readonly status: 'bounded' | 'amplitude-unresolved' | 'inconsistent-evidence';
}
const TAU = 2 * Math.PI;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
// A small explicit numerical guard (not a proof of correctly rounded transcendental math).
const PAD = 64 * Number.EPSILON;
/** Simultaneous Hoeffding bounds on raw +/-1 quadrature readout means. Each
 * confidence rectangle is contained in a disk; a disk that excludes the origin
 * bounds its phase by asin(radius/center magnitude). Initial complex phase
 * cancels using both samples. Independent-arm subtraction is performed on the
 * circle, not by subtracting two independently unwrapped aliases. The strict
 * Nyquist prior concerns only the desired gap, not each absolute energy.
 * A disjoint magnitude interval can refute the single-tone premise, not prove it.
 * The caller supplies the fixed experiment and assumptions; this does not establish
 * them, achieve the paper's super-resolution scaling, or establish hardware cost. */
export function boundSingleToneEnergyGap(request: SingleToneGapRequest): SingleToneGapReport {
  const { contextId, timeStep, confidence, mode } = request;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isFinite(timeStep) ||
    timeStep <= 0 ||
    !Number.isFinite(Math.PI / timeStep) ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1 ||
    typeof request.assumeSingleToneAndNyquistGap !== 'boolean' ||
    !request.assumeSingleToneAndNyquistGap ||
    !['direct', 'independent'].includes(mode)
  )
    throw new RangeError('Invalid single-tone gap context, time, confidence or assumptions');
  const pairs = mode === 'direct' ? [request.direct] : [request.first, request.second];
  if (
    pairs.some((pair) => typeof pair.seriesId !== 'string' || !pair.seriesId.trim()) ||
    new Set(pairs.map((pair) => pair.seriesId)).size !== pairs.length
  )
    throw new RangeError('Invalid or duplicate single-tone series');
  const unionSize = pairs.length * 4;
  const logTerm = Math.log(2 * unionSize) - Math.log1p(-confidence);
  const ids = new Set<string>();
  let shots = 0n;
  function coordinate(
    raw: QuadratureShotCounts,
    seriesId: string,
    quadrature: QuadratureShotCounts['quadrature'],
    time: number,
  ): { mean: number; radius: number } {
    if (
      raw.contextId !== contextId ||
      raw.seriesId !== seriesId ||
      raw.quadrature !== quadrature ||
      raw.time !== time ||
      typeof raw.executionId !== 'string' ||
      !raw.executionId.trim() ||
      ids.has(raw.executionId) ||
      !Number.isSafeInteger(raw.plus) ||
      raw.plus < 0 ||
      !Number.isSafeInteger(raw.minus) ||
      raw.minus < 0 ||
      !Number.isSafeInteger(raw.plus + raw.minus) ||
      raw.plus + raw.minus === 0
    )
      throw new RangeError('Invalid or reused quadrature execution counts');
    ids.add(raw.executionId);
    const n = raw.plus + raw.minus;
    shots += BigInt(n);
    return { mean: (raw.plus - raw.minus) / n, radius: Math.sqrt((2 * logTerm) / n) + PAD };
  }
  function disk(sample: ComplexShotSample, seriesId: string, time: number): PhaseDisk {
    const x = coordinate(sample.real, seriesId, 'real', time),
      y = coordinate(sample.imaginary, seriesId, 'imaginary', time);
    const magnitude = Math.hypot(x.mean, y.mean);
    const r = Math.hypot(x.radius, y.radius) + PAD;
    const magnitudeInterval: [number, number] = [
      Math.max(0, magnitude - r - PAD),
      Math.min(1, magnitude + r + PAD),
    ];
    if (magnitude - r > 1 + PAD)
      return { status: 'inconsistent-evidence', phase: 0, radius: Math.PI, magnitudeInterval };
    if (magnitude <= r + PAD)
      return { status: 'amplitude-unresolved', phase: 0, radius: Math.PI, magnitudeInterval };
    return {
      status: 'bounded',
      magnitudeInterval,
      phase: Math.atan2(y.mean, x.mean),
      radius: Math.asin(Math.min(1, r / (magnitude - PAD))) + PAD,
    };
  }
  const phases = pairs.map(
    (pair) =>
      [disk(pair.zero, pair.seriesId, 0), disk(pair.later, pair.seriesId, timeStep)] as const,
  );
  const common = { contextId, confidence, mode, shots: shots.toString() };
  function reject(status: Exclude<SingleToneGapReport['status'], 'bounded'>): SingleToneGapReport {
    return { ...common, status, phaseInterval: null, gapInterval: null };
  }
  const all = phases.flat();
  if (
    all.some((d) => d.status === 'inconsistent-evidence') ||
    phases.some(
      ([a, b]) =>
        a.magnitudeInterval[0] > b.magnitudeInterval[1] ||
        b.magnitudeInterval[0] > a.magnitudeInterval[1],
    )
  )
    return reject('inconsistent-evidence');
  if (all.some((d) => d.status === 'amplitude-unresolved')) return reject('amplitude-unresolved');
  const increments = phases.map(([zero, later]) => later.phase - zero.phase);
  const estimated = wrap(increments[0]! - (increments[1] ?? 0));
  const radius = all.reduce((sum, d) => sum + d.radius, PAD);
  const low = estimated - radius - PAD,
    high = estimated + radius + PAD;
  // A confidence arc touching the cut cannot produce a single linear interval.
  // Never return one side as if its branch were known.
  if (radius >= TAU / 2 || low <= -Math.PI + PAD || high >= Math.PI - PAD)
    return reject('alias-boundary');
  const loGap = low / timeStep,
    hiGap = high / timeStep;
  if (!Number.isFinite(loGap) || !Number.isFinite(hiGap))
    throw new RangeError('Nonfinite energy gap scale');
  const gapPad = PAD * Math.max(1, Math.abs(loGap), Math.abs(hiGap));
  const gap: [number, number] = [loGap - gapPad, hiGap + gapPad];
  if (gap.some((v) => !Number.isFinite(v))) throw new RangeError('Nonfinite energy gap interval');
  return { ...common, status: 'bounded', phaseInterval: [low, high], gapInterval: gap };
}
