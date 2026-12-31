import { verifyAssignmentDyadicCompiledHostAdmission } from '../core/qpu/assignment-dyadic-compiled-host-admission-replay.js';
import { decodeCouplingKey } from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import type {
  AssignmentDyadicQuboRobustRadiusRequest,
  certifyAssignmentDyadicQuboRobustRadius,
} from './assignment-dyadic-qubo-robust-radius.js';
export type AssignmentDyadicQuboRobustRadiusReport = ReturnType<
  typeof certifyAssignmentDyadicQuboRobustRadius
>;
type Ratio = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint) => {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const cmp = (a: Ratio, b: Ratio) => a.n * b.d - b.n * a.d;
/** Independent direct monomial disagreement and hard assignment population
 * census for the actual rounded QUBO coefficient-box radius. */
export function verifyAssignmentDyadicQuboRobustRadius(
  input: AssignmentDyadicQuboRobustRadiusRequest,
  claimed: AssignmentDyadicQuboRobustRadiusReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    problem = r.compiled.planning.problem;
  if (
    !['hard-feasibility', 'hard-optimality'].includes(r.mode) ||
    !Number.isSafeInteger(r.maximumPairWork) ||
    r.maximumPairWork < 1 ||
    r.maximumPairWork > 100000000
  )
    throw new RangeError('Invalid QUBO coefficient radius replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyAssignmentDyadicCompiledHostAdmission(r.compiled, c.actualCompiledProof),
    compiled = c.actualCompiledProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(compiled, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentCompiledReplay)
  )
    return mismatch('actual compiled assignment proof differs');
  const q = compiled.actualRoundedQubo,
    N = q.linear.length,
    S = 2 ** N,
    n = problem.agentIds.length,
    m = problem.taskIds.length,
    terms = [
      ...q.linear.map((v, i) => ({ i, j: i, value: exactBinary64Units(v) })),
      ...q.couplings
        .filter((e) => e.coefficient !== 0)
        .map((e) => ({ i: e.i, j: e.j, value: exactBinary64Units(e.coefficient) })),
    ],
    baseWork = S * (terms.length + N + problem.couplings.size + 1),
    eps = exactBinary64Units(r.compiled.planning.calibration.additiveTolerance);
  if (baseWork > r.maximumPairWork) return mismatch('actual QUBO radius replay work exceeded');
  const population: Array<{
    state: number;
    feasible: boolean;
    w: bigint;
    features: number[];
    energy: bigint;
  }> = [];
  for (let state = 0; state < S; state++) {
    const bits = Array.from({ length: N }, (_, i) => (state >> i) & 1),
      agent = new Set<number>();
    let feasible = true;
    for (let t = 0; t < m; t++) {
      let count = 0;
      for (let a = 0; a < n; a++)
        if (bits[t * n + a] === 1) {
          count++;
          if (problem.ineligible[t]![a] || agent.has(a)) feasible = false;
          agent.add(a);
        }
      if (count !== 1) feasible = false;
    }
    const w =
      problem.weights.flat().reduce((s, v, i) => s + exactBinary64Units(v) * BigInt(bits[i]!), 0n) +
      [...problem.couplings].reduce((s, [key, v]) => {
        const { q1, q2 } = decodeCouplingKey(key, N);
        return s + exactBinary64Units(v) * BigInt(bits[q1]! * bits[q2]!);
      }, 0n);
    const features = terms.map((t) => bits[t.i]! * bits[t.j]!),
      energy = features.reduce(
        (s, x, i) => s + BigInt(x) * terms[i]!.value,
        exactBinary64Units(q.constant),
      );
    population.push({ state, feasible, w, features, energy });
  }
  const good = population.filter((x) => x.feasible);
  if (!good.length) return mismatch('hard allowed population missing');
  const best = good.map((x) => x.w).reduce((a, b) => (a > b ? a : b)),
    allowed = good.filter((x) => r.mode === 'hard-feasibility' || x.w === best),
    excluded = population.filter(
      (x) => !x.feasible || (r.mode === 'hard-optimality' && x.w !== best),
    );
  if (baseWork + allowed.length * excluded.length * (terms.length + 1) > r.maximumPairWork)
    return mismatch('actual pair radius replay exceeds cap');
  let limit: Ratio | null = null,
    limitingExcluded: number | null = null,
    limitingAllowed: number | null = null;
  const rows = [];
  for (const x of excluded) {
    let bestRatio: Ratio | null = null,
      witness: number | null = null;
    for (const y of allowed) {
      const slope = x.features.reduce((sum, v, i) => sum + (v === y.features[i] ? 0 : 1), 0);
      if (slope === 0) return mismatch('distinct allowed/excluded monomial features coincide');
      const margin = x.energy - y.energy - eps,
        g = gcd(margin, BigInt(slope)),
        ratio = { n: margin / g, d: BigInt(slope) / g };
      if (!bestRatio || cmp(ratio, bestRatio) > 0n) {
        bestRatio = ratio;
        witness = y.state;
      }
    }
    if (!bestRatio || witness === null) return mismatch('missing strongest allowed margin');
    rows.push({
      excludedState: x.state,
      allowedWitness: witness,
      strictRadiusCeilingUnits: {
        numerator: String(bestRatio.n),
        denominator: String(bestRatio.d),
      },
    });
    if (!limit || cmp(bestRatio, limit) < 0n) {
      limit = bestRatio;
      limitingExcluded = x.state;
      limitingAllowed = witness;
    }
  }
  const ceiling = limit
      ? { numerator: String(limit.n), denominator: String(limit.d), exponent2: -1074 }
      : null,
    positive = limit === null || limit.n > 0n;
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.mode,
      c.presentTerms,
      c.allowedStates,
      c.excludedStates,
      c.rows,
      c.strictRadiusCeilingUnits,
      c.positiveRadiusEstablished,
      c.limitingExcluded,
      c.limitingAllowed,
      c.exactIndependentBoxCriterion,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-exact-assignment-QUBO-independent-box-radius',
      'exact-rounded-QUBO-independent-present-term-radius-not-device',
      r.mode,
      terms.length,
      allowed.length,
      excluded.length,
      rows,
      ceiling,
      positive,
      limitingExcluded,
      limitingAllowed,
      true,
      false,
    ])
  )
    return mismatch('exact independent box radius or witness differs');
  return {
    status: 'verified-exact-assignment-QUBO-independent-box-radius' as const,
    certificate: {
      strictRadiusCeilingUnits: ceiling,
      positiveRadiusEstablished: positive,
      hardwareExecuted: false as const,
    },
  };
}
