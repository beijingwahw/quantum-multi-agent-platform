/** Occupied-pair transpositions for rectangular feasible assignment bases.
 * Unlike a general two-task move fiber, the unordered occupied agent pair is
 * invariant. Each fiber is therefore a singleton or an exact two-state swap. */
export const DEFAULT_RECTANGULAR_SWAP_WORK = 2_000_000;
export const MAX_RECTANGULAR_SWAP_WORK = 20_000_000;
export const rectangularSwapWorkBound = (m: number, n: number, dimension: number) =>
  n > m ? dimension * ((m * (m - 1)) / 2) * (8 + Math.ceil(Math.log2(Math.max(1, dimension)))) : 0;
export function buildRectangularSwapFiber(
  m: number,
  n: number,
  dimension: number,
  t1: number,
  t2: number,
  ineligible: Uint8Array,
  assignments: Int32Array,
  keys: Float64Array,
  powers: Float64Array,
  rankFlat: Int32Array | null,
  order: Int32Array,
  runs: Int32Array,
  checkBudget?: () => void,
) {
  let orderLen = 0,
    runsLen = 0;
  const index = (key: number) => {
    let lo = 0,
      hi = dimension - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1,
        v = keys[mid]!;
      if (v === key) return mid;
      if (v < key) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  };
  for (let s = 0; s < dimension; s++) {
    if ((s & 1023) === 0) checkBudget?.();
    const a = assignments[s * m + t1]!,
      b = assignments[s * m + t2]!;
    if (a === b) throw new Error('Rectangular swap basis repeats an occupied agent');
    if (ineligible[t1 * n + b] || ineligible[t2 * n + a]) {
      order[orderLen++] = s;
      continue;
    }
    const key =
      rankFlat === null
        ? keys[s]! + (b - a) * (powers[t1]! - powers[t2]!)
        : keys[s]! +
          (rankFlat[t1 * n + b]! - rankFlat[t1 * n + a]!) * powers[t1]! +
          (rankFlat[t2 * n + a]! - rankFlat[t2 * n + b]!) * powers[t2]!;
    if (!Number.isSafeInteger(key))
      throw new Error('Rectangular swap key is not exactly representable');
    const target = index(key);
    if (target < 0 || target === s)
      throw new Error('Legal occupied-pair swap is absent from canonical basis');
    if (target < s) continue; // The lower state index already owns this pair.
    const start = orderLen;
    order[orderLen++] = s;
    order[orderLen++] = target;
    runs[runsLen++] = start;
    runs[runsLen++] = orderLen;
  }
  checkBudget?.();
  return { orderLen, runsLen };
}
