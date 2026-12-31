import { QuantumStateVector } from '../core/quantum-optimizer.js';
import {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from './fixed-interval-global-capacity-guarded-sweep.js';
export interface FixedIntervalGlobalCapacityGuardedSimulationRequest extends FixedIntervalGlobalCapacityGuardedSweepRequest {
  readonly maxSimulatorWork: number;
}
const popcount = (x: number) => {
  let n = 0;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
};
/** Direct higher-order guard: a symmetric pair shares the same other-bit
 * occupancy, so the same unitary applies in both directions. */
export function applyGlobalIntervalGuardedXRotation(
  state: QuantumStateVector,
  vertex: number,
  neighborMask: number,
  slabMasks: readonly number[],
  maxConcurrent: number,
  beta: number,
) {
  const n = state.nqubits,
    dim = state.dim,
    bit = 1 << vertex;
  if (
    n < 1 ||
    n > 18 ||
    !Number.isSafeInteger(vertex) ||
    vertex < 0 ||
    vertex >= n ||
    !Number.isSafeInteger(neighborMask) ||
    neighborMask < 0 ||
    neighborMask >= dim ||
    (neighborMask & bit) !== 0 ||
    !Number.isSafeInteger(maxConcurrent) ||
    maxConcurrent < 0 ||
    maxConcurrent > n ||
    !Number.isFinite(beta) ||
    slabMasks.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= dim || (x & bit) === 0)
  )
    throw new RangeError('Invalid higher-order guarded X context');
  const c = Math.cos(beta),
    s = Math.sin(beta),
    { re, im } = state;
  for (let lo = 0; lo < dim; lo++) {
    if (
      (lo & (bit | neighborMask)) !== 0 ||
      slabMasks.some((mask) => popcount(lo & mask) >= maxConcurrent)
    )
      continue;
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
export function simulateFixedIntervalGlobalCapacityGuardedSweep(
  input: FixedIntervalGlobalCapacityGuardedSimulationRequest,
) {
  const r = structuredClone(input),
    scope =
      'actual-numerical-global-capacity-guarded-sweep-versus-exact-dyadic-population' as const;
  if (
    !Number.isSafeInteger(r.maxSimulatorWork) ||
    r.maxSimulatorWork < 1 ||
    r.maxSimulatorWork > 20_000_000
  )
    throw new RangeError('Invalid bounded higher-order guarded simulator work');
  const p = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (p.certificate === null)
    return { status: 'exact-reference-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.variables,
    dim = 2 ** n;
  const work = dim * (n + 1 + n * c.globalSlabMasks.reduce((s, m) => s + popcount(m), 0));
  if (work > r.maxSimulatorWork)
    return { status: 'simulation-work-budget-exhausted' as const, scope, certificate: null };
  let probabilities: Float64Array;
  if (n === 0) probabilities = Float64Array.of(1);
  else {
    const state = new QuantumStateVector(n);
    for (const i of c.order)
      applyGlobalIntervalGuardedXRotation(
        state,
        i,
        c.neighborMasks[i]!,
        c.globalSlabMasks.filter((m) => (m & (1 << i)) !== 0),
        Math.min(c.maxConcurrent, n),
        Math.PI / 4,
      );
    probabilities = state.probabilities();
  }
  const exact = new Map(
      c.population.map((x) => [x.mask, Number(x.probabilityNumerator) / Number(c.denominator)]),
    ),
    targets = new Set(c.population.filter((x) => x.welfare === c.optimum).map((x) => x.mask));
  let total = 0,
    invalid = 0,
    optimal = 0,
    maxError = 0;
  for (const [mask, mass] of probabilities.entries()) {
    if (!Number.isFinite(mass) || mass < 0) throw new Error('Invalid higher-order guard Born mass');
    maxError = Math.max(maxError, Math.abs(mass - (exact.get(mask) ?? 0)));
    total += mass;
    if (!exact.has(mask)) invalid += mass;
    if (targets.has(mask)) optimal += mass;
  }
  if (
    invalid !== 0 ||
    Math.abs(total - 1) > 1e-10 ||
    maxError > 1e-12 ||
    Math.abs(optimal - Number(c.optimalProbabilityNumerator) / Number(c.denominator)) > 1e-10
  )
    throw new Error('Higher-order guard numerical probability mismatch');
  return {
    status: 'verified-numerical' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      order: c.order,
      work,
      variables: n,
      expandedQuboVariables: c.expandedQuboVariables,
      numericalTotalMass: total,
      numericalInvalidMass: invalid,
      numericalOptimalMass: optimal,
      maxAbsoluteProbabilityError: maxError,
      exactOptimalProbabilityNumerator: c.optimalProbabilityNumerator,
      exactDenominator: c.denominator,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
