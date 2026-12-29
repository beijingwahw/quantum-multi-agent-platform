/** A separate bounded mixed-radix canonical key path for highly specialized
 * assignment graphs. Full base-n n^m overflow need not imply large feasible
 * dimension. Actual agents remain the labels; row-local digit ranks are just
 * an injective exact encoding of the admitted Cartesian product. */
export const SPARSE_ELIGIBILITY_PRODUCT_LIMIT = 65536;
export const SPARSE_ELIGIBILITY_TASK_LIMIT = 128;
export const SPARSE_ELIGIBILITY_CELL_LIMIT = 1_000_000;
export const SPARSE_ELIGIBILITY_FIBER_WORK_LIMIT = 2_000_000;

export interface SparseEligibilityKeyPlan {
  readonly rows: ReadonlyArray<readonly number[]>;
  readonly rankFlat: Int32Array;
  readonly powers: Float64Array;
  readonly product: number;
}

export function sparseEligibilityKeyPlan(
  m: number,
  n: number,
  ineligible: ReadonlyArray<readonly boolean[]>,
  checkBudget?: () => void,
): SparseEligibilityKeyPlan | null {
  if (m > SPARSE_ELIGIBILITY_TASK_LIMIT || m * n > SPARSE_ELIGIBILITY_CELL_LIMIT) return null;
  let product = 1;
  const rows: number[][] = [],
    rankFlat = new Int32Array(m * n).fill(-1);
  for (let t = 0; t < m; t++) {
    checkBudget?.();
    const row: number[] = [];
    for (let a = 0; a < n; a++) {
      if ((a & 1023) === 0) checkBudget?.();
      if (!ineligible[t]![a]) {
        rankFlat[t * n + a] = row.length;
        row.push(a);
      }
    }
    if (row.length === 0 || product > Math.floor(SPARSE_ELIGIBILITY_PRODUCT_LIMIT / row.length))
      return null;
    product *= row.length;
    rows.push(row);
  }
  const powers = new Float64Array(m);
  let size = 1;
  for (let t = m - 1; t >= 0; t--) {
    powers[t] = size;
    size *= rows[t]!.length;
  }
  return { rows, rankFlat, powers, product };
}
export function sparseFiberWorkAdmitted(
  m: number,
  n: number,
  dimension: number,
  rectangularSwaps = false,
): boolean {
  const groups = n > m ? m + (rectangularSwaps ? (m * (m - 1)) / 2 : 0) : (m * (m - 1)) / 2;
  return dimension * (groups + m) <= SPARSE_ELIGIBILITY_FIBER_WORK_LIMIT;
}

/** Sort fixed-coordinate signatures exactly; canonical state index order
 * within each signature is the varied-coordinate lexicographic order. */
export function buildSparseEligibilityFiber(
  plan: SparseEligibilityKeyPlan,
  m: number,
  n: number,
  dimension: number,
  keys: Float64Array,
  assignments: Int32Array,
  vary: readonly number[],
  order: Int32Array,
  runs: Int32Array,
  checkBudget?: () => void,
) {
  const groups = new Map<number, number[]>();
  for (let s = 0; s < dimension; s++) {
    if ((s & 1023) === 0) checkBudget?.();
    let fixed = keys[s]!;
    for (const t of vary) {
      const agent = assignments[s * m + t]!,
        digit = plan.rankFlat[t * n + agent]!;
      if (digit < 0) throw new Error('Sparse fiber state contains an ineligible digit');
      fixed -= digit * plan.powers[t]!;
    }
    const group = groups.get(fixed);
    if (group === undefined) groups.set(fixed, [s]);
    else group.push(s);
  }
  let orderLen = 0,
    runsLen = 0;
  const signatures = [...groups.keys()].sort((a, b) => a - b);
  checkBudget?.();
  for (const key of signatures) {
    const states = groups.get(key)!,
      start = orderLen;
    for (const s of states) order[orderLen++] = s;
    if (states.length >= 2) {
      runs[runsLen++] = start;
      runs[runsLen++] = orderLen;
    }
  }
  checkBudget?.();
  return { orderLen, runsLen };
}
