import {
  certifyAssignmentDyadicCompiledHostAdmission,
  type AssignmentDyadicCompiledHostAdmissionRequest,
} from '../core/qpu/assignment-dyadic-compiled-host-admission.js';
import { verifyAssignmentDyadicCompiledHostAdmission } from '../core/qpu/assignment-dyadic-compiled-host-admission-replay.js';
import { decodeCouplingKey, isValidAssignment } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
export interface AssignmentDyadicQuboRobustRadiusRequest {
  readonly compiled: AssignmentDyadicCompiledHostAdmissionRequest;
  readonly mode: 'hard-feasibility' | 'hard-optimality';
  readonly maximumPairWork: number;
}
type Ratio = { n: bigint; d: bigint };
const cmp = (a: Ratio, b: Ratio) => a.n * b.d - b.n * a.d;
const gcd = (a: bigint, b: bigint) => {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
/** Exact strict radius ceiling over an independent common absolute box on all
 * present rounded QUBO monomial coefficients. For fixed excluded features
 * the adverse corner simultaneously minimizes every allowed-reference gap.
 * This is a declared coefficient-box model, never hardware calibration. */
export function certifyAssignmentDyadicQuboRobustRadius(
  input: AssignmentDyadicQuboRobustRadiusRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-rounded-QUBO-independent-present-term-radius-not-device' as const,
    problem = r.compiled.planning.problem;
  if (
    !['hard-feasibility', 'hard-optimality'].includes(r.mode) ||
    !Number.isSafeInteger(r.maximumPairWork) ||
    r.maximumPairWork < 1 ||
    r.maximumPairWork > 100000000
  )
    throw new RangeError('Invalid QUBO coefficient radius cap');
  const proof = certifyAssignmentDyadicCompiledHostAdmission(r.compiled),
    replay = verifyAssignmentDyadicCompiledHostAdmission(r.compiled, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'assignment-QUBO-radius-actual-compiler-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    q = c.actualRoundedQubo,
    N = q.linear.length,
    S = 2 ** N,
    n = problem.agentIds.length,
    m = problem.taskIds.length,
    terms = [
      ...q.linear.map((v, i) => ({ i, j: i, value: exactBinary64Units(v) })),
      ...q.couplings
        .filter((x) => x.coefficient !== 0)
        .map((x) => ({ i: x.i, j: x.j, value: exactBinary64Units(x.coefficient) })),
    ],
    energies: bigint[] = [],
    features: bigint[] = [],
    scores: Array<bigint | null> = [],
    eps = exactBinary64Units(r.compiled.planning.calibration.additiveTolerance),
    baseWork = S * (terms.length + N + problem.couplings.size + 1);
  if (baseWork > r.maximumPairWork)
    return { status: 'assignment-QUBO-radius-work-withheld' as const, scope, certificate: null };
  let best: bigint | null = null;
  for (let state = 0; state < S; state++) {
    let energy = exactBinary64Units(q.constant),
      mask = 0n;
    for (const [i, t] of terms.entries())
      if ((state & (1 << t.i)) !== 0 && (state & (1 << t.j)) !== 0) {
        energy += t.value;
        mask |= 1n << BigInt(i);
      }
    energies.push(energy);
    features.push(mask);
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
  const allowed: number[] = [],
    excluded: number[] = [];
  for (let i = 0; i < S; i++)
    if (scores[i] !== null && (r.mode === 'hard-feasibility' || scores[i] === best))
      allowed.push(i);
    else excluded.push(i);
  if (!allowed.length)
    return { status: 'assignment-QUBO-radius-no-allowed-state' as const, scope, certificate: null };
  if (baseWork + allowed.length * excluded.length * (terms.length + 1) > r.maximumPairWork)
    return { status: 'assignment-QUBO-radius-work-withheld' as const, scope, certificate: null };
  const popcount = (x: bigint) => {
    let n = 0;
    while (x !== 0n) {
      x &= x - 1n;
      n++;
    }
    return n;
  };
  let ceiling: Ratio | null = null,
    limitingExcluded: number | null = null,
    limitingAllowed: number | null = null;
  const rows = [];
  for (const bad of excluded) {
    let row: Ratio | null = null,
      witness: number | null = null;
    for (const good of allowed) {
      const slope = popcount(features[bad]! ^ features[good]!);
      if (slope === 0) throw new Error('Distinct QUBO states disagree on present linear terms');
      const margin = energies[bad]! - energies[good]! - eps,
        g = gcd(margin, BigInt(slope)),
        ratio = { n: margin / g, d: BigInt(slope) / g };
      if (!row || cmp(ratio, row) > 0n) {
        row = ratio;
        witness = good;
      }
    }
    if (!row || witness === null) throw new Error('Missing QUBO radius reference');
    rows.push({
      excludedState: bad,
      allowedWitness: witness,
      strictRadiusCeilingUnits: { numerator: String(row.n), denominator: String(row.d) },
    });
    if (!ceiling || cmp(row, ceiling) < 0n) {
      ceiling = row;
      limitingExcluded = bad;
      limitingAllowed = witness;
    }
  }
  return {
    status: 'certified-exact-assignment-QUBO-independent-box-radius' as const,
    scope,
    certificate: {
      actualCompiledProof: proof,
      independentCompiledReplay: replay,
      mode: r.mode,
      presentTerms: terms.length,
      allowedStates: allowed.length,
      excludedStates: excluded.length,
      rows,
      strictRadiusCeilingUnits: ceiling
        ? {
            numerator: String(ceiling.n),
            denominator: String(ceiling.d),
            exponent2: -1074 as const,
          }
        : null,
      positiveRadiusEstablished: ceiling === null || ceiling.n > 0n,
      limitingExcluded,
      limitingAllowed,
      exactIndependentBoxCriterion: true as const,
      hardwareExecuted: false as const,
    },
  };
}
