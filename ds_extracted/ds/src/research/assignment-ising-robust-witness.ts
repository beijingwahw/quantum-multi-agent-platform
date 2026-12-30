import {
  toIsing,
  decodeCouplingKey,
  decodeAssignment,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { certifyAssignmentIsingSeparation } from './assignment-ising-separation.js';
export interface AssignmentIsingRobustWitnessRequest {
  readonly isingModelDigest: string;
  readonly linear: ReadonlyArray<{ readonly min: number; readonly max: number }>;
  readonly quadratic: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly min: number;
    readonly max: number;
  }>;
  readonly mode: 'hard-feasibility' | 'hard-optimality';
  readonly witnessPolicy?: 'single-reference' | 'per-excluded-state';
  readonly additiveTolerance: number;
  readonly maxStates: number;
  readonly maxPairWork: number;
}
const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
/** Bounded exact robust witness over a declared shared coefficient box.
 * Compare one feasible (optionally exact-hard-optimal) bitstring to every
 * excluded bitstring, using the same unknown coefficients in each pair.
 * A uniformly separating witness is sufficient; failure to find one is
 * NOT proof that some perturbed Hamiltonian has an invalid ground state.
 */
export function certifyAssignmentIsingRobustWitness(
  problem: AssignmentProblem,
  r: AssignmentIsingRobustWitnessRequest,
) {
  if (
    !['hard-feasibility', 'hard-optimality'].includes(r.mode) ||
    (r.witnessPolicy !== undefined &&
      !['single-reference', 'per-excluded-state'].includes(r.witnessPolicy)) ||
    !int(r.maxPairWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid robust assignment Ising witness budget');
  const nominal = certifyAssignmentIsingSeparation(problem, r);
  if (nominal.status !== 'complete')
    return { status: nominal.status, nominal, work: 0, witness: null };
  if (r.isingModelDigest !== nominal.isingModelDigest)
    throw new RangeError('Robust envelope does not bind the actual rounded Ising model');
  const model = toIsing(problem),
    n = model.nqubits,
    states = 1 << n;
  if (r.linear.length !== n || r.quadratic.length !== model.J.size)
    throw new RangeError('Incomplete robust coefficient population');
  const interval = (v: number, x: { min: number; max: number }) => {
    if (!Number.isFinite(x.min) || !Number.isFinite(x.max) || x.min > v || x.max < v)
      throw new RangeError('Robust coefficient box excludes nominal term');
    return { lo: exactBinary64Units(x.min), hi: exactBinary64Units(x.max) };
  };
  const H = Array.from(r.linear, (x, i) => interval(model.h[i]!, x)),
    keys = new Map<string, { lo: bigint; hi: bigint; left: number; right: number }>();
  for (const e of r.quadratic) {
    if (!int(e.left, 0, n - 1) || !int(e.right, e.left + 1, n - 1))
      throw new RangeError('Invalid robust coefficient coupling');
    const key = e.left + ':' + e.right;
    if (keys.has(key)) throw new RangeError('Duplicate robust coefficient coupling');
    if (!Number.isFinite(e.min) || !Number.isFinite(e.max) || e.min > e.max)
      throw new RangeError('Invalid robust coupling bounds');
    keys.set(key, {
      left: e.left,
      right: e.right,
      lo: exactBinary64Units(e.min),
      hi: exactBinary64Units(e.max),
    });
  }
  const J = [...model.J].map(([key, v]) => {
    const { q1, q2 } = decodeCouplingKey(key, n),
      e = keys.get(q1 + ':' + q2);
    if (e === undefined) throw new RangeError('Robust coupling identity mismatch');
    const nominalUnits = exactBinary64Units(v);
    if (e.lo > nominalUnits || e.hi < nominalUnits)
      throw new RangeError('Robust coefficient box excludes nominal coupling');
    return e;
  });
  const hard = exactQpuWelfareModel(problem),
    scores: Array<bigint | null> = Array<bigint | null>(states).fill(null);
  let best: bigint | null = null;
  for (let mask = 0; mask < states; mask++) {
    const assignment = decodeAssignment(mask, problem.taskIds.length, problem.agentIds.length);
    if (isValidAssignment(problem, assignment)) {
      const welfare = hard.score(assignment);
      scores[mask] = welfare;
      if (best === null || welfare > best) best = welfare;
    }
  }
  const allowed: number[] = [],
    excluded: number[] = [];
  for (let mask = 0; mask < states; mask++) {
    const w = scores[mask] ?? null;
    if (w !== null && (r.mode === 'hard-feasibility' || w === best)) allowed.push(mask);
    else excluded.push(mask);
  }
  if (allowed.length === 0) throw new Error('Missing robust feasible witness population');
  const tolerance = exactBinary64Units(r.additiveTolerance);
  const spin = (mask: number, i: number) => (mask & (1 << i) ? -1 : 1);
  const bits = (mask: number) =>
    Array.from({ length: n }, (_, i) => String((mask >> i) & 1)).join('');
  // Pair gap at the adverse independent corner equals half the difference
  // of doubled midpoint energies minus the weighted XOR feature cut.
  const featureCount = H.length + J.length;
  const precomputedStateWork = excluded.length === 0 ? 0 : states * (2 * featureCount + 1);
  if (precomputedStateWork > r.maxPairWork)
    return { status: 'budget-exhausted' as const, nominal, work: 0, witness: null };
  const doubledMidpoint = Array<bigint>(states).fill(0n),
    disagreementWeight = Array<bigint>(states).fill(0n);
  if (excluded.length > 0)
    for (let mask = 0; mask < states; mask++) {
      let energy = 0n,
        cut = 0n;
      for (const [i, c] of H.entries()) {
        const value = spin(mask, i);
        energy += BigInt(value) * (c.lo + c.hi);
        if (value < 0) cut += c.hi - c.lo;
      }
      for (const c of J) {
        const value = spin(mask, c.left) * spin(mask, c.right);
        energy += BigInt(value) * (c.lo + c.hi);
        if (value < 0) cut += c.hi - c.lo;
      }
      doubledMidpoint[mask] = energy;
      disagreementWeight[mask] = cut;
    }
  let work = precomputedStateWork,
    pairedStateComparisons = 0,
    cornerReplayWork = 0;
  const pairGap = (reference: number, alternative: number) => {
    if (work + 1 > r.maxPairWork) return null;
    work++;
    pairedStateComparisons++;
    const difference = doubledMidpoint[alternative]! - doubledMidpoint[reference]!;
    if (difference % 2n !== 0n)
      throw new Error('Independent box midpoint energy difference is not an integer dyadic unit');
    return difference / 2n - disagreementWeight[reference ^ alternative]!;
  };
  // For fixed excluded x, every feature φ_j(x) is ±1; hence each
  // nonzero difference φ_j(x)-φ_j(y) has the same sign across all y.
  // The coefficient corner biased toward x simultaneously minimizes every
  // allowed-reference gap. Thus max_y min_c gap = min_c max_y gap exactly
  // for the declared FULL independent coefficient box, not a generic
  // min-max interchange for arbitrary continuous features or correlations.
  if (r.witnessPolicy === 'per-excluded-state') {
    const cover: Array<{
      excludedBits: string;
      referenceBits: string;
      lowerMarginNumerator: string;
    }> = [];
    let minimum: bigint | null = null;
    let limitingAlternative: number | null = null;
    for (const alternative of excluded) {
      let bestReference: number | null = null,
        bestGap: bigint | null = null;
      for (const reference of allowed) {
        const gap = pairGap(reference, alternative);
        if (gap === null)
          return { status: 'budget-exhausted' as const, nominal, work, witness: null };
        if (bestGap === null || gap > bestGap) {
          bestGap = gap;
          bestReference = reference;
        }
      }
      if (bestReference === null || bestGap === null)
        throw new Error('Missing robust cover reference');
      cover.push({
        excludedBits: bits(alternative),
        referenceBits: bits(bestReference),
        lowerMarginNumerator: bestGap.toString(),
      });
      if (minimum === null || bestGap < minimum) {
        minimum = bestGap;
        limitingAlternative = alternative;
      }
    }
    let worstCorner: {
      excludedBits: string;
      bestAllowedBits: string;
      linearNumerators: string[];
      quadratic: Array<{ left: number; right: number; numerator: string }>;
      excludedEnergyNumerator: string;
      bestAllowedEnergyNumerator: string;
      gapNumerator: string;
    } | null = null;
    if (limitingAlternative !== null && minimum !== null) {
      // Independently replay the bottleneck's common adverse corner and
      // minimize allowed energy at that SAME corner. Charge the replay.
      const replayWork = (allowed.length + 1) * (H.length + J.length + 1);
      if (work + replayWork > r.maxPairWork)
        return { status: 'budget-exhausted' as const, nominal, work, witness: null };
      work += replayWork;
      cornerReplayWork += replayWork;
      const x = limitingAlternative;
      const hCorner = H.map((v, i) => (spin(x, i) > 0 ? v.lo : v.hi));
      const jCorner = J.map((v) => (spin(x, v.left) * spin(x, v.right) > 0 ? v.lo : v.hi));
      const energy = (mask: number) => {
        let value = 0n;
        for (const [i, v] of hCorner.entries()) value += BigInt(spin(mask, i)) * v;
        for (const [i, v] of jCorner.entries())
          value += BigInt(spin(mask, J[i]!.left) * spin(mask, J[i]!.right)) * v;
        return value;
      };
      const ex = energy(x);
      let bestEnergy: bigint | null = null,
        bestMask: number | null = null;
      for (const y of allowed) {
        const ey = energy(y);
        if (bestEnergy === null || ey < bestEnergy) {
          bestEnergy = ey;
          bestMask = y;
        }
      }
      if (bestEnergy === null || bestMask === null || ex - bestEnergy !== minimum)
        throw new Error('Exact independent coefficient corner replay mismatch');
      worstCorner = {
        excludedBits: bits(x),
        bestAllowedBits: bits(bestMask),
        linearNumerators: hCorner.map(String),
        quadratic: J.map((e, i) => ({
          left: e.left,
          right: e.right,
          numerator: jCorner[i]!.toString(),
        })),
        excludedEnergyNumerator: ex.toString(),
        bestAllowedEnergyNumerator: bestEnergy.toString(),
        gapNumerator: minimum.toString(),
      };
    }
    return {
      status:
        minimum === null || minimum > tolerance
          ? ('uniform-cover-certified' as const)
          : ('no-uniform-cover' as const),
      nominal,
      work,
      witness: null,
      cover,
      exactIndependentBoxCriterion: true as const,
      precomputedStateWork,
      pairedStateComparisons,
      cornerReplayWork,
      worstCorner,
      excludedStates: excluded.length,
      exponent2: -1074,
      lowerMarginNumerator: minimum?.toString() ?? null,
      scope: 'declared-shared-ising-coefficient-box-not-hardware-certification' as const,
    };
  }
  if (excluded.length === 0)
    return {
      status: 'uniform-witness-certified' as const,
      nominal,
      work: 0,
      witness: { bits: bits(allowed[0]!), worstExcludedBits: null, lowerMarginNumerator: null },
      excludedStates: 0,
      exponent2: -1074,
    };
  let winner: { reference: number; alternative: number; gap: bigint } | null = null;
  for (const reference of allowed) {
    let worst: bigint | null = null,
      worstAlternative = 0;
    for (const alternative of excluded) {
      const gap = pairGap(reference, alternative);
      if (gap === null)
        return { status: 'budget-exhausted' as const, nominal, work, witness: null };
      if (worst === null || gap < worst) {
        worst = gap;
        worstAlternative = alternative;
      }
    }
    if (worst === null) throw new Error('Missing excluded state margin');
    if (winner === null || worst > winner.gap)
      winner = { reference, alternative: worstAlternative, gap: worst };
  }
  if (winner === null) throw new Error('Missing robust pair witness');
  return {
    status:
      winner.gap > tolerance
        ? ('uniform-witness-certified' as const)
        : ('no-uniform-witness' as const),
    nominal,
    work,
    witness: {
      bits: bits(winner.reference),
      worstExcludedBits: bits(winner.alternative),
      lowerMarginNumerator: winner.gap.toString(),
    },
    excludedStates: excluded.length,
    exponent2: -1074,
    precomputedStateWork,
    pairedStateComparisons,
    cornerReplayWork,
    scope: 'declared-shared-ising-coefficient-box-not-hardware-certification' as const,
  };
}
