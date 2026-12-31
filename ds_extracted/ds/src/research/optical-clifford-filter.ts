/** Stable analytic form factors for the optical virtual-Z Clifford compilation
 * of arXiv:2612.46369v1, Supplement IX.2–IX.4. Small-error stationary model.
 */
export interface OpticalCliffordFilterRequest {
  readonly rabiHz: number;
  readonly idleSeconds: number;
  readonly frequencyHz: number;
  readonly intensityProbeShiftHz?: number;
  /** Optional finite stationary-pulse structure factor (boundary envelopes
   * are still ignored, as in the asymptotic model). */
  readonly pulseCount?: number;
}
function validate(r: OpticalCliffordFilterRequest) {
  if (
    !Number.isFinite(r.rabiHz) ||
    r.rabiHz <= 0 ||
    r.rabiHz > 1e9 ||
    !Number.isFinite(r.idleSeconds) ||
    r.idleSeconds < 0 ||
    r.idleSeconds > 1 ||
    !Number.isFinite(r.frequencyHz) ||
    r.frequencyHz < 0 ||
    r.frequencyHz > 1e9 ||
    !Number.isFinite(r.intensityProbeShiftHz ?? 0) ||
    Math.abs(r.intensityProbeShiftHz ?? 0) > 1e9 ||
    (r.pulseCount !== undefined &&
      (!Number.isSafeInteger(r.pulseCount) || r.pulseCount < 1 || r.pulseCount > 2000))
  )
    throw new RangeError('Invalid optical Clifford filter parameters');
  const tp = 1 / (4 * r.rabiHz);
  if (!Number.isFinite(tp) || tp > 1)
    throw new RangeError('Pulse duration outside bounded filter model');
  return tp;
}
function sinc(x: number): number {
  if (Math.abs(x) < 1e-4) {
    const x2 = x * x;
    return 1 - x2 / 6 + (x2 * x2) / 120;
  }
  return Math.sin(x) / x;
}
/** Integral of cos(k*u + shift) over [0, duration], stable at k=0. */
function cosineIntegral(k: number, shift: number, duration: number): number {
  return duration * sinc((k * duration) / 2) * Math.cos(shift + (k * duration) / 2);
}
function factors(r: OpticalCliffordFilterRequest) {
  const tp = validate(r),
    tw = r.idleSeconds,
    T = tp + tw,
    omega = 2 * Math.PI * r.frequencyHz,
    Omega = 2 * Math.PI * r.rabiHz,
    a = tw / 2;
  // Two symmetric cos-envelope wings and the central plateau. Direct
  // shifted-frequency integrals remove the apparent omega=Omega pole.
  const wing =
    cosineIntegral(omega + Omega, omega * a, tp) + cosineIntegral(omega - Omega, omega * a, tp);
  const plateau = tw * sinc(omega * a);
  const sideband =
    cosineIntegral(Omega - omega, -omega * a, tp) - cosineIntegral(Omega + omega, omega * a, tp);
  const rectangular = tp * sinc((omega * tp) / 2);
  const c = Math.cos(2 * omega * T);
  const asymB = (73 + 5 * c) / (6 * (13 + 5 * c));
  const asymC = 1 + Math.cos(omega * T) / 3;
  let B = asymB,
    C = asymC,
    finiteBDeviationUpper = 0;
  if (r.pulseCount !== undefined) {
    const N = r.pulseCount;
    B = 1;
    let g = -1 / 6;
    for (let l = 1; 2 * l < N; l++) {
      B += 2 * (1 - (2 * l) / N) * g * Math.cos(2 * l * omega * T);
      g *= -1 / 5;
    }
    C = 1 + ((1 - 1 / N) * Math.cos(omega * T)) / 3;
    finiteBDeviationUpper = 25 / (24 * N);
    if (Math.abs(B - asymB) > finiteBDeviationUpper + 1e-12)
      throw new Error('Stationary finite structure deviation invariant');
  }
  const frequencyForm = wing + plateau;
  return {
    tp,
    tw,
    T,
    Omega,
    B,
    C,
    asymB,
    asymC,
    finiteBDeviationUpper,
    frequencyForm,
    intensityForm: wing,
    sidebandForm: sideband,
    rectangularForm: rectangular,
  };
}
export function evaluateOpticalCliffordFilter(r: OpticalCliffordFilterRequest) {
  const f = factors(r),
    delta = 2 * Math.PI * (r.intensityProbeShiftHz ?? 0);
  const frequencyFilter = f.B * f.frequencyForm ** 2;
  const transverseIntensityFilter = f.B * f.intensityForm ** 2;
  const longitudinalIntensityFilter = f.C * f.rectangularForm ** 2;
  const sidebandFilter = f.B * f.sidebandForm ** 2;
  // Algebraically eliminate chi and Omega_I so zero probe shift is regular.
  const frequencyNoiseWeight = ((2 * Math.PI ** 2) / 3) * frequencyFilter;
  const relativeIntensityNoiseWeight =
    (delta ** 2 * transverseIntensityFilter + (f.Omega / 2) ** 2 * longitudinalIntensityFilter) / 6;
  return {
    ...f,
    frequencyFilter,
    transverseIntensityFilter,
    longitudinalIntensityFilter,
    sidebandFilter,
    frequencyNoiseWeight,
    relativeIntensityNoiseWeight,
    sidebandErrorPerEtaSquared: (f.Omega ** 2 / 6) * sidebandFilter,
  };
}
export interface OpticalNoiseBandRequest extends Omit<OpticalCliffordFilterRequest, 'frequencyHz'> {
  /** Integrated one-sided spectral mass in each disjoint bin. Shape unknown.
   * FN mass in Hz²; relative-intensity mass dimensionless. */
  readonly bands: ReadonlyArray<{
    readonly lowerHz: number;
    readonly upperHz: number;
    readonly frequencyNoiseMass: number;
    readonly relativeIntensityMass: number;
  }>;
  readonly trapFrequencyHz?: number;
  readonly lambDickeEta?: number;
}
/** Analytic Lipschitz enclosure of the first-order model for each spectral
 * mass bin, not a quadrature claim requiring a flat or sampled PSD. The
 * floating implementation is not a directed-rounding interval proof.
 */
