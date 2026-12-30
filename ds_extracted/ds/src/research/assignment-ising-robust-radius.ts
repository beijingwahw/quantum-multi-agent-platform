import {
  toIsing,
  decodeCouplingKey,
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { certifyAssignmentIsingSeparation } from './assignment-ising-separation.js';

export interface AssignmentIsingRobustRadiusRequest {
  readonly mode: 'hard-feasibility' | 'hard-optimality';
  readonly additiveTolerance: number;
  readonly maxStates: number;
  readonly maxPairWork: number;
}
/** Exact strict radius ceiling for the per-excluded fixed-reference cover,
 * under a common independent absolute uncertainty radius on all *present*
 * host Ising terms. Missing couplings are fixed zero, offset cancels.
 * For ±1 features the adverse corner oriented toward each excluded state
 * minimizes all reference gaps simultaneously, so this radius is the
 * exact strict criterion over the declared full independent uniform box.
 * No statement about device calibration or correlated subsets of the box. */
export function certifyAssignmentIsingRobustRadius(
  problem: AssignmentProblem,
  r: AssignmentIsingRobustRadiusRequest,
  checkpoint?: () => void,
) {
  if (checkpoint !== undefined) {
    problem = structuredClone(problem);
    r = { ...r };
  }
  checkpoint?.();
  if (
    !['hard-feasibility', 'hard-optimality'].includes(r.mode) ||
    !Number.isSafeInteger(r.maxPairWork) ||
    r.maxPairWork < 1 ||
    r.maxPairWork > 20_000_000
  )
    throw new RangeError('Invalid robust Ising radius budget');
  const nominal = certifyAssignmentIsingSeparation(problem, r, checkpoint);
  if (nominal.status !== 'complete')
    return { status: nominal.status, nominal, work: 0, strictRadiusCeiling: null, witness: null };
  const model = toIsing(problem),
    n = model.nqubits,
    states = 1 << n,
    H = model.h.map(exactBinary64Units),
    J = [...model.J].map(([key, value]) => ({
      ...decodeCouplingKey(key, n),
      value: exactBinary64Units(value),
    }));
  const hard = exactQpuWelfareModel(problem),
    scores: Array<bigint | null> = Array<bigint | null>(states).fill(null);
  let best: bigint | null = null;
  for (let mask = 0; mask < states; mask++) {
    if ((mask & 255) === 0) checkpoint?.();
    const decoded = decodeAssignment(mask, problem.taskIds.length, problem.agentIds.length);
    if (isValidAssignment(problem, decoded)) {
      const score = hard.score(decoded);
      scores[mask] = score;
      if (best === null || score > best) best = score;
    }
  }
  const allowed: number[] = [],
    excluded: number[] = [];
  for (let mask = 0; mask < states; mask++)
    if (scores[mask] !== null && (r.mode === 'hard-feasibility' || scores[mask] === best))
      allowed.push(mask);
    else excluded.push(mask);
  if (allowed.length === 0) throw new Error('Missing robust radius allowed states');
  const common = {
    nominal,
    excludedStates: excluded.length,
    exactIndependentBoxCriterion: true as const,
    scope: 'uniform-absolute-radius-on-present-host-ising-terms-not-device' as const,
  };
  if (excluded.length === 0)
    return {
      ...common,
      status: 'vacuous-unbounded-cover-radius' as const,
      work: 0,
      strictRadiusCeiling: null,
      witness: null,
    };
  const spin = (m: number, i: number) => (m & (1 << i) ? -1 : 1);
  const tol = exactBinary64Units(r.additiveTolerance),
    bits = (m: number) => Array.from({ length: n }, (_, i) => String((m >> i) & 1)).join('');
  type Ratio = { num: bigint; den: number; reference: number; alternative: number };
  const greater = (a: Ratio, b: Ratio) => a.num * BigInt(b.den) > b.num * BigInt(a.den);
  let bottleneck: Ratio | null = null,
    work = 0,
    lastCheckpointWork = 0;
  for (const alternative of excluded) {
    let bestForAlternative: Ratio | null = null;
    for (const reference of allowed) {
      if (work - lastCheckpointWork >= 256) {
        checkpoint?.();
        lastCheckpointWork = work;
      }
      if (work + H.length + J.length + 1 > r.maxPairWork)
        return {
          ...common,
          status: 'budget-exhausted' as const,
          work,
          strictRadiusCeiling: null,
          witness: null,
        };
      work += H.length + J.length + 1;
      let gap = -tol,
        slope = 0;
      for (let i = 0; i < n; i++) {
        const delta = spin(alternative, i) - spin(reference, i);
        gap += BigInt(delta) * H[i]!;
        slope += Math.abs(delta);
      }
      for (const e of J) {
        const delta =
          spin(alternative, e.q1) * spin(alternative, e.q2) -
          spin(reference, e.q1) * spin(reference, e.q2);
        gap += BigInt(delta) * e.value;
        slope += Math.abs(delta);
      }
      if (slope <= 0) throw new Error('Distinct binary states lack a linear radius slope');
      const pair = { num: gap, den: slope, reference, alternative };
      if (bestForAlternative === null || greater(pair, bestForAlternative))
        bestForAlternative = pair;
    }
    if (bestForAlternative === null) throw new Error('Missing alternative radius certificate');
    if (bottleneck === null || greater(bottleneck, bestForAlternative))
      bottleneck = bestForAlternative;
  }
  checkpoint?.();
  if (bottleneck === null) throw new Error('Missing radius bottleneck');
  return {
    ...common,
    status:
      bottleneck.num > 0n
        ? ('positive-strict-cover-radius' as const)
        : ('no-nonnegative-cover-radius' as const),
    work,
    strictRadiusCeiling: {
      numerator: bottleneck.num.toString(),
      denominator: bottleneck.den,
      exponent2: -1074 as const,
      strict: true as const,
    },
    witness: {
      referenceBits: bits(bottleneck.reference),
      excludedBits: bits(bottleneck.alternative),
    },
  };
}
