/** Bounded, label-free geometry diagnostic for exact fidelity kernels. */
import { createHash } from 'node:crypto';
export interface KernelGeometryPoint {
  readonly id: string;
  readonly frozenFeatures: readonly number[];
}
export interface KernelGeometryRequest {
  readonly contextId: string;
  readonly featureTransformDigest: string;
  readonly family: 'ry' | 'rbf';
  readonly bandwidth: number;
  readonly points: readonly KernelGeometryPoint[];
  /** Separate finite numeric budget for the Jacobi eigenspectrum. */
  readonly maxRotations?: number;
}
export interface KernelGeometryReport {
  readonly geometryDigest: string;
  readonly family: KernelGeometryRequest['family'];
  readonly bandwidth: number;
  readonly sampleCount: number;
  readonly meanOffDiagonal: number;
  readonly participationRank: number;
  /** exp(entropy(normalized eigenvalues)), only when the spectrum converges. */
  readonly effectiveRank: number | null;
  readonly spectralStatus: 'converged' | 'budget-exhausted' | 'numeric-unresolved';
  readonly eigenvalues: readonly number[] | null;
  readonly offDiagonalResidual: number;
  readonly rotations: number;
  readonly deploymentBandwidthSelected: false;
}
function kernel(
  a: readonly number[],
  b: readonly number[],
  family: KernelGeometryRequest['family'],
  scale: number,
): number {
  let value = family === 'ry' ? 1 : 0;
  for (let j = 0; j < a.length; j++) {
    const x = scale * (a[j]! - b[j]!);
    if (!Number.isFinite(x)) throw new RangeError('Kernel argument outside finite range');
    if (family === 'ry') {
      // Ordinary binary64 trigonometry is not a certified argument-reduction
      // method for extreme feature scaling. Reject before reporting alias geometry.
      if (Math.abs(x) > 2 ** 24) throw new RangeError('RY phase outside bounded argument range');
      const c = Math.cos(x / 2);
      value *= c * c;
    } else value += x * x;
  }
  return family === 'ry' ? value : Math.exp(-value);
}
/** arXiv:2612.41253v1 Eq. (1), (2), (5). RY product and coherent-state
 * Gaussian fidelity kernels are evaluated analytically on one declared
 * frozen feature bank. Effective rank is the entropy-based rank, not the
 * participation ratio. Neither rank selects a deployment scale or predicts
 * label performance. The small symmetric eigensolver is numerical, bounded,
 * and returns no rank when convergence or PSD consistency is unresolved. */
