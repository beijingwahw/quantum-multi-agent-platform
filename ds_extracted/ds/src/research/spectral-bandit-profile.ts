/** Leading scaling factors for declared spectral bands, not an oracle implementation. */
export interface SpectralBand {
  readonly id: string;
  readonly multiplicity: number;
  /** Enclosures on excitation energies relative to the actual ground energy. */
  readonly gapLower: number;
  readonly gapUpper: number;
  readonly guidingMass?: readonly [number, number];
}
export interface SpectralBanditRequest {
  readonly contextId: string;
  readonly alpha: number;
  readonly dimension: number;
  readonly groundMultiplicity: number;
  readonly energyTolerance: number;
  readonly excitationBands: readonly SpectralBand[];
  readonly guidingGroundMass?: readonly [number, number];
  readonly access: {
    readonly controlledEvolution: boolean;
    readonly controlledInverse: boolean;
    readonly controlledGuide?: boolean;
    readonly controlledGuideInverse?: boolean;
  };
}
export interface LogScalingInterval {
  readonly logLower: number;
  /** null means not bounded by the supplied evidence, not a zero cost. */
  readonly logUpper: number | null;
  readonly lower: number | null;
  readonly upper: number | null;
}
export interface SpectralBanditProfile {
  readonly contextId: string;
  readonly excitationGapInterval: readonly [number, number] | null;
  readonly effectiveDimensionInterval: readonly [number, number] | null;
  readonly uniqueGroundLeading: LogScalingInterval | null;
  readonly coldPacLeading: LogScalingInterval;
  readonly guidedPacLeading: LogScalingInterval | null;
  readonly guaranteedOverlapAmplitude: number | null;
  readonly selectedLeadingComparison:
    'guided-leading-lower' | 'cold-leading-lower' | 'overlap-or-unresolved';
  readonly declaredControlledOracleReady: boolean;
  readonly declaredGuidedOracleReady: boolean;
}
const PAD = 128 * Number.EPSILON,
  NEG = -Infinity;
function logAdd(a: number, b: number): number {
  if (a === NEG) return b;
  if (b === NEG) return a;
  const m = Math.max(a, b);
  return m + Math.log1p(Math.exp(Math.min(a, b) - m));
}
function scaling(lo: number, hi: number | null, guard: number): LogScalingInterval {
  const pad = guard + PAD * Math.max(1, Math.abs(lo), Math.abs(hi ?? lo));
  const logLower = lo - pad,
    logUpper = hi === null ? null : hi + pad;
  const display = (x: number | null) =>
    x === null || !Number.isFinite(Math.exp(x)) ? null : Math.exp(x);
  return { logLower, logUpper, lower: display(logLower), upper: display(logUpper) };
}
function massRange(v: readonly [number, number]): void {
  if (!Number.isFinite(v[0]) || !Number.isFinite(v[1]) || v[0] < 0 || v[1] > 1 || v[0] > v[1])
    throw new RangeError('Invalid guiding probability mass interval');
}
function sum(v: readonly number[]): number {
  let s = 0,
    c = 0;
  for (const x of v) {
    const y = x - c,
      t = s + y;
    c = t - s - y;
    s = t;
  }
  return s;
}
function extremum(
  coefficients: readonly number[],
  weights: ReadonlyArray<readonly [number, number]>,
  maximize: boolean,
): number {
  const w = weights.map((x) => x[0]);
  let rest = Math.max(0, 1 - sum(w));
  const order = coefficients
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (maximize ? b.c - a.c : a.c - b.c));
  for (const { i } of order) {
    const inc = Math.min(rest, weights[i]![1] - w[i]!);
    w[i]! += inc;
    rest -= inc;
  }
  return sum(w.map((v, i) => v * coefficients[i]!));
}
/** arXiv:2612.40272v1 Theorems 1.1–1.3 distinguish unique-ground
 * preparation from energy-PAC tasks. The exact leading Γ factor weights
 * every excited eigenspace by inverse squared gap; a grouped band needs
 * its multiplicity, not merely the number of distinct energy values.
 * With a guide, bounded weights are allocated conservatively over the
 * spectrum to enclose the clipped weighted complexity. The reported
 * scaling omits algorithmic constants, polylog factors, implementation
 * and state preparation costs. Access flags are declarations only. */