export function boundOpticalNoiseBandLedger(r: OpticalNoiseBandRequest) {
  const f0 = factors({ ...r, frequencyHz: 0 });
  if (r.bands.length > 4096) throw new RangeError('Too many spectral bands');
  if ((r.trapFrequencyHz === undefined) !== (r.lambDickeEta === undefined))
    throw new RangeError('Trap frequency and Lamb–Dicke factor must be supplied together');
  let previousUpper = -1;
  const maxT = f0.tp + f0.tw / 2,
    Bmax = 17 / 12,
    Cmax = 4 / 3;
  // |(L^2)'| <= 4*pi*t_max*||envelope||_1^2. Use envelope support
  // length for the L1 upper. Structure derivative bound holds in both modes.
  const Bprime = (25 * Math.PI * f0.T) / 8,
    Cprime = (2 * Math.PI * f0.T) / 3;
  const fnA = 2 * f0.tp + f0.tw,
    inA = 2 * f0.tp,
    rectA = f0.tp;
  const derivative = (support: number, amplitude: number, b: number, bprime: number) =>
    (4 * Math.PI * support * b + bprime) * amplitude ** 2;
  const fnScale = (2 * Math.PI ** 2) / 3,
    delta = 2 * Math.PI * (r.intensityProbeShiftHz ?? 0),
    rate = f0.Omega / 2;
  const fnUpper = fnScale * Bmax * fnA ** 2,
    fnLipschitz = fnScale * derivative(maxT, fnA, Bmax, Bprime);
  const inUpper = (delta ** 2 * Bmax * inA ** 2 + rate ** 2 * Cmax * rectA ** 2) / 6;
  const inLipschitz =
    (delta ** 2 * derivative(maxT, inA, Bmax, Bprime) +
      rate ** 2 * derivative(f0.tp / 2, rectA, Cmax, Cprime)) /
    6;
  const bounds = (
    weight: number,
    halfWidth: number,
    lipschitz: number,
    globalUpper: number,
    mass: number,
  ) => {
    const lower = Math.max(0, weight - lipschitz * halfWidth) * mass;
    const upper = Math.min(globalUpper, weight + lipschitz * halfWidth) * mass;
    if (
      !Number.isFinite(lower) ||
      !Number.isFinite(upper) ||
      lower > upper + 1e-12 * Math.max(1, upper)
    )
      throw new RangeError('Spectral bound exceeds numeric model');
    return { lower, upper };
  };
  const bands = r.bands.map((band) => {
    if (
      !Number.isFinite(band.lowerHz) ||
      !Number.isFinite(band.upperHz) ||
      band.lowerHz < 0 ||
      band.upperHz < band.lowerHz ||
      band.upperHz > 1e9 ||
      band.lowerHz < previousUpper ||
      !Number.isFinite(band.frequencyNoiseMass) ||
      band.frequencyNoiseMass < 0 ||
      !Number.isFinite(band.relativeIntensityMass) ||
      band.relativeIntensityMass < 0
    )
      throw new RangeError('Invalid ordered disjoint spectral band');
    previousUpper = band.upperHz;
    const half = (band.upperHz - band.lowerHz) / 2;
    const filter = evaluateOpticalCliffordFilter({ ...r, frequencyHz: band.lowerHz + half });
    return {
      ...band,
      frequencyNoise: bounds(
        filter.frequencyNoiseWeight,
        half,
        fnLipschitz,
        fnUpper,
        band.frequencyNoiseMass,
      ),
      relativeIntensityNoise: bounds(
        filter.relativeIntensityNoiseWeight,
        half,
        inLipschitz,
        inUpper,
        band.relativeIntensityMass,
      ),
    };
  });
  let sideband = 0;
  if (r.trapFrequencyHz !== undefined && r.lambDickeEta !== undefined) {
    if (!Number.isFinite(r.lambDickeEta) || r.lambDickeEta < 0 || r.lambDickeEta > 0.3)
      throw new RangeError('Lamb–Dicke factor outside declared small-noise model');
    sideband =
      r.lambDickeEta ** 2 *
      evaluateOpticalCliffordFilter({ ...r, frequencyHz: r.trapFrequencyHz })
        .sidebandErrorPerEtaSquared;
  }
  const lower = bands.reduce(
    (sum, b) => sum + b.frequencyNoise.lower + b.relativeIntensityNoise.lower,
    sideband,
  );
  const upper = bands.reduce(
    (sum, b) => sum + b.frequencyNoise.upper + b.relativeIntensityNoise.upper,
    sideband,
  );
  if (!Number.isFinite(lower) || !Number.isFinite(upper))
    throw new RangeError('Optical ledger overflow');
  return {
    bands,
    sidebandModelError: sideband,
    modeledErrorLower: lower,
    modeledErrorUpper: upper,
    scope: 'first-order-stationary-model-not-device-fidelity-bound' as const,
  };
}

