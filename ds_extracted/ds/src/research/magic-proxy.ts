/** Measurement-budgeted proxy for nonstabilizerness; never presented as a magic monotone. */
export interface MagicProxyEstimate {
  readonly measuredPaulis: number;
  readonly totalPaulis: number;
  readonly meanAbsExpectation: number;
  readonly standardError: number;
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
  const z = confidence >= 0.99 ? 2.576 : confidence >= 0.95 ? 1.96 : confidence >= 0.9 ? 1.645 : 1;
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
