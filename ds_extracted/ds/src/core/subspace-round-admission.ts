import { selectPriorityFeasibleBatch } from './priority-feasible-batch.js';
import { certifyEligibilityCardinality } from './eligibility-cardinality-proof.js';
import {
  rectangularSwapWorkBound,
  DEFAULT_RECTANGULAR_SWAP_WORK,
  MAX_RECTANGULAR_SWAP_WORK,
} from './rectangular-swap-fibers.js';
import { SUBSPACE_DIMENSION_CAP } from './constants.js';
import {
  SPARSE_ELIGIBILITY_PRODUCT_LIMIT,
  SPARSE_ELIGIBILITY_TASK_LIMIT,
  SPARSE_ELIGIBILITY_CELL_LIMIT,
  sparseFiberWorkAdmitted,
} from './sparse-eligibility-keys.js';

/** A complete feasible assignment is in the restricted Cartesian product of
 * the admitted rows, and in the unrestricted injection set. The smaller of
 * their integer cardinality bounds is a sound basis allocation bound.
 * Preserve lexicographic matching admission; never truncate agent choices.
 * Respect the current canonical base-n key range before enumeration. */
export function selectResourceAwareSubspaceRound<T, A>(
  tasks: readonly T[],
  agents: readonly A[],
  dimensionCap: number,
  slots: number,
  eligible: (task: T, agent: A) => boolean,
  mixer: { rectangularSwaps?: boolean; maxRectangularSwapWork?: number } = {},
) {
  if (
    !Number.isSafeInteger(dimensionCap) ||
    dimensionCap < 1 ||
    !(slots === Infinity || (Number.isSafeInteger(slots) && slots >= 0))
  )
    throw new RangeError('Invalid subspace round resource context');
  const swapWork = mixer.maxRectangularSwapWork ?? DEFAULT_RECTANGULAR_SWAP_WORK;
  if (!Number.isSafeInteger(swapWork) || swapWork < 1 || swapWork > MAX_RECTANGULAR_SWAP_WORK)
    throw new RangeError('Invalid rectangular swap admission budget');
  const cap = BigInt(Math.min(dimensionCap, SUBSPACE_DIMENSION_CAP)),
    n = agents.length;
  let keyCapacity = 0,
    keySpace = 1n;
  while (keyCapacity < n && keyCapacity < slots) {
    const next = keySpace * BigInt(n);
    if (next > BigInt(Number.MAX_SAFE_INTEGER)) break;
    keySpace = next;
    keyCapacity++;
  }
  const sparseCellTaskLimit =
    n === 0
      ? 0
      : Math.min(SPARSE_ELIGIBILITY_TASK_LIMIT, Math.floor(SPARSE_ELIGIBILITY_CELL_LIMIT / n));
  const maxPrefix = Math.min(n, slots, Math.max(keyCapacity, sparseCellTaskLimit));
  const matched = selectPriorityFeasibleBatch(tasks, agents, maxPrefix, eligible);
  let product = 1n,
    permutations = 1n,
    admitted = 0,
    bound = 1n;
  let usesSparseEligibleKeys = false,
    exactCardinalityCertified = false,
    cardinalityProofWork = 0;
  const cardinalityWorkBudget = 100_000;
  const degrees: number[] = [];
  for (const task of matched.selected) {
    const degree = agents.reduce((count, a) => count + (eligible(task, a) ? 1 : 0), 0);
    if (degree < 1) throw new Error('Feasible matching contradicts eligibility degree');
    const nextProduct = product * BigInt(degree),
      nextPermutations = permutations * BigInt(n - admitted);
    let nextBound = nextProduct < nextPermutations ? nextProduct : nextPermutations;
    const needsSparse = admitted + 1 > keyCapacity;
    if (
      needsSparse &&
      (admitted + 1 > SPARSE_ELIGIBILITY_TASK_LIMIT ||
        (admitted + 1) * n > SPARSE_ELIGIBILITY_CELL_LIMIT ||
        nextProduct > BigInt(SPARSE_ELIGIBILITY_PRODUCT_LIMIT))
    )
      break;
    let exact = false;
    if (nextBound > cap) {
      // A collision-heavy eligibility graph may have far fewer injections
      // than either cheap upper bound. Expand only on a completed bounded
      // component/subset census, never from a truncated estimate.
      const k = admitted + 1,
        remaining = cardinalityWorkBudget - cardinalityProofWork;
      if (k === 1 || (degree === n && degrees.every((d) => d === n)) || k * n * (k + 2) > remaining)
        break;
      const matrix = matched.selected.slice(0, k).map((t) => agents.map((a) => eligible(t, a)));
      const proof = certifyEligibilityCardinality(matrix, n, Number(cap), remaining);
      cardinalityProofWork += proof.work;
      if (proof.status === 'infeasible')
        throw new Error('Cardinality proof contradicts priority matching');
      if (proof.status !== 'exact' || proof.dimension === null) break;
      nextBound = BigInt(proof.dimension);
      exact = true;
    }
    if (
      mixer.rectangularSwaps === true &&
      rectangularSwapWorkBound(admitted + 1, n, Number(nextBound)) > swapWork
    )
      break;
    if (needsSparse) {
      if (
        !sparseFiberWorkAdmitted(
          admitted + 1,
          n,
          Number(nextBound),
          mixer.rectangularSwaps === true,
        )
      )
        break;
      usesSparseEligibleKeys = true;
    }
    exactCardinalityCertified = exact;
    product = nextProduct;
    permutations = nextPermutations;
    bound = nextBound;
    admitted++;
    degrees.push(degree);
  }
  return {
    selected: matched.selected.slice(0, admitted),
    selectedIndices: matched.selectedIndices.slice(0, admitted),
    matchingWitness: matched.assignment.slice(0, admitted),
    eligibleAgentCounts: degrees,
    dimensionUpperBound: admitted === 0 ? null : Number(bound),
    permutationBound: admitted === 0 ? null : permutations.toString(),
    eligibilityProductBound: admitted === 0 ? null : product.toString(),
    tupleKeyTaskLimit: keyCapacity,
    usesSparseEligibleKeys,
    exactCardinalityCertified,
    cardinalityProofWork,
    allCandidateAgentsRetained: true as const,
  };
}