export function evaluateSpectralBanditProfile(
  request: SpectralBanditRequest,
): SpectralBanditProfile {
  const {
    contextId,
    alpha,
    dimension,
    groundMultiplicity,
    energyTolerance: eps,
    excitationBands,
    access,
  } = request;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isFinite(alpha) ||
    alpha <= 0 ||
    !Number.isSafeInteger(dimension) ||
    dimension < 2 ||
    !Number.isSafeInteger(groundMultiplicity) ||
    groundMultiplicity < 1 ||
    groundMultiplicity > dimension ||
    !Number.isFinite(eps) ||
    eps <= 0 ||
    eps > 2 * alpha ||
    excitationBands.length > 65536 ||
    typeof access.controlledEvolution !== 'boolean' ||
    typeof access.controlledInverse !== 'boolean' ||
    (access.controlledGuide !== undefined && typeof access.controlledGuide !== 'boolean') ||
    (access.controlledGuideInverse !== undefined &&
      typeof access.controlledGuideInverse !== 'boolean')
  )
    throw new RangeError('Invalid spectral bandit context or spectral dimension');
  const ids = new Set<string>();
  let count = BigInt(groundMultiplicity),
    gapLo = Infinity,
    gapHi = Infinity;
  let lowerLogGamma = NEG,
    upperLogGamma = NEG,
    unbounded = false;
  const logAlpha = Math.log(alpha);
  let logScale = Math.max(1, Math.abs(logAlpha), Math.abs(Math.log(eps)));
  for (const b of excitationBands) {
    if (
      typeof b.id !== 'string' ||
      !b.id.trim() ||
      ids.has(b.id) ||
      !Number.isSafeInteger(b.multiplicity) ||
      b.multiplicity < 1 ||
      !Number.isFinite(b.gapLower) ||
      !Number.isFinite(b.gapUpper) ||
      b.gapLower < 0 ||
      b.gapUpper <= 0 ||
      b.gapLower > b.gapUpper ||
      b.gapUpper > 2 * alpha
    )
      throw new RangeError('Invalid or duplicate excitation band');
    ids.add(b.id);
    count += BigInt(b.multiplicity);
    gapLo = Math.min(gapLo, b.gapLower);
    gapHi = Math.min(gapHi, b.gapUpper);
    logScale = Math.max(
      logScale,
      Math.abs(Math.log(b.gapUpper)),
      b.gapLower === 0 ? 0 : Math.abs(Math.log(b.gapLower)),
    );
    lowerLogGamma = logAdd(
      lowerLogGamma,
      Math.log(b.multiplicity) + 2 * (logAlpha - Math.log(b.gapUpper)),
    );
    if (b.gapLower === 0) unbounded = true;
    else
      upperLogGamma = logAdd(
        upperLogGamma,
        Math.log(b.multiplicity) + 2 * (logAlpha - Math.log(b.gapLower)),
      );
  }
  if (count !== BigInt(dimension))
    throw new RangeError('Spectral multiplicities must cover the declared Hilbert space');
  const guard = PAD * logScale * (excitationBands.length + 1);
  const coldLog = logAlpha - Math.log(eps) + 0.5 * Math.log(dimension),
    coldPacLeading = scaling(coldLog, coldLog, guard);
  const excitationGapInterval: readonly [number, number] | null =
    excitationBands.length === 0 ? null : [gapLo, gapHi];
  const uniqueGroundLeading =
    groundMultiplicity === 1
      ? scaling(0.5 * lowerLogGamma, unbounded ? null : 0.5 * upperLogGamma, guard)
      : null;
  let effectiveDimensionInterval: readonly [number, number] | null = null;
  if (uniqueGroundLeading) {
    const lo =
      gapLo === 0
        ? 1
        : Math.min(
            dimension - 1,
            Math.max(
              1,
              Math.exp(
                Math.min(
                  Math.log(dimension - 1),
                  lowerLogGamma + 2 * (Math.log(gapLo) - logAlpha) - guard,
                ),
              ),
            ),
          );
    const hi = unbounded
      ? dimension - 1
      : Math.min(
          dimension - 1,
          Math.max(
            1,
            Math.exp(
              Math.min(
                Math.log(dimension - 1),
                upperLogGamma + 2 * (Math.log(gapHi) - logAlpha) + guard,
              ),
            ),
          ),
        );
    effectiveDimensionInterval = [Math.min(lo, hi), Math.max(lo, hi)];
  }
  let guidedPacLeading: LogScalingInterval | null = null,
    guaranteedOverlapAmplitude: number | null = null;
  if (request.guidingGroundMass !== undefined) {
    const ground = request.guidingGroundMass;
    massRange(ground);
    const weights = [
      ground,
      ...excitationBands.map((b) => {
        if (b.guidingMass === undefined)
          throw new RangeError('Missing excitation guiding mass interval');
        massRange(b.guidingMass);
        return b.guidingMass;
      }),
    ];
    const lowerTotal = sum(weights.map((w) => w[0])),
      upperTotal = sum(weights.map((w) => w[1])),
      tol = PAD * weights.length;
    if (lowerTotal > 1 + tol || upperTotal < 1 - tol)
      throw new RangeError('Guiding probability mass intervals cannot sum to one');
    if (ground[0] > 0) {
      guaranteedOverlapAmplitude = Math.sqrt(ground[0]);
      const coeff = (gap: number) => Math.exp(2 * (Math.log(eps) - Math.log(Math.max(eps, gap))));
      const lo = extremum([1, ...excitationBands.map((b) => coeff(b.gapUpper))], weights, false);
      const hi = extremum([1, ...excitationBands.map((b) => coeff(b.gapLower))], weights, true);
      const lowerFraction = Math.max(ground[0], lo - tol),
        upperFraction = Math.min(1, Math.max(lowerFraction, hi + tol));
      const fixed = logAlpha - Math.log(eps) - Math.log(guaranteedOverlapAmplitude);
      guidedPacLeading = scaling(
        fixed + 0.5 * Math.log(lowerFraction),
        fixed + 0.5 * Math.log(upperFraction),
        guard,
      );
    }
  } else if (excitationBands.some((b) => b.guidingMass !== undefined))
    throw new RangeError('Guiding mass requires the ground interval');
  const selectedLeadingComparison =
    guidedPacLeading !== null &&
    guidedPacLeading.logUpper !== null &&
    guidedPacLeading.logUpper < coldPacLeading.logLower
      ? 'guided-leading-lower'
      : guidedPacLeading !== null &&
          coldPacLeading.logUpper !== null &&
          coldPacLeading.logUpper < guidedPacLeading.logLower
        ? 'cold-leading-lower'
        : 'overlap-or-unresolved';
  const declaredControlledOracleReady = access.controlledEvolution && access.controlledInverse;
  return {
    contextId,
    excitationGapInterval,
    effectiveDimensionInterval,
    uniqueGroundLeading,
    coldPacLeading,
    guidedPacLeading,
    guaranteedOverlapAmplitude,
    selectedLeadingComparison,
    declaredControlledOracleReady,
    declaredGuidedOracleReady:
      declaredControlledOracleReady &&
      Boolean(access.controlledGuide && access.controlledGuideInverse) &&
      guaranteedOverlapAmplitude !== null,
  };
}
