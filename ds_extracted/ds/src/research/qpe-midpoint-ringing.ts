/** Ideal rectangular-window QPE midpoint stress test.
 * arXiv:2612.45821v1 Eqs. (2), (4), (5). True negative eigenvalue
 * is a reference input, not an algorithm for discovering that value. */
export interface QpeMidpointStressRequest {
  readonly phaseBits: number;
  readonly midpointIndex: number;
  /** Exact integer energy units, fixed across both endpoints. */
  readonly groundEnergyUnits: number;
  readonly maximumEnergyUnits: number;
  readonly maxBins: number;
  /** Optional normalized sine taper on the same ideal register. */
  readonly window?: 'rectangular' | 'sine';
}
class Sum {
  value = 0;
  private compensation = 0;
  add(x: number) {
    const y = x - this.compensation,
      t = this.value + y;
    this.compensation = t - this.value - y;
    this.value = t;
  }
}
export function evaluateQpeMidpointRinging(r: QpeMidpointStressRequest) {
  if (
    !Number.isSafeInteger(r.phaseBits) ||
    r.phaseBits < 1 ||
    r.phaseBits > 20 ||
    !Number.isSafeInteger(r.midpointIndex) ||
    r.midpointIndex < 0 ||
    r.midpointIndex >= 2 ** (r.phaseBits - 1) ||
    !Number.isSafeInteger(r.groundEnergyUnits) ||
    r.groundEnergyUnits >= 0 ||
    r.groundEnergyUnits < -1e12 ||
    !Number.isSafeInteger(r.maximumEnergyUnits) ||
    r.maximumEnergyUnits <= 0 ||
    r.maximumEnergyUnits > 1e12 ||
    !Number.isSafeInteger(r.maxBins) ||
    r.maxBins < 1 ||
    r.maxBins > 2 ** 20 ||
    (r.window !== undefined && !['rectangular', 'sine'].includes(r.window))
  )
    throw new RangeError('Invalid bounded midpoint ringing model');
  const n = 2 ** r.phaseBits;
  if (n > r.maxBins) throw new RangeError('Midpoint ringing bin budget exceeded');
  const denom = BigInt(2 * r.midpointIndex + 1),
    absGround = BigInt(-r.groundEnergyUnits);
  const lower = BigInt(r.groundEnergyUnits) * denom,
    upper = BigInt(r.maximumEnergyUnits) * denom;
  // True phase is -(k+1/2)/N modulo 1. Decode signed phases exactly
  // as in the source: positive +1/2 bin, not negative -1/2.
  const total = new Sum(),
    below = new Sum(),
    above = new Sum(),
    kept = new Sum(),
    rawLoss = new Sum(),
    keptLoss = new Sum(),
    clippedLoss = new Sum();
  const window = r.window ?? 'rectangular';
  const theta = Math.PI / (n + 1);
  let maxAbsErrorNumerator = -1n,
    maxAbsProbability = 0;
  let smallest = Infinity,
    largest = -Infinity,
    smallestMass = 0,
    largestMass = 0;
  for (let x = 0; x < n; x++) {
    let delta = (x + r.midpointIndex + 0.5) % n;
    if (delta > n / 2) delta -= n;
    const s = Math.sin((Math.PI * delta) / n);
    // At a half-bin, z^N=-1. The sine-weighted Fourier polynomial
    // reduces to sin(theta)*(1-z)/(1-2cos(theta)z+z²).
    // Form near-resonant angles as integer ratios to avoid cancellation.
    const plus = Math.sin((Math.PI * (2 * delta * (n + 1) + n)) / (2 * n * (n + 1)));
    const minus = Math.sin((Math.PI * (2 * delta * (n + 1) - n)) / (2 * n * (n + 1)));
    const p =
      window === 'rectangular'
        ? 1 / (n * s) ** 2
        : (Math.sin(theta) * s) ** 2 / (2 * n * (n + 1) * (plus * minus) ** 2);
    const signed = x <= n / 2 ? x : x - n;
    const numerator = 2n * BigInt(signed) * absGround;
    const estimate = Number(numerator) / Number(denom);
    const error = estimate - r.groundEnergyUnits;
    const e2 = error * error;
    total.add(p);
    rawLoss.add(p * e2);
    if (numerator < lower) below.add(p);
    else if (numerator > upper) above.add(p);
    else {
      kept.add(p);
      keptLoss.add(p * e2);
    }
    const clipped = Math.min(r.maximumEnergyUnits, Math.max(r.groundEnergyUnits, estimate));
    clippedLoss.add(p * (clipped - r.groundEnergyUnits) ** 2);
    const errorNumerator = numerator - lower;
    const absErrorNumerator = errorNumerator < 0n ? -errorNumerator : errorNumerator;
    if (absErrorNumerator > maxAbsErrorNumerator) {
      maxAbsErrorNumerator = absErrorNumerator;
      maxAbsProbability = p;
    } else if (absErrorNumerator === maxAbsErrorNumerator) maxAbsProbability += p;
    if (estimate < smallest) {
      smallest = estimate;
      smallestMass = p;
    }
    if (estimate > largest) {
      largest = estimate;
      largestMass = p;
    }
  }
  if (Math.abs(total.value - 1) > 1e-10)
    throw new Error('Midpoint QPE probability normalization failed');
  return {
    bins: n,
    window,
    idealTime: (Math.PI * Number(denom)) / (n * Number(absGround)),
    energySpacingUnits: (2 * Number(absGround)) / Number(denom),
    mass: total.value,
    belowSpectrum: below.value,
    aboveSpectrum: above.value,
    outsideSpectrum: below.value + above.value,
    acceptedMass: kept.value,
    rawRmsUnits: Math.sqrt(rawLoss.value),
    clippedRmsUnits: Math.sqrt(clippedLoss.value),
    conditionalAcceptedRmsUnits: kept.value > 0 ? Math.sqrt(keptLoss.value / kept.value) : null,
    expectedIndependentAttemptsPerAccepted: kept.value > 0 ? 1 / kept.value : null,
    smallestEstimateUnits: smallest,
    largestEstimateUnits: largest,
    smallestEstimateMass: smallestMass,
    largestEstimateMass: largestMass,
    largestMagnitudeRatio: Math.abs(largest) / r.maximumEnergyUnits,
    smallestMagnitudeRatio: Math.abs(smallest) / -r.groundEnergyUnits,
    maxAbsErrorUnits: Number(maxAbsErrorNumerator) / Number(denom),
    maxAbsErrorMass: maxAbsProbability,
    scope: 'ideal-known-ground-midpoint-reference-not-real-device-or-average-case' as const,
  };
}