export interface OpticalDriveSelectionRequest extends Omit<
  OpticalNoiseBandRequest,
  'rabiHz' | 'idleSeconds'
> {
  readonly maxBlockSeconds: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly rabiHz: number;
    readonly idleSeconds: number;
    /** Caller-declared additive bounds (e.g. scattering/thermal contributions). */
    readonly additionalErrorLower: number;
    readonly additionalErrorUpper: number;
  }>;
}
/** Select the minimum upper model error under a hard pulse+idle duration cap.
 * Interval overlap is explicit; not a hardware calibration recommendation.
 */
export function selectOpticalDriveByModel(r: OpticalDriveSelectionRequest) {
  if (
    !Number.isFinite(r.maxBlockSeconds) ||
    r.maxBlockSeconds <= 0 ||
    r.candidates.length < 1 ||
    r.candidates.length > 128
  )
    throw new RangeError('Invalid bounded optical drive selection');
  const ids = new Set<string>();
  const candidates = r.candidates.map((candidate) => {
    if (
      !candidate.id ||
      ids.has(candidate.id) ||
      !Number.isFinite(candidate.additionalErrorLower) ||
      !Number.isFinite(candidate.additionalErrorUpper) ||
      candidate.additionalErrorLower < 0 ||
      candidate.additionalErrorUpper < candidate.additionalErrorLower
    )
      throw new RangeError('Invalid drive candidate or additional error interval');
    ids.add(candidate.id);
    const duration = validate({ ...r, ...candidate, frequencyHz: 0 }) + candidate.idleSeconds;
    const modeled = boundOpticalNoiseBandLedger({ ...r, ...candidate });
    const lower = modeled.modeledErrorLower + candidate.additionalErrorLower,
      upper = modeled.modeledErrorUpper + candidate.additionalErrorUpper;
    if (!Number.isFinite(lower) || !Number.isFinite(upper))
      throw new RangeError('Drive model error overflow');
    return { id: candidate.id, duration, lower, upper, admitted: duration <= r.maxBlockSeconds };
  });
  const admitted = candidates
    .filter((c) => c.admitted)
    .sort(
      (a, b) =>
        a.upper - b.upper || a.duration - b.duration || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const best = admitted[0];
  return {
    candidates,
    selectedId: best?.id ?? null,
    strictlySeparatedInModel:
      best !== undefined && admitted.slice(1).every((c) => best.upper < c.lower),
    scope: 'conditional-model-selection-not-hardware-calibration' as const,
  };
}
