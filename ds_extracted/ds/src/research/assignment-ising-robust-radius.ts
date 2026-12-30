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
  // For two spin strings x,y the feature disagreement is determined by
  // their XOR mask d: each changed bit contributes 2; each edge cut by d
  // contributes 2. Precompute exact nominal energies and those XOR slopes
  // once, rather than rescanning the entire Ising model for every pair.
  const featureCount = H.length + J.length;
  const precomputedStateWork = states * (2 * featureCount + 1);
  if (precomputedStateWork > r.maxPairWork)
    return {
      ...common,
      status: 'budget-exhausted' as const,
      work: 0,
      strictRadiusCeiling: null,
      witness: null,
    };
  const energies = Array<bigint>(states).fill(0n),
    slopes = new Uint32Array(states);
  for (let mask = 0; mask < states; mask++) {
    if ((mask & 255) === 0) checkpoint?.();
    let energy = 0n,
      slope = 0;
    for (let i = 0; i < n; i++) {
      const value = spin(mask, i);
      energy += BigInt(value) * H[i]!;
      if (value < 0) slope += 2;
    }
    for (const e of J) {
      const value = spin(mask, e.q1) * spin(mask, e.q2);
      energy += BigInt(value) * e.value;
      if (value < 0) slope += 2;
    }
    energies[mask] = energy;
    slopes[mask] = slope;
  }
  type Ratio = { num: bigint; den: number; reference: number; alternative: number };
  const greater = (a: Ratio, b: Ratio) => a.num * BigInt(b.den) > b.num * BigInt(a.den);
  let bottleneck: Ratio | null = null,
    work = precomputedStateWork,
    lastCheckpointWork = precomputedStateWork,
    pairedStateComparisons = 0;
  for (const alternative of excluded) {
    let bestForAlternative: Ratio | null = null;
    for (const reference of allowed) {
      if (work - lastCheckpointWork >= 256) {
        checkpoint?.();
        lastCheckpointWork = work;
      }
      if (work + 1 > r.maxPairWork)
        return {
          ...common,
          status: 'budget-exhausted' as const,
          work,
          strictRadiusCeiling: null,
          witness: null,
        };
      work++;
      pairedStateComparisons++;
      const gap = energies[alternative]! - energies[reference]! - tol;
      const slope = slopes[alternative ^ reference]!;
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
    precomputedStateWork,
    pairedStateComparisons,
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
