/** Exact bounded linear congruences over Z/(2^precision), including nonunit
 * pivots. Row and column operations are invertible over this ring. The
 * negative certificate is a row combination divisible by a power of two
 * on A but not on b, rather than an invalid field-rank argument.
 */
export interface DyadicModularRequest {
  readonly precision: number;
  readonly matrix: ReadonlyArray<readonly number[]>;
  readonly rhs: readonly number[];
  readonly columns: number;
  readonly maxOperations: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
class BudgetExhausted extends Error {}
export function solveDyadicModularSystem(r: DyadicModularRequest) {
  const { precision, matrix, rhs, columns, maxOperations } = r;
  if (
    !Number.isSafeInteger(precision) ||
    precision < 1 ||
    precision > 16 ||
    !isArray(matrix) ||
    matrix.length > 128 ||
    !Number.isSafeInteger(columns) ||
    columns < 0 ||
    columns > 128 ||
    !isArray(rhs) ||
    rhs.length !== matrix.length ||
    !Number.isSafeInteger(maxOperations) ||
    maxOperations < 1 ||
    maxOperations > 5_000_000
  )
    throw new RangeError('Invalid bounded dyadic modular system');
  const M = 1n << BigInt(precision),
    mod = (x: bigint) => x & (M - 1n),
    rows = matrix.length;
  const convert = (x: number) => {
    if (!Number.isSafeInteger(x)) throw new RangeError('Invalid integer modular coefficient');
    return mod(BigInt(x));
  };
  const A = Array.from(matrix, (row) => {
      if (!isArray(row) || row.length !== columns)
        throw new RangeError('Invalid modular row dimension');
      return Array.from(row, convert);
    }),
    b = Array.from(rhs, convert);
  const original = A.map((row) => [...row]),
    originalB = [...b];
  const eye = (n: number): bigint[][] =>
    Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1n : 0n)));
  const U = eye(rows),
    V = eye(columns);
  const val = (x: bigint) => {
    if (x === 0n) return precision;
    let v = 0;
    for (let s = x; (s & 1n) === 0n; s >>= 1n) v++;
    return v;
  };
  // Odd inverse modulo M by bounded extended Euclidean algorithm.
  function inv(x: bigint) {
    let a = x,
      b = M,
      u = 1n,
      v = 0n;
    while (b !== 0n) {
      const q = a / b;
      [a, b] = [b, a - q * b];
      [u, v] = [v, u - q * v];
    }
    if (a !== 1n) throw new Error('Nonunit modular inversion');
    return mod(u);
  }
  let operations = 0;
  const charge = (n = 1) => {
    operations += n;
    if (operations > maxOperations) throw new BudgetExhausted();
  };
  const pivots: bigint[] = [];
  function swapRows(i: number, j: number) {
    [A[i], A[j]] = [A[j]!, A[i]!];
    [U[i], U[j]] = [U[j]!, U[i]!];
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  function swapColumns(i: number, j: number) {
    for (const row of A) [row[i], row[j]] = [row[j]!, row[i]!];
    for (const row of V) [row[i], row[j]] = [row[j]!, row[i]!];
  }
  function scaleRow(i: number, u: bigint) {
    charge(columns + rows + 1);
    A[i] = A[i]!.map((x) => mod(x * u));
    U[i] = U[i]!.map((x) => mod(x * u));
    b[i] = mod(b[i]! * u);
  }
  function subtractRow(i: number, j: number, c: bigint) {
    charge(columns + rows + 1);
    A[i] = A[i]!.map((x, k) => mod(x - c * A[j]![k]!));
    U[i] = U[i]!.map((x, k) => mod(x - c * U[j]![k]!));
    b[i] = mod(b[i]! - c * b[j]!);
  }
  function subtractColumn(i: number, j: number, c: bigint) {
    charge(rows + columns);
    for (const row of A) row[i] = mod(row[i]! - c * row[j]!);
    for (const row of V) row[i] = mod(row[i]! - c * row[j]!);
  }
  try {
    for (let k = 0; k < Math.min(rows, columns); k++) {
      let pi = -1,
        pj = -1,
        best = precision;
      for (let i = k; i < rows; i++)
        for (let j = k; j < columns; j++) {
          charge();
          const v = val(A[i]![j]!);
          if (v < best) {
            best = v;
            pi = i;
            pj = j;
          }
        }
      if (pi < 0) break;
      swapRows(pi, k);
      swapColumns(pj, k);
      const pivot = 1n << BigInt(best);
      scaleRow(k, inv(A[k]![k]! / pivot));
      if (A[k]![k] !== pivot) throw new Error('Dyadic pivot invariant');
      for (let i = k + 1; i < rows; i++) {
        const a = A[i]![k]!;
        if (a === 0n) continue;
        if (a % pivot !== 0n) throw new Error('Dyadic column divisibility invariant');
        subtractRow(i, k, a / pivot);
      }
      for (let j = k + 1; j < columns; j++) {
        const a = A[k]![j]!;
        if (a === 0n) continue;
        if (a % pivot !== 0n) throw new Error('Dyadic row divisibility invariant');
        subtractColumn(j, k, a / pivot);
      }
      pivots.push(pivot);
    }
  } catch (e) {
    if (!(e instanceof BudgetExhausted)) throw e;
    return {
      status: 'budget-exceeded' as const,
      operations,
      pivots: pivots.map(Number),
      solution: null,
      witness: null,
    };
  }
  for (let i = 0; i < rows; i++) {
    const divisor = pivots[i] ?? M;
    if (b[i]! % divisor !== 0n) {
      const u = U[i]!;
      const residual = mod(u.reduce((sum, c, j) => sum + c * originalB[j]!, 0n));
      for (let col = 0; col < columns; col++) {
        const h = mod(u.reduce((sum, c, j) => sum + c * original[j]![col]!, 0n));
        if (h % divisor !== 0n) throw new Error('Dyadic infeasibility witness invariant');
      }
      if (residual % divisor === 0n) throw new Error('Dyadic infeasibility residual invariant');
      return {
        status: 'infeasible' as const,
        operations,
        pivots: pivots.map(Number),
        solution: null,
        witness: {
          rowMultipliers: u.map(Number),
          divisor: Number(divisor),
          rhsResidue: Number(residual),
        },
      };
    }
  }
  const y = Array<bigint>(columns).fill(0n);
  for (let i = 0; i < pivots.length; i++) y[i] = b[i]! / pivots[i]!;
  const solution = V.map((row) => mod(row.reduce((sum, a, j) => sum + a * y[j]!, 0n)));
  if (
    original.some(
      (row, i) => mod(row.reduce((sum, a, j) => sum + a * solution[j]!, 0n)) !== originalB[i],
    )
  )
    throw new Error('Dyadic solution invariant');
  return {
    status: 'feasible' as const,
    operations,
    pivots: pivots.map(Number),
    solution: solution.map(Number),
    witness: null,
  };
}

