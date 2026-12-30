export interface FiniteCostChannelModel {
  readonly rows: ReadonlyArray<readonly number[]>;
  readonly inputCosts: readonly number[];
  readonly costCap: { readonly numerator: number; readonly denominator: number };
  readonly costMode: 'maximal' | 'average';
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
export interface FiniteCostCodebookRequest extends FiniteCostChannelModel {
  readonly codewords: ReadonlyArray<readonly number[]>;
}
export interface FiniteCostCodebookSearchRequest extends FiniteCostChannelModel {
  readonly blocklength: number;
  readonly messages: number;
  readonly maxCodebooks: number;
}
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function prepare(r: FiniteCostChannelModel, n: number) {
  const X = r.rows.length,
    Y = r.rows[0]?.length ?? 0;
  if (
    !int(n, 1, 12) ||
    !int(X, 1, 4) ||
    !int(Y, 1, 4) ||
    r.rows.some((row) => row.length !== Y || row.some((v) => !int(v, 0, 1_000_000))) ||
    r.inputCosts.length !== X ||
    r.inputCosts.some((v) => !int(v, 0, 1_000_000)) ||
    !int(r.costCap.numerator, 0, 1_000_000_000) ||
    !int(r.costCap.denominator, 1, 1_000_000) ||
    !['maximal', 'average'].includes(r.costMode) ||
    !int(r.maxIntegerBits, 1, 4096) ||
    !int(r.maxWork, 1, 10_000_000)
  )
    throw new RangeError('Invalid finite cost codebook model');
  const checked = (v: bigint) => {
    if (v < 0n || v.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Codebook integer budget exceeded');
    return v;
  };
  const sums = r.rows.map((row) => BigInt(row.reduce((a, b) => a + b, 0)));
  if (sums.some((v) => v === 0n)) throw new RangeError('Empty transition row');
  const Q = sums.reduce((a, b) => checked((a / gcd(a, b)) * b), 1n);
  const scaled = r.rows.map((row, i) => row.map((v) => BigInt(v) * (Q / sums[i]!)));
  const denominator = checked(Q ** BigInt(n)),
    cap = BigInt(r.costCap.numerator) * BigInt(n),
    costDen = BigInt(r.costCap.denominator);
  return { X, Y, scaled, denominator, cap, costDen, n, outputWords: Y ** n, checked };
}
type Prepared = ReturnType<typeof prepare>;
function decode(index: number, digits: number, base: number): number[] {
  const out = Array<number>(digits).fill(0);
  for (let i = digits - 1; i >= 0; i--) {
    out[i] = index % base;
    index = Math.floor(index / base);
  }
  return out;
}
function likelihood(model: Prepared, word: readonly number[], out: readonly number[]): bigint {
  let value = 1n;
  for (let j = 0; j < model.n; j++) value *= model.scaled[word[j]!]![out[j]!]!;
  return value;
}
const rational = (numerator: bigint, denominator: bigint) => ({
  numerator: numerator.toString(),
  denominator: denominator.toString(),
});
function cost(word: readonly number[], costs: readonly number[]): bigint {
  return word.reduce((sum, x) => sum + BigInt(costs[x]!), 0n);
}
function feasible(model: Prepared, costs: readonly bigint[], mode: 'maximal' | 'average') {
  return mode === 'maximal'
    ? costs.every((c) => c * model.costDen <= model.cap)
    : costs.reduce((a, b) => a + b, 0n) * model.costDen <= model.cap * BigInt(costs.length);
}
/** Exact finite-block classical ML error of a declared uniform codebook,
 * complementary to the asymptotic commuting cost-channel bounds.
 * No independence across uses is inferred: the input model explicitly
 * represents the same memoryless transition law every use.
 */
export function auditFiniteCostCodebook(r: FiniteCostCodebookRequest) {
  const n = r.codewords[0]?.length ?? 0,
    M = r.codewords.length,
    model = prepare(r, n);
  if (
    !int(M, 1, 32) ||
    r.codewords.some((word) => word.length !== n || word.some((x) => !int(x, 0, model.X - 1))) ||
    new Set(r.codewords.map((word) => word.join(','))).size !== M
  )
    throw new RangeError('Invalid distinct finite codebook');
  const costs = r.codewords.map((word) => cost(word, r.inputCosts));
  const admissible = feasible(model, costs, r.costMode);
  const costEvidence = {
    perCodeword: costs.map((c) => rational(c, BigInt(n))),
    average: rational(
      costs.reduce((a, b) => a + b, 0n),
      BigInt(M * n),
    ),
  };
  if (!admissible)
    return {
      status: 'cost-infeasible' as const,
      costEvidence,
      averageError: null,
      tieOrderedWorstMessageError: null,
    };
  const work = M * model.outputWords * n;
  if (work > r.maxWork)
    return {
      status: 'work-budget-exhausted' as const,
      costEvidence,
      averageError: null,
      tieOrderedWorstMessageError: null,
    };
  const successByMessage = Array<bigint>(M).fill(0n);
  let success = 0n;
  for (let index = 0; index < model.outputWords; index++) {
    const out = decode(index, n, model.Y);
    let max = -1n,
      winner = 0;
    for (let m = 0; m < M; m++) {
      const p = likelihood(model, r.codewords[m]!, out);
      if (p > max) {
        max = p;
        winner = m;
      }
    }
    success += max;
    successByMessage[winner]! += max;
  }
  const denominator = model.checked(BigInt(M) * model.denominator);
  if (success < 0n || success > denominator) throw new Error('Finite ML success mass invariant');
  const least = successByMessage.reduce((a, b) => (a < b ? a : b), model.denominator);
  return {
    status: 'evaluated' as const,
    costEvidence,
    work,
    averageError: rational(denominator - success, denominator),
    tieOrderedWorstMessageError: rational(model.denominator - least, model.denominator),
    averageSuccess: rational(success, denominator),
    tiePolicy: 'first-codeword-in-declared-order' as const,
  };
}
/** Exhaustive bounded optimization over tiny distinct classical codebooks.
 * Complete enumeration gives the optimum average error; a truncated census
 * only returns the best found feasible codebook and a trivial lower error 0.
 */
export function optimizeFiniteCostCodebook(r: FiniteCostCodebookSearchRequest) {
  const n = r.blocklength,
    model = prepare(r, n),
    M = r.messages;
  if (
    !int(M, 1, 4) ||
    !int(r.maxCodebooks, 1, 100_000) ||
    model.X ** n > 64 ||
    model.outputWords > 4096
  )
    throw new RangeError('Finite codebook search exceeds bounded candidate universe');
  const denominator = model.checked(BigInt(M) * model.denominator);
  const candidates = Array.from({ length: model.X ** n }, (_, i) => {
    const word = decode(i, n, model.X);
    return { word, cost: cost(word, r.inputCosts) };
  }).filter((c) => r.costMode === 'average' || c.cost * model.costDen <= model.cap);
  if (candidates.length < M)
    return {
      status: 'cost-infeasible' as const,
      bestCodebook: null,
      bestAverageError: null,
      lowerAverageError: null,
      visited: 0,
      work: 0,
    };
  const precompute = candidates.length * model.outputWords * n;
  if (precompute > r.maxWork)
    return {
      status: 'budget-exhausted-no-candidate' as const,
      bestCodebook: null,
      bestAverageError: null,
      lowerAverageError: rational(0n, denominator),
      visited: 0,
      work: 0,
    };
  const outputs = Array.from({ length: model.outputWords }, (_, i) => decode(i, n, model.Y));
  const table = candidates.map(({ word }) => outputs.map((out) => likelihood(model, word, out)));
  const state: {
    visited: number;
    work: number;
    bestSuccess: bigint;
    bestCodebook: number[][] | null;
    exhausted: boolean;
  } = { visited: 0, work: precompute, bestSuccess: -1n, bestCodebook: null, exhausted: false };
  const stopped = () => state.exhausted;
  function visit(start: number, selected: number[], totalCost: bigint) {
    if (stopped()) return;
    if (r.costMode === 'average' && totalCost * model.costDen > model.cap * BigInt(M)) return;
    if (selected.length === M) {
      const nextWork = M * model.outputWords;
      if (state.visited >= r.maxCodebooks || state.work + nextWork > r.maxWork) {
        state.exhausted = true;
        return;
      }
      state.visited++;
      state.work += nextWork;
      let success = 0n;
      for (let j = 0; j < model.outputWords; j++) {
        let best = 0n;
        for (const i of selected) if (table[i]![j]! > best) best = table[i]![j]!;
        success += best;
      }
      if (success > state.bestSuccess) {
        state.bestSuccess = success;
        state.bestCodebook = selected.map((i) => candidates[i]!.word);
      }
      return;
    }
    for (let i = start; i <= candidates.length - (M - selected.length); i++) {
      visit(i + 1, [...selected, i], totalCost + candidates[i]!.cost);
      if (stopped()) break;
    }
  }
  visit(0, [], 0n);
  if (state.bestCodebook === null)
    return {
      status: state.exhausted
        ? ('budget-exhausted-no-candidate' as const)
        : ('cost-infeasible' as const),
      bestCodebook: null,
      bestAverageError: null,
      lowerAverageError: state.exhausted ? rational(0n, denominator) : null,
      visited: state.visited,
      work: state.work,
    };
  const error = denominator - state.bestSuccess;
  return {
    status: state.exhausted ? ('bounded' as const) : ('optimal' as const),
    bestCodebook: state.bestCodebook,
    bestAverageError: rational(error, denominator),
    lowerAverageError: rational(state.exhausted ? 0n : error, denominator),
    visited: state.visited,
    work: state.work,
  };
}
