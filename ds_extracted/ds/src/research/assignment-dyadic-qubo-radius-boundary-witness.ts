import {
  certifyAssignmentDyadicQuboRobustRadius,
  type AssignmentDyadicQuboRobustRadiusRequest,
} from './assignment-dyadic-qubo-robust-radius.js';
import { verifyAssignmentDyadicQuboRobustRadius } from './assignment-dyadic-qubo-robust-radius-replay.js';
import { decodeCouplingKey, isValidAssignment } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
export interface AssignmentDyadicQuboRadiusBoundaryWitnessRequest {
  readonly radius: AssignmentDyadicQuboRobustRadiusRequest;
  readonly maximumBoundaryWork: number;
}
/** Construct the exact adverse coefficient-box corner at the strict radius
 * ceiling and explicitly verify an excluded tolerance response is possible.
 * Uses declared rational perturbations, not physical annealer noise. */
export function certifyAssignmentDyadicQuboRadiusBoundaryWitness(
  input: AssignmentDyadicQuboRadiusBoundaryWitnessRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-rounded-assignment-QUBO-strict-radius-boundary-witness' as const;
  if (
    !Number.isSafeInteger(r.maximumBoundaryWork) ||
    r.maximumBoundaryWork < 1 ||
    r.maximumBoundaryWork > 100000000
  )
    throw new RangeError('Invalid radius boundary work cap');
  const proof = certifyAssignmentDyadicQuboRobustRadius(r.radius),
    replay = verifyAssignmentDyadicQuboRobustRadius(r.radius, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'assignment-QUBO-radius-boundary-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate;
  if (
    !c.strictRadiusCeilingUnits ||
    c.limitingExcluded === null ||
    BigInt(c.strictRadiusCeilingUnits.numerator) <= 0n
  )
    return {
      status: 'assignment-QUBO-radius-no-positive-finite-boundary' as const,
      scope,
      certificate: null,
    };
  const compiled = c.actualCompiledProof.certificate,
    problem = r.radius.compiled.planning.problem,
    q = compiled.actualRoundedQubo,
    N = q.linear.length,
    S = 2 ** N,
    n = problem.agentIds.length,
    m = problem.taskIds.length,
    numerator = BigInt(c.strictRadiusCeilingUnits.numerator),
    denominator = BigInt(c.strictRadiusCeilingUnits.denominator),
    excluded = c.limitingExcluded,
    terms = [
      ...q.linear.map((v, i) => ({ i, j: i, units: exactBinary64Units(v) })),
      ...q.couplings
        .filter((x) => x.coefficient !== 0)
        .map((x) => ({ i: x.i, j: x.j, units: exactBinary64Units(x.coefficient) })),
    ],
    work = S * (terms.length + N + problem.couplings.size + 1);
  if (work > r.maximumBoundaryWork)
    return {
      status: 'assignment-QUBO-radius-boundary-work-withheld' as const,
      scope,
      certificate: null,
    };
  const perturbations = terms.map((t) => ({
      i: t.i,
      j: t.j,
      deltaNumerator: String(
        (excluded & (1 << t.i)) !== 0 && (excluded & (1 << t.j)) !== 0 ? -numerator : numerator,
      ),
      denominator: String(denominator),
    })),
    energies: bigint[] = [],
    scores: Array<bigint | null> = [];
  let best: bigint | null = null;
  for (let state = 0; state < S; state++) {
    const energy =
      exactBinary64Units(q.constant) * denominator +
      terms.reduce(
        (sum, t, i) =>
          sum +
          ((state & (1 << t.i)) !== 0 && (state & (1 << t.j)) !== 0
            ? t.units * denominator + BigInt(perturbations[i]!.deltaNumerator)
            : 0n),
        0n,
      );
    energies.push(energy);
    const assignment = Array.from({ length: m }, (_, t) => {
      const selected = Array.from({ length: n }, (_, a) => a).filter(
        (a) => (state & (1 << (t * n + a))) !== 0,
      );
      return selected.length === 1 ? selected[0]! : -1;
    });
    if (!isValidAssignment(problem, assignment)) {
      scores.push(null);
      continue;
    }
    let welfare = problem.weights
      .flat()
      .reduce((s, v, i) => s + ((state & (1 << i)) !== 0 ? exactBinary64Units(v) : 0n), 0n);
    for (const [key, v] of problem.couplings) {
      const { q1, q2 } = decodeCouplingKey(key, N);
      if ((state & (1 << q1)) !== 0 && (state & (1 << q2)) !== 0) welfare += exactBinary64Units(v);
    }
    scores.push(welfare);
    if (best === null || welfare > best) best = welfare;
  }
  const allowed = energies.filter(
      (_, i) => scores[i] !== null && (r.radius.mode === 'hard-feasibility' || scores[i] === best),
    ),
    minAllowed = allowed.reduce((a, b) => (a < b ? a : b)),
    global = energies.reduce((a, b) => (a < b ? a : b)),
    excludedEnergy = energies[excluded]!,
    tol =
      exactBinary64Units(r.radius.compiled.planning.calibration.additiveTolerance) * denominator;
  if (excludedEnergy - minAllowed !== tol)
    throw new Error('Exact strict-radius boundary gap invariant');
  const excludedResponses = energies.flatMap((e, i) =>
    e - global <= tol &&
    (scores[i] === null || (r.radius.mode === 'hard-optimality' && scores[i] !== best))
      ? [i]
      : [],
  );
  if (!excludedResponses.length) throw new Error('Strict boundary must admit an excluded response');
  return {
    status: 'certified-exact-assignment-QUBO-radius-boundary-witness' as const,
    scope,
    certificate: {
      radiusProof: proof,
      independentRadiusReplay: replay,
      boundaryExcludedState: excluded,
      perturbations,
      commonDenominator: String(denominator),
      minimumAllowedEnergyScaledUnits: String(minAllowed),
      boundaryExcludedEnergyScaledUnits: String(excludedEnergy),
      additiveToleranceScaledUnits: String(tol),
      globalMinimumScaledUnits: String(global),
      excludedToleranceResponseStates: excludedResponses,
      strictBoundaryFailsDeclaredGuarantee: true as const,
      hardwareExecuted: false as const,
    },
  };
}
