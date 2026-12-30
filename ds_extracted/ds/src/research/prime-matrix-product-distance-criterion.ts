import { createHash } from 'node:crypto';
export interface PrimeMatrixProductDistanceCriterionRequest {
  readonly prime: number;
  readonly definingMatrix: ReadonlyArray<readonly number[]>;
  readonly constituentGenerators: ReadonlyArray<ReadonlyArray<readonly number[]>>;
  readonly maxPrefixWords: number;
  readonly maxConstituentWords: number;
  readonly maxCriterionBranches: number;
}
/** Finite prime-field version of arXiv:2612.47182 §3.2. Compute prefix
 * code distances and normalized minimum-weight coefficient sets T_i.
 * Test equality of the classical MP lower bound by constructing all
 * compatible earlier codewords on each minimizing last-row support.
 * The first-row minimizing case has a direct witness; it needs no T_i search. */
export function certifyPrimeMatrixProductDistanceCriterion(
  input: PrimeMatrixProductDistanceCriterionRequest,
) {
  const r = structuredClone(input),
    q = r.prime,
    N = r.definingMatrix.length,
    M = r.definingMatrix[0]?.length ?? 0,
    n = r.constituentGenerators[0]?.[0]?.length ?? 0,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    prime = (x: number) =>
      safe(x, 2, 31) &&
      !Array.from({ length: Math.max(0, Math.floor(Math.sqrt(x)) - 1) }, (_, i) => i + 2).some(
        (d) => x % d === 0,
      ),
    entries = (v: readonly number[], m: number) =>
      v.length === m && v.every((x) => safe(x, 0, q - 1));
  if (
    !prime(q) ||
    !safe(N, 1, 6) ||
    !safe(M, N, 16) ||
    !safe(n, 1, 16) ||
    r.constituentGenerators.length !== N ||
    r.definingMatrix.some((x) => !entries(x, M)) ||
    r.constituentGenerators.some((g) => !safe(g.length, 1, n) || g.some((x) => !entries(x, n))) ||
    !safe(r.maxPrefixWords, 1, 1_000_000) ||
    !safe(r.maxConstituentWords, 1, 1_000_000) ||
    !safe(r.maxCriterionBranches, 1, 1_000_000)
  )
    throw new RangeError('Invalid bounded prime matrix-product code');
  const scope =
      'finite-prime-field-matrix-product-distance-lower-bound-equality-criterion' as const,
    prefixWork = Array.from({ length: N }, (_, i) => BigInt(q) ** BigInt(i + 1)).reduce(
      (s, x) => s + x,
      0n,
    ),
    constituentWork = r.constituentGenerators.reduce(
      (s, g) => s + BigInt(q) ** BigInt(g.length),
      0n,
    );
  if (prefixWork > BigInt(r.maxPrefixWords) || constituentWork > BigInt(r.maxConstituentWords))
    return { status: 'matrix-product-word-budget-exhausted' as const, scope, certificate: null };
  const wt = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  function codewords(g: ReadonlyArray<readonly number[]>, m: number) {
    const words: Array<{ coefficients: number[]; word: number[] }> = [],
      seen = new Set<string>();
    for (let z = 0; z < q ** g.length; z++) {
      let x = z;
      const coefficients: number[] = [],
        word = Array<number>(m).fill(0);
      for (const row of g) {
        const a = x % q;
        x = Math.floor(x / q);
        coefficients.push(a);
        for (let j = 0; j < m; j++) word[j] = (word[j]! + a * row[j]!) % q;
      }
      const key = JSON.stringify(word);
      if (seen.has(key)) throw new RangeError('Generator must have full row rank');
      seen.add(key);
      words.push({ coefficients, word });
    }
    const distance = words.slice(1).reduce((d, x) => Math.min(d, wt(x.word)), m + 1);
    return {
      words,
      seen,
      distance,
      minWords: words.filter((x) => wt(x.word) === distance).map((x) => x.word),
    };
  }
  const prefix = Array.from({ length: N }, (_, i) =>
      codewords(r.definingMatrix.slice(0, i + 1), M),
    ),
    constituent = r.constituentGenerators.map((g) => codewords(g, n)),
    D = prefix.map((x) => x.distance),
    d = constituent.map((x) => x.distance),
    normalizedSets = prefix.map((x, i) =>
      x.words
        .filter((v) => v.coefficients[i] === 1 && wt(v.word) === x.distance)
        .map((v) => v.coefficients.slice(0, i)),
    ),
    lower = Math.min(...D.map((x, i) => x * d[i]!)),
    active = D.map((x, i) => (x * d[i]! === lower ? i : -1)).filter((x) => x >= 0);
  type Witness = {
    lastRowIndex: number;
    constituentWords: number[][];
    matrixProductWord: number[];
  };
  const state: { branches: number; exhausted: boolean; witness: Witness | null } = {
    branches: 0,
    exhausted: false,
    witness: null,
  };
  function makeWitness(i: number, earlier: number[][], last: number[]): Witness {
    const words = Array.from({ length: N }, (_, k) =>
        k < i ? [...earlier[k]!] : k === i ? [...last] : Array<number>(n).fill(0),
      ),
      product = Array.from({ length: M }, (_, j) =>
        Array.from({ length: n }, (_, t) =>
          words.reduce((s, v, k) => (s + v[t]! * r.definingMatrix[k]![j]!) % q, 0),
        ),
      ).flat();
    if (wt(product) !== lower)
      throw new Error('Equality witness does not attain matrix-product lower bound');
    return { lastRowIndex: i, constituentWords: words, matrixProductWord: product };
  }
  for (const i of active) {
    if (i === 0) {
      state.witness = makeWitness(0, [], constituent[0]!.minWords[0]!);
      break;
    }
    const T = normalizedSets[i]!;
    if (T.length === 0) continue;
    for (const last of constituent[i]!.minWords) {
      const support = last.map((x, j) => (x === 0 ? -1 : j)).filter((x) => x >= 0),
        earlier = Array.from({ length: i }, () => Array<number>(n).fill(0));
      function visit(k: number) {
        if (k === support.length) {
          if (earlier.every((word, j) => constituent[j]!.seen.has(JSON.stringify(word))))
            state.witness = makeWitness(i, earlier, last);
          return;
        }
        for (const coeff of T) {
          if (state.branches === r.maxCriterionBranches) {
            state.exhausted = true;
            return;
          }
          state.branches++;
          const pos = support[k]!;
          for (let j = 0; j < i; j++) earlier[j]![pos] = (coeff[j]! * last[pos]!) % q;
          visit(k + 1);
          if (state.witness !== null || Boolean(state.exhausted)) return;
        }
      }
      visit(0);
      if (state.witness !== null || state.exhausted) break;
    }
    if (state.witness !== null || state.exhausted) break;
  }
  if (state.exhausted)
    return {
      status: 'matrix-product-criterion-search-budget-exhausted' as const,
      scope,
      certificate: null,
    };
  const equality = state.witness !== null;
  return {
    status: equality
      ? ('certified-matrix-product-distance-bound-attained' as const)
      : ('certified-matrix-product-distance-strictly-above-bound' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, D, d, normalizedSets, active, state.witness]))
        .digest('hex'),
      length: M * n,
      dimension: r.constituentGenerators.reduce((s, g) => s + g.length, 0),
      prefixDistances: D,
      constituentDistances: d,
      normalizedMinimumCoefficientSets: normalizedSets,
      minimizingRowIndices: active,
      standardLowerBound: lower,
      certifiedLowerBound: equality ? lower : lower + 1,
      exactDistance: equality ? lower : null,
      criterionBranches: state.branches,
      witness: state.witness,
      quantumCodeDistanceEstablished: false as const,
    },
  };
}
