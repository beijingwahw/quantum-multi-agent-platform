/** Commuting mixed-state Bures sensitivity; separates signed alignment from singular-value norm losses. */
export interface DiagonalBuresRateReport {
  readonly status: 'regular' | 'rank-boundary';
  readonly fidelity: number;
  readonly sensitivity: readonly number[] | null;
  readonly fidelityRate: number | null;
  readonly spectralParentBound: number | null;
  readonly operatorNormBound: number | null;
  readonly hilbertSchmidtBound: number | null;
  readonly traceNormBound: number | null;
  /** Extremal magnitude under all relative eigenbasis permutations, retaining signed tangent eigenvalues. */
  readonly signedAlignmentBound: number | null;
}
function sum(a: readonly number[]): number {
  let s = 0,
    c = 0;
  for (const v of a) {
    const y = v - c,
      t = s + y;
    c = t - s - y;
    s = t;
  }
  return s;
}
function distribution(p: readonly number[]): number[] {
  if (Array.from(p).some((v) => !Number.isFinite(v) || v < 0 || v > 1))
    throw new RangeError('Invalid diagonal density probabilities');
  const total = sum(p);
  if (Math.abs(total - 1) > 1e-12)
    throw new RangeError('Diagonal density probabilities must sum to one');
  return p.map((v) => v / total);
}
/** For commuting densities Eq. 39 of arXiv:2612.39783 gives sensitivity
 * omega_i=g sqrt(p0_i)/sqrt(p_i), exact paired rate sum omega_i v_i.
 * The paper's spectral parent sorts absolute singular values independently.
 * The signed Hermitian trace rearrangement also bounds the maximum absolute
 * pairing by the larger of same/reversed signed orders; it retains additional
 * sign information and is never weaker in exact arithmetic. No assumption
 * of universal Schatten branch ordering in dimension >2. */
export function evaluateDiagonalBuresRate(
  reference: readonly number[],
  current: readonly number[],
  tangent: readonly number[],
): DiagonalBuresRateReport {
  const n = reference.length;
  if (n < 2 || n > 4096 || current.length !== n || tangent.length !== n)
    throw new RangeError('Invalid bounded diagonal density dimension');
  const p0 = distribution(reference),
    p = distribution(current);
  if (Array.from(tangent).some((v) => !Number.isFinite(v)))
    throw new RangeError('Invalid tangent values');
  const tangentScale = Math.max(...tangent.map(Math.abs));
  const trace = tangentScale === 0 ? 0 : sum(tangent.map((v) => v / tangentScale));
  if (Math.abs(trace) > 1e-12) throw new RangeError('Tangent must preserve trace');
  const g = sum(p.map((v, i) => Math.sqrt(v) * Math.sqrt(p0[i]!))),
    fidelity = Math.min(1, g * g);
  if (p.some((v, i) => v === 0 && p0[i]! > 0))
    return {
      status: 'rank-boundary',
      fidelity,
      sensitivity: null,
      fidelityRate: null,
      spectralParentBound: null,
      operatorNormBound: null,
      hilbertSchmidtBound: null,
      traceNormBound: null,
      signedAlignmentBound: null,
    };
  const sensitivity = p.map((v, i) => (p0[i] === 0 ? 0 : (g * Math.sqrt(p0[i]!)) / Math.sqrt(v)));
  // Direct level pairing is distinct from the orientation-free sorted spectra.
  const fidelityRate = sum(sensitivity.map((v, i) => v * tangent[i]!));
  const omega = [...sensitivity].sort((a, b) => b - a),
    vAbs = tangent.map(Math.abs).sort((a, b) => b - a),
    vSigned = [...tangent].sort((a, b) => b - a);
  const spectralParentBound = sum(omega.map((v, i) => v * vAbs[i]!));
  const operatorNormBound = sum(omega) * vAbs[0]!,
    hilbertSchmidtBound = Math.hypot(...omega) * Math.hypot(...vAbs),
    traceNormBound = omega[0]! * sum(vAbs);
  const signedAlignmentBound = Math.max(
    Math.abs(sum(omega.map((v, i) => v * vSigned[i]!))),
    Math.abs(sum(omega.map((v, i) => v * vSigned[n - 1 - i]!))),
  );
  if (
    [
      fidelityRate,
      spectralParentBound,
      operatorNormBound,
      hilbertSchmidtBound,
      traceNormBound,
      signedAlignmentBound,
      ...sensitivity,
    ].some((v) => !Number.isFinite(v))
  )
    throw new RangeError('Diagonal Bures rate outside finite numeric range');
  return {
    status: 'regular',
    fidelity,
    sensitivity,
    fidelityRate,
    spectralParentBound,
    operatorNormBound,
    hilbertSchmidtBound,
    traceNormBound,
    signedAlignmentBound,
  };
}
