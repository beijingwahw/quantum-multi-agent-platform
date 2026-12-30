export interface ProductSubspaceMassRequest {
  /** Exact nonnegative reference masses, or observed joint counts. */
  readonly weights: ReadonlyArray<ReadonlyArray<number | string>>;
  readonly rowLimit: number;
  readonly columnLimit: number;
  readonly maxNodes: number;
  readonly maxIntegerBits: number;
  readonly mode: 'exact-reference-mass' | 'empirical-counts';
}
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const integer = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
const ordered = (weights: readonly bigint[]) =>
  weights
    .map((_, i) => i)
    .sort((a, b) => (weights[a]! > weights[b]! ? -1 : weights[a]! < weights[b]! ? 1 : a - b));
const sum = (weights: readonly bigint[]) => weights.reduce((a, b) => a + b, 0n);
/** Section 2.4 Eq. (19) of arXiv:2612.46399v1 gives a marginal-tail bound
 * for a Cartesian-product determinant space. This reference adds bounded
 * exact rectangle optimization, without assuming independence of the masses.
 * Empirical counts are not promoted into a true-state fidelity bound.
 */
export function certifyProductSubspaceMass(request: ProductSubspaceMassRequest) {
  const R = request.weights.length,
    C = request.weights[0]?.length ?? 0;
  if (
    !integer(R, 1, 64) ||
    !integer(C, 1, 64) ||
    request.weights.some((row) => row.length !== C) ||
    !integer(request.rowLimit, 1, R) ||
    !integer(request.columnLimit, 1, C) ||
    !integer(request.maxNodes, 1, 100_000) ||
    !integer(request.maxIntegerBits, 1, 512) ||
    !['exact-reference-mass', 'empirical-counts'].includes(request.mode)
  )
    throw new RangeError('Invalid bounded product-space request');
  const bits = request.maxIntegerBits;
  const checked = (x: bigint) => {
    if (x < 0n || x.toString(2).length > bits) throw new RangeError('Mass integer budget exceeded');
    return x;
  };
  const weights = request.weights.map((row) =>
    row.map((v) => {
      if (typeof v === 'number') {
        if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('Invalid mass integer');
        return checked(BigInt(v));
      }
      if (
        typeof v !== 'string' ||
        v.length > Math.ceil(bits / 3) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(v)
      )
        throw new RangeError('Invalid mass integer');
      return checked(BigInt(v));
    }),
  );
  const total = checked(sum(weights.map(sum)));
  if (total === 0n) throw new RangeError('Empty reference mass');
  const rowSums = weights.map(sum),
    colSums = Array.from({ length: C }, (_, c) => sum(weights.map((r) => r[c]!)));
  const rowOrder = ordered(rowSums),
    colOrder = ordered(colSums),
    rLimit = request.rowLimit,
    cLimit = request.columnLimit;
  const topRows = sum(rowOrder.slice(0, rLimit).map((i) => rowSums[i]!));
  const topCols = sum(colOrder.slice(0, cLimit).map((i) => colSums[i]!));
  const marginalUpper = min(topRows, topCols);
  const arbitrary = weights
    .flatMap((row, r) => row.map((mass, c) => ({ r, c, mass })))
    .sort((a, b) => (a.mass > b.mass ? -1 : a.mass < b.mass ? 1 : a.r - b.r || a.c - b.c))
    .slice(0, rLimit * cLimit);
  const arbitraryMass = sum(arbitrary.map((v) => v.mass));
  function columns(rows: readonly number[]) {
    return Array.from({ length: C }, (_, c) => sum(rows.map((r) => weights[r]![c]!)));
  }
  function bestColumns(colMass: readonly bigint[]) {
    return ordered(colMass).slice(0, cLimit);
  }
  let bestRows = rowOrder.slice(0, rLimit);
  const firstColMass = columns(bestRows);
  let bestCols = bestColumns(firstColMass);
  let incumbent = sum(bestCols.map((c) => firstColMass[c]!));
  // Feasible alternate seed: choose top marginal columns, then best rows.
  const alternateCols = colOrder.slice(0, cLimit),
    alternateRows = ordered(weights.map((row) => sum(alternateCols.map((c) => row[c]!)))).slice(
      0,
      rLimit,
    );
  const alternateMass = sum(
    alternateRows.map((r) => sum(alternateCols.map((c) => weights[r]![c]!))),
  );
  if (alternateMass > incumbent) {
    incumbent = alternateMass;
    bestRows = alternateRows;
    bestCols = alternateCols;
  }
  // For each suffix of the fixed row order and each column, prefix sums of
  // its sorted remaining masses let us optimistically use different rows per
  // column. This relaxation is an upper bound on any common row choice.
  const suffix = Array.from({ length: R + 1 }, (_, start) =>
    Array.from({ length: C }, (_, c) => {
      const available = rowOrder
        .slice(start)
        .map((r) => weights[r]![c]!)
        .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
      const prefix = [0n];
      for (const value of available) prefix.push(prefix[prefix.length - 1]! + value);
      return prefix;
    }),
  );
  interface Node {
    readonly start: number;
    readonly rows: readonly number[];
    readonly colMass: readonly bigint[];
    readonly upper: bigint;
  }
  function bound(start: number, rows: readonly number[], colMass: readonly bigint[]): bigint {
    const need = rLimit - rows.length;
    const relaxed = colMass.map((v, c) => v + suffix[start]![c]![need]!);
    const columnUpper = sum(bestColumns(relaxed).map((c) => relaxed[c]!));
    const rowUpper =
      sum(rows.map((r) => rowSums[r]!)) +
      sum(rowOrder.slice(start, start + need).map((r) => rowSums[r]!));
    return min(marginalUpper, min(columnUpper, rowUpper));
  }
  function update(rows: readonly number[], colMass: readonly bigint[]) {
    const cols = bestColumns(colMass),
      value = sum(cols.map((c) => colMass[c]!));
    if (value > incumbent) {
      incumbent = value;
      bestRows = [...rows];
      bestCols = cols;
    }
  }
  const blank = Array<bigint>(C).fill(0n);
  const stack: Node[] = [{ start: 0, rows: [], colMass: blank, upper: bound(0, [], blank) }];
  let visited = 0;
  while (stack.length > 0 && visited < request.maxNodes) {
    const node = stack.pop()!;
    visited++;
    if (node.upper <= incumbent) continue;
    const need = rLimit - node.rows.length;
    if (need === 0) {
      update(node.rows, node.colMass);
      continue;
    }
    if (R - node.start === need) {
      const rows = [...node.rows, ...rowOrder.slice(node.start)];
      update(rows, columns(rows));
      continue;
    }
    const row = rowOrder[node.start]!,
      next = node.start + 1;
    // Exclude branch then include branch, so promising high-marginal rows
    // are examined first. Every unopened branch retains its valid bound.
    const excluded = bound(next, node.rows, node.colMass);
    if (excluded > incumbent)
      stack.push({ start: next, rows: node.rows, colMass: node.colMass, upper: excluded });
    const rows = [...node.rows, row],
      colMass = node.colMass.map((v, c) => v + weights[row]![c]!);
    const included = bound(next, rows, colMass);
    if (included > incumbent) stack.push({ start: next, rows, colMass, upper: included });
  }
  const upper = stack.reduce((v, node) => max(v, node.upper), incumbent);
  if (
    incumbent > upper ||
    upper > marginalUpper ||
    upper > arbitraryMass ||
    sum(bestRows.map((r) => sum(bestCols.map((c) => weights[r]![c]!)))) !== incumbent
  )
    throw new Error('Product-space bound or witness invariant');
  const fraction = (mass: bigint) => ({
    numerator: mass.toString(),
    denominator: total.toString(),
  });
  return {
    status: upper === incumbent ? ('optimal' as const) : ('bounded' as const),
    mode: request.mode,
    visited,
    unopenedNodes: stack.length,
    totalMass: total.toString(),
    product: {
      rows: bestRows,
      columns: bestCols,
      lower: fraction(incumbent),
      upper: fraction(upper),
      marginalUpper: fraction(marginalUpper),
    },
    arbitrary: {
      support: arbitrary.map(({ r, c }) => ({ row: r, column: c })),
      mass: fraction(arbitraryMass),
    },
    structuralSupportGainLower: fraction(arbitraryMass - upper),
    referenceInfidelity:
      request.mode === 'exact-reference-mass'
        ? {
            marginalLower: fraction(total - marginalUpper),
            strengthenedLower: fraction(total - upper),
            attainableUpper: fraction(total - incumbent),
          }
        : null,
  };
}
