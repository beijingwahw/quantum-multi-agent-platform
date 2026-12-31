/** Ideal degree-one energy filter on a supplied finite exact spectral distribution. */
export interface SpectralEnergyWeight {
  readonly energy: number;
  readonly probability: number;
}
export interface SpectralLinearFilterResult {
  readonly status: 'optimized' | 'stationary-support' | 'numerically-unresolved';
  readonly initialMean: number;
  readonly filteredMean: number;
  readonly minimumOccupiedEnergy: number;
  /** Lowest declared energy (possibly unoccupied); not a proof of global ground energy. */
  readonly minimumDeclaredEnergy: number;
  readonly initialMinimumDeclaredMass: number;
  readonly filteredMinimumDeclaredMass: number;
  readonly filteredProbabilities: readonly number[];
  /** Root in x=(E-minimumOccupiedEnergy)/occupiedEnergyWidth. Null if no update. */
  readonly normalizedRoot: number | null;
  readonly occupiedEnergyWidth: number;
  readonly normalizedRayleighResidual: number | null;
}
function sum(values: readonly number[]): number {
  let total = 0,
    c = 0;
  for (const v of values) {
    const y = v - c,
      t = total + y;
    c = t - total - y;
    total = t;
  }
  return total;
}
/** In the orthonormal two-dimensional Krylov span of the supplied initial
 * state and (H-E)|psi>, the compressed (affinely rescaled) H is
 * [[mean,sigma],[sigma,weighted second-centered energy/variance]].
 * The smaller eigenvalue is the ideal degree-one optimum. Its complementary
 * eigenvalue is the filter root: (H-r)|psi> eliminates the higher Ritz
 * component. This stable formulation avoids dividing by skewness. The output
 * is classical conditional ideal reweighting only, not postselection rate,
 * a quantum implementation, an estimator from noisy samples, or a global
 * ground-energy/fidelity certificate. */
export function optimizeSpectralLinearFilter(
  spectrum: readonly SpectralEnergyWeight[],
): SpectralLinearFilterResult {
  if (spectrum.length < 1 || spectrum.length > 65536)
    throw new RangeError('Invalid bounded spectral distribution size');
  let low = Infinity,
    high = -Infinity,
    declared = Infinity;
  for (const { energy, probability } of spectrum) {
    if (
      !Number.isFinite(energy) ||
      !Number.isFinite(probability) ||
      probability < 0 ||
      probability > 1
    )
      throw new RangeError('Invalid spectral energy or probability');
    declared = Math.min(declared, energy);
    if (probability > 0) {
      low = Math.min(low, energy);
      high = Math.max(high, energy);
    }
  }
  const total = sum(spectrum.map((s) => s.probability));
  if (Math.abs(total - 1) > 1e-12 || !Number.isFinite(low))
    throw new RangeError('Spectral probabilities must sum to one');
  const probabilities = spectrum.map((s) => s.probability / total),
    width = high - low;
  if (!Number.isFinite(width)) throw new RangeError('Occupied energy range overflows');
  const mass = (p: readonly number[]) =>
    sum(p.map((v, i) => (spectrum[i]!.energy === declared ? v : 0)));
  // Avoid scaling unused out-of-support elements, which may be arbitrarily distant.
  const x = spectrum.map((s) =>
    s.probability === 0 || width === 0 ? 0 : (s.energy - low) / width,
  );
  const mean = sum(probabilities.map((p, i) => p * x[i]!));
  const asEnergy = (value: number) => low + width * value;
  const initialMean = asEnergy(mean);
  if (!Number.isFinite(initialMean)) throw new RangeError('Mean energy overflows');
  const common = {
    initialMean,
    minimumOccupiedEnergy: low,
    minimumDeclaredEnergy: declared,
    initialMinimumDeclaredMass: mass(probabilities),
    occupiedEnergyWidth: width,
  };
  const unchanged = (
    status: 'stationary-support' | 'numerically-unresolved',
  ): SpectralLinearFilterResult => ({
    ...common,
    status,
    filteredMean: initialMean,
    filteredMinimumDeclaredMass: mass(probabilities),
    filteredProbabilities: probabilities,
    normalizedRoot: null,
    normalizedRayleighResidual: null,
  });
  if (width === 0) return unchanged('stationary-support');
  const centered = x.map((v) => v - mean);
  const varTerms = probabilities.map((p, i) => p * centered[i]! ** 2);
  const variance = sum(varTerms);
  if (variance <= 64 * Number.EPSILON) return unchanged('numerically-unresolved');
  const d = sum(varTerms.map((v, i) => v * x[i]!)) / variance;
  const delta = d - mean,
    diameter = Math.hypot(delta, 2 * Math.sqrt(variance));
  const shift = delta >= 0 ? (diameter + delta) / 2 : (2 * variance) / (diameter - delta);
  const root = mean + shift;
  const expected = d - shift;
  const raw = probabilities.map((p, i) => p * (x[i]! - root) ** 2);
  const norm = sum(raw);
  if (!Number.isFinite(root) || norm <= 0 || !Number.isFinite(norm))
    return unchanged('numerically-unresolved');
  const filtered = raw.map((p) => p / norm);
  const final = sum(filtered.map((p, i) => p * x[i]!));
  const residual = Math.abs(final - expected);
  // Reject unreliable numeric Ritz agreement and imperceptible progress, never certify them.
  const tolerance = 256 * Number.EPSILON * Math.max(1, Math.abs(expected), Math.abs(final));
  if (
    !Number.isFinite(final) ||
    residual > tolerance ||
    mean - final <= tolerance ||
    final < -tolerance ||
    final > 1 + tolerance
  )
    return unchanged('numerically-unresolved');
  const filteredMean = asEnergy(Math.min(1, Math.max(0, final)));
  if (!Number.isFinite(filteredMean) || filteredMean >= initialMean)
    return unchanged('numerically-unresolved');
  return {
    ...common,
    status: 'optimized',
    filteredMean,
    filteredMinimumDeclaredMass: mass(filtered),
    filteredProbabilities: filtered,
    normalizedRoot: root,
    normalizedRayleighResidual: residual,
  };
}