/** Exact minimum number of nonzero coefficient columns, not weighted gate
 * count or circuit depth. Search all smaller supports in deterministic order;
 * work exhaustion preserves only the completed lower bound and incumbent.
 */
export function minimizeDyadicSupport(r: DyadicModularRequest & { readonly maxSubsets: number }) {
  if (
    r.columns > 20 ||
    !Number.isSafeInteger(r.maxSubsets) ||
    r.maxSubsets < 1 ||
    r.maxSubsets > 1_048_576
  )
    throw new RangeError('Invalid bounded modular support search');
  const initial = solveDyadicModularSystem(r);
  let operations = initial.operations,
    testedSubsets = 0;
  if (initial.status === 'infeasible')
    return {
      status: 'infeasible' as const,
      operations,
      testedSubsets,
      solution: null,
      minimumSupport: null,
      lowerBound: null,
      upperBound: null,
      witness: initial.witness,
    };
  if (initial.status === 'budget-exceeded')
    return {
      status: 'budget-exceeded' as const,
      operations,
      testedSubsets,
      solution: null,
      minimumSupport: null,
      lowerBound: 0,
      upperBound: null,
      witness: null,
    };
  const incumbent = initial.solution,
    upperBound = incumbent.filter((v) => v !== 0).length;
  function* subsets(size: number, start = 0, prefix: number[] = []): Generator<number[]> {
    if (prefix.length === size) {
      yield prefix;
      return;
    }
    for (let j = start; j <= r.columns - (size - prefix.length); j++)
      yield* subsets(size, j + 1, [...prefix, j]);
  }
  for (let k = 0; k < upperBound; k++) {
    for (const support of subsets(k)) {
      if (testedSubsets >= r.maxSubsets || operations >= r.maxOperations)
        return {
          status: 'budget-exceeded' as const,
          operations,
          testedSubsets,
          solution: incumbent,
          minimumSupport: null,
          lowerBound: k,
          upperBound,
          witness: null,
        };
      testedSubsets++;
      const result = solveDyadicModularSystem({
        precision: r.precision,
        matrix: r.matrix.map((row) => support.map((j) => row[j]!)),
        rhs: r.rhs,
        columns: support.length,
        maxOperations: r.maxOperations - operations,
      });
      operations += result.operations;
      if (result.status === 'budget-exceeded')
        return {
          status: 'budget-exceeded' as const,
          operations,
          testedSubsets,
          solution: incumbent,
          minimumSupport: null,
          lowerBound: k,
          upperBound,
          witness: null,
        };
      if (result.status === 'feasible') {
        const solution = new Array<number>(r.columns).fill(0);
        support.forEach((j, i) => (solution[j] = result.solution[i]!));
        if (solution.filter((v) => v !== 0).length !== k)
          throw new Error('Modular support minimality contradiction');
        return {
          status: 'optimal' as const,
          operations,
          testedSubsets,
          solution,
          minimumSupport: k,
          lowerBound: k,
          upperBound: k,
          witness: null,
        };
      }
    }
  }
  return {
    status: 'optimal' as const,
    operations,
    testedSubsets,
    solution: incumbent,
    minimumSupport: upperBound,
    lowerBound: upperBound,
    upperBound,
    witness: null,
  };
}
