import { QuantumStateVector } from '../core/quantum-optimizer.js';
import {
  certifyFixedIntervalGuardedSweep,
  type FixedIntervalGuardedSweepRequest,
} from './fixed-interval-guarded-sweep.js';
import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
export interface FixedIntervalGuardedSweepSimulationRequest extends FixedIntervalGuardedSweepRequest {
  readonly maxSimulatorWork: number;
}
/** Apply exp(-i beta X_v) only when every conflict neighbor is zero.
 * The guard is unchanged by toggling v, so every active basis pair receives
 * the same two-dimensional unitary. Nonactive pairs are exactly untouched. */
export function applyIntervalGuardedXRotation(
  state: QuantumStateVector,
  vertex: number,
  neighbors: number,
  beta: number,
) {
  const n = state.nqubits,
    dim = state.dim;
  if (
    n < 1 ||
    n > 18 ||
    !Number.isSafeInteger(vertex) ||
    vertex < 0 ||
    vertex >= n ||
    !Number.isSafeInteger(neighbors) ||
    neighbors < 0 ||
    neighbors >= dim ||
    (neighbors & (1 << vertex)) !== 0 ||
    !Number.isFinite(beta)
  )
    throw new RangeError('Invalid guarded X rotation');
  const bit = 1 << vertex,
    c = Math.cos(beta),
    s = Math.sin(beta),
    { re, im } = state;
  for (let lo = 0; lo < dim; lo++) {
    if ((lo & (bit | neighbors)) !== 0) continue;
    const hi = lo | bit,
      r0 = re[lo]!,
      i0 = im[lo]!,
      r1 = re[hi]!,
      i1 = im[hi]!;
    re[lo] = c * r0 + s * i1;
    im[lo] = c * i0 - s * r1;
    re[hi] = c * r1 + s * i0;
    im[hi] = c * i1 - s * r0;
  }
}
/** Independently check numerical statevector probabilities against the exact
 * unique-path dyadic certificate for every basis state. */
export function simulateFixedIntervalGuardedSweep(
  input: FixedIntervalGuardedSweepSimulationRequest,
) {
  const r = structuredClone(input),
    scope = 'actual-numerical-ideal-guarded-X-sweep-versus-exact-dyadic-population' as const;
  if (
    !Number.isSafeInteger(r.maxSimulatorWork) ||
    r.maxSimulatorWork < 1 ||
    r.maxSimulatorWork > 20_000_000
  )
    throw new RangeError('Invalid guarded sweep simulator budget');
  const reference = certifyFixedIntervalGuardedSweep(r);
  if (reference.certificate === null)
    return { status: 'exact-reference-withheld' as const, scope, certificate: null };
  const p = reference.certificate,
    n = p.variables,
    dim = 2 ** n,
    work = dim * (n + 1);
  if (n > 18 || work > r.maxSimulatorWork)
    return { status: 'simulation-work-budget-exhausted' as const, scope, certificate: null };
  const q = compileFixedIntervalConflictQubo(r);
  if (q.certificate === null || q.modelDigest !== p.modelDigest)
    throw new Error('Guarded sweep compiled model identity mismatch');
  const neighbors = Array<number>(n).fill(0);
  for (const e of q.certificate.conflicts) {
    neighbors[e.i] = neighbors[e.i]! | (1 << e.j);
    neighbors[e.j] = neighbors[e.j]! | (1 << e.i);
  }
  let probs: Float64Array;
  if (n === 0) probs = Float64Array.of(1);
  else {
    const state = new QuantumStateVector(n, 0);
    for (const i of p.order) applyIntervalGuardedXRotation(state, i, neighbors[i]!, Math.PI / 4);
    probs = state.probabilities();
  }
  const expected = new Map(
    p.populations.map((x) => [x.mask, Number(x.probabilityNumerator) / Number(p.denominator)]),
  );
  const optimumMasks = new Set(
    p.populations.filter((x) => x.value === p.optimum).map((x) => x.mask),
  );
  let total = 0,
    invalid = 0,
    optimal = 0,
    maxError = 0;
  for (const [mask, mass] of probs.entries()) {
    if (!Number.isFinite(mass) || mass < 0)
      throw new Error('Nonfinite guarded sweep Born probability');
    const target = expected.get(mask) ?? 0;
    total += mass;
    maxError = Math.max(maxError, Math.abs(mass - target));
    if (!expected.has(mask)) invalid += mass;
    if (optimumMasks.has(mask)) optimal += mass;
  }
  if (
    invalid !== 0 ||
    Math.abs(total - 1) > 1e-10 ||
    maxError > 1e-12 ||
    Math.abs(optimal - Number(p.optimalProbabilityNumerator) / Number(p.denominator)) > 1e-10
  )
    throw new Error('Numerical guarded sweep violates exact population certificate');
  return {
    status: 'verified-numerical' as const,
    scope,
    certificate: {
      modelDigest: p.modelDigest,
      order: p.order,
      work,
      numericalTotalProbability: total,
      numericalInvalidProbability: invalid,
      numericalOptimalProbability: optimal,
      maxAbsoluteProbabilityError: maxError,
      exactOptimalProbabilityNumerator: p.optimalProbabilityNumerator,
      exactDenominator: p.denominator,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
