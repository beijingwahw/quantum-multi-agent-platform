import { verifyAssignmentDyadicQuboRobustRadius } from './assignment-dyadic-qubo-robust-radius-replay.js';
import { decodeCouplingKey } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import type {
  AssignmentDyadicQuboRadiusBoundaryWitnessRequest,
  certifyAssignmentDyadicQuboRadiusBoundaryWitness,
} from './assignment-dyadic-qubo-radius-boundary-witness.js';
export type AssignmentDyadicQuboRadiusBoundaryWitnessReport = ReturnType<
  typeof certifyAssignmentDyadicQuboRadiusBoundaryWitness
>;
/** Check every exact coefficient displacement belongs to the strict boundary
 * corner, independently recompute scaled all-state energies and excluded
 * tolerance-response witnesses. */
export function verifyAssignmentDyadicQuboRadiusBoundaryWitness(
  input: AssignmentDyadicQuboRadiusBoundaryWitnessRequest,
  claimed: AssignmentDyadicQuboRadiusBoundaryWitnessReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumBoundaryWork) ||
    r.maximumBoundaryWork < 1 ||
    r.maximumBoundaryWork > 100000000
  )
    throw new RangeError('Invalid QUBO boundary replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyAssignmentDyadicQuboRobustRadius(r.radius, c.radiusProof),
    radius = c.radiusProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(radius, null) ||
    !radius.strictRadiusCeilingUnits ||
    radius.limitingExcluded === null ||
    BigInt(radius.strictRadiusCeilingUnits.numerator) <= 0n ||
    JSON.stringify(v) !== JSON.stringify(c.independentRadiusReplay)
  )
    return mismatch('positive finite radius proof differs');
  const compiled = radius.actualCompiledProof.certificate,
    problem = r.radius.compiled.planning.problem,
    q = compiled.actualRoundedQubo,
    N = q.linear.length,
    S = 2 ** N,
    n = problem.agentIds.length,
    m = problem.taskIds.length,
    numerator = BigInt(radius.strictRadiusCeilingUnits.numerator),
    denominator = BigInt(radius.strictRadiusCeilingUnits.denominator),
    excluded = radius.limitingExcluded,
    terms = [
      ...q.linear.map((x, i) => ({ i, j: i, units: exactBinary64Units(x) })),
      ...q.couplings
        .filter((e) => e.coefficient !== 0)
        .map((e) => ({ i: e.i, j: e.j, units: exactBinary64Units(e.coefficient) })),
    ];
  if (
    S * (terms.length + N + problem.couplings.size + 1) > r.maximumBoundaryWork ||
    c.perturbations.length !== terms.length
  )
    return mismatch('boundary population or work cap differs');
  const perturbed = terms.map((t, i) => {
    const bit = ((excluded >> t.i) & 1) * ((excluded >> t.j) & 1),
      delta = bit ? -numerator : numerator,
      expected = {
        i: t.i,
        j: t.j,
        deltaNumerator: String(delta),
        denominator: String(denominator),
      };
    return {
      expected,
      valid: JSON.stringify(expected) === JSON.stringify(c.perturbations[i]),
      value: t.units * denominator + delta,
    };
  });
  if (perturbed.some((x) => !x.valid)) return mismatch('coefficient adverse corner differs');
  const rows = [];
  for (let state = 0; state < S; state++) {
    const bits = Array.from({ length: N }, (_, i) => (state >> i) & 1);
    let feasible = true;
    const used = new Set<number>();
    for (let t = 0; t < m; t++) {
      let count = 0;
      for (let a = 0; a < n; a++)
        if (bits[t * n + a] === 1) {
          count++;
          if (problem.ineligible[t]![a] || used.has(a)) feasible = false;
          used.add(a);
        }
      if (count !== 1) feasible = false;
    }
    const w =
        problem.weights
          .flat()
          .reduce((s, x, i) => s + exactBinary64Units(x) * BigInt(bits[i]!), 0n) +
        [...problem.couplings].reduce((s, [key, x]) => {
          const { q1, q2 } = decodeCouplingKey(key, N);
          return s + exactBinary64Units(x) * BigInt(bits[q1]! * bits[q2]!);
        }, 0n),
      energy = terms.reduce(
        (s, x, i) => s + perturbed[i]!.value * BigInt(bits[x.i]! * bits[x.j]!),
        exactBinary64Units(q.constant) * denominator,
      );
    rows.push({ state, feasible, w, energy });
  }
  const good = rows.filter((x) => x.feasible);
  if (!good.length) return mismatch('hard feasible population missing');
  const best = good.map((x) => x.w).reduce((a, b) => (a > b ? a : b)),
    allowed = good.filter((x) => r.radius.mode === 'hard-feasibility' || x.w === best),
    minAllowed = allowed.map((x) => x.energy).reduce((a, b) => (a < b ? a : b)),
    global = rows.map((x) => x.energy).reduce((a, b) => (a < b ? a : b)),
    excludedEnergy = rows[excluded]!.energy,
    tol =
      exactBinary64Units(r.radius.compiled.planning.calibration.additiveTolerance) * denominator,
    excludedResponses = rows
      .filter(
        (x) =>
          x.energy - global <= tol &&
          (!x.feasible || (r.radius.mode === 'hard-optimality' && x.w !== best)),
      )
      .map((x) => x.state);
  if (
    excludedEnergy - minAllowed !== tol ||
    !excludedResponses.length ||
    JSON.stringify([
      p.status,
      p.scope,
      c.boundaryExcludedState,
      c.commonDenominator,
      c.minimumAllowedEnergyScaledUnits,
      c.boundaryExcludedEnergyScaledUnits,
      c.additiveToleranceScaledUnits,
      c.globalMinimumScaledUnits,
      c.excludedToleranceResponseStates,
      c.strictBoundaryFailsDeclaredGuarantee,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        'certified-exact-assignment-QUBO-radius-boundary-witness',
        'exact-rounded-assignment-QUBO-strict-radius-boundary-witness',
        excluded,
        String(denominator),
        String(minAllowed),
        String(excludedEnergy),
        String(tol),
        String(global),
        excludedResponses,
        true,
        false,
      ])
  )
    return mismatch('actual strict boundary excluded response or scope differs');
  return {
    status: 'verified-exact-assignment-QUBO-radius-boundary-witness' as const,
    certificate: {
      excludedToleranceResponseStates: excludedResponses,
      strictBoundaryFailsDeclaredGuarantee: true as const,
      hardwareExecuted: false as const,
    },
  };
}
