import { selectPriorityFeasibleBatch } from './priority-feasible-batch.js';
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
) {
  if (
    !Number.isSafeInteger(dimensionCap) ||
    dimensionCap < 1 ||
    !(slots === Infinity || (Number.isSafeInteger(slots) && slots >= 0))
  )
    throw new RangeError('Invalid subspace round resource context');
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
  let usesSparseEligibleKeys = false;
  const degrees: number[] = [];
  for (const task of matched.selected) {
    const degree = agents.reduce((count, a) => count + (eligible(task, a) ? 1 : 0), 0);
    if (degree < 1) throw new Error('Feasible matching contradicts eligibility degree');
    const nextProduct = product * BigInt(degree),
      nextPermutations = permutations * BigInt(n - admitted);
    const nextBound = nextProduct < nextPermutations ? nextProduct : nextPermutations;
    if (nextBound > cap) break;
    if (admitted + 1 > keyCapacity) {
      if (
        admitted + 1 > SPARSE_ELIGIBILITY_TASK_LIMIT ||
        (admitted + 1) * n > SPARSE_ELIGIBILITY_CELL_LIMIT ||
        nextProduct > BigInt(SPARSE_ELIGIBILITY_PRODUCT_LIMIT) ||
        !sparseFiberWorkAdmitted(admitted + 1, n, Number(nextBound))
      )
        break;
      usesSparseEligibleKeys = true;
    }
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
    allCandidateAgentsRetained: true as const,
  };
}
