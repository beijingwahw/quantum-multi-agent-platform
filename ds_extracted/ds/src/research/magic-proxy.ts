/** Measurement-budgeted proxy for nonstabilizerness; never presented as a magic monotone. */
export interface MagicProxyEstimate {
  readonly measuredPaulis: number;
  readonly totalPaulis: number;
  readonly meanAbsExpectation: number;
  /** Empirical spread of supplied magnitudes only; not a population or shot uncertainty bound. */
  readonly standardError: number;
  /** Caller-declared confidence metadata; not calibrated by this descriptive proxy. */
  readonly confidence: number;
  readonly status: 'estimate' | 'insufficient-budget';
}
export function estimateMagicProxy(
  absoluteExpectations: readonly number[],
  totalPaulis: number,
  confidence = 0.95,
): MagicProxyEstimate {
  if (
    !Number.isSafeInteger(totalPaulis) ||
    totalPaulis < absoluteExpectations.length ||
    totalPaulis <= 0
  ) {
    throw new RangeError('Invalid Pauli budget');
  }
  if (!Number.isFinite(confidence) || confidence <= 0 || confidence >= 1)
    throw new RangeError('Invalid confidence');
  if (
    absoluteExpectations.length === 0 ||
    absoluteExpectations.some((x) => !Number.isFinite(x) || x < 0 || x > 1)
  ) {
    throw new RangeError('Expectations must be finite values in [0, 1]');
  }
  const mean = absoluteExpectations.reduce((a, b) => a + b, 0) / absoluteExpectations.length;
  const variance =
    absoluteExpectations.reduce((a, x) => a + (x - mean) ** 2, 0) / absoluteExpectations.length;
  return {
    measuredPaulis: absoluteExpectations.length,
    totalPaulis,
    meanAbsExpectation: mean,
    standardError: Math.sqrt(variance / absoluteExpectations.length),
    confidence,
    status:
      absoluteExpectations.length < Math.min(8, totalPaulis) ? 'insufficient-budget' : 'estimate',
  };
}

/** Raw signed outcomes for a fixed Pauli observable on identically prepared copies. */
export interface PauliMeasurementCounts {
  readonly pauli: string;
  readonly plus: number;
  readonly minus: number;
}

export interface AnticommutingMagicWitness {
  readonly status: 'witnessed' | 'inconclusive';
  readonly confidence: number;
  readonly measuredPaulis: number;
  readonly testedPairs: number;
  readonly bestPair: readonly [string, string] | null;
  readonly lowerMagnitudeSum: number | null;
}

function anticommutes(a: string, b: string): boolean {
  let odd = false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== 'I' && b[i] !== 'I' && a[i] !== b[i]) odd = !odd;
  }
  return odd;
}

/**
 * A stabilizer mixture satisfies |<P>|+|<Q>| <= 1 for anticommuting P,Q.
 * Simultaneous Hoeffding bounds on fixed, distinct observables control the
 * probability of a false positive, assuming IID shots and ideal Pauli readout.
 * No violation means inconclusive, not stabilizer membership or advantage.
 */
export function estimateAnticommutingMagicWitness(
  measurements: readonly PauliMeasurementCounts[],
  confidence = 0.95,
): AnticommutingMagicWitness {
  if (
    measurements.length === 0 ||
    !Number.isFinite(confidence) ||
    confidence <= 0 ||
    confidence >= 1
  ) {
    throw new RangeError('Expected Pauli measurements and confidence in (0, 1)');
  }
  const width = measurements[0]!.pauli.length;
  const seen = new Set<string>();
  const alpha = 1 - confidence;
  const bounds = measurements.map(({ pauli, plus, minus }) => {
    if (!/^[IXYZ]+$/.test(pauli) || pauli.length !== width || seen.has(pauli)) {
      throw new RangeError('Paulis must be distinct and have the same nonempty width');
    }
    seen.add(pauli);
    const shots = plus + minus;
    if (
      ![plus, minus, shots].every((value) => Number.isSafeInteger(value) && value >= 0) ||
      shots === 0
    ) {
      throw new RangeError('Pauli counts must be safe nonnegative integers with positive shots');
    }
    const mean = (plus - minus) / shots;
    const radius = Math.sqrt((2 * Math.log((2 * measurements.length) / alpha)) / shots);
    return { pauli, lower: Math.max(0, Math.abs(mean) - radius) };
  });
  let testedPairs = 0;
  let bestPair: readonly [string, string] | null = null;
  let lowerMagnitudeSum: number | null = null;
  for (const [i, a] of bounds.entries()) {
    for (const b of bounds.slice(i + 1)) {
      if (!anticommutes(a.pauli, b.pauli)) continue;
      testedPairs++;
      const sum = a.lower + b.lower;
      if (lowerMagnitudeSum === null || sum > lowerMagnitudeSum) {
        lowerMagnitudeSum = sum;
        bestPair = [a.pauli, b.pauli];
      }
    }
  }
  return {
    status: lowerMagnitudeSum !== null && lowerMagnitudeSum > 1 ? 'witnessed' : 'inconclusive',
    confidence,
    measuredPaulis: measurements.length,
    testedPairs,
    bestPair,
    lowerMagnitudeSum,
  };
}