export function evaluateKernelGeometry(request: KernelGeometryRequest): KernelGeometryReport {
  const { contextId, featureTransformDigest, family, bandwidth, points } = request;
  const familyValue: unknown = family;
  if (familyValue !== 'ry' && familyValue !== 'rbf') throw new RangeError('Invalid kernel family');
  const n = points.length,
    d = points[0]?.frozenFeatures.length ?? 0,
    maxRotations = request.maxRotations ?? 100_000;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof featureTransformDigest !== 'string' ||
    !featureTransformDigest.trim() ||
    !Number.isFinite(bandwidth) ||
    bandwidth <= 0 ||
    n < 2 ||
    n > 128 ||
    d < 1 ||
    d > 256 ||
    !Number.isSafeInteger(maxRotations) ||
    maxRotations < 1 ||
    maxRotations > 1_000_000
  )
    throw new RangeError('Invalid kernel geometry context or budget');
  const seen = new Set<string>();
  for (const point of points) {
    if (
      typeof point.id !== 'string' ||
      !point.id.trim() ||
      seen.has(point.id) ||
      point.frozenFeatures.length !== d ||
      point.frozenFeatures.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e100)
    )
      throw new RangeError('Invalid or duplicate frozen feature point');
    seen.add(point.id);
  }
  const a = Array.from({ length: n }, () => new Float64Array(n));
  let sum = 0,
    purity = n;
  for (let i = 0; i < n; i++) {
    a[i]![i] = 1;
    for (let j = 0; j < i; j++) {
      const k = kernel(points[i]!.frozenFeatures, points[j]!.frozenFeatures, family, bandwidth);
      a[i]![j] = a[j]![i] = k;
      sum += 2 * k;
      purity += 2 * k * k;
    }
  }
  const meanOffDiagonal = sum / (n * (n - 1)),
    participationRank = (n * n) / purity;
  const limit = 128 * Number.EPSILON * n;
  let rotations = 0;
  // A complete sweep finds all off-diagonal entries; cyclic pivoting avoids
  // scan-after-every-rotation. The residual is checked independently each sweep.
  for (let sweep = 0; sweep < 64; sweep++) {
    let residualSq = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) residualSq += 2 * a[i]![j]! ** 2;
    if (Math.sqrt(residualSq) <= limit) break;
    if (rotations >= maxRotations) break;
    for (let p = 0; p < n - 1 && rotations < maxRotations; p++)
      for (let q = p + 1; q < n && rotations < maxRotations; q++) {
        const apq = a[p]![q]!;
        if (Math.abs(apq) <= limit / (4 * n)) continue;
        const app = a[p]![p]!,
          aqq = a[q]![q]!,
          tau = (aqq - app) / (2 * apq);
        const t = (tau >= 0 ? 1 : -1) / (Math.abs(tau) + Math.hypot(1, tau)),
          c = 1 / Math.hypot(1, t),
          s = t * c;
        for (let k = 0; k < n; k++) {
          if (k === p || k === q) continue;
          const kp = a[k]![p]!,
            kq = a[k]![q]!;
          a[k]![p] = a[p]![k] = c * kp - s * kq;
          a[k]![q] = a[q]![k] = s * kp + c * kq;
        }
        a[p]![p] = app - t * apq;
        a[q]![q] = aqq + t * apq;
        a[p]![q] = a[q]![p] = 0;
        rotations++;
      }
  }
  // Recompute after the last permitted sweep as well, rather than publish
  // the pre-sweep residual when the rotation budget ends.
  let finalResidualSq = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) finalResidualSq += 2 * a[i]![j]! ** 2;
  const offDiagonalResidual = Math.sqrt(finalResidualSq);
  let spectralStatus: KernelGeometryReport['spectralStatus'] =
    offDiagonalResidual <= limit ? 'converged' : 'budget-exhausted';
  let effectiveRank: number | null = null,
    eigenvalues: number[] | null = null;
  if (spectralStatus === 'converged') {
    const lambda = a.map((row, i) => row[i]!);
    const numericalGuard = limit * 4 + offDiagonalResidual;
    if (
      lambda.some((x) => !Number.isFinite(x) || x < -numericalGuard) ||
      Math.abs(lambda.reduce((s, x) => s + x, 0) - n) > numericalGuard * n
    ) {
      spectralStatus = 'numeric-unresolved';
    } else {
      eigenvalues = lambda.map((x) => Math.max(0, x)).sort((x, y) => y - x);
      const trace = eigenvalues.reduce((s, x) => s + x, 0);
      const entropy = eigenvalues.reduce((h, x) => {
        const p = x / trace;
        return p > 0 ? h - p * Math.log(p) : h;
      }, 0);
      effectiveRank = Math.min(n, Math.max(1, Math.exp(entropy)));
    }
  }
  const geometryDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        featureTransformDigest,
        family,
        bandwidth,
        points: points.map((p) => ({ id: p.id, frozenFeatures: p.frozenFeatures })),
      }),
    )
    .digest('hex');
  return {
    geometryDigest,
    family,
    bandwidth,
    sampleCount: n,
    meanOffDiagonal,
    participationRank,
    effectiveRank,
    spectralStatus,
    eigenvalues,
    offDiagonalResidual,
    rotations,
    deploymentBandwidthSelected: false,
  };
}
