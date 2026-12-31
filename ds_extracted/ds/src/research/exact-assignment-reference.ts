/**
 * Small-instance exact binary64 reference for classical assignment evidence.
 * All finite JavaScript numbers are dyadic rationals; scaling by 2^1074
 * produces exact integers without tolerance or cancellation. This bounded
 * subset DP is an independent check of floating Hungarian results, not a
 * scalable replacement for CP-SAT/MILP.
 */

export interface ExactBinaryObjective {
  readonly numerator: string;
  readonly exponent2: -1074;
}

export interface ExactSmallAssignment {
  readonly status: 'optimal' | 'infeasible' | 'budget-exhausted';
  readonly assignment: readonly number[] | null;
  readonly objective: ExactBinaryObjective | null;
  readonly statesVisited: number;
}

interface State {
  readonly value: bigint | null;
  readonly choice: number;
}

const MAX_AGENTS = 20;

function validateMatrix(
  weights: ReadonlyArray<readonly number[]>,
  mask: ReadonlyArray<readonly boolean[]>,
): number {
  if (weights.length !== mask.length)
    throw new RangeError('assignment weights and mask lengths differ');
  const n = weights[0]?.length ?? 0;
  for (let t = 0; t < weights.length; t++) {
    if (weights[t]!.length !== n || mask[t]!.length !== n)
      throw new RangeError('assignment matrices must be rectangular');
    for (let a = 0; a < n; a++) {
      if (!Number.isFinite(weights[t]![a]) || typeof mask[t]![a] !== 'boolean') {
        throw new RangeError('assignment requires finite weights and boolean mask');
      }
    }
  }
  return n;
}

/** Exact integer representing x * 2^1074; includes subnormal and signed zero. */
function scaledValue(weight: number, view: DataView): bigint {
  view.setFloat64(0, weight);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const magnitude = exponent === 0 ? fraction : ((1n << 52n) | fraction) << BigInt(exponent - 1);
  return bits >> 63n === 0n ? magnitude : -magnitude;
}

function scaled(weights: ReadonlyArray<readonly number[]>): bigint[][] {
  const view = new DataView(new ArrayBuffer(8));
  return weights.map((row) => row.map((weight) => scaledValue(weight, view)));
}

function objective(value: bigint): ExactBinaryObjective {
  return { numerator: value.toString(), exponent2: -1074 };
}

class BudgetExceeded extends Error {}

/** Solve a bounded subset DP. A state budget exhaustion has no optimum claim. */
export function exactSmallAssignment(
  weights: ReadonlyArray<readonly number[]>,
  mask: ReadonlyArray<readonly boolean[]>,
  maxStates = 100_000,
): ExactSmallAssignment {
  const n = validateMatrix(weights, mask);
  if (!Number.isSafeInteger(maxStates) || maxStates < 0 || maxStates > 1_000_000) {
    throw new RangeError('state budget must be a safe integer in [0, 1000000]');
  }
  const m = weights.length;
  if (m === 0)
    return { status: 'optimal', assignment: [], objective: objective(0n), statesVisited: 0 };
  if (m > n) return { status: 'infeasible', assignment: null, objective: null, statesVisited: 0 };
  if (n > MAX_AGENTS)
    return { status: 'budget-exhausted', assignment: null, objective: null, statesVisited: 0 };
  const exact = scaled(weights);
  const memo = new Map<number, State>();
  let statesVisited = 0;

  function visit(task: number, used: number): State {
    const cached = memo.get(used);
    if (cached !== undefined) return cached;
    if (statesVisited >= maxStates) throw new BudgetExceeded();
    statesVisited++;
    if (task === m) {
      const end = { value: 0n, choice: -1 };
      memo.set(used, end);
      return end;
    }
    let value: bigint | null = null;
    let choice = -1;
    for (let agent = 0; agent < n; agent++) {
      const bit = 1 << agent;
      if ((used & bit) !== 0 || mask[task]![agent]) continue;
      const rest = visit(task + 1, used | bit);
      if (rest.value === null) continue;
      const candidate = exact[task]![agent]! + rest.value;
      // Canonical tie break: first agent at each task in index order.
      if (value === null || candidate > value) {
        value = candidate;
        choice = agent;
      }
    }
    const state = { value, choice };
    memo.set(used, state);
    return state;
  }

  try {
    const best = visit(0, 0);
    if (best.value === null)
      return { status: 'infeasible', assignment: null, objective: null, statesVisited };
    const assignment: number[] = [];
    let used = 0;
    for (let task = 0; task < m; task++) {
      const choice = memo.get(used)!.choice;
      assignment.push(choice);
      used |= 1 << choice;
    }
    return { status: 'optimal', assignment, objective: objective(best.value), statesVisited };
  } catch (error) {
    if (!(error instanceof BudgetExceeded)) throw error;
    return { status: 'budget-exhausted', assignment: null, objective: null, statesVisited };
  }
}

export interface ExactWitnessComparison {
  readonly relation: 'matches-optimum' | 'suboptimal' | 'invalid-witness' | 'unproven';
  readonly reference: ExactSmallAssignment;
  readonly witnessObjective: ExactBinaryObjective | null;
  readonly exactGap: ExactBinaryObjective | null;
}

/** Verify the witness before comparing exact binary objectives. A nonzero
 * numerator gap is a genuine difference even if floating sums round to tie. */
export function compareExactAssignmentWitness(
  weights: ReadonlyArray<readonly number[]>,
  mask: ReadonlyArray<readonly boolean[]>,
  witness: readonly number[],
  maxStates = 100_000,
): ExactWitnessComparison {
  const n = validateMatrix(weights, mask);
  const reference = exactSmallAssignment(weights, mask, maxStates);
  const valid =
    witness.length === weights.length &&
    new Set(witness).size === witness.length &&
    Array.from(witness).every((a, i) => Number.isSafeInteger(a) && a >= 0 && a < n && !mask[i]![a]);
  if (!valid)
    return { relation: 'invalid-witness', reference, witnessObjective: null, exactGap: null };
  const view = new DataView(new ArrayBuffer(8));
  const value = witness.reduce((sum, a, i) => sum + scaledValue(weights[i]![a]!, view), 0n);
  const witnessObjective = objective(value);
  if (reference.status === 'budget-exhausted') {
    return { relation: 'unproven', reference, witnessObjective, exactGap: null };
  }
  if (reference.objective === null)
    throw new Error('feasible witness contradicts exact infeasibility');
  const delta = BigInt(reference.objective.numerator) - value;
  if (delta < 0n) throw new Error('witness exceeds exact optimum');
  return {
    relation: delta === 0n ? 'matches-optimum' : 'suboptimal',
    reference,
    witnessObjective,
    exactGap: objective(delta),
  };
}
