import { createHash } from 'node:crypto';
/** Exact finite comb chain overlap by contraction of edge-exponent pairs,
 * inspired by arXiv:2511.15674v2 Supplement I Eq.S1–S10.
 * Classical tensor arithmetic, not a prepared quantum circuit. */
export interface CombRational {
  readonly numerator: number;
  readonly denominator: number;
}
export interface CombChainOverlapRequest {
  readonly contextId: string;
  readonly grids: ReadonlyArray<{
    readonly qubits: number;
    readonly offsetNumerator: number;
    readonly stepNumerator: number;
    readonly denominator: number;
  }>;
  readonly leftCouplings: readonly CombRational[];
  readonly rightCouplings: readonly CombRational[];
  readonly maxInfidelity: CombRational;
  readonly maxIntegerBits: number;
}
type F = { n: bigint; d: bigint };
const abs = (a: bigint) => (a < 0n ? -a : a);
const isArray = (x: unknown): boolean => Array.isArray(x);

function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const ser = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
export function evaluateCombChainOverlap(r: CombChainOverlapRequest) {
  const { contextId, grids, leftCouplings, rightCouplings, maxIntegerBits: bits } = r,
    d = grids.length;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(grids) ||
    d < 1 ||
    d > 256 ||
    !isArray(leftCouplings) ||
    !isArray(rightCouplings) ||
    leftCouplings.length !== d - 1 ||
    rightCouplings.length !== d - 1 ||
    !Number.isSafeInteger(bits) ||
    bits < 16 ||
    bits > 65536
  )
    throw new RangeError('Invalid bounded comb chain');
  const check = (v: bigint) => {
    if (abs(v).toString(2).length > bits) throw new RangeError('Comb rational bit budget exceeded');
    return v;
  };
  function f(n: bigint, d = 1n): F {
    if (d <= 0n) throw new RangeError('Invalid comb fraction denominator');
    const g = gcd(n, d);
    return { n: check(n / g), d: check(d / g) };
  }
  const sub = (a: F, b: F) => f(a.n * b.d - b.n * a.d, a.d * b.d);
  const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const parse = (a: CombRational) => {
    const raw: unknown = a;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(a.numerator) ||
      !Number.isSafeInteger(a.denominator)
    )
      throw new RangeError('Invalid comb coupling');
    return f(BigInt(a.numerator), BigInt(a.denominator));
  };
  const left = Array.from(leftCouplings, parse),
    right = Array.from(rightCouplings, parse);
  const budget = parse(r.maxInfidelity);
  if (budget.n < 0n || budget.n > budget.d) throw new RangeError('Invalid comb infidelity budget');
  let points = 1n;
  const choose = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1]];
  const moments = Array.from(grids, (g) => {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(g.qubits) ||
      g.qubits < 1 ||
      g.qubits > 64 ||
      !Number.isSafeInteger(g.offsetNumerator) ||
      !Number.isSafeInteger(g.stepNumerator) ||
      !Number.isSafeInteger(g.denominator) ||
      g.denominator <= 0
    )
      throw new RangeError('Invalid comb grid');
    const N = 1n << BigInt(g.qubits),
      a = BigInt(g.offsetNumerator),
      b = BigInt(g.stepNumerator),
      D = BigInt(g.denominator),
      m = N - 1n;
    points = check(points * N);
    // Exact sums j^k on 0..N-1. No enumeration of the binary grid.
    const powers = [
      N,
      (m * N) / 2n,
      (m * N * (2n * m + 1n)) / 6n,
      ((m * N) / 2n) ** 2n,
      (m * N * (2n * m + 1n) * (3n * m * m + 3n * m - 1n)) / 30n,
    ];
    return {
      den: D ** 4n,
      values: choose.map((row, k) =>
        check(
          row.reduce(
            (s, c, j) => s + BigInt(c) * a ** BigInt(k - j) * b ** BigInt(j) * powers[j]!,
            0n,
          ) *
            D ** BigInt(4 - k),
        ),
      ),
    };
  });
  function contract(a: F[], b: F[]) {
    let state = [1n, 0n, 0n],
      denominator = 1n;
    for (let i = 0; i < d; i++) {
      const x = a[i],
        y = b[i],
        m = moments[i]!;
      const edgeDen = x === undefined || y === undefined ? 1n : x.d * y.d;
      const weights =
        x === undefined || y === undefined ? [1n] : [edgeDen, x.n * y.d + y.n * x.d, x.n * y.n];
      state = weights.map((w, q) => w * state.reduce((s, v, p) => s + v * m.values[p + q]!, 0n));
      denominator *= edgeDen * m.den;
      const common = state.reduce((g, v) => gcd(g, v), denominator);
      denominator = check(denominator / common);
      state = state.map((v) => check(v / common));
    }
    return f(state[0]!, denominator);
  }
  const ll = contract(left, left),
    rr = contract(right, right),
    lr = contract(left, right);
  if (ll.n <= 0n || rr.n <= 0n) throw new RangeError('Zero comb state norm');
  const overlapSquared = mul(lr, lr),
    normProduct = mul(ll, rr);
  const fidelity = f(overlapSquared.n * normProduct.d, overlapSquared.d * normProduct.n);
  if (fidelity.n > fidelity.d) throw new Error('Comb fidelity exceeds one');
  const infidelity = sub(f(1n), fidelity);
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          grids,
          left: left.map(ser),
          right: right.map(ser),
          budget: ser(budget),
        }),
      )
      .digest('hex'),
    dimensions: d,
    gridAmplitudes: points.toString(),
    formalMonomialCountUpperBound: (1n << BigInt(d - 1)).toString(),
    amplitudeBackboneBondDimension: 2,
    overlapTransferDimension: 3,
    leftNormSquared: ser(ll),
    rightNormSquared: ser(rr),
    unnormalizedOverlap: ser(lr),
    normalizedFidelity: ser(fidelity),
    infidelity: ser(infidelity),
    meetsStepBudget: infidelity.n * budget.d <= budget.n * infidelity.d,
    scope: 'exact-declared-comb-chain-state-overlap' as const,
  };
}
