import { evaluateQaoaTangentQfim, type QaoaIsingGeometryRequest } from './qaoa-tangent-qfim.js';
export interface QaoaTangentCompatibilityRequest {
  readonly geometry: QaoaIsingGeometryRequest;
  readonly absoluteTolerance: number;
  readonly relativeTolerance: number;
}
/** Report the real and imaginary projected tangent Gram separately, as
 * motivated by arXiv:2612.46821v1 Eq.1/14. A small imaginary block is
 * distinct from variance, statistical cross-correlation and rank. These
 * are numeric statevector diagnostics for general QAOA generators, not
 * the paper's exact rank-one projector compatibility theorem.
 */
export function auditQaoaTangentCompatibility(r: QaoaTangentCompatibilityRequest) {
  if (
    !Number.isFinite(r.absoluteTolerance) ||
    r.absoluteTolerance < 1e-14 ||
    r.absoluteTolerance > 1e-3 ||
    !Number.isFinite(r.relativeTolerance) ||
    r.relativeTolerance < 0 ||
    r.relativeTolerance > 1e-3
  )
    throw new RangeError('Invalid numerical compatibility tolerance');
  const geometry = evaluateQaoaTangentQfim(r.geometry),
    F = geometry.metric,
    U = geometry.weakCommutativity;
  const diagonal = F.map((row, i) => row[i]!),
    scale = Math.max(1, ...diagonal),
    tolerance = r.absoluteTolerance + r.relativeTolerance * scale;
  let maxImaginary = 0,
    maxRealOffDiagonal = 0,
    normalizedMax: number | null = null;
  for (let i = 0; i < F.length; i++)
    for (let j = i + 1; j < F.length; j++) {
      const u = Math.abs(U[i]![j]!);
      maxImaginary = Math.max(maxImaginary, u);
      maxRealOffDiagonal = Math.max(maxRealOffDiagonal, Math.abs(F[i]![j]!));
      const product = diagonal[i]! * diagonal[j]!;
      if (product > tolerance * tolerance && diagonal[i]! > tolerance && diagonal[j]! > tolerance) {
        const normalized = u / Math.sqrt(product);
        if (normalized > 1 + 1e-8)
          throw new Error('Projected tangent complex Gram violates Cauchy-Schwarz');
        normalizedMax = Math.max(normalizedMax ?? 0, normalized);
      }
    }
  return {
    geometry,
    numericTolerance: tolerance,
    maxAbsImaginaryQfim: maxImaginary,
    maxAbsRealOffDiagonalQfim: maxRealOffDiagonal,
    maxNormalizedImaginaryCorrelation: normalizedMax,
    weakCommutativityWithinTolerance: maxImaginary <= tolerance,
    statisticalCrossCorrelationWithinTolerance: maxRealOffDiagonal <= tolerance,
    allParameterVariancesNonzeroWithinTolerance: diagonal.every((v) => v > tolerance),
    scope:
      'bounded-floating-point-tangent-geometry-not-estimation-or-hardware-certificate' as const,
  };
}
