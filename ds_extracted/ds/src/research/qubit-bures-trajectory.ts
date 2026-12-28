/** Qubit-only Bures fidelity rates and declared piecewise-linear trajectory diagnostics. */
export type BlochVector = readonly [number, number, number];
export interface QubitBuresRate {
  readonly status: 'regular' | 'rank-boundary';
  readonly fidelity: number;
  readonly fidelityRate: number | null;
  /** The paper's qubit spectral parent equals the operator bound. */
  readonly spectralParentBound: number | null;
  readonly hilbertSchmidtBound: number | null;
  readonly traceNormBound: number | null;
  /** Removes the scalar part of the sensitivity operator against a traceless tangent. */
  readonly tracelessTangentBound: number | null;
}
export interface QubitTrajectoryPoint {
  readonly time: number;
  readonly bloch: BlochVector;
}
export interface QubitBuresTrajectoryReport {
  readonly duration: number;
  readonly endpointFidelity: number;
  readonly endpointInfidelity: number;
  readonly totalFidelityVariation: number;
  readonly excessVariation: number;
  /** Exact-variation formula evaluated numerically for declared interpolation, or null for 0/0. */
  readonly variationSpeedLimit: number | null;
  readonly interiorMaximumSegments: number;
}
function dot(a: BlochVector, b: BlochVector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function norm(a: BlochVector): number {
  return Math.hypot(...a);
}
function subtract(a: BlochVector, b: BlochVector): BlochVector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function scale(a: BlochVector, k: number): BlochVector {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function validateVector(r: readonly number[], label: string): void {
  if (r.length !== 3 || Array.from(r).some((v) => !Number.isFinite(v)))
    throw new RangeError('Invalid finite Bloch ' + label);
}
function complement(r: BlochVector): number {
  validateVector(r, 'vector');
  const length = norm(r);
  if (length > 1) throw new RangeError('Bloch vector outside physical ball');
  return Math.sqrt((1 - length) * (1 + length));
}
function infidelity(r0: BlochVector, s0: number, r: BlochVector, s: number): number {
  const diff = subtract(r0, r);
  return Math.min(1, Math.max(0, (dot(diff, diff) + (s0 - s) ** 2) / 4));
}
/** Eq. 43, 45, 47, 52–54 of arXiv:2612.39783 for the regular qubit
 * sector, plus the direct traceless-tangent contraction. Pure reference
 * fidelity is linear; mixed-reference/current-pure boundary is explicit,
 * not regularized by inventing a nonzero determinant. */
export function evaluateQubitBuresRate(
  reference: BlochVector,
  current: BlochVector,
  tangent: BlochVector,
): QubitBuresRate {
  const s0 = complement(reference),
    s = complement(current),
    fidelity = 1 - infidelity(reference, s0, current, s);
  validateVector(tangent, 'tangent');
  if (s === 0 && s0 > 0)
    return {
      status: 'rank-boundary',
      fidelity,
      fidelityRate: null,
      spectralParentBound: null,
      hilbertSchmidtBound: null,
      traceNormBound: null,
      tracelessTangentBound: null,
    };
  const a = s0 === 0 ? 0 : s0 / s,
    T = 1 + a;
  const sensitivity = subtract(reference, scale(current, a)),
    d = norm(sensitivity),
    v = norm(tangent) / 2;
  const fidelityRate = dot(sensitivity, tangent) / 2;
  const spectralParentBound = T * v,
    hilbertSchmidtBound = Math.hypot(T, d) * v,
    traceNormBound = (T + d) * v,
    tracelessTangentBound = d * v;
  if (
    [
      fidelityRate,
      spectralParentBound,
      hilbertSchmidtBound,
      traceNormBound,
      tracelessTangentBound,
    ].some((x) => !Number.isFinite(x))
  )
    throw new RangeError('Bures rate outside finite numeric range');
  return {
    status: 'regular',
    fidelity,
    fidelityRate,
    spectralParentBound,
    hilbertSchmidtBound,
    traceNormBound,
    tracelessTangentBound,
  };
}
/** For explicitly piecewise-linear Bloch interpolation, fidelity relative
 * to a fixed reference is concave on each segment. Its maximum is either
 * an endpoint or the single stationary point obtained by separating the
 * direction of the segment and its perpendicular component. Integrating
 * |dF/dt| is then endpoint-to-maximum variation, not sampled differences.
 * The rank-boundary endpoints are continuous even when rates diverge.
 * This calculation describes only the declared path, not a hardware trajectory. */
export function evaluateQubitBuresTrajectory(
  points: readonly QubitTrajectoryPoint[],
): QubitBuresTrajectoryReport {
  if (points.length < 2 || points.length > 4096 || points[0]!.time !== 0)
    throw new RangeError('Trajectory must start at zero and have bounded point count');
  const s = points.map((p, i) => {
    if (!Number.isFinite(p.time) || (i > 0 && p.time <= points[i - 1]!.time))
      throw new RangeError('Trajectory time must be finite and strictly increasing');
    return complement(p.bloch);
  });
  const r0 = points[0]!.bloch,
    s0 = s[0]!,
    duration = points.at(-1)!.time;
  const endpoints = points.map((p, i) => infidelity(r0, s0, p.bloch, s[i]!));
  let variation = 0,
    interiorMaximumSegments = 0;
  for (let i = 1; i < points.length; i++) {
    const u = points[i - 1]!.bloch,
      w = points[i]!.bloch,
      delta = subtract(w, u),
      length = norm(delta);
    const first = endpoints[i - 1]!,
      last = endpoints[i]!;
    let minimum = Math.min(first, last);
    if (s0 > 0 && length > 0) {
      // Divide per coordinate: the reciprocal of a subnormal length can overflow.
      const unit: BlochVector = [delta[0] / length, delta[1] / length, delta[2] / length];
      const parallel = dot(u, unit),
        perp = subtract(u, scale(unit, parallel)),
        pNorm = Math.min(1, norm(perp));
      const cap = Math.sqrt((1 - pNorm) * (1 + pNorm)),
        projection = dot(r0, unit);
      const target = (cap * projection) / Math.hypot(projection, s0),
        t = (target - parallel) / length;
      if (t > 0 && t < 1) {
        const r: BlochVector = [
          (1 - t) * u[0] + t * w[0],
          (1 - t) * u[1] + t * w[1],
          (1 - t) * u[2] + t * w[2],
        ];
        const cs = Math.sqrt((1 - t) * s[i - 1]! ** 2 + t * s[i]! ** 2 + t * (1 - t) * length ** 2);
        const proposed = infidelity(r0, s0, r, cs);
        if (proposed < minimum) {
          minimum = proposed;
          interiorMaximumSegments++;
        }
      }
    }
    variation += first - minimum + (last - minimum);
  }
  const endpointInfidelity = endpoints.at(-1)!;
  // Preserve the analytical triangle inequality against floating summation drift.
  variation = Math.max(variation, endpointInfidelity);
  return {
    duration,
    endpointFidelity: 1 - endpointInfidelity,
    endpointInfidelity,
    totalFidelityVariation: variation,
    excessVariation: Math.max(0, variation - endpointInfidelity),
    variationSpeedLimit: variation === 0 ? null : duration * (endpointInfidelity / variation),
    interiorMaximumSegments,
  };
}
